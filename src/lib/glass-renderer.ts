import surface from "./glass.frag?raw";
import blur from "./glass-blur.frag?raw";
import type { GlassOptions } from "./liquid.svelte";

const vertex = `#version 300 es
void main() {
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;

export type Lens = {
  x:number; y:number; halfW:number; halfH:number; round:number; depth:number;
  color:string; opacity:number; shade?:number;
  arc?:{angle:number; span:number; radius:number};
  stretch?:[number,number,number,number];
};

function program(gl:WebGL2RenderingContext, fragment:string) {
  const id=gl.createProgram()!;
  for (const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const) {
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) || "Shader");
    gl.attachShader(id,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(id) || "WebGL");
  const uniforms=new Map<string,WebGLUniformLocation>();
  return {id, at(name:string) {
    if (!uniforms.has(name)) uniforms.set(name,gl.getUniformLocation(id,name)!);
    return uniforms.get(name)!;
  }};
}

// 外框和导航共用一个透明画布，文字、头像和所有点击仍由原有组件负责。
export function glassRenderer(canvas:HTMLCanvasElement, image:HTMLImageElement, settings:GlassOptions) {
  const gl=canvas.getContext("webgl2",{alpha:true,depth:false,antialias:false,premultipliedAlpha:true});
  if (!gl) throw Error("WebGL 2 unavailable");
  const lens=program(gl,surface);
  const gaussian=program(gl,blur);
  function texture() {
    const t=gl!.createTexture()!;
    gl!.bindTexture(gl!.TEXTURE_2D,t);
    gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_MIN_FILTER,gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_MAG_FILTER,gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_WRAP_S,gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_WRAP_T,gl!.CLAMP_TO_EDGE);
    return t;
  }
  const tmp=texture(), soft=texture(), wall=texture();
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
  const fbo=gl.createFramebuffer();
  let live:WebGLTexture|null=null;
  let width=0,height=0,bw=0,bh=0,rx=1,ry=1;
  let dirty=true, lastFrost=-1;
  function resize() {
    width=Math.max(1,innerWidth);
    height=Math.max(1,innerHeight);
    const ratio=Math.min(devicePixelRatio,2,Math.sqrt(3200000/(width*height)));
    canvas.width=Math.round(width*ratio);
    canvas.height=Math.round(height*ratio);
    rx=canvas.width/width; ry=canvas.height/height;
    bw=Math.ceil(width*Math.min(1,ratio)/2); bh=Math.ceil(height*Math.min(1,ratio)/2);
    gl!.activeTexture(gl!.TEXTURE0);
    for (const t of [tmp,soft]) {
      gl!.bindTexture(gl!.TEXTURE_2D,t);
      gl!.texImage2D(gl!.TEXTURE_2D,0,gl!.RGBA,bw,bh,0,gl!.RGBA,gl!.UNSIGNED_BYTE,null);
    }
    dirty=true;
  }
  function sample(data:Uint8Array|null) {
    if (!data) {
      if (!live) return;
      gl!.deleteTexture(live);
      live=null;
    } else {
      gl!.activeTexture(gl!.TEXTURE0);
      if (!live) {
        live=texture();
        gl!.texImage2D(gl!.TEXTURE_2D,0,gl!.RGBA,576,492,0,gl!.RGBA,gl!.UNSIGNED_BYTE,data);
      } else {
        gl!.bindTexture(gl!.TEXTURE_2D,live);
        gl!.texSubImage2D(gl!.TEXTURE_2D,0,0,0,576,492,gl!.RGBA,gl!.UNSIGNED_BYTE,data);
      }
    }
    dirty=true;
  }
  function draw(lenses:Lens[],mx:number,my:number,highlight:boolean,compare:boolean,pulse:number,overlay:number) {
    const g=gl!;
    const aspect=width/height*image.naturalHeight/image.naturalWidth;
    const radius=Math.min(width*.305,height*.405);
    const u=live ? width/(radius*2.88) : Math.min(1,aspect);
    const v=live ? height/(radius*2.46) : Math.min(1,1/aspect);
    g.activeTexture(g.TEXTURE0);
    g.disable(g.SCISSOR_TEST);
    if (dirty || lastFrost!==settings.frost) {
      lastFrost=settings.frost;
      g.useProgram(gaussian.id);
      g.bindFramebuffer(g.FRAMEBUFFER,fbo);
      g.viewport(0,0,bw,bh);
      g.uniform2f(gaussian.at("targetSize"),bw,bh);
      const delta=.6+settings.frost*.0285;
      for(const pass of [0,1]) {
        g.bindTexture(g.TEXTURE_2D,pass ? tmp : live ?? wall);
        g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,pass ? soft : tmp,0);
        g.uniform2f(gaussian.at("crop"),pass ? 1 : u,pass ? 1 : v);
        g.uniform1i(gaussian.at("desktop"),Number(!pass && !!live));
        g.uniform2f(gaussian.at("delta"),pass ? 0 : delta/width,pass ? delta/height : 0);
        g.drawArrays(g.TRIANGLES,0,3);
      }
      g.bindFramebuffer(g.FRAMEBUFFER,null);
      dirty=false;
    }
    g.useProgram(lens.id);
    g.viewport(0,0,canvas.width,canvas.height);
    g.bindTexture(g.TEXTURE_2D,live ?? wall);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D,soft);
    const at=lens.at;
    g.uniform1i(at("soft"),1);
    g.uniform1i(at("desktop"),Number(!!live));
    g.uniform1i(at("plain"),Number(compare));
    g.uniform2f(at("pixels"),canvas.width,canvas.height);
    g.uniform2f(at("size"),width,height);
    g.uniform2f(at("crop"),u,v);
    g.uniform3f(at("pointer"),mx,my,Number(highlight));
    g.uniform1f(at("frost"),settings.frost/100);
    g.uniform1f(at("bend"),settings.bend/100);
    g.uniform1f(at("pulse"),pulse);
    g.uniform1f(at("overlay"),overlay);
    // 合成器可在帧间清空默认画布。每帧在同一目标上直接绘制圆盘和所有可见菜单。
    g.clear(g.COLOR_BUFFER_BIT);
    g.enable(g.SCISSOR_TEST);
    for (const item of lenses) {
      const {x,y,halfW,halfH,round,depth,color,arc,opacity,stretch}=item;
      const angle=(arc?.angle ?? 0)*Math.PI/180;
      const cs=Math.cos(angle),sn=Math.sin(angle);
      const cx=x+cs*(arc?.radius ?? 0),cy=y+sn*(arc?.radius ?? 0);
      let a=halfW*(stretch?.[0] ?? 1)+halfH*Math.abs(stretch?.[2] ?? 0)+4;
      let b=halfH*(stretch?.[1] ?? 1)+4;
      if (arc) {
        // 按扇块的径向和切向范围裁剪空白像素，给弧面与抗锯齿留余量。
        const halfAngle=arc.span*Math.PI/360;
        const radial=halfW+(arc.radius-halfW)*(1-Math.cos(halfAngle));
        const tangent=(arc.radius+halfW)*Math.sin(halfAngle);
        a=Math.abs(cs)*radial+Math.abs(sn)*tangent+4;
        b=Math.abs(sn)*radial+Math.abs(cs)*tangent+4;
      }
      g.scissor(Math.floor((cx-a)*rx),Math.floor((height-cy-b)*ry),Math.ceil(2*a*rx)+2,Math.ceil(2*b*ry)+2);
      g.uniform4f(at("box"),x,y,halfW,halfH);
      g.uniform4f(at("shape"),round,depth,(arc?.span ?? 0)*Math.PI/360,arc?.radius ?? 0);
      g.uniform2f(at("axis"),cs,sn);
      g.uniform4f(at("stretch"),...(stretch ?? [1,1,0,0] as const));
      const rgb=parseInt(color.slice(1),16);
      g.uniform3f(at("tint"),(rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255);
      g.uniform1f(at("alpha"),opacity);
      g.uniform1f(at("shade"),item.shade ?? 0);
      g.drawArrays(g.TRIANGLES,0,3);
    }
  }
  resize();
  return {resize,draw,sample,destroy:()=>gl.getExtension("WEBGL_lose_context")?.loseContext()};
}
