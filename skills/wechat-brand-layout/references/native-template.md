# 模板编排与导入

## 读取稿件和模板

从编辑页导出一份含有所需真实组件的图文。模板可同时放常用标题、段落、单图、图注、空行、表格以及已确认的装饰；例如准备左右双图时，要放一组含两个独立图片槽位的示例。给示例文字和样片明显占位名称，有助于 AI 确认用途。模板包包含原生树、全文样式和原文字、图片引用。

```sh
python scripts/template_layout.py inspect template.xiumi.json
python scripts/brand_layout.py extract input.docx --out work/article.json
python scripts/template_layout.py build template.xiumi.json work/plan.json --out output/article.xiumi.json
```

inspect 输出每个组件的 `source`、嵌套部件的 `path`、样式和 `slots`。槽位 ID 必须取自本次 inspect。在写方案前阅读 extract 的 warnings、blocks 和源稿；若有未提取内容或难以识别的图片用途，先解决。常用排版规范可以是自然语言或文件，影响顺序或素材去留的歧义需确认。

## 工作方案

`sequence` 的顺序即成稿组件的顺序，`source` 从 0 开始，可反复使用。同一组件里的不同文字片段和图片按各自槽位修改。下面的模块路径和槽位仅示意。示例里的字号和图片宽度来自该次用户要求，实际以用户规范和模板为准。

```json
{
  "title": "本期稿件标题",
  "summary": "本期摘要",
  "pageStyle": {},
  "sequence": [
    {
      "source": 0,
      "edits": {"t:[0,\"txt1\"]:0": "第一段\n\n第二段"},
      "textStyles": [{"path": ["txt1"], "values": {"font-size": "16px", "line-height": "1.7"}}]
    },
    {
      "source": 2,
      "edits": {"i:[2,\"img1\",\"src\"]": "images/photo-1.png"},
      "styles": [{"path": ["img1", "style"], "values": {"width": "86%"}}]
    },
    {
      "source": 3,
      "keep": ["i:[3,\"img1\",\"src\"]"]
    }
  ]
}
```

- `edits` 的文字按纯文本写入；换行生成原生文字框里的换行，连续两个换行可产生空行。用户希望空行能独立移动时，复用模板已有的空段组件。一个文字框含多个强调、链接或段落时，依序填写多个槽位；逐一核对沿用的链接和富文本样式，正文无对应链接时选用无链接的文字部件。
- 图片写本地路径，以方案文件所在目录为基准，也可给绝对路径。脚本校验文件并内嵌，插件导入时通过秀米图库上传并回填地址。使用模板的裁切图或固定高宽组件前核对比例。图片宽度使用图片部件的 `style.width`。用户要求图片缩放时，沿用图片宽度，在原生组件 `_comp.pose` 中设置 `transform` 和 `transformOrigin`。两个可单独替换的照片需要两个原生图片槽位，装饰背景和复杂 SVG 按原模板使用。
- `keep` 列出明确复用的原文字和原图片槽位。被使用的模块中，非空槽位必须明确替换或保留；空文字槽和空图槽可留空。选择了带装饰、背景图、旧链接或水印的组件时，也要核对这些随组件保留的内容。模板原有图片引用沿用原地址；需随包携带的用户素材可作本地配图重新绑定。
- `styles` 改指定原生 `style` 对象，路径相对于该实例的源组件。例 `["_comp", "style"]` 控制组件外层，`["col1", "style"]` 控制内层布局。看清真正生效的层级，才调整宽度、对齐、间距、边距等。使用模板现有的属性形式和值单位。
- 秀米「组前距」「组后距」分别对应选中组件的 `_comp.style.marginTop`、`marginBottom`。只要求组前距时，补丁只写 `marginTop`。定位缩放可在 `styles` 中指定 `path: ["_comp", "pose"]` 并修改 `transform` 与 `transformOrigin`，例如用户指定 90% 居中缩放时用 `scale(0.9000)` 和 `center center`。若模板已有旋转等变换，保留其余变换。缩放补偿写在 `pose.marginTop`、`pose.marginBottom`，与组前距、组后距分别处理。
- `textStyles` 指向文字 cell，改文字 HTML 上的 `font-size`、`font-family`、`line-height`、`letter-spacing`、`color`、`text-align`、`text-indent`、`word-break`。只有明确要求的属性覆盖模板。首行缩进写在段落样式，行内字号同样按本次规则覆盖。
- `pageStyle` 仅修改用户要求的全文样式，沿用导出对象的属性名和单位。文章标题和摘要取本期稿件，插件显示备查，编辑者仍在秀米标题栏和摘要栏填写。
- 准备带交互、原生引用或动画的模板时，保留被引用的部件。导入时为复制的组件生成新 ID。跨组件引用无法唯一解析时，插件停止导入，以免关联到错误组件。

## 核对

逐个检查方案使用了哪些源实例，成稿是否包含本期每段文字和每张配图，样例占位符、原推文作者与链接是否已清理。记录本次用户要求如何落到组件、文字或图片区，不把源文中的有效空行与图片顺序静默改掉。

`build` 输出 `xiumi-bridge/v4` 原生包。排版脚本保留组件类型和嵌套关系，浏览器按秀米原生接口替换内容并插入组件。真实视觉效果以秀米为准，特别是窄屏多列、长标题、模板裁切和交互组件。首次使用在另一份空白草稿导入，核对是否能分别点选文字与图片、移动组件、替换配图。保存后重开可用插件验证原生树和页样式是否一致。
