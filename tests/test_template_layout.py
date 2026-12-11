"""Regression coverage for compiling captured templates into native articles."""
import base64
from copy import deepcopy
import json
from pathlib import Path
import sys
import tempfile
import unittest

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/wechat-brand-layout/scripts"))
import template_layout as layout


class TemplateLayoutTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.template = self.root / "template.xiumi.json"
        self.plan_path = self.root / "plan.json"
        self.photo = self.root / "photo.png"
        Image.new("RGB", (320, 120), "green").save(self.photo)

        self.heading = 't:[0,"col1","items",0,"txt1"]:0'
        self.picture = 'i:[1,"img1","src"]'
        self.write_template = {
            "schema": layout.BLUEPRINT, "source": {"paperId": "125"},
            "pageStyle": {"backgroundColor": "#feeedf", "fontSize": "100%"},
            "modules": [
                {
                    "_comp": {"tplId": "paper-cp:layout/row1-r1c2", "_$uuid": "comp-a"},
                    "col1": {"type": "group", "items": [{
                        "_comp": {"tplId": "paper-cp:header/1-txt-normal", "_$uuid": "comp-b"},
                        "txt1": {"type": "text", "text": '<p><strong style="font-size:14px">模板标题</strong></p>'},
                    }]},
                },
                {
                    "_comp": {"tplId": "paper-cp:image/img-autowidth", "_$uuid": "comp-c"},
                    "img1": {"type": "image", "src": "https://img.xiumi.us/demo.png", "style": {"width": "100%"}},
                },
            ],
            "slots": [
                {"id": self.heading, "kind": "text", "module": 0, "path": [0, "col1", "items", 0, "txt1"],
                 "run": 0, "original": "模板标题"},
                {"id": self.picture, "kind": "image", "module": 1, "path": [1, "img1"],
                 "field": "src", "original": "https://img.xiumi.us/demo.png"},
            ],
        }
        self.save(self.template, self.write_template)

    def save(self, path, value):
        path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

    def test_orders_and_reuses_native_modules_with_independent_edits(self):
        self.save(self.plan_path, {"title": "本期标题", "pageStyle": {"backgroundColor": "#fff"}, "sequence": [
            {"source": 1, "edits": {self.picture: self.photo.name},
             "styles": [{"path": ["img1", "style"], "values": {"width": "86%"}}]},
            {"source": 0, "edits": {self.heading: "第一段\n\n第二段"},
             "textStyles": [{"path": ["col1", "items", 0, "txt1"], "values": {"font-size": "16px"}}]},
            {"source": 0, "edits": {self.heading: "第三段"},
             "textStyles": [{"path": ["col1", "items", 0, "txt1"], "values": {"font-size": "16px"}}]},
        ]})
        original = layout.load_template(self.template)
        before = deepcopy(original)
        packet = layout.build(original, self.plan_path)
        self.assertEqual(original, before)
        self.assertEqual(packet["schema"], "xiumi-bridge/v4")
        self.assertEqual(packet["article"]["title"], "本期标题")
        native = packet["nativeLayout"]
        first, second, third = native["sequence"]
        self.assertEqual([entry["source"] for entry in native["sequence"]], [0, 1, 1])
        blueprint = native["blueprint"]
        self.assertEqual(blueprint["pageStyle"], {"backgroundColor": "#fff", "fontSize": "100%"})
        image, row = blueprint["modules"]
        self.assertEqual(image["img1"]["style"]["width"], "86%")
        self.assertEqual(image["img1"]["type"], "image")
        encoded = first["edits"]['i:[0,"img1","src"]']
        self.assertEqual(base64.b64decode(encoded.split(",", 1)[1]), self.photo.read_bytes())
        heading = row["col1"]["items"][0]["txt1"]
        self.assertIn('<strong style="font-size:16px">', heading["text"])
        self.assertEqual(second["edits"]['t:[1,"col1","items",0,"txt1"]:0'], "第一段\n\n第二段")
        self.assertEqual(third["edits"]['t:[1,"col1","items",0,"txt1"]:0'], "第三段")
        self.assertEqual(blueprint["slots"][1]["id"], 't:[1,"col1","items",0,"txt1"]:0')

    def test_requires_explicit_disposition_for_old_content(self):
        for sequence, error in [
            ([{"source": 0}], "未处理的模板内容"),
            ([{"source": 0, "edits": {self.picture: "a.png"}}], "跨模块"),
            ([{"source": 0, "edits": {self.heading: "新标题"}, "keep": [self.heading]}], "同时保留与替换"),
        ]:
            with self.subTest(sequence=sequence):
                self.save(self.plan_path, {"title": "本期", "sequence": sequence})
                with self.assertRaisesRegex(ValueError, error):
                    layout.build(layout.load_template(self.template), self.plan_path)
        self.save(self.plan_path, {"title": "本期", "sequence": [{"source": 1, "keep": [self.picture]}]})
        packet = layout.build(layout.load_template(self.template), self.plan_path)
        self.assertEqual(packet["nativeLayout"]["sequence"][0]["edits"], {})

    def test_applies_only_requested_spacing_and_native_photo_scale(self):
        source = self.write_template["modules"][1]
        source["_comp"].update(style={"marginTop": "8px", "marginBottom": "12px"},
                               pose={"position": "static"})
        self.save(self.template, self.write_template)
        blueprint = layout.load_template(self.template)
        self.save(self.plan_path, {"title": "本期", "sequence": [
            {"source": 1, "keep": [self.picture]},
            {"source": 1, "keep": [self.picture], "styles": [
                {"path": ["_comp", "style"], "values": {"marginTop": "20px"}},
                {"path": ["_comp", "pose"], "values": {
                    "transform": "scale(0.9000)", "transformOrigin": "center center"}},
            ]},
        ]})
        article = layout.build(blueprint, self.plan_path)["nativeLayout"]["blueprint"]
        default, customized = article["modules"]
        self.assertEqual(default, source)
        self.assertEqual(article["pageStyle"], blueprint["pageStyle"])
        self.assertEqual(customized["img1"], source["img1"])
        self.assertEqual(customized["_comp"]["style"], {"marginTop": "20px", "marginBottom": "12px"})
        self.assertEqual(customized["_comp"]["pose"], {
            "position": "static", "transform": "scale(0.9000)", "transformOrigin": "center center"})

    def test_accepts_identity_capture_but_rejects_using_a_composed_packet_as_template(self):
        wrapper = {"schema": "xiumi-bridge/v4", "nativeLayout": {
            "blueprint": self.write_template, "sequence": [{"source": i, "edits": {}} for i in range(2)]}}
        self.save(self.template, wrapper)
        self.assertEqual(layout.load_template(self.template), self.write_template)
        wrapper["nativeLayout"]["sequence"][0]["edits"][self.heading] = "已排版的标题"
        self.save(self.template, wrapper)
        with self.assertRaisesRegex(ValueError, "重新导出模板"):
            layout.load_template(self.template)


if __name__ == "__main__":
    unittest.main()
