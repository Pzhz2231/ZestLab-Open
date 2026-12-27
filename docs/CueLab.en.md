# Offline Cue Lab

[中文](CueLab.md) · [Download the standalone page](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.2.0/cue-lab.html)

Open `cue-lab.html` in a recent desktop browser. The page simulates two clips, sea and lighthouse, with a silent player. It never connects to audio, lighting or audience devices.

## Run the first hold

1. Keep **A 灯塔** selected. Click **开始试排** (start). At 2.2 seconds, wait a few seconds. The Cue clock holds at 2.2 while the media clock advances. **暂停** (pause) freezes both clocks. **继续** resumes the hold.
2. Click **GO · 放行** (release). The sea falls to 35%. The light comes on at 3.1 seconds of Cue time. At 6.2 seconds it goes dark and the sea fades over 1.8 seconds. Open **查看执行记录** for the event sequence.
3. Select **B 潮声** and repeat. The light is skipped and the sea rises to 85% at 4.6 seconds. This simulated result applies to one run.
4. After stopping, choose **等导演放行** (the second Cue), change **音量** (level) to 50% and click **保存** (save). Select **导出 JSON** to download. Reload the page, then **打开** (open) the downloaded `zestlab.cue.json` to verify the edit.

Timeline ranges are estimates. GO delays later starts, and a condition may skip an action. Cues sharing a millisecond keep their authored order.

## Try marks without media

Use **新建 Cue** to add a mark. Leave both targets on **无动作** (no action), choose **导演 GO** and save. Remove the original five rows with **移除**, then run the remaining mark. Press GO followed by **结束本场** (end scene). **恢复示例** restores the example, **撤销** undoes an edit and **重做** redoes it. History is local to this tab until reload.

## Build from source

From the repository root, use Python 3.10 or newer. No third-party packages are needed.

```sh
python3 tools/build_cue_lab.py
python3 tools/build_cue_lab.py --output second-copy.html
node --test tests/cue_plan.mjs tests/cue_lab.mjs
```

The builder refuses to overwrite files. The page accepts its own `zestlab.cue-lab/1` format, with 1–64 Cues, each at 0–600000 ms. A mark may have zero actions. Each clip can have one action per Cue and one explicit start in the scene. Level is an integer percentage from 0 to 200. Fades run for 1–60000 ms. The editor shows seconds and files store milliseconds. Check your download before closing.

Follow the [sample data](../examples/tide.cue.json) into the [example controller](../web/run/cue-lab.js), [conductor](../web/run/conductor.js), [silent player](../web/run/virtual.js) and [timeline estimates](../web/scene/cue-plan.js). This example only imports its own rehearsal sheets. Full Studio projects, media files and live commands stay outside the demo.
