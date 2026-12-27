# Offline Cue Lab

[中文](CueLab.md) · [Download the standalone page](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.6.0/cue-lab.html)

Open `cue-lab.html` in a recent desktop browser. The page simulates two clips, sea and lighthouse, with a silent player. It never connects to audio, lighting or audience devices.

## Stage window

1. Click **分屏** in the upper right of the stage and move the new window to your second display. If the browser blocks popups, you can still rehearse in the main window.
2. The stage requests fullscreen where supported. Press **F**, double-click the stage or move the pointer and use the lower-right button to toggle fullscreen.
3. Operate GO and pause from the main window. Both views follow one rehearsal clock. The second window draws only the sea and lighthouse. The title, Cue list, clocks and log stay with the operator.
4. Click **收回** to close just the stage. Reopen it during rehearsal to see the current state. Stopping, finishing or leaving the main window clears the projection.

The [window module](../web/run/output-window.js) handles fullscreen and cleanup. The [offline adapter](../tools/cue-lab-output.js) passes only time, volume and light state to the renderer. These are local browser windows without remote show control.

## Run the first hold

1. Keep **A 灯塔** selected. Click **开始试排** (start). At 2.2 seconds, wait a few seconds. The Cue clock holds at 2.2 while the media clock advances. **暂停** (pause) freezes both clocks. **继续** resumes the hold.
2. Click **GO · 放行** (release). The sea falls to 35%. The light comes on at 3.1 seconds of Cue time. At 6.2 seconds it goes dark and the sea fades over 1.8 seconds. Open **查看执行记录** for the event sequence.
3. Select **B 潮声** and repeat. The light is skipped and the sea rises to 85% at 4.6 seconds. This simulated result applies to one run.
4. After stopping, choose **等导演放行** (the second Cue), change **音量** (level) to 50% and click **保存** (save). Select **导出 JSON** to download. Reload the page, then **打开** (open) the downloaded `zestlab.cue.json` to verify the edit.

Timeline ranges are estimates. GO delays later starts, and a condition may skip an action. Cues sharing a millisecond keep their authored order.

## Check playback across GO

After pressing **GO · 放行**, expand **等候 … · 1 段续播** under the Cue. **继续播放** means the silent player reported the sea as active when the hold began, at GO and on the next advancing frame. The wait uses the media clock and excludes explicit pauses.

Change **灯塔亮起** to **导演 GO** and run the score again. After the second GO, open its result. The sea continues and the lighthouse starts. Results belong to the current run. Restarting clears them, and the exported JSON contains only the authored score.

To integrate the [recorder](../web/scene/cue-passages.js), bind it once to a single-scene conductor before starting and call `sample()` on each update. Completion, failure and stop unsubscribe it. These observations describe the player. They cannot verify a physical output. See the [boundary cases](../tests/cue_passages.mjs).

## Find Cues by clip

Click **潮声 4** (sea) beside the timeline to list its four Cues. Type **音量** (level) to compare the two volume changes. Use Up or Down to choose a result and Enter to edit. Cancel the edit to resume your search.

Switch to **灯塔 2** (lighthouse) and select **落幕** (curtain). Both tracks light up. The same Cue fades the sea over 1.8 seconds and turns off the light. Remove the clip label to keep the words and search all clips. Escape returns to the previous search or track button. Starting rehearsal clears the filter and runs the full score.

Pass the result of [`indexCues`](../web/scene/cue-search.js) to `indexClipCues` for a map from clip instance IDs to ordered actions. Simultaneous actions retain their authored order. The [display helpers](../web/run/cue-display.js) distinguish the score position from elapsed time. Conditions and GO determine which actions run.

## Find a Cue

Before a run, click or drag along the timeline. A mint diamond marks the nearest Cue and the list follows it. Click a shared position again to cycle through overlapping marks. Use Left and Right to move one mark at a time, Home and End for the first and last marks, and Enter to edit.

Press `Ctrl+K` or `⌘K`, or choose the magnifier. Try **导演 GO** (hold), **00:03.1** (time), **条件 B** (route B) or **潮声 音量** (sea sound and volume). Each space-separated term must match. Use Up and Down to move between results. Press Enter to edit, Escape to cancel the edit, then Escape again to close search. Navigation leaves the authored order intact. Starting a run restores the full list, the white playhead and the current step. Stop to browse again.

## Try marks without media

Use **新建 Cue** to add a mark. Leave both targets on **无动作** (no action), choose **导演 GO** and save. Remove the original five rows with **移除**, then run the remaining mark. Press GO followed by **结束本场** (end scene). **恢复示例** restores the example, **撤销** undoes an edit and **重做** redoes it. History is local to this tab until reload.

## Build from source

From the repository root, use Python 3.10 or newer. No third-party packages are needed.

```sh
python3 tools/build_cue_lab.py
python3 tools/build_cue_lab.py --output second-copy.html
node --test tests/cue_plan.mjs tests/cue_search.mjs tests/cue_lab.mjs
```

The builder refuses to overwrite files. The page accepts its own `zestlab.cue-lab/1` format, with 1–64 Cues, each at 0–600000 ms. A mark may have zero actions. Each clip can have one action per Cue and one explicit start in the scene. Level is an integer percentage from 0 to 200. Fades run for 1–60000 ms. The editor shows seconds and files store milliseconds. Check your download before closing.

Follow the [sample data](../examples/tide.cue.json) into the [example controller](../web/run/cue-lab.js), [conductor](../web/run/conductor.js), [silent player](../web/run/virtual.js) and [timeline estimates](../web/scene/cue-plan.js). This example only imports its own rehearsal sheets. Full Studio projects, media files and live commands stay outside the demo.

The [index](../web/scene/cue-search.js) groups times, conditions and clip references by Cue ID. To check a generated file, install Python Playwright and the corresponding browser engines. These optional checks cover several viewport sizes, overlapping marks and a 64-Cue round trip in a temporary browser. They reject network requests.

```sh
python3 tests/browser_cue_lab.py cue-lab.html --engine chromium
python3 tests/browser_cue_lab.py cue-lab.html --engine webkit
python3 tests/browser_output.py cue-lab.html --engine chromium
python3 tests/browser_output.py cue-lab.html --engine webkit
```
