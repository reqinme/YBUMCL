// 全站只有一种「出错了」的展示：居中的错误弹窗。
// 页面里的报错别再写行内小字，统一调 showError()。

import type { CrashHit, JavaCheck } from "$lib/api";

export type ErrorSource = "launcher" | "game";

export type ErrorInfo = {
  /// 一句话说清楚出了什么事，比如「这个项目没有匹配当前游戏版本/加载器的文件」。
  title: string;
  /// 可以更细一步的说明，会显示在标题下面。
  message?: string;
  /// 原始错误串（后端返回的、异常栈之类），折叠在「详细信息」里。
  detail?: string;
  /// 决定「打开日志」默认看哪一份：启动类错误看游戏日志，其它看启动器日志。
  source?: ErrorSource;
  instance?: { id: string; gameDirectory?: string };
};

type Shown = { id: number; info: ErrorInfo };

let seq = 0;

export const errorDialog = $state<{ value: Shown | null }>({ value: null });

/** 弹一个错误弹窗；同一时间只留最新的一条。 */
export function showError(title: string, message?: string, detail?: string, source: ErrorSource = "launcher", instance?: ErrorInfo["instance"]) {
  seq += 1;
  errorDialog.value = { id: seq, info: { title, message, detail, source, instance: instance && { id: instance.id, gameDirectory: instance.gameDirectory } } };
}

/** 游戏崩了：把规则引擎的结论组织成弹窗文案。 */
export function showCrash(versionId: string, code: number | null, hits: CrashHit[]) {
  const first = hits[0];
  const title = first ? first.title : "游戏异常退出";
  const message = first
    ? ["实例", versionId, first.detail].filter(Boolean).join(" · ")
    : `「${versionId}」退出码 ${code ?? "未知"}，没有认出已知原因。`;
  const detail = hits
    .flatMap((hit, index) => {
      const head = `${index + 1}. ${hit.title}${hit.detail ? ` —— ${hit.detail}` : ""}`;
      const fix = hit.fix ? `   建议：${hit.fix}` : "";
      const evidence = hit.evidence.length ? [`   证据：${hit.evidence[0]}`] : [];
      return [head, fix, ...evidence].filter(Boolean);
    })
    .join("\n");
  showError(title, message, detail || undefined, "game", { id: versionId });
}

/** 关掉错误弹窗。 */
export function closeError() {
  errorDialog.value = null;
}

/// Java 对不上时用户的选择：换用建议的一套、照旧用当前这套、或者不启动。
export type JavaChoice = "suggested" | "ignore";

export const javaPrompt = $state<{
  value: { check: JavaCheck; resolve: (choice: JavaChoice | null) => void } | null;
}>({ value: null });

/** 问用户「这个实例要 Java 21，现在这套是 17，怎么启动」。 */
export function askJava(check: JavaCheck): Promise<JavaChoice | null> {
  // 同一时间只留一个：前一个当作取消，免得 Promise 永远挂着。
  javaPrompt.value?.resolve(null);
  return new Promise((resolve) => {
    javaPrompt.value = { check, resolve };
  });
}

/** 弹窗给出答案后调用；`null` 表示取消启动。 */
export function answerJava(choice: JavaChoice | null) {
  const current = javaPrompt.value;
  javaPrompt.value = null;
  current?.resolve(choice);
}
