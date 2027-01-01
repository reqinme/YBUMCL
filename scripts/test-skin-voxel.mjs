// node --experimental-strip-types --test scripts/test-skin-voxel.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { SkinObject } from "skinview3d";
import { Texture } from "three";
import { applyVoxelLayers } from "../src/lib/skin-voxel.ts";

// 每个部件正面涂一个独立像素，其他像素透明。
const faces = {head:[41,9],body:[21,37],rightArm:[45,37],leftArm:[53,53],rightLeg:[5,37],leftLeg:[5,53]};
function fixture(size=64) {
  const skin=new SkinObject();
  skin.map=new Texture();
  const pixels={width:size,height:size,data:new Uint8ClampedArray(size*size*4)};
  const skinCanvas={width:size,height:size,getContext:()=>({getImageData:()=>pixels})};
  const paint=(x,y)=>{pixels.data[4*(size*y+x)+3]=255;};
  return {skin,paint,clear:()=>pixels.data.fill(0),apply:()=>applyVoxelLayers({skinCanvas,playerObject:{skin}})};
}

for (const type of ["default","slim"]) {
  test(type+" 模型六个部件的正面、边界和厚度",()=>{
    const {skin,apply,paint,clear}=fixture();
    skin.modelType=type;
    for (const [x,y] of Object.values(faces)) paint(x,y);
    apply();
    for (const [name,[x,y]] of Object.entries(faces)) {
      const {geometry,scale}=skin[name].outerLayer;
      const {position,normal,uv}=geometry.attributes;
      assert.equal(position.count,24+4*4,name);
      assert.equal(geometry.index.count,36+4*6);
      const depths=new Set();
      for(let j=24;j<position.count;j++) {
        assert.equal(uv.getX(j)*64,x+.5);
        assert.equal(64-uv.getY(j)*64,y+.5);
        assert.equal(Math.abs(normal.getX(j))+Math.abs(normal.getY(j)),1);
        assert.equal(Math.abs(normal.getZ(j)),0);
        depths.add(position.getZ(j)*scale.z);
      }
      const thickness = name==="head" ? .5 : .25;
      assert.ok(Math.abs(Math.max(...depths)-Math.min(...depths)-thickness)<1e-6);
    }
    clear();
    apply();
    for(const name of Object.keys(faces)) assert.equal(skin[name].outerLayer.geometry.attributes.position.count,24);
  });
}

test("相邻像素共边不重复，切换手臂和换肤时不复用旧轮廓",()=>{
  const {skin,paint,apply,clear}=fixture();
  paint(45,37);paint(46,37);
  apply();
  assert.equal(skin.rightArm.outerLayer.geometry.attributes.position.count,24+6*4);
  clear();
  skin.modelType="slim";
  paint(44,37);
  apply();
  const {geometry,scale}=skin.rightArm.outerLayer;
  assert.equal(geometry.attributes.position.count,24+4*4);
  const xs=Array.from({length:16},(_,i)=>geometry.attributes.position.getX(i+24)*scale.x);
  assert.ok(Math.abs(Math.max(...xs)-Math.min(...xs)-3.5/3)<1e-6);
  clear();paint(53,53);apply();
  assert.equal(skin.rightArm.outerLayer.geometry.attributes.position.count,24);
  assert.equal(skin.leftArm.outerLayer.geometry.attributes.position.count,40);
});

test("高清贴图使用实际分辨率",()=>{
  const {skin,paint,apply}=fixture(128);
  paint(83,19);apply();
  const {uv,position}=skin.head.outerLayer.geometry.attributes;
  assert.equal(position.count,40);
  assert.equal(uv.getX(24)*128,83.5);
  assert.equal((1-uv.getY(24))*128,19.5);
});
