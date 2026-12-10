# ll帮你喂给xiumi

独立 Chrome / Edge 扩展，配合 `skills/wechat-brand-layout`。在扩展管理页开启开发者模式，加载直接含 `manifest.json` 的本目录。

- **导出模板。** 打开已保存的秀米图文，点击「导出当前模板 JSON」。把模板 JSON 和本期图文稿、排版规范交给 AI。
- **导入成稿。** 在秀米打开另一份空白图文，选择 AI 输出的 `article.xiumi.json`，点击「导入正文与图片」。完成后可继续编辑并手动保存。
- **核验。** 在成稿尚未改动时保存并重开，再使用插件核验，检查初次导入是否留存。

0.7.0 支持原生模板与 `xiumi-bridge/v4` 成稿，同时接收旧版 `xiumi-bridge/v3`。图片通过当前秀米页面的图库服务上传。最近一次成稿和核验记录保存在扩展的本地存储。来源与许可证见 NOTICE.md 和 UPSTREAM-LICENSE。
