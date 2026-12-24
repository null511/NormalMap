#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D normalMap;
uniform float maxCode;
uniform bool flipY;
in vec2 uv;
out vec4 color;

void main() {
    // PNG row zero lives at texture v = 0. Flip only for the canvas view.
    vec2 source = vec2(uv.x, flipY ? 1.0 - uv.y : uv.y);
    color = vec4(vec3(texture(normalMap, source).rgb) / maxCode, 1.0);
}
