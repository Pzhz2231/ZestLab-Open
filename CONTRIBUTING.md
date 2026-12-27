# 参与 ZestLab Open

欢迎改进总谱编辑、排练、现场调度、观众互动和示例。插件格式、打包与预览工具请到 [ZestSDK](https://github.com/Pzhz2231/ZestSDK) 提交。

1. 用最小合成场景说明出现问题的步骤、预期行为和实际结果。
2. 在单独分支修改代码，补充能够复现问题的测试。请保留现有工程格式的兼容性，说明新增或变更的字段。
3. 在仓库根目录运行 `python3 -m unittest discover -s tests` 和 `node --test tests/*.mjs`。涉及预演界面时，请用 `python3 tools/build_preview.py --output check.local.html` 生成页面，离线试跑两条路线。
4. 提交拉取请求时说明验证范围。请区分虚拟时钟、浏览器和现场硬件测试。

请只提交有权按 [AGPL-3.0-only](LICENSE) 分享的源码和示例。请勿上传私有服务配置、账户信息、真实演出数据或未经授权的素材。
