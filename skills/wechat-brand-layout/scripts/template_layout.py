"""Inspect a captured Xiumi template and build a native v4 article from a layout plan."""

import argparse
import base64
from copy import deepcopy
import json
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile

from bs4 import BeautifulSoup, Comment, NavigableString

from export_xiumi import declarations, normalize_image

BLUEPRINT = "opslion-native-blueprint/v1"
NATIVE_PLAN = "opslion-native-layout-plan/v1"
IMAGE_FIELDS = {"src", "url", "uri", "imageUrl", "imageURL"}
FORBIDDEN = {"__proto__", "constructor", "prototype"}
TEXT_STYLES = {
    "font-size", "font-family", "line-height", "letter-spacing",
    "color", "text-align", "text-indent", "word-break",
}
POSE_STYLES = {"transform", "transformOrigin", "marginTop", "marginBottom"}
MAX_BYTES = 120 * 1024 * 1024


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def mapping(value, message):
    if not isinstance(value, dict):
        raise ValueError(message)
    return value


def walk(value, path=()):
    if isinstance(value, dict):
        yield path, value
        for key, child in value.items():
            yield from walk(child, (*path, key))
    elif isinstance(value, list):
        for key, child in enumerate(value):
            yield from walk(child, (*path, key))


def at(value, path):
    if not isinstance(path, list):
        raise ValueError("组件路径必须是数组")
    for key in path:
        if isinstance(value, list) and type(key) is int and 0 <= key < len(value):
            value = value[key]
        elif isinstance(value, dict) and isinstance(key, str) and key not in FORBIDDEN and key in value:
            value = value[key]
        else:
            raise ValueError("模板中找不到组件路径 " + compact(path))
    return value


def slot_id(slot):
    path = slot["path"]
    if slot["kind"] == "image":
        return "i:" + compact([*path, slot["field"]])
    return "t:" + compact(path) + ":" + str(slot["run"])


def load_template(path):
    blueprint = mapping(read(path), "模板 JSON 应是对象")
    if blueprint.get("schema") == "xiumi-bridge/v4":
        plan = mapping(blueprint.get("nativeLayout"), "导出包缺少 nativeLayout")
        blueprint = mapping(plan.get("blueprint"), "导出包缺少原生组件树")
        # A capture from OpsLion has an identity sequence. Reject composed
        # articles whose displayed edits would otherwise be silently discarded.
        sequence = plan.get("sequence")
        if not isinstance(sequence, list) or len(sequence) != len(blueprint.get("modules", [])) or any(
            not isinstance(entry, dict) or entry.get("source") != i or entry.get("edits") != {}
            for i, entry in enumerate(sequence)
        ):
            raise ValueError("请从秀米重新导出模板，成稿 JSON 中的组件已被重新编排")
    source = blueprint.get("source")
    if blueprint.get("schema") != BLUEPRINT or not isinstance(source, dict) or not re.fullmatch(
        r"[1-9][0-9]*", str(source.get("paperId", ""))
    ):
        raise ValueError("请使用插件从已保存的秀米图文导出原生模板 JSON")
    modules, slots = blueprint.get("modules"), blueprint.get("slots")
    if not isinstance(modules, list) or not 1 <= len(modules) <= 500 or any(
        not isinstance(module, dict) or not isinstance(module.get("_comp"), dict) for module in modules
    ):
        raise ValueError("模板应包含 1–500 个完整的秀米原生组件")
    if not isinstance(slots, list) or len(slots) > 15000:
        raise ValueError("模板缺少有效的文字与图片槽位")
    mapping(blueprint.get("pageStyle"), "模板缺少全文样式")
    seen = set()
    for slot in slots:
        mapping(slot, "模板槽位应是对象")
        path = slot.get("path")
        if not isinstance(path, list) or not path or type(slot.get("module")) is not int or path[0] != slot["module"]:
            raise ValueError("模板槽位与组件编号不匹配")
        cell = mapping(at(modules, path), "槽位指向的不是秀米部件")
        kind, original = slot.get("kind"), slot.get("original")
        if kind not in ("text", "image") or cell.get("type") != kind or not isinstance(original, str):
            raise ValueError("模板槽位类型或原值错误")
        if kind == "text":
            if type(slot.get("run")) is not int or slot["run"] < 0 or not isinstance(cell.get("text"), str):
                raise ValueError("模板文字片段的位置无效")
        elif slot.get("field") not in IMAGE_FIELDS or cell.get(slot["field"]) != original:
            raise ValueError("模板图片地址与原值不符")
        key = slot_id(slot)
        if slot.get("id") != key or key in seen:
            raise ValueError("模板包含重复或无效的槽位编号")
        seen.add(key)
    return blueprint


