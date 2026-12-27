# ZestLab Open

Build a score, rehearse its branches, then take the next scene from a published audience vote. This repository contains ZestLab’s manual authoring and show-control modules, audience rooms and an offline example.

[简体中文](README.md) · [Download the Harbor demo](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.1.0/harbor.html) · [ZestSDK](https://github.com/Pzhz2231/ZestSDK)

## Rehearse Harbor

Open the downloaded HTML file locally to select the lighthouse or the fishing lights. Both routes rejoin at the harbor. The event log shows scene entries and director cues.

With Python 3.10+ and Node.js 22.12+ installed, run these commands from the repository root. No other packages are required.

```sh
python3 rehearse.py
python3 rehearse.py --votes ABB
python3 tools/build_preview.py --output harbor.html
python3 -m unittest discover -s tests
node --test tests/*.mjs
```

Each letter represents one simulated seat. The Python [room](engine/interact.py) publishes a result. The [rehearsal](tools/trace.mjs) sends it through the same [scene graph](web/run/graph.js) and [conductor](web/run/conductor.js) as the virtual player. Tied votes stop with a nonzero exit status. The browser demo simulates a published result with one click.

## Work with the modules

- [Score editing](web/score.js), [branch and media arrangement](web/studio-focus/arrange.js), [validation](engine/commands.py)
- [Route simulation](web/run/draft-route.js), [restart planning](web/run/restart-plan.js), [rehearsal logs](web/run/visit-timeline.js)
- [Timecode](web/run/smpte.js), [media playback](web/playback.js), [program output](web/run/program-output.js)
- [Audience specifications](engine/participation.py), [projection](web/interact/program.js), [room tests](tests/test_rooms.py)

Use [ZestSDK 0.11+](https://github.com/Pzhz2231/ZestSDK/blob/main/docs/audience.en.md) to build an optional `audience.page` package. With the two repositories side by side, run `PYTHONPATH=../ZestSDK python3 tools/build_preview.py --audience ../ZestSDK/harbor.zplug --output my-show.html`. Only the title, waiting and closing text, palette, alignment and font are used in this demo.

This release ships library modules and examples. The full Studio application, device deployment services, AI features, hosted accounts and billing are outside its scope. The player expects same-origin media supplied by a host. The example uses a virtual clock and sends no hardware cues.

[AGPL-3.0-only](LICENSE) covers this repository. [ZestSDK](https://github.com/Pzhz2231/ZestSDK/blob/main/LICENSE) retains its own Apache-2.0 license.
