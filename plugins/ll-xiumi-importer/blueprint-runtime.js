/**
 * Xiumi v5 native blueprint engine, executed in the selected editor's MAIN world.
 * Uses the live Xiumi v5 editor model. Saving remains a manual editor action.
 * Capture: serialize real components, including nested groups, native styles, text, images and metadata.
 * Generate: insert copies into an EMPTY draft (including unsaved #/paper/for/new).
 * No arbitrary HTML->component reconstruction; unknown native structures remain intact.
 */
export async function nativeBlueprintInPage(request = {}, action = "capture", progressToken) {
  const LOCK = "__opslionNativeBlueprintBusy_v1";
  let ownsLock = false;
  const progress = (stage, percent, completed, total, imageIndex) => {
    if (ownsLock && progressToken) window.__opslionImportProgress_v1 = { token: progressToken, stage, percent, completed, total, imageIndex };
  };
  try {
    // Avoid Chrome extension's object-argument serialization changing the native
    // model on its way to the page. The extension sends a JSON string instead.
    if (typeof request === "string") request = JSON.parse(request);
    const fail = (s) => { throw new Error(s); };
    if (request?.__opslionStagedToken) {
      const data = window.__opslionStagedNativeRequest_v1;
      if (!data || data.token !== request.__opslionStagedToken || data.href !== location.href
          || data.parts.length !== data.total || data.parts.some((part) => typeof part !== "string"))
        fail("大文件传输不完整，请重新点击导入");
      delete window.__opslionStagedNativeRequest_v1;
      request = JSON.parse(data.parts.join(""));
    }
    if (location.hostname !== "xiumi.us" || !location.hash.startsWith("#/paper/")) fail("请打开秀米 v5 图文编辑页");
    if (window[LOCK] || window.__wjxUploadProgress?.running) fail("另一次导入尚未完成");
    if (action === "apply") { window[LOCK] = true; ownsLock = true; }
    progress('正在检查模板和目标稿件', 15);
    const $ = window.jQuery || window.$, angular = window.angular;
    const injector = angular?.element(document.body).injector() || angular?.element(document.documentElement).injector();
    if (!injector || typeof $ !== "function") fail("秀米编辑器尚未初始化");
    const manager = injector.get("tower").require("editingManager");
    const pages = injector.get("tnScrolledPageManager");
    const active = pages.getActivePage();
    const pageEl = active?.find(".tn-page-inst");
    const pageInst = pageEl?.compInst();
    const rootGroup = pageEl?.find(".tn-comp-slot").cellInst();
    const model = rootGroup?.cellArray;
    const pageStyle = pageInst?.comp?._comp?.style;
    if (!Array.isArray(model) || !pageStyle || !rootGroup?.cellPath || !pageInst?.compPath
        || manager?.config("showType") !== "paper"
        || !["beginBatch", "endBatch", "update", "insert", "remove"].every((k) => typeof manager[k] === "function"))
      fail("没有找到兼容的秀米 v5 原生编辑接口，未修改稿件");
    const paperId = () => {
      const id = location.hash.match(/\/paper\/for\/(\d+)/)?.[1] || "";
      return /^[1-9]\d*$/.test(id) ? id : "";
    };
    const initialPaper = paperId();
    const dialog = () => [...document.querySelectorAll('.modal,[role="dialog"]')].some((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== "hidden");
    if (dialog() || document.activeElement?.isContentEditable) fail("请先结束文字输入并关闭秀米对话框");
    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const forbidden = (k) => ["__proto__", "prototype", "constructor"].includes(k);
    const stable = (v) => {
      if (Array.isArray(v)) return v.map(stable);
      if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).filter((k) => k !== "$$hashKey").sort().map((k) => [k, stable(v[k])]));
      return v;
    };
    const clone = (v) => JSON.parse(JSON.stringify(v));
    const parse = (html) => { const t = document.createElement("template"); t.innerHTML = html; return t; };
    // BEGIN shared native contract
    /* Canonical browser contract. sync_runtime.py embeds this function in the MAIN-world adapter. */
    function nativeContract() {
      const limits = { modules: 500, sequence: 1000, slots: 15000, depth: 60, nodes: 100000 };
      const images = ["src", "url", "uri", "imageUrl", "imageURL"];
      function textRuns(markup) {
        const holder = document.createElement("template");
        holder.innerHTML = markup;
        const root = holder.content;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const out = [];
        while (walker.nextNode()) out.push(walker.currentNode);
        return { holder, root, out };
      }
      function materialize(markup, edits) {
        const { holder, root, out } = textRuns(markup);
        for (const { slot, value } of edits) {
          const fragment = document.createDocumentFragment();
          value.replace(/\r\n?/g, "\n").split("\n").forEach((part, index) => {
            if (index) fragment.append(document.createElement("br"));
            fragment.append(document.createTextNode(part));
          });
          if (slot.empty && slot.run === 0 && slot.original === "" && !out.length) {
            const target = root.querySelector("p,span,section,div,strong,b,em,i,u,font") || root;
            target.querySelector("br")?.remove();
            target.append(fragment);
          } else {
            const node = out[slot.run];
            if (!node || node.nodeValue !== slot.original) throw Error("文字片段与指定 run 原值不符 " + slot.id);
            node.replaceWith(fragment);
          }
        }
        return holder.innerHTML;
      }
      function rekey(roots, generate) {
        const globalIds = new Map();
        const localIds = roots.map(() => new Map());
        function record(map, old, next) {
          map.set(old, map.has(old) ? null : next);
        }
        function visit(obj, fn) {
          if (!obj || typeof obj !== "object") return;
          fn(obj);
          for (const [key, child] of Object.entries(obj)) if (key !== "$$hashKey") visit(child, fn);
        }
        roots.forEach((root, index) => visit(root, obj => {
          if (typeof obj._$uuid !== "string") return;
          const old = obj._$uuid, next = generate(old);
          record(globalIds, old, next);
          record(localIds[index], old, next);
          obj._$uuid = next;
        }));
        roots.forEach((root, index) => {
          function target(old) {
            const map = localIds[index].has(old) ? localIds[index] : globalIds;
            if (!map.get(old)) throw Error("原生引用缺失或有歧义 " + old + "（实例 " + (index + 1) + "）");
            return map.get(old);
          }
          const turn = /^(xiumish:\/\/turn\.opera\/cubes\/[\w.-]+\/pages\/uuid\/)([\w.-]+)/i;
          const action = /^xiumish:\/\/action\.opera\/cubes\/[\w.-]+\/animation\/play$/i;
          function link(item) {
            if (typeof item === "string") return item.replace(turn, (_, prefix, id) => prefix + target(id));
            if (item && typeof item.href === "string") {
              if (action.test(item.href) && item.targets) {
                item.targets = Object.fromEntries(Object.entries(item.targets).map(([id, value]) => [target(id), value]));
              }
              item.href = link(item.href);
            }
            return item;
          }
          visit(root, obj => {
            if (typeof obj.refCompId === "string" && obj.refCompId) obj.refCompId = target(obj.refCompId);
            if (obj.link) obj.link = Array.isArray(obj.link) ? obj.link.map(link) : link(obj.link);
          });
        });
        return roots;
      }
      return { limits, images, textRuns, materialize, rekey };
    }
    // END shared native contract
    const { textRuns, materialize, rekey, limits, images } = nativeContract();
    const safeValue = (s) => typeof s === "string" && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);
    const scan = (mods) => {
      const slots = []; let nodes = 0;
      function walk(obj, path, depth) {
        if (!obj || typeof obj !== "object") return;
        if (++nodes > limits.nodes || depth > limits.depth) fail("组件嵌套层数或节点数超过安全限制");
        if (!Array.isArray(obj) && obj.type === "text" && typeof obj.text === "string") {
          const { out } = textRuns(obj.text);
          if (out.length === 0) slots.push({ id: `t:${JSON.stringify(path)}:0`, kind: "text", module: path[0], path, run: 0, original: "", empty: true });
          else {
            const hasText = out.some(n => n.nodeValue.trim());
            out.forEach((n, index) => {
              if (n.nodeValue.trim() || (!hasText && index === 0)) slots.push({
                id: `t:${JSON.stringify(path)}:${index}`, kind: "text",
                module: path[0], path, run: index, original: n.nodeValue
              });
            });
          }
        }
        if (!Array.isArray(obj) && obj.type === "image") {
          // Images use different native cell shapes. Prefer the cell's direct src field;
          // never guess an unrelated metadata URL inside a complicated component.
          const candidates = images.filter(field => typeof obj[field] === "string");
          const field = candidates.find(field => obj[field].trim()) || candidates[0];
          if (field) {
            slots.push({ id: `i:${JSON.stringify([...path, field])}`, kind: "image", module: path[0], path, field, original: obj[field] });
          }
        }
        for (const [k, v] of Object.entries(obj)) {
          if (forbidden(k)) fail("原生组件存在不安全的属性");
          if (k === "$$hashKey") continue;
          if (v && typeof v === "object") walk(v, [...path, Array.isArray(obj) ? Number(k) : k], depth + 1);
        }
      }
      mods.forEach((m, i) => walk(m, [i], 0));
      if (slots.length > limits.slots) fail("文本和图片编辑位置过多，请缩小模板范围");
      return slots;
    };
    const isBlankDraft = () => {
      if (!model.length) return true;
      if (model.length !== 1) return false;
      const parts = Object.entries(model[0]).filter(([key]) => !["_comp", "$$hashKey"].includes(key));
      if (parts.length !== 1) return false;
      const text = parts[0][1];
      if (text?.type !== "text" || typeof text.text !== "string") return false;
      const content = parse(text.text).content;
      return !content.textContent.trim() &&
        [...content.querySelectorAll("*")].every(el => ["p", "div", "span", "br"].includes(el.localName));
    };

    const signature = async () => {
      const snapshot = stable({ modules: model, pageStyle });
      // On save, Xiumi can serialize hosted HTTPS images as protocol-relative
      // addresses. Selection is editor session state, even inside saved trees.
      const hosted = /^(?:https:)?\/\/([^/?#]+\.)?(?:xiumi\.us|xiumius\.cn|xiumi\.world)\//i;
      const normalized = JSON.stringify(snapshot, function (key, value) {
        if (key === "$$tnEditingAttr" && value && typeof value === "object") {
          const { selected, ...attributes } = value;
          return attributes;
        }
        if (images.includes(key) && ["image", "crop-image"].includes(this.type) &&
            typeof value === "string" && hosted.test(value)) return value.replace(/^https:/i, "");
        return value;
      });
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
      const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
      return { kind: "native", digest, paperId: paperId(), modules: model.length, timeOrigin: performance.timeOrigin };
    };
    if (action === "verify") {
      const actual = await signature();
      const expected = request.receipt;
      if (expected?.kind !== "native" || (expected.paperId && expected.paperId !== actual.paperId) ||
          expected.modules !== actual.modules || expected.digest !== actual.digest) fail("当前组件或全文样式与导入时不同，请核对是否已修改或切换稿件");
      return { ok: true, receipt: actual, message: actual.timeOrigin === expected.timeOrigin
        ? "当前原生组件与导入记录一致。请保存并重开后再次核验。"
        : "重开后，原生组件、图片和全文样式与导入记录一致。" };
    };
    if (!initialPaper && action === "capture") fail("请先将原模板保存在秀米，再抓取原生排版");
    if (action === "capture") {
      // Match the exact JSON representation downloaded by the extension.
      if (!model.length || model.length > limits.modules) fail("模板需包含 1–500 个原生组件");
      const before = stable({ modules: model, pageStyle });
      const slots = scan(before.modules);
      if (paperId() !== initialPaper) fail("抓取过程中切换了稿件，请重新点击抓取");
      const blueprint = {
        schema: "opslion-native-blueprint/v1", adapter: "xiumi-v5-model/0.6.0",
        capturedAt: new Date().toISOString(), source: { paperId: initialPaper },
        modules: before.modules, pageStyle: before.pageStyle, slots,
      };
      const response = { ok: true, blueprint, message: `完整抓取 ${blueprint.modules.length} 个原生组件、${slots.filter((s) => s.kind === "text").length} 个文字片段、${slots.filter((s) => s.kind === "image").length} 张可更换图片` };
      const payload = JSON.stringify(response);
      // Large captures travel back to the extension in bounded segments rather
      // than in one oversized Chrome executeScript result.
      if (payload.length > 768 * 1024) {
        const token = crypto.randomUUID();
        window.__opslionNativeCapture_v1 = { token, href: location.href, payload };
        return { ok: true, largeResponse: true, token, total: Math.ceil(payload.length / (768 * 1024)) };
      }
      return response;
    }
    if (action !== "apply") fail("未知的原生模板指令");
    const plan = request.plan;
    if (plan?.schema !== "opslion-native-layout-plan/v1") fail("需要原生布局生成方案");
    const b = plan.blueprint;
    if (b?.schema !== "opslion-native-blueprint/v1" || !b.source || !/^\d+$/.test(b.source.paperId || "")
        || b.source.paperId === initialPaper || !Array.isArray(b.modules) || !b.modules.length || b.modules.length > limits.modules
        || !b.pageStyle || typeof b.pageStyle !== "object" || Array.isArray(b.pageStyle)
        || !Array.isArray(b.slots) || b.slots.length > limits.slots)
      fail("来源模板格式有误，或当前打开的是原模板。请在新建的空白草稿中生成");
    // Import package size is not a safety signal; embedded images retain their original bytes.
    if (!Array.isArray(plan.sequence) || !plan.sequence.length || plan.sequence.length > limits.sequence) fail("方案模块数必须在 1–1000 之间");
    const inspectText = (markup) => {
      for (const el of parse(markup).content.querySelectorAll("*")) {
        if (["script", "iframe", "object", "embed", "form", "input", "button", "style", "link",
             "meta", "base", "template", "math", "foreignobject", "animate", "animatetransform", "set"].includes(el.localName.toLowerCase()))
          fail("原生文字包含不支持的 HTML 元素");
        for (const { name, value } of el.attributes) {
          if (name.startsWith("on") || name === "srcdoc" ||
              (/^(href|xlink:href|src|action|formaction)$/i.test(name) && /^(javascript|vbscript|data):/i.test(value.replace(/[\s\u0000-\u001f]/g, ""))))
            fail("原生文字包含不安全的链接或属性");
        }
      }
    };
    const inspect = (v, d = 0, counter = { n: 0 }) => {
      if (++counter.n > limits.nodes || d > limits.depth) fail("导入模型嵌套过深或数据过大");
      if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
        if (forbidden(k)) fail("模板包含非法属性名称");
        if (typeof x === "string" && /^\s*(javascript|vbscript):/i.test(x)) fail("模板包含不安全的链接");
        if (k === "text" && typeof x === "string") inspectText(x);
        inspect(x, d + 1, counter);
      }
    };
    inspect({ modules: b.modules, pageStyle: b.pageStyle });
    const slots = new Map();
    for (const s of b.slots) {
      if (!s || typeof s.id !== "string" || slots.has(s.id) || !["text", "image"].includes(s.kind)
          || !Number.isInteger(s.module) || s.module < 0 || s.module >= b.modules.length
          || !Array.isArray(s.path) || s.path[0] !== s.module) fail("模板的编辑位置有误");
      slots.set(s.id, s);
    }
    const actualSlots = new Map(scan(b.modules).map(slot => [slot.id, slot]));
    for (const slot of slots.values()) {
      const observed = actualSlots.get(slot.id);
      if (!observed || observed.original !== slot.original || observed.kind !== slot.kind ||
          observed.run !== slot.run || observed.field !== slot.field || !!observed.empty !== !!slot.empty ||
          JSON.stringify(observed.path) !== JSON.stringify(slot.path)) fail("模板槽位与原生路径或原值不符 " + slot.id);
    }
    if (!isBlankDraft()) fail("目标草稿含有正文或现有组件，请打开一份空白图文再导入");
    const sourcePath = (obj, path) => {
      let v = obj;
      for (const k of path) { if (forbidden(String(k)) || !v || typeof v !== "object" || !own(v, k)) fail("原生片段路径失效"); v = v[k]; }
      return v;
    };
    const staged = [];
    // 保留原始图片字节，统一上传图库后回填持久化地址。
    const safeSrc = (raw) => {
      if (typeof raw !== "string" || !raw.trim()) fail("新图片地址为空");
      if (/^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z\d+/=\s]+$/i.test(raw)) {
        return raw;
      }
      let u; try { u = new URL(raw, "https://xiumi.us"); } catch { fail("图片地址需要完整的 HTTP(S) 地址"); }
      if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || /^(localhost|.*\.local|.*\.localhost|0\.0\.0\.0|\[|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u.hostname)) fail("不能加载非公开或内网图片");
      return u.href;
    };
    const uuid = old => {
      const prefix = old.startsWith("page-") ? "page-" : "comp-";
      return prefix + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    };
    progress('正在准备原生模块', 16, 0, plan.sequence.length);
    for (const entry of plan.sequence) {
      if (!entry || !Number.isInteger(entry.source) || entry.source < 0 || entry.source >= b.modules.length
          || !entry.edits || typeof entry.edits !== "object" || Array.isArray(entry.edits)) fail("布局模块引用无效");
      const item = clone(b.modules[entry.source]);
      if (!item || typeof item !== "object" || !item._comp) fail("模板中存在不完整的顶层原生组件");
      const textStages = new Map();
      for (const [id, value] of Object.entries(entry.edits)) {
        const slot = slots.get(id);
        if (!slot || slot.module !== entry.source || !safeValue(value)) fail("文字或图片修改与模块不匹配");
        const cell = sourcePath(item, slot.path.slice(1));
        if (slot.kind === "text") {
          if (typeof cell.text !== "string" || !Number.isInteger(slot.run) || slot.run < 0) fail("不是原生文本框");
          const key = JSON.stringify(slot.path);
          if (!textStages.has(key)) textStages.set(key, { cell, edits: [] });
          textStages.get(key).edits.push({ slot, value });
        } else {
          if (typeof cell[slot.field] !== "string" || cell[slot.field] !== slot.original) fail("图片资源与原模板不符");
          const url = safeSrc(value); cell[slot.field] = url;
          // 暂存原始图片地址；已有 URL 不重复上传。
        }
      }
      for (const { cell, edits } of textStages.values()) {
        cell.text = materialize(cell.text, edits);
      }
      staged.push(item);
      progress('正在准备原生模块', 16 + 14 * staged.length / plan.sequence.length, staged.length, plan.sequence.length);
      if (progressToken && staged.length % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    rekey(staged, uuid);
    // Persist every embedded image in Xiumi storage before inserting native components.
    // Existing URLs remain untouched. Keep required uploads before article mutation.
    if (typeof manager.facility?.beforeInsertingComps !== "function") fail("当前秀米没有组件初始化接口，不能安全生成原生组件");
    const embeddedCells = new Map();
    const collectImage = (obj, field, src, cssToken = null) => {
      if (typeof src !== "string" || !/^data:/i.test(src)) return;
      safeSrc(src);
      if (!embeddedCells.has(src)) embeddedCells.set(src, []);
      embeddedCells.get(src).push({ obj, field, cssToken });
    };
    const walkEmbedded = (obj, parentKey) => {
      if (!obj || typeof obj !== "object") return;
      if (!Array.isArray(obj) && ["image","crop-image"].includes(obj.type)) {
        for (const field of images) collectImage(obj, field, obj[field]);
      }
      if (parentKey === "svgAnim" && !Array.isArray(obj)) {
        collectImage(obj, "image", obj.image);
      }
      if (typeof obj.backgroundImage === "string") {
        for (const match of obj.backgroundImage.matchAll(/url\(\s*(["']?)(data:image\/[\w+.-]+;base64,[\w+/=\s]+)\1\s*\)/gi)) {
          collectImage(obj, "backgroundImage", match[2], match[0]);
        }
      }
      for (const [key, val] of Object.entries(obj)) {
        if (key !== "$$hashKey" && val && typeof val === "object") walkEmbedded(val, Array.isArray(obj) ? parentKey : key);
      }
    };
    staged.forEach(walkEmbedded);
    const incomingStyle = clone(b.pageStyle);
    walkEmbedded(incomingStyle);
    const stillTarget = () => paperId() === initialPaper && !dialog()
      && !document.activeElement?.isContentEditable
      && pages.getActivePage()?.find(".tn-page-inst").compInst()?.comp === pageInst.comp && isBlankDraft();
    // Upload each distinct source once, then replace every occurrence.
    const uploadQueue = [...embeddedCells].map(([src, cells]) => ({ src, cells }));
    if (uploadQueue.length) {
      const optional = (name) => { try { return injector.get(name); } catch { return null; } };
      const transfer = optional("wxArticleTransfer");
      const imageAPI = optional("imageAPI");
      const imageHandler = optional("ossImageHandler");
      const uploadImage = async (src, index) => {
        const mime = src.slice(5, src.indexOf(";"));
        const name = `ll-xiumi-${index}.${mime === "image/jpeg" ? "jpg" : mime.split("/")[1]}`;
        if (typeof imageAPI?.uploadImages === "function") {
          const bytes = Uint8Array.from(atob(src.slice(src.indexOf(",") + 1).replace(/\s/g, "")), c => c.charCodeAt(0));
          const result = await imageAPI.uploadImages([new File([bytes], name, { type: mime })], null, null, null, {});
          return result?.[0]?.target_uri || result?.target_uri || result?.data?.target_uri;
        }
        if (typeof imageAPI?.uploadImageInBase64 === "function") {
          const result = await imageAPI.uploadImageInBase64(src, name, null);
          return result?.target_uri || result?.data?.target_uri;
        }
        if (typeof transfer?.fetchBase64ImgsToStorage !== "function") fail("图片上传接口不可用，请刷新秀米后重试");
        const result = await transfer.fetchBase64ImgsToStorage([src]);
        const value = result?.[src];
        return typeof value === "string" ? value : value?.url || value?.uri || value?.target_uri || value?.src;
      };
      let index = 0;
      for (const { src, cells } of uploadQueue) {
        if (!stillTarget()) fail("目标草稿发生变化，请打开空白稿件后重试");
        index++;
        progress('正在上传图片', 32 + 43 * (index - 1) / uploadQueue.length, index - 1, uploadQueue.length, index);
        let timer;
        try {
          const raw = await Promise.race([
            uploadImage(src, index),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("秀米图片接口响应超时")), 120000); })
          ]);
          if (typeof raw !== "string" || !raw) throw new Error("秀米未返回图片地址");
          let converted = raw;
          if (typeof imageHandler?.runtimeImageURI === "function") converted = imageHandler.runtimeImageURI(raw) || raw;
          if (!/^(https?:)?\/\//i.test(converted)) throw new Error("秀米未返回可持久化的 HTTP(S) 图片地址");
          const url = safeSrc(converted);
          for (const {obj, field, cssToken} of cells) {
            obj[field] = cssToken ? obj[field].replace(cssToken, () => 'url("' + url + '")') : url;
          }
          progress('图片已上传', 32 + 43 * index / uploadQueue.length, index, uploadQueue.length);
        } catch (error) {
          // Never log raw embedded image data or credential-bearing URLs.
          const detail = String(error?.message || "未知异常").replace(/data:image\/[^\s,]+;base64,[a-z\d+/=\s]+/gi, "[内嵌图片]").replace(/https?:\/\/\S+/gi, "[图片地址]").slice(0, 200);
          fail(`内嵌图片 ${index}/${uploadQueue.length} 图库上传失败：${detail}`);
        } finally { clearTimeout(timer); }
      }
    }
    progress('正在写入正文模块', 78, 0, staged.length);
    if (progressToken) await new Promise(resolve => setTimeout(resolve, 0));
    if (!stillTarget()) fail("目标草稿发生变化，请打开空白稿件后重试");
    if (paperId() !== initialPaper || dialog() || pages.getActivePage()?.find(".tn-page-inst").compInst()?.comp !== pageInst.comp)
      fail("请打开目标草稿并关闭对话框后重试");
    // 秀米可能在初始化原生组件时自动补充元信息，不额外设置内容一致性阻断。
    manager.facility.beforeInsertingComps(staged, "static", rootGroup.hostCompInst);
    if (paperId() !== initialPaper) fail("目标稿件已切换，请重新导入");
    const previous = [...model], previousStyle = { ...pageStyle };
    const styleNext = incomingStyle;
    for (const key of Object.keys(pageStyle)) if (!own(styleNext, key)) styleNext[key] = undefined;
    const rootScope = injector.get("$rootScope");
    const perform = () => {
      if (!stillTarget()) fail("目标草稿发生变化，请打开空白稿件后重试");
      manager.beginBatch();
      try {
        if (model.length) manager.remove(rootGroup.cellPath, model, 0, model.length);
        manager.insert(rootGroup.cellPath, model, staged);
        if (model.length !== staged.length) fail("秀米组件插入数量不符");
        manager.update(pageInst.compPath, pageStyle, styleNext);
      } catch (err) {
        try {
          if (model.length) manager.remove(rootGroup.cellPath, model, 0, model.length);
          if (previous.length) manager.insert(rootGroup.cellPath, model, previous);
          const restore = Object.fromEntries(Object.keys(styleNext).map(key => [key, previousStyle[key]]));
          manager.update(pageInst.compPath, pageStyle, restore);
        } catch { throw new Error(`${err.message}。回滚未通过：请勿保存，刷新以恢复原来的空白草稿`); }
        throw new Error(`${err.message}。已恢复原草稿`);
      } finally { manager.endBatch(); }
    };
    await new Promise((resolve, reject) => {
      const run = () => { try { perform(); resolve(); } catch (e) { reject(e); } };
      if (rootScope.$$phase) rootScope.$evalAsync(run); else rootScope.$apply(run);
    });
    progress('正文模块已写入', 86, staged.length, staged.length);
    return { ok: true, uploadedImages: uploadQueue.length, receipt: await signature(),
      message: `已导入 ${staged.length} 个秀米原生组件，上传 ${uploadQueue.length} 张图片。可继续编辑，确认后在秀米保存。` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "原生模板操作失败" };
  } finally { if (ownsLock) delete window[LOCK]; }
}