def inspect(blueprint):
    slots_by_module = [[] for _ in blueprint["modules"]]
    for slot in blueprint["slots"]:
        row = {k: v for k, v in slot.items() if k != "module"}
        if row["kind"] == "image" and len(row["original"]) > 300:
            row["original"] = "(图片数据，详见模板)"
        slots_by_module[slot["module"]].append(row)
    return {
        "pageStyle": blueprint["pageStyle"],
        "modules": [
            {
                "source": i,
                "template": root["_comp"].get("tplId"),
                "slots": slots_by_module[i],
                "parts": [
                    {k: v for k, v in {
                        "path": list(path), "type": part.get("type"),
                        "style": part.get("style"), "pose": part.get("pose"), "text": part.get("text"),
                        "template": part.get("tplId"),
                    }.items() if v is not None}
                    for path, part in walk(root)
                    if "style" in part or "tplId" in part or part.get("type") in ("text", "image")
                ],
            }
            for i, root in enumerate(blueprint["modules"])
        ],
    }


def apply_styles(target, changes):
    for name, value in mapping(changes, "样式修改必须是对象").items():
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9-]*", name) or name in FORBIDDEN:
            raise ValueError("无效的样式名 " + name)
        if type(value) not in (str, int, float) or (
            isinstance(value, str) and re.search(r"[<>;\\]|(?:url|expression)\s*\(", value, re.I)
        ):
            raise ValueError("样式值应是单个属性的值 " + name)
        target[name] = value


def format_text(cell, changes):
    if cell.get("type") != "text" or not isinstance(cell.get("text"), str):
        raise ValueError("textStyles 路径应指到原生文字部件")
    if not mapping(changes, "文字样式必须是对象").keys() <= TEXT_STYLES:
        raise ValueError("textStyles 包含未支持的文字样式")
    styles = {}
    apply_styles(styles, changes)
    if any(not isinstance(value, str) for value in styles.values()):
        raise ValueError("文字样式值应为 CSS 字符串，字号请带单位")
    if not styles:
        return
    doc = BeautifulSoup(cell["text"], "html.parser")
    for node in list(doc.find_all(string=True, recursive=False)):
        if isinstance(node, NavigableString) and not isinstance(node, Comment):
            node.wrap(doc.new_tag("span"))
    # A blank native text cell can contain only a bare <br>. Give the
    # replacement a styled container while keeping its empty run index.
    if all(element.name == "br" for element in doc.find_all(True)):
        wrapper = doc.new_tag("span")
        for child in list(doc.contents):
            wrapper.append(child.extract())
        doc.append(wrapper)
    for element in doc.find_all(True):
        css = declarations(element.get("style", ""))
        applicable = styles if element.parent is doc else {k: v for k, v in styles.items() if k in css}
        if element.name == "font" and "font-size" in styles and "size" in element.attrs:
            del element["size"]
            applicable = {**applicable, "font-size": styles["font-size"]}
        if applicable:
            css.update(applicable)
            element["style"] = ";".join(f"{k}:{v}" for k, v in css.items())
    cell["text"] = doc.decode(formatter="minimal")


def style_variant(root, entry):
    module = deepcopy(root)
    for patch in entry.get("styles", []):
        path = patch["path"]
        node = mapping(at(module, path), "styles 路径应指到原生 style 或 _comp.pose 对象")
        values = mapping(patch["values"], "样式修改必须是对象")
        if path[-2:] == ["_comp", "pose"]:
            if not values.keys() <= POSE_STYLES:
                raise ValueError("_comp.pose 仅支持修改变换、变换原点和缩放补偿")
        elif path[-1:] != ["style"]:
            raise ValueError("styles 只允许修改原生 style 对象或 _comp.pose 的定位缩放属性")
        apply_styles(node, values)
    for patch in entry.get("textStyles", []):
        format_text(at(module, patch["path"]), patch["values"])
    return module


