# ll帮你喂给xiumi

在秀米选一套喜欢的模板，把模板、稿件和排版习惯交给 AI。成稿导入秀米后，可以继续移动组件、改字、换图和调整尺寸。

[安装与使用](docs/getting-started.md) · [下载发布版](https://github.com/zongmoseu/ll-xiumi/releases/latest) · [反馈问题](https://github.com/zongmoseu/ll-xiumi/issues)

## 从模板到成稿

1. **选模板并导出。** 在秀米将要复用的标题、正文、图片、图注和装饰组件放在一份图文里，保存。打开浏览器插件，点「导出当前模板 JSON」，下载 `template.xiumi.json`。
2. **把模板、稿件和规范交给 AI。** 用 `wechat-brand-layout` 处理 Word、Markdown 或文本和配图。可以直接说「标题在图片上方，正文 16px，单图在组件定位里缩放到 85%，章节之间空一行」。首次可提供工作规范文件，或只回答自己有要求的项目。没写的样式沿用用户模板。
3. **导入秀米并继续编辑。** 新建另一份空白图文，在插件里选择 AI 给出的 `article.xiumi.json`，点「导入正文与图片」。核对成稿，在秀米继续编辑，手动保存。

如果想让两张照片分别可换，请在模板里使用两个独立的秀米图片组件。AI 可以复用、调整和重排模板中的真实部件；稿件图片随 JSON 一起交付，插件导入时上传至当前登录账号的秀米图库。模板原有的装饰图片会沿用其引用地址。

## 安装

| 部件 | 安装位置 |
| --- | --- |
| `skills/wechat-brand-layout` 整个目录 | 支持本地技能与脚本执行的 AI 助手 |
| `plugins/ll-xiumi-importer` 整个目录 | Chrome / Edge 扩展管理中的「加载已解压的扩展」 |

更新已有插件后，请在浏览器扩展管理页点「重新加载」。需要 Python 3.10+ 和 Skill 的 `requirements.txt` 依赖。扩展直接在浏览器运行。

原生模板成稿使用 `xiumi-bridge/v4`，需要插件 0.7.0 或更新版本。原有 `xiumi-bridge/v3` 成稿仍可导入。想继续使用旧配置时，可以指定「沿用原来的浅蓝分区版式」。旧配置和素材保存在本机 `~/.codex/data/wechat-brand-layout/profiles/`，使用自定义 `CODEX_HOME` 时跟随该目录。

## 已验证

使用秀米内置的文字卡片和双列图片模板，完成了实际导出、排版、导入及保存重开。导入后单独修改了标题和左图对齐方式，重开后核对了正文与右图。插件也通过了未修改成稿的保存往返核验。

## 开发与来源

- [维护、检查与打包](docs/development.md)
- 原生模板和导入能力基于 [Infunus/OpsLion](https://github.com/Infunus/OpsLion)，保留 CC0 许可，见 [来源说明](plugins/ll-xiumi-importer/NOTICE.md)。
- 本项目从 [ll 技能库](https://github.com/zongmoseu/ll) 的排版工作流独立整理。
