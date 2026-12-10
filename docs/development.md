# 维护与发布

模板工作流读取秀米当前原生组件树。AI 用 `template_layout.py` 检查模板、按稿件编排组件，并生成 `xiumi-bridge/v4` 原生包。扩展在秀米编辑器内填充文字和图片，按顺序插入原生组件。用户手动保存。旧版 `xiumi-bridge/v3` 和 `brand_layout.py` 浅蓝分区工作流仍可使用。

## 本地检查

```sh
python -m pip install -r skills/wechat-brand-layout/requirements.txt
python -m unittest discover -s tests -v
for file in plugins/ll-xiumi-importer/*.js; do node --check "$file" || exit 1; done
node --test tests/native_verify.test.js
python scripts/package_workflow.py
```

测试用合成素材验证新旧渲染、模块顺序、字号、图片尺寸、图片内嵌、旧模板槽位处理和品牌隔离。真实秀米账号验收应包含导出、导入、独立编辑、手动保存及重开。秀米内部接口可能变化。

`dist/` 输出完整工作流、单独 Skill 和插件的三个 ZIP 以及 SHA256 校验文件。完整包保留 `skills/` 与 `plugins/` 层级，插件单包的 `manifest.json` 位于 ZIP 根目录。测试图文、个人稿件、模板导出、账号数据和用户配置放在包目录之外。

## 版本

`VERSION` 是工作流发布版本。插件的 `manifest.json` 版本独立维护，发版时同步弹窗和旧包错误诊断版本。对外发布对应 Git tag 和三个安装包。

## 数据位置

旧版配置默认存储在用户的 `CODEX_HOME/data/wechat-brand-layout`。代码更新时保留该目录。浏览器内最近一次成稿和核验记录沿用旧扩展的本地存储键。插件原生引擎和旧版导入器的来源见 NOTICE.md 与 UPSTREAM-LICENSE。