def build(blueprint, workplan_path):
    workplan_path = Path(workplan_path).resolve()
    plan = mapping(read(workplan_path), "排版方案必须是对象")
    sequence = plan.get("sequence")
    if not isinstance(sequence, list) or not 1 <= len(sequence) <= 1000:
        raise ValueError("排版方案需包含 1–1000 个成稿组件")
    publication = {key: plan.get(key, "") for key in ("title", "summary")}
    if not isinstance(publication["title"], str) or not publication["title"].strip() or not isinstance(publication["summary"], str):
        raise ValueError("请填写本期稿件的标题，摘要可留空")
    page_style = deepcopy(blueprint["pageStyle"])
    apply_styles(page_style, plan.get("pageStyle", {}))
    source_slots = [{} for _ in blueprint["modules"]]
    for slot in blueprint["slots"]:
        source_slots[slot["module"]][slot["id"]] = slot
    modules, slots, instances, cached_images, variants = [], [], [], {}, {}
    for index, entry in enumerate(sequence, 1):
        mapping(entry, "每个成稿组件应是对象")
        source = entry.get("source")
        if type(source) is not int or not 0 <= source < len(source_slots):
            raise ValueError(f"第 {index} 个组件引用了不存在的模板模块")
        replacements = mapping(entry.get("edits", {}), "edits 应是槽位编号到文字或图片路径的对象")
        keep = entry.get("keep", [])
        if not isinstance(keep, list) or any(not isinstance(key, str) for key in keep):
            raise ValueError("keep 应是明确保留的槽位编号列表")
        known = source_slots[source]
        if (replacements.keys() | set(keep)) - known.keys() or replacements.keys() & set(keep):
            raise ValueError(f"第 {index} 个组件含跨模块、失效或同时保留与替换的槽位")
        missing = [key for key, slot in known.items()
                   if slot["original"].strip() and key not in replacements and key not in keep]
        if missing:
            raise ValueError(f"第 {index} 个组件仍有未处理的模板内容，请替换或明确保留：" + "、".join(missing))
        variant_key = (source, compact([entry.get("styles", []), entry.get("textStyles", [])]))
        if variant_key not in variants:
            if len(modules) >= 500:
                raise ValueError("不同组件样式超过 500 套，请复用样式或分稿")
            number = len(modules)
            modules.append(style_variant(blueprint["modules"][source], entry))
            remap = {}
            for key, slot in known.items():
                new_slot = {**slot, "module": number, "path": [number, *slot["path"][1:]]}
                new_slot["id"] = slot_id(new_slot)
                slots.append(new_slot)
                remap[key] = new_slot["id"]
            variants[variant_key] = number, remap
        number, remap = variants[variant_key]
        edits = {}
        for key, value in replacements.items():
            if not isinstance(value, str):
                raise ValueError("每个槽位的替换值应是字符串 " + key)
            if known[key]["kind"] == "image":
                if not value.strip():
                    raise ValueError("图片槽位需要配图路径 " + key)
                file = (workplan_path.parent / value).resolve()
                if file not in cached_images:
                    data, mime = normalize_image(file.read_bytes())
                    cached_images[file] = f"data:{mime};base64," + base64.b64encode(data).decode("ascii")
                value = cached_images[file]
            elif re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", value):
                raise ValueError("文字含有非法控制字符 " + key)
            edits[remap[key]] = value
        instances.append({"id": f"module-{index}", "source": number, "edits": edits})
    if len(slots) > 15000:
        raise ValueError("成稿组件的可编辑位置超过 15000 个，请分稿")
    result_blueprint = {**blueprint, "modules": modules, "pageStyle": page_style, "slots": slots}
    return {
        "schema": "xiumi-bridge/v4", "mode": "native-layout", "title": publication["title"],
        "article": publication, "nativeLayout": {
            "schema": NATIVE_PLAN, "blueprint": result_blueprint, "sequence": instances,
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("inspect").add_argument("template")
    render = commands.add_parser("build")
    render.add_argument("template")
    render.add_argument("plan")
    render.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    blueprint = load_template(args.template)
    if args.command == "inspect":
        print(json.dumps(inspect(blueprint), ensure_ascii=False, indent=2))
        return
    result = build(blueprint, args.plan)
    if args.out.resolve() in {Path(args.template).resolve(), Path(args.plan).resolve()}:
        raise ValueError("请指定新的成稿路径，保留模板与排版方案")
    encoded = compact(result).encode("utf-8")
    if len(encoded) > MAX_BYTES:
        raise ValueError("成稿超过插件的 120 MB 文件上限，请适当压缩配图")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=args.out.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(encoded)
            file.close()
            temporary.replace(args.out)
        finally:
            file.close()
            temporary.unlink(missing_ok=True)
    print(f"已生成 {len(result['nativeLayout']['sequence'])} 个原生组件：{args.out}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, TypeError, OSError, KeyError, RecursionError) as error:
        sys.exit("错误：" + str(error))
