#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D normalMap;
uniform float maxCode;
in vec2 uv;
out vec4 color;

void main() {
    // Source row zero is the top of the PNG and the first framebuffer row.
    vec2 source = vec2(uv.x, 1.0 - uv.y);
    color = vec4(vec3(texture(normalMap, source).rgb) / maxCode, 1.0);
}
