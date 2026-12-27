# Timeline Cues

A scene owns both the tracks and the control nodes. A marker refers to a clip by ID. Moving the marker never splits that clip. This lets one sound start at the opening, continue under a director hold, then fade after a ballot.

## Try a complete run

Run `node --test tests/timeline_cues.mjs` with Node 22.12 or later. [The test score](../tests/timeline_cues.mjs) plays a looping bed, waits for GO at 2 s, starts another clip at 2.5 s, then fades the bed at 4 s when `route == A`. The virtual director takes 1370 ms to approve the hold. The second clip starts at 3870 ms of media time. The bed starts once, reaches the fade at 5370 ms and stops at 6370 ms.

For a score that also passes the Python persistence checks, see [the synthetic fixture](../tests/test_timeline_cue.py). Run `python3 -m unittest discover -s tests -p test_timeline_cue.py` from the repository root.

## Score format

Store the marker in the owning scene's `nodes`. Replace the sample IDs with unique IDs and the ID of an audio clip in that scene.

```json
{
  "id": "2b707a24-465a-4515-91e6-88d06344e91f",
  "type": "control",
  "name": "Under dialogue",
  "note": "",
  "action": "director",
  "relation": {
    "trigger": "elapsed",
    "source": null,
    "seconds": 2,
    "effect": "cue",
    "target": "next",
    "condition": ""
  },
  "cue": {
    "test": "",
    "actions": [
      {"op": "level", "clipId": "003f49d6-a8bc-4c77-aa43-8e4d155f391c", "level": 0.3}
    ]
  }
}
```

| Mode | action | cue.test | At the marker |
| --- | --- | --- | --- |
| Automatic | event | empty | Run the actions. |
| Director GO | director | empty | Await approval through the conductor's permit callback. |
| Conditional | event | `route == A` | Wait for the result if needed. A mismatch skips this marker's actions. |

Time is scene-relative, from 0 through 86400 seconds at millisecond precision. Equal-time markers follow score order, ahead of pending track starts. An empty action list is valid. Each marker can address up to 64 distinct clips in the same scene.

| op | Additional field | Effect |
| --- | --- | --- |
| play | — | Replace the track's scheduled start. A clip has at most one explicit Cue start. |
| stop | — | Stop the active clip. |
| level | level from 0 through 2 | Set the active audio clip's gain. Muting and solo exclusions still apply. |
| fade | ms from 1 through 60000 | Fade the active audio clip to silence and stop it. |

## Scheduling

Call [prepare](../web/run/graph.js) before starting. Pass `graph.manual.has(clip.id)` as the player's `manual` flag for each clip. [Conductor](../web/run/conductor.js) owns explicit starts and track starts at or beyond a hold. The media clock continues during a hold. Subsequent score events move by the time spent waiting. A finite clip can finish while waiting. An action on a clip that already ended is skipped and logged.

A ballot used by a conditional Cue must be able to run by the time that Cue is reached. A same-time ballot is supported. A rejected director permit leaves the marker waiting. A simulation does not authorize a real session.

## 中文速览

轨道保存素材，Cue 记录时间、触发方式和动作。先排空 Cue 或先放素材都可以。导演等待期间，已起播的片段继续播放，后续起点随等待时间顺延。起播、调音量、淡出均引用同一场内的片段 ID。上面的测试以毫秒核对实际起播时刻、条件命中和淡出结束。
