import { applyBridgeInPage } from "./page-runtime.js";
import { asNativePlan } from "./bridge-import.js";
import { callBlueprint, exportJson } from "./blueprint-client.js";

const el = (id) => document.getElementById(id);
let packet = null;
let receipt = null;
let busy = true;
let lastDiagnostic = null;

function show(message, kind = "") {
  el("status").textContent = message;
  el("status").className = kind;
}

function buttons() {
  el("capture").disabled = busy;
  el("file").disabled = busy;
  el("insert").disabled = busy || !packet;
  el("verify").disabled = busy || !packet || !receipt;
  el("diagnostic").disabled = busy || !lastDiagnostic;
}

function validate(value) {
  if (asNativePlan(value)) return value;
  if (value?.schema === "opslion-native-blueprint/v1") {
    throw new Error("这是模板 JSON。请把它和图文交给 AI 排版，再选择 AI 生成的成稿 JSON。");
  }
  if (value?.schema !== "xiumi-bridge/v3" || !value.native?.modules?.length ||
      !Array.isArray(value.native.modules) || !Array.isArray(value.assets) || typeof value.html !== "string") {
    throw new Error("请选择排版 Skill 生成的 article.xiumi.json。");
  }
  if (value.assetSummary?.local) throw new Error("成稿仍有未绑定的本地图片，请让 AI 重新打包。");
  return value;
}

function details() {
  el("meta").style.display = packet ? "block" : "none";
  const metadata = packet?.article || packet?.publication;
  el("title").value = metadata?.title || packet?.title || "";
  el("summary").value = metadata?.summary || "";
  buttons();
}

function currentFile() {
  if (packet.nativeLayout) return `${packet.nativeLayout.sequence.length} 个秀米原生组件`;
  return `${packet.native.modules.length} 个富文本模块、${packet.assets.length} 项素材`;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https:\/\/xiumi\.us\//i.test(tab.url || "")) {
    throw new Error("请在当前标签页打开秀米图文编辑器。");
  }
  return tab.id;
}

async function withBusy(work) {
  if (busy) return;
  busy = true;
  buttons();
  try { await work(); }
  catch (error) { show(error.message || "操作失败，请核对秀米页面后重试。", "error"); }
  finally { busy = false; details(); }
}

chrome.storage.local.get(["wjxPacket", "wjxReceipt", "wjxDiagnostic"]).then(data => {
  lastDiagnostic = data.wjxDiagnostic || null;
  if (data.wjxPacket) {
    packet = validate(data.wjxPacket);
    receipt = data.wjxReceipt || null;
    show(`已恢复 ${currentFile()}。`, "ok");
  }
}).catch(() => show("上次文件未能恢复，请重新选择。", "error")).finally(() => {
  busy = false;
  details();
});

el("file").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = "";
  void withBusy(async () => {
    packet = receipt = lastDiagnostic = null;
    await chrome.storage.local.remove(["wjxPacket", "wjxReceipt", "wjxDiagnostic"]);
    if (file.size > 120 * 1024 * 1024) throw new Error("文件超过 120 MB，请让 AI 调整配图后重新打包。");
    const value = validate(JSON.parse(await file.text()));
    await chrome.storage.local.set({ wjxPacket: value });
    packet = value;
    show(`已读取 ${currentFile()}。请在另一份空白图文中导入。`, "ok");
  });
});

el("capture").addEventListener("click", () => withBusy(async () => {
  show("正在读取当前秀米图文中的原生组件…");
  const id = await activeTab();
  const response = await callBlueprint(id, {}, "capture");
  exportJson(response.blueprint, "template.xiumi.json");
  show(`${response.message}。把下载的 JSON 和图文、排版规范一起交给 AI。`, "ok");
}));

async function runLegacy(id, action) {
  let timer;
  if (action === "insert") {
    timer = setInterval(async () => {
      try {
        const [row] = await chrome.scripting.executeScript({ target: { tabId: id }, world: "MAIN", func: () => {
          const p = window.__wjxUploadProgress;
          return p ? { running: p.running, total: p.total, index: p.index, stage: p.stage } : null;
        } });
        const p = row?.result;
        if (busy && p?.running) show(p.stage === "write" ? "正在写入正文…" : `正在上传第 ${p.index}/${p.total} 张图片…`);
      } catch { /* Progress is optional. */ }
    }, 1000);
  }
  try {
    const [row] = await chrome.scripting.executeScript({
      target: { tabId: id }, world: "MAIN", func: applyBridgeInPage, args: [packet, action, receipt]
    });
    const result = row?.result;
    if (result?.diagnostic) {
      lastDiagnostic = result.diagnostic;
      await chrome.storage.local.set({ wjxDiagnostic: lastDiagnostic });
    }
    if (!result?.ok) throw new Error(result?.message || "未能读取秀米编辑器，请刷新后重试。");
    return result;
  } finally {
    clearInterval(timer);
  }
}

async function execute(action) {
  await withBusy(async () => {
    show(action === "insert" ? "正在导入，请保持页面与插件打开…" : "正在核对稿件…");
    const id = await activeTab();
    const plan = asNativePlan(packet);
    const result = plan
      ? await callBlueprint(id, action === "verify" ? { receipt } : { plan },
          action === "verify" ? "verify" : "apply", progress => show(progress.stage))
      : await runLegacy(id, action);
    receipt = result.receipt || receipt;
    if (receipt) await chrome.storage.local.set({ wjxReceipt: receipt });
    show(result.message, "ok");
  });
}

el("insert").addEventListener("click", () => execute("insert"));
el("verify").addEventListener("click", () => execute("verify"));
el("diagnostic").addEventListener("click", () => {
  if (lastDiagnostic) exportJson(lastDiagnostic, "ll_xiumi_错误说明.json");
});
