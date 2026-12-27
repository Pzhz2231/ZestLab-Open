# ZestLab Open

**用程序编排一场演出，让观众投票决定下一幕。** 这套源码包含 ZestLab 的手动编排、预演、现场调度和观众互动引擎。示例和测试都可以在本机离线运行。

[下载《归港》离线预演](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.1.0/harbor.html) · [插件开发工具 ZestSDK](https://github.com/Pzhz2231/ZestSDK) · [English](README.en.md) · [AGPL-3.0-only](LICENSE)

## 两分钟跑完一场演出

下载上面的 HTML 文件，在浏览器打开。选择「点亮灯塔」或「举起渔火」，观察两条路线怎样在终场「归港」汇合。展开事件记录，可以看到导演确认和进场顺序。

开发者可以用 Python 3.10+ 和 Node.js 22.12+ 直接运行，无需安装第三方包。

```sh
git clone https://github.com/Pzhz2231/ZestLab-Open.git
cd ZestLab-Open
python3 rehearse.py
```

```text
A 2 票 · B 1 票   雾起 → 点亮灯塔 → 归港   finished
A 1 票 · B 2 票   雾起 → 举起渔火 → 归港   finished
```

运行 `python3 rehearse.py --votes ABB` 可以指定三个模拟席位的选票。试试 `--votes AB`，平票会中止预演，等待人工决定。Python 在内存中完成入场、计票和公布结果，JavaScript 只接收总谱和公布的选项。浏览器示例用一次点击模拟公布结果。

## 从哪里开始读代码

| 想做的事 | 入口 |
| --- | --- |
| 创建、复制和移动场景，安排媒体轨道，给投票接上分支 | [总谱树](web/score.js) · [手动编排](web/studio-focus/arrange.js) · [轨道](web/scene/model.js) |
| 校验总谱、时间范围、悬空引用和互动配置 | [指令](engine/commands.py) · [素材和轨道](engine/arrangement.py) · [互动规格](engine/participation.py) |
| 沿一条路线试演，找到能到达目标场景的路径 | [执行图](web/run/graph.js) · [路线](web/run/draft-route.js) · [虚拟时钟](web/run/virtual.js) |
| 处理进场、等待、导演确认、跳转和中断恢复 | [调度器](web/run/conductor.js) · [恢复计划](web/run/restart-plan.js) · [排练记录](web/run/visit-timeline.js) |
| 接收时间码、播放声画和控制输出 | [LTC / MTC](web/run/smpte.js) · [播放器](web/playback.js) · [节目输出](web/run/program-output.js) |
| 管理观众席位、收票、审核留言和公布结果 | [互动房间](engine/interact.py) · [投票画面](web/interact/vote-program.js) · [测试示例](tests/test_rooms.py) |

本版以可复用的引擎模块和示例交付。完整 Studio 工作台、设备部署服务、AI 功能、云端账户和计费系统均不在这个仓库。播放器需要宿主提供同源媒体，接入现场设备前请单独测试。示例使用虚拟时钟，不向设备发指令。

## 换上自己的观众页

运行 `python3 tools/build_preview.py` 可从[示例总谱](examples/harbor.json)生成 `试演归港.html`。生成器保留已有文件，可用 `--output` 另取文件名。

要替换候场和谢幕文案，使用独立的 [ZestSDK 0.11+](https://github.com/Pzhz2231/ZestSDK/blob/main/docs/audience.md)。在本仓库根目录运行以下命令，两个仓库放在同一父目录。

```sh
git clone https://github.com/Pzhz2231/ZestSDK.git ../ZestSDK
cd ../ZestSDK
python3 -m zestsdk init audience harbor.json --author demo --id harbor
python3 -m zestsdk pack harbor.json harbor.zplug
cd ../ZestLab-Open
PYTHONPATH=../ZestSDK python3 tools/build_preview.py --audience ../ZestSDK/harbor.zplug --output my-show.html
```

打开 `my-show.html`。本例读取经过 SDK 校验的标题、候场和谢幕文案、配色、字体与对齐方式。完整舞台图层和挂件由支持它们的宿主呈现。插件不能改票或控制分支。

## 测试与贡献

```sh
python3 -m unittest discover -s tests
node --test tests/*.mjs
```

欢迎提交带有最小合成示例的 [Issue](https://github.com/Pzhz2231/ZestLab-Open/issues) 或拉取请求。请先阅读[贡献指南](CONTRIBUTING.md)，勿上传真实工程、私人素材、凭据或观众信息。

本仓库按 [GNU AGPL 第 3 版](LICENSE) 授权，SPDX 标识为 `AGPL-3.0-only`。独立的 [ZestSDK](https://github.com/Pzhz2231/ZestSDK/blob/main/LICENSE) 保持 Apache-2.0。
