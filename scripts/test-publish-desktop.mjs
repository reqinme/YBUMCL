import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { publish } from "./publish-desktop.mjs";

test("版本轮换保留旧文件、跳过重复发布，失败时保留当前版本", () => {
  const folder = mkdtempSync(join(tmpdir(), "ybumcl-publish-"));
  const source = join(folder, "source");
  const exe = join(folder, "YBUMCL.exe");
  const backups = join(folder, "备份");
  const data = join(folder, "ybumcl.cfg");
  writeFileSync(data, "profile");
  for (const build of ["one", "one", "two", "three"]) {
    writeFileSync(source, build);
    publish(source, folder);
  }
  assert.throws(() => publish(join(folder, "missing"), folder));
  assert.equal(readFileSync(exe, "utf8"), "three");
  assert.equal(readFileSync(data, "utf8"), "profile");
  const files = readdirSync(backups);
  assert(files.every(file => file.endsWith(".exe.bak")));
  assert.deepEqual(files.map(file => readFileSync(join(backups,file), "utf8")).sort(), ["one","two"]);
});
