<h1 align="center">
<picture>
  <source media="(max-width: 600px)" srcset="docs/brand/mobile.svg">
  <img alt="ZestLab Open · 互动演出引擎" src="docs/brand/cover.svg" width="100%">
</picture>
</h1>

<p align="center">编排场景与声画，试排 Cue、导演放行和演出分支。</p>

<p align="center">
  <a href="https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.1.0/harbor.html"><strong>试演归港</strong></a> &nbsp;· <a href="#quickstart">快速开始</a> &nbsp;· <a href="https://github.com/Pzhz2231/ZestSDK">ZestSDK</a> &nbsp;· <a href="README.en.md">English</a>
</p>

## 试排一段跨越五个 Cue 的潮声

[下载离线 Cue 排练台](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.6.1/cue-lab.html)，用桌面浏览器打开。点「开始试排」，到 2.2 秒时先别按 GO。观察左上角的两个时钟，Cue 停在原位，已经起播的潮声仍在走。按下「GO · 放行」后，A 航线点亮灯塔。再换成 B，潮声会升到 85%。

点「分屏」打开只显示海面和灯塔的独立舞台。拖到第二块屏幕上，按 **F** 或双击切换全屏。点「收回」可关掉分屏，继续在主窗试排。

放行后，展开这条 Cue 下的等候记录，看看潮声有没有接着播。下一轮在 GO 前暂停几秒，核对等候时长是否扣除了暂停。

试排前点时间轴左边的「潮声」，就能看到控制它的 4 个 Cue。输入「音量」，用上下键对照导演 GO 的 35% 和 B 航线的 85%。选中「落幕」时，潮声和灯塔会一起高亮。

点右边的 Cue 改动作或时间，也可以新建、移除和撤销。导出 JSON 后，用「打开」继续编辑。页面只做静音模拟，不保存到云端。试试[使用说明](docs/CueLab.md)里的纯标记排练。

## 《归港》的两条航线

[下载《归港》离线演示](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.1.0/harbor.html)，用浏览器打开 `harbor.html`。先选灯塔，再选渔火，展开事件记录，看看小船走过哪几个场景。

<p>
<picture>
  <source media="(max-width: 600px)" srcset="docs/brand/feature-mobile.svg">
  <img alt="雾起后，A 线点亮灯塔，B 线举起渔火，两条路线都在归港汇合。" src="docs/brand/feature.svg" width="100%">
</picture>
</p>

点击选项即可模拟投票结果。演示无需联网或登录，也不会向演出设备发送指令。

<a name="quickstart"></a>
## 在本机排练

准备 **Python 3.10+** 和 **Node.js 22.12+**。无需安装第三方包。

```sh
git clone https://github.com/Pzhz2231/ZestLab-Open.git
cd ZestLab-Open
python3 rehearse.py
```

默认演示两轮投票。每个字母代表一个模拟席位，试着换掉其中一票。

| 运行命令 | 预演结果 |
| --- | --- |
| `python3 rehearse.py --votes AAB` | 雾起 → 点亮灯塔 → 归港 |
| `python3 rehearse.py --votes ABB` | 雾起 → 举起渔火 → 归港 |
| `python3 rehearse.py --votes AB` | 平票，程序停止并提示人工选择 |

要改一场戏，先打开[《归港》总谱](examples/harbor.json)，修改其中一条分支下的场景名，再运行 `python3 rehearse.py`。还可以用 `python3 tools/build_preview.py --output harbor.html` 生成离线页面。生成器会保留已有文件。

## 同一条时间轴上的 Cue

一段声音可以跨过多个 Cue。导演等待期间声音继续播放，放行后可以调整音量，或在投票命中指定选项时淡出。参见 [Cue 数据结构与调度规则](docs/TimelineCues.md) 和 [可运行示例](tests/timeline_cues.mjs)。

## 录制节目输出

[节目采集](web/run/program-output.js)只接收舞台画布和节目混音。[录制模块](web/run/program-archive.js)把静音开头、停留画面和静音片尾都计入录像，导演操作单独记入日志。宿主负责征得录制许可、提供素材和保存文件。离线 Cue 排练台仍是无声的轨道演示。

<details>
<summary>用两段合成画面验证录像</summary>

请先安装 FFmpeg 和 ffprobe，再在 Python 虚拟环境中运行。浏览器测试在本机生成一段全静音录像和一段带短校准音的录像，不访问摄像头、麦克风或服务端。程序会解码录像，检查首尾画面、音视频时间戳和操作记录。测试文件结束后会自动清理。

```sh
python3 -m pip install playwright
python3 -m playwright install chromium webkit
python3 tests/browser_capture.py --engine chromium
python3 tests/browser_capture.py --engine webkit
node tests/program_archive.mjs
```

