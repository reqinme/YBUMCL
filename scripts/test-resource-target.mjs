import assert from "node:assert/strict";
import test from "node:test";
import { resourceDir, runtimePath, selectTarget } from "../src/lib/resource-target.ts";

const game = "D:\\游戏\\.minecraft";
const tfc = { id: "TFC", isolated: true, gameDirectory: game + "\\versions\\TFC" };
const other = { id: "另一个实例", isolated: true, gameDirectory: game + "\\versions\\另一个实例" };
const instances = [tfc, other];

test("扫描只传受管相对路径，文件写到目标实例的绝对目录", () => {
  assert.equal(runtimePath(tfc), "versions/TFC");
  assert.equal(runtimePath({ ...tfc, isolated: false }), null);
  for (const sub of ["mods", "resourcepacks", "shaderpacks", "saves"]) {
    assert.equal(resourceDir(game, tfc, sub), tfc.gameDirectory + "\\" + sub);
    assert.equal(resourceDir(game, { ...other, gameDirectory: "" }, sub), other.gameDirectory + "\\" + sub);
  }
  assert.equal(resourceDir(game, undefined, "downloads"), game + "\\downloads");
  assert.equal(resourceDir("", tfc, "mods"), "");
});

test("实例页临时指向来源实例，失效时不写入其他实例", () => {
  assert.equal(selectTarget(instances, tfc.id, other.id, other.id), tfc.id);
  assert.equal(selectTarget([other], tfc.id, other.id, other.id), "");
});

test("普通下载保留手选，新增实例刷新后可选", () => {
  assert.equal(selectTarget(instances, undefined, other.id, tfc.id), other.id);
  assert.equal(selectTarget(instances, undefined, "@downloads", tfc.id), "");
  assert.equal(selectTarget([other], undefined, undefined, tfc.id), "");
  assert.equal(selectTarget(instances, undefined, undefined, tfc.id), tfc.id);
});
