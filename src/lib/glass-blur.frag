#version 300 es
precision highp float;
uniform sampler2D photo;
uniform vec2 targetSize, delta, crop;
uniform bool desktop;
out vec4 result;
void main() {
  vec2 uv=(gl_FragCoord.xy/targetSize-.5)*crop+.5;
  vec3 sum=texture(photo,uv).rgb;
  float total=1.;
  for(int i=1;i<=8;++i) {
    float w=exp(-float(i*i)/26.);
    vec2 offset=delta*float(i)*crop;
    sum+=w*(texture(photo,uv+offset).rgb+texture(photo,uv-offset).rgb);
    total+=2.*w;
  }
  result=vec4((desktop?sum.bgr:sum)/total,1.);
}
