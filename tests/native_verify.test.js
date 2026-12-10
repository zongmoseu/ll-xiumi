import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { nativeBlueprintInPage } from "../plugins/ll-xiumi-importer/blueprint-runtime.js";

test("recognizes a saved Xiumi image URL without overlooking content edits", async () => {
  const picture = {
    _comp: { tplId: "paper-cp:image/img-autowidth", $$tnEditingAttr: { selected: false, locked: false } },
    img1: { type: "image", src: "https://img.xiumi.us/photo.jpg", style: { width: "85%" } },
  };
  const text = { _comp: { tplId: "paper-cp:text" }, txt1: { text: "<p>原文</p>", type: "text" } };
  const model = [picture, text];
  const pageStyle = { fontSize: "100%" };
  const pageInstance = { comp: { _comp: { style: pageStyle } }, compPath: ["page"] };
  const page = {
    compInst: () => pageInstance,
    find: () => ({ cellInst: () => ({ cellArray: model, cellPath: ["body"] }) }),
  };
  const manager = { config: () => "paper", beginBatch() {}, endBatch() {}, update() {}, insert() {}, remove() {} };
  const injector = {
    get(name) {
      if (name === "tower") return { require: () => manager };
      if (name === "tnScrolledPageManager") return { getActivePage: () => ({ find: () => page }) };
      throw Error(name);
    },
  };
  const normalized = {
    modules: [
      {
        _comp: { $$tnEditingAttr: { locked: false }, tplId: "paper-cp:image/img-autowidth" },
        img1: { src: "//img.xiumi.us/photo.jpg", style: { width: "85%" }, type: "image" },
      },
      text,
    ],
    pageStyle,
  };
  const digest = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
  const receipt = { kind: "native", digest, paperId: null, modules: 2, timeOrigin: 0 };

  globalThis.location = { hostname: "xiumi.us", hash: "#/paper/for/123/cube/0" };
  globalThis.document = { querySelectorAll: () => [] };
  globalThis.window = { $: () => {}, angular: { element: () => ({ injector: () => injector }) } };

  const verify = () => nativeBlueprintInPage({ receipt }, "verify");
  const before = await verify();
  assert.equal(before.ok, true, before.message);

  picture.img1.src = "//img.xiumi.us/photo.jpg";
  picture._comp.$$tnEditingAttr.selected = true;
  const after = await verify();
  assert.equal(after.ok, true, after.message);
  assert.match(after.message, /重开后/);

  picture.img1.style.width = "70%";
  assert.equal((await verify()).ok, false);
  picture.img1.style.width = "85%";
  picture.img1.src = "//img.xiumi.us/other-photo.jpg";
  assert.equal((await verify()).ok, false);
  picture.img1.src = "//img.xiumi.us/photo.jpg";
  text.txt1.text = "<p>改过的文字</p>";
  assert.equal((await verify()).ok, false);
});