接入时，请给每轮演出创建一个录制实例。用户选择保存位置后，通过 `archive.location(handle)` 传入新的空文件，再启用 `archive.state.auto` 或在演出中调用 `archive.start()`。未选文件时使用临时缓存，上限为 640 MiB。首次成功写入前若文件不可用，查看 `state.fallback` 并提示下载。之后如果写入失败，请显示 `state.message` 并保留操作日志，禁止将残片标记为完整录像。

调用 `archive.stop()` 后，等 `state.phase` 变为 `ready` 或 `failed` 再关闭执行窗口。缓存录像在 `state.blob` 中，直接写盘成功时 `state.savedMedia` 为真。用 `archive.summary()` 取出操作记录。[浏览器测试](tests/browser_capture.py)给出了最小接入示例。

</details>

## 一张选票如何改变演出

[预演入口](rehearse.py)先校验总谱，再创建内存中的互动房间。房间公布结果后，[路线脚本](tools/trace.mjs)把选项交给调度器。调度器只需要总谱和结果，收不到个人选票。

| 开发任务 | 源码入口 |
| --- | --- |
| 编排场景、分支与声画轨道 | [总谱树](web/score.js) · [手动编排](web/studio-focus/arrange.js) · [轨道](web/scene/model.js) |
| 检查悬空引用、素材与时间范围 | [总谱校验](engine/commands.py) · [素材规则](engine/arrangement.py) |
| 入场、投票、审核留言与投影 | [互动规格](engine/participation.py) · [房间](engine/interact.py) · [投票画面](web/interact/vote-program.js) |
| 找到目标场景，复盘排练路线 | [执行图](web/run/graph.js) · [选路](web/run/draft-route.js) · [虚拟时钟](web/run/virtual.js) · [记录](web/run/visit-timeline.js) |
| 在时间轴找 Cue，检查跨 GO 续播 | [搜索](web/scene/cue-search.js) · [复核](web/scene/cue-passages.js) · [离线排练](web/run/cue-lab.js) |
| 处理导演确认、跳转和恢复 | [调度器](web/run/conductor.js) · [恢复计划](web/run/restart-plan.js) |
| 同步时间码、播放和输出 | [LTC / MTC](web/run/smpte.js) · [播放器](web/playback.js) · [节目输出](web/run/program-output.js) |

**版本范围**　[0.6.1](https://github.com/Pzhz2231/ZestLab-Open/releases/tag/v0.6.1) 提供可复用的引擎模块和离线示例。完整 Studio 工作台、设备部署服务、AI 功能、云端账户与计费由 ZestLab 独立维护。播放器需要宿主提供同源媒体，接入现场设备前请单独验证。

## 为观众设计候场和谢幕页

用 [ZestSDK](https://github.com/Pzhz2231/ZestSDK) 创建观众页插件，修改 `welcome` 和 `farewell`，就能在同一次预演中看到两段不同的文案。[查看观众页示例与接入说明 →](https://github.com/Pzhz2231/ZestSDK/blob/main/docs/audience.md)

<details>
<summary><strong>已下载引擎，从这里接入 ZestSDK 0.11+</strong></summary>

从本仓库根目录开始。两个仓库应位于同一父目录。如果已有 ZestSDK，跳过第一行。可在打包前编辑 `harbor.json`。

```sh
git clone https://github.com/Pzhz2231/ZestSDK.git ../ZestSDK
cd ../ZestSDK
python3 -m zestsdk init audience harbor.json --author demo --id harbor
python3 -m zestsdk pack harbor.json harbor.zplug
cd ../ZestLab-Open
PYTHONPATH=../ZestSDK python3 tools/build_preview.py --audience ../ZestSDK/harbor.zplug --output my-show.html
```

打开 `my-show.html`。示例读取经过校验的文案、颜色、字体和对齐方式。完整图层和挂件由支持它们的宿主呈现。观众页插件不能改票或控制分支。

</details>

## 参与开发

```sh
python3 -m unittest discover -s tests
node --test tests/*.mjs
```

请用合成数据[报告问题](https://github.com/Pzhz2231/ZestLab-Open/issues/new)或按[贡献指南](CONTRIBUTING.md)提交改动。不要上传真实工程、凭据和观众信息。想参与完整工作台的内测，可以[申请星光计划](https://show.zjtalker.cloud/zestlab/starlight/)。

[AGPL-3.0-only](LICENSE) 适用于本仓库的引擎代码。独立的 [ZestSDK](https://github.com/Pzhz2231/ZestSDK/blob/main/LICENSE) 采用 Apache-2.0。[封面标志来源](docs/brand/NOTICE.md)
