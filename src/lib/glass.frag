#version 300 es
precision highp float;
uniform sampler2D photo;
uniform sampler2D soft;
uniform vec2 size, pixels, crop;
uniform bool desktop, plain;
uniform vec3 tint;
uniform float frost, bend, alpha, shade, pulse, overlay;
uniform vec4 box; // centre, half extent
uniform vec4 shape; // radius, lens depth, arc half-angle, arc mid-radius
uniform vec2 axis;
uniform vec3 pointer; // position and highlight
uniform vec4 stretch; // horizontal/vertical scales, shear, local pressure
out vec4 result;

float spot(vec2 p) { return exp2(-dot(p,p)); }
float dist(vec2 p) {
  vec2 q = p-box.xy;
  vec2 halfSize = box.zw;
  if (shape.z>0.) {
    float r=length(q);
    q=vec2(r-shape.w,atan(q.y*axis.x-q.x*axis.y,dot(q,axis))*r);
    halfSize.y=shape.z*r;
  } else {
    q.x-=q.y*stretch.z;
    q/=stretch.xy;
    vec2 v=p-pointer.xy;
    q+=v*spot(v/104.)*stretch.w;
  }
  q=abs(q)-halfSize+shape.x;
  return length(max(q,vec2(0)))+min(max(q.x,q.y),0.)-shape.x;
}
vec3 sampleAt(vec2 p) {
  vec3 c=texture(photo,(p/size-.5)*crop+.5).rgb;
  return desktop ? c.bgr : c;
}
void main() {
  vec2 p=vec2(gl_FragCoord.x,pixels.y-gl_FragCoord.y)*size/pixels;
  float d=dist(p);
  float aa=max(.25,length(vec2(dFdx(d),dFdy(d))));
  float coverage=1.-smoothstep(-.72*aa,.72*aa,d);
  if (coverage<=0.) discard;
  vec2 n=normalize(vec2(dist(p+vec2(.6,0))-dist(p-vec2(.6,0)),
                         dist(p+vec2(0,.6))-dist(p-vec2(0,.6)))+.00001);
  float z=max(-d,0.);
  // 翻页只让玻璃弧面轻微起伏。外轮廓、抗锯齿和文字位置保持不变。
  float curve=shape.y*(1.+pulse*.115);
  float t=clamp(z/curve,0.,1.);
  float k=plain?0.:bend;
  // 玻璃外沿的弧面法线变化最大。红蓝通道的采样偏差只出现在靠近边缘的区域。
  float slope=(1.-t)*(1.-t*.64);
  float s=slope*.987;
  float ray=s*(sqrt(1.-.446*s*s)-.668*sqrt(1.-s*s));
  vec2 q=p-n*ray*(curve*1.68*k);
  if(shape.z==0.) q-=(p-box.xy)*k*.102;
  vec2 chroma=n*(k*slope*1.45);
  vec3 light=sampleAt(q);
  light.r=sampleAt(q+chroma).r;
  light.b=sampleAt(q-chroma).b;
  float rim=(1.-smoothstep(0.,.77,t))*k;
  vec3 through=mix(light,texture(soft,q/size).rgb,clamp(min(frost*1.74,1.)-rim*1.17,0.,1.));
  float whiteTheme=smoothstep(.47,.75,dot(tint,vec3(.30,.59,.11)));
  float tintStrength=.39+.24*frost+.14*whiteTheme-rim*.265;
  // 环形遮罩只混合颜色。经典模式沿用原始材质，窗口透明度只由轮廓和动画控制。
  if (overlay>=0.) {
    // 透明端保留清晰的原图和边缘折射，中点沿用液态玻璃的磨砂与透光曲线。
    float body=smoothstep(0.,.5,overlay);
    through=mix(sampleAt(p),through,max(body,rim));
    tintStrength=overlay<.5 ? tintStrength*overlay*2. : mix(tintStrength,1.,overlay*2.-1.);
  }
  vec3 c=mix(through,tint,tintStrength);
  if (!plain) {
    vec3 base=c;
    vec2 lightDir=normalize(vec2(-.54,-.86)+clamp((pointer.xy-box.xy)/490.,vec2(-.35),vec2(.35)));
    float f=dot(n,lightDir);
    float shine=pow(max(0.,f),3.)+.72*pow(max(0.,-f),6.);
    float strip=exp2(-z*1.04);
    c*=1.-.27*exp2(-abs(z-3.5)*.59);
    float gloss=(1.-shade*.58)*(1.+pulse*.17);
    c+=((.082+.155*shine)*slope+strip*(.45+shine*.77))*gloss;
    c+=vec3(.80,.92,1)*exp2(-abs(t-.41)*10.)*shine*.25*k*gloss;
    c+=.105*spot((p-pointer.xy)/vec2(128,100))*pointer.z;
    vec2 a=(p-box.xy)/box.zw;
    c+=.085*spot((a-vec2(-.34,-.95))/vec2(.91,.62));
    c*=1.-.27*(1.-whiteTheme)*spot((a-vec2(0,.06))/vec2(.87,.86));
    if (overlay>=0.) {
      // 遮罩只影响背景，玻璃弧面的反光在两个端点仍然可见。
      float edge=1.-smoothstep(.45,1.,t);
      c=mix(base,c,max(edge,smoothstep(0.,.5,overlay)));
      c+=vec3(.72,.88,1.)*shine*k*exp2(-abs(t-.24)*14.)*.14;
    }
  }
  // 内页增加中心底色以衬托正文，保留边缘的折射与反光。
  c=mix(c,tint,shade*(1.-slope));
  float opacity=coverage*alpha;
  result=vec4(clamp(c,0.,1.)*opacity,opacity);
}
