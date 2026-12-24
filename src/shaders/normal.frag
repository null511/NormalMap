#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D heightMap;
uniform usampler2D roughnessMap;
uniform ivec2 size;
uniform ivec2 wrapEdges;
uniform int mode;
uniform float strength;
uniform float noiseDegrees;
uniform bool hasRoughness;
uniform bool yDown;
uniform bool export8Bit;
layout(location = 0) out uvec4 encodedNormal;

int sampleAxis(int position, int length, int wrapEdge) {
    if (wrapEdge != 0) return (position + length) % length;
    return clamp(position, 0, length - 1);
}

float sampleHeight(ivec2 position) {
    ivec2 pixel = ivec2(
        sampleAxis(position.x, size.x, wrapEdges.x),
        sampleAxis(position.y, size.y, wrapEdges.y)
    );
    return float(texelFetch(heightMap, pixel, 0).r) / 65535.0;
}

vec3 sobelNormal(ivec2 pixel) {
    float center = sampleHeight(pixel);
    vec2 derivative = vec2(0.0);

    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            if (x == 0 && y == 0) continue;
            float neighbor = sampleHeight(pixel + ivec2(x, y));
            if (mode == 1) neighbor = max(neighbor, center);
            if (mode == 2) neighbor = min(neighbor, center);

            // PixelGraph uses half weight for diagonal taps.
            float weight = (x != 0 && y != 0) ? 0.5 : 1.0;
            derivative -= vec2(x, y) * (neighbor - center) * weight;
        }
    }

    return normalize(vec3(derivative * (strength * (10.0 / 9.0)), 1.0));
}

float signedNoiseByte(uint index) {
    // Hash the source texel index so preview redraws and exports agree.
    index ^= index >> 16;
    index *= 0x7feb352du;
    index ^= index >> 15;
    index *= 0x846ca68bu;
    index ^= index >> 16;
    return float(index & 255u) / 127.5 - 1.0;
}

vec3 rotateWithNoise(vec3 normal, ivec2 pixel) {
    float limit = noiseDegrees;
    if (hasRoughness) {
        float roughness = float(texelFetch(roughnessMap, pixel, 0).r) / 65535.0;
        limit *= roughness * roughness;
    }
    if (limit == 0.0) return normal;

    uint index = uint(pixel.y) * uint(size.x) + uint(pixel.x);
    float angleY = radians(limit * signedNoiseByte(index * 2u + 1u));
    float angleX = radians(-limit * signedNoiseByte(index * 2u + 2u));
    float sinX = sin(angleX);
    float cosX = cos(angleX);
    float sinY = sin(angleY);
    float cosY = cos(angleY);

    // qY * qX acts on the vector with the X rotation first.
    vec3 rotatedX = vec3(
        normal.x,
        cosX * normal.y - sinX * normal.z,
        sinX * normal.y + cosX * normal.z
    );
    return vec3(
        cosY * rotatedX.x + sinY * rotatedX.z,
        rotatedX.y,
        -sinY * rotatedX.x + cosY * rotatedX.z
    );
}

void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    vec3 normal = rotateWithNoise(sobelNormal(pixel), pixel);
    // Sobel samples image rows downward. Flip the green channel for Y-up export.
    if (!yDown) normal.y = -normal.y;
    float maxCode = export8Bit ? 255.0 : 65535.0;
    vec3 rgb = clamp(normal * 0.5 + 0.5, 0.0, 1.0);
    encodedNormal = uvec4(uvec3(floor(rgb * maxCode + 0.5)), uint(maxCode));
}
