import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");

export function publish(source, folder) {
  const next = hash(source);
  mkdirSync(folder, { recursive: true });
  const current = join(folder, "YBUMCL.exe");
  const previous = existsSync(current) ? hash(current) : null;
  if (previous === next) {
    console.log("已是相同版本", current);
    return;
  }

  const stage = join(folder, ".YBUMCL-" + randomUUID() + ".tmp");
  copyFileSync(source, stage, constants.COPYFILE_EXCL);
  try {
    if (hash(stage) !== next) throw Error("新版文件校验失败");
    if (previous) {
      const backups = join(folder, "备份");
      mkdirSync(backups, { recursive: true });
      const stamp = new Date().toISOString().replaceAll(":", "-");
      const backup = join(backups, "YBUMCL-" + stamp + "-" + previous.slice(0,8) + ".exe.bak");
      copyFileSync(current, backup, constants.COPYFILE_EXCL);
      if (hash(backup) !== previous) throw Error("旧版备份校验失败");
      console.log("已备份", backup);
    }
    // 同目录替换。若运行中的启动器被 Windows 锁定，保留现有文件并报错。
    renameSync(stage, current);
    if (hash(current) !== next) throw Error("发布文件校验失败");
    console.log("已发布", current, next);
  } finally {
    if (existsSync(stage)) unlinkSync(stage);
  }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url) && process.platform === "win32") {
  publish(join(root, "target", "release", "YBUMCL.exe"), resolve(root, "..", "YBUMCL最新版"));
}
