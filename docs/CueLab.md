# 离线 Cue 排练台

[English](CueLab.en.md) · [下载单文件](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.3.0/cue-lab.html)

用近期桌面浏览器打开 `cue-lab.html`。整场在浏览器内静音模拟。波纹和灯塔表示两个片段的状态，页面不会连接音响、灯控或观众房间。

## 从第一次 GO 开始

1. 保持 A 航线，点「开始试排」。到 2.2 秒时，让导演等上几秒。Cue 时间停在 2.2 秒，潮声片段继续走。点「暂停」会同时停下两只时钟。「继续」恢复等待。
2. 点「GO · 放行」。潮声降到 35%，灯塔在 Cue 时间 3.1 秒亮起。到 6.2 秒灯塔熄灭，潮声淡出 1.8 秒。展开「查看执行记录」核对真实发生的先后顺序。
3. 选 B 航线重新试排。灯塔会跳过，潮声在 4.6 秒升到 85%。上方模拟结果只影响这次试排。
4. 停止后点「等导演放行」，将潮声音量改成 50%，保存。点「导出 JSON」。重新打开页面，用「打开」选择下载的 `zestlab.cue.json`，再次核对数值。

时间线显示编排时的预计范围。GO 等待会延迟后续起点，条件可能跳过动作。移动同一毫秒内的 Cue 时，仍按原有顺序执行。

## 快速定位

试排前，点时间轴上的任意位置。薄荷色标记会指向最近的 Cue，右边的编排单同步选中这一行。拖动可逐项浏览。同一位置有多个标记时，再点一次即可切换。更精确的方式是用左右键逐个选择，Home 和 End 跳到首尾，按回车编辑。

按 `Ctrl+K` 或 `⌘K`，也可点放大镜。搜索「导演 GO」「00:03.1」「条件 B」或「潮声 音量」。空格隔开的词会一起匹配。上下键在结果间移动，按回车编辑。按 Esc 取消编辑，再按 Esc 返回完整列表。搜索和定位只改变视图，执行顺序保持不变。开始试排时列表自动展开，白线显示播放头，当前步骤跟随演出进度。停止后可继续定位。

## 不带媒体的排练

点「新建 Cue」，保留两个「无动作」，选择导演 GO，保存。移除其余五条，在只剩标记的排练中试一次 GO，再点「结束本场」确认离场。「恢复示例」可以找回初始排练单，误操作时可撤销。页面仅在本次打开期间保留历史。

## 从源代码构建

在仓库根目录使用 Python 3.10 或更高版本，无需安装其他依赖。

```sh
python3 tools/build_cue_lab.py
python3 tools/build_cue_lab.py --output second-copy.html
node --test tests/cue_plan.mjs tests/cue_search.mjs tests/cue_lab.mjs
```

生成器拒绝覆盖已有文件。示例格式为 `zestlab.cue-lab/1`，只接受本工具的排练单。每份有 1 至 64 条 Cue，位置为 0 至 600000 毫秒。动作可留空，每个片段在一条 Cue 中最多一项动作，全场最多一个显式起播点。音量为 0 至 200 的整数百分比，淡出时长为 1 至 60000 毫秒。页面用秒输入，文件用毫秒保存。请在关闭前确认下载已成功。

从[示例数据](../examples/tide.cue.json)到[示例控制器](../web/run/cue-lab.js)，执行时复用[调度器](../web/run/conductor.js)和[静音播放器](../web/run/virtual.js)。时间线复用[范围计算](../web/scene/cue-plan.js)。完整 Studio 工程、外部媒体与设备指令不在这个演示的导入范围内。

[检索模块](../web/scene/cue-search.js) 按标记 ID 索引场内时间、放行条件和动作引用的素材。要验证生成的页面，安装 Python Playwright 和对应浏览器后运行下列可选测试。测试在临时浏览器中检查多个宽度、同毫秒定位、64 个 Cue 的保存和重开，并拦截联网请求。

```sh
python3 tests/browser_cue_lab.py cue-lab.html --engine chromium
python3 tests/browser_cue_lab.py cue-lab.html --engine webkit
```
