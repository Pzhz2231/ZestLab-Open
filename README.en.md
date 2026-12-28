<h1 align="center">
<picture>
  <source media="(max-width: 600px)" srcset="docs/brand/mobile.en.svg">
  <img alt="ZestLab Open · Interactive show engine" src="docs/brand/cover.en.svg" width="100%">
</picture>
</h1>

<p align="center">Sequence scenes, media and director cues. Let the audience vote on what happens next.</p>

<p align="center">
  <a href="https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.1.0/harbor.html"><strong>Try Harbor</strong></a> &nbsp;· <a href="#quickstart">Quick start</a> &nbsp;· <a href="https://github.com/Pzhz2231/ZestSDK">ZestSDK</a> &nbsp;· <a href="README.md">中文</a>
</p>

## Rehearse a sound bed across five Cues

[Download the offline Cue Lab](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.6.1/cue-lab.html) and open it in a desktop browser. Press **开始试排** to start. At 2.2 seconds, wait before pressing GO. The Cue clock stops while the media clock keeps running. Release GO to light the lighthouse on route A. Try route B to raise the sea level to 85%.

Click **分屏** to open a second window showing just the sea and lighthouse. Move it to a second display and press **F** or double-click to switch fullscreen. Choose **收回** to close it while rehearsal continues.

After GO, expand the wait time under the Cue to see if the sea kept playing. On the next run, pause before GO and check that the pause is excluded from the wait.

Before starting, click **潮声** (sea) on the timeline to see its four Cues. Type **音量** (level) and use the arrow keys to compare 35% at GO with 85% on route B. Clear the query and select **落幕** (curtain) to highlight both tracks.

Select a Cue to change its time or actions. Add, remove or undo an edit, then export JSON and open it again. This silent simulation runs locally and has no cloud storage. The [English guide](docs/CueLab.en.md) maps the Chinese controls and includes a mark-only exercise.

## Two ways home

The fog rolls in. Should the boat follow the lighthouse or the fishing lights? [Download Harbor](https://github.com/Pzhz2231/ZestLab-Open/releases/download/v0.1.0/harbor.html), open `harbor.html` in your browser and try both choices. Expand the event log to see where the scenes diverge and rejoin.

<p>
<picture>
  <source media="(max-width: 600px)" srcset="docs/brand/feature-mobile.en.svg">
  <img alt="Fog rolls in. Route A follows the lighthouse, route B follows the fishing lights. Both reach home port." src="docs/brand/feature.en.svg" width="100%">
</picture>
</p>

The Chinese-language demo simulates the published result with a click. It runs offline without an account and sends no cues to show equipment.

<a name="quickstart"></a>
## Rehearse locally

Use **Python 3.10+** and **Node.js 22.12+**. No third-party packages are required.

```sh
git clone https://github.com/Pzhz2231/ZestLab-Open.git
cd ZestLab-Open
python3 rehearse.py
```

The default run plays both routes. Each letter is a vote from one simulated seat. Change a single vote to switch paths.

| Command | Outcome |
| --- | --- |
| `python3 rehearse.py --votes AAB` | Fog → Lighthouse → Home port |
| `python3 rehearse.py --votes ABB` | Fog → Fishing lights → Home port |
| `python3 rehearse.py --votes AB` | A tie stops the run for a manual decision |

Rename a scene inside one branch of the [Harbor score](examples/harbor.json) and run `python3 rehearse.py` again. Build a local copy of the browser demo with `python3 tools/build_preview.py --output harbor.html`. Choose a fresh filename for each build.

## Timeline Cues

Keep a clip playing through a director hold, change its level on GO and fade it after a ballot. See the [score format and timing rules](docs/TimelineCues.md) and [runnable example](tests/timeline_cues.mjs).

## Record the program feed

The [capture tap](web/run/program-output.js) accepts the stage canvas and the program mix. The [recorder](web/run/program-archive.js) preserves silent openings, held frames and silent endings. It records operator actions in a separate log. The host obtains consent, supplies media and handles downloads. The standalone Cue Lab remains a silent timeline demo.

<details>
<summary>Check two synthetic recordings</summary>

Install FFmpeg and ffprobe first. Run these commands in a Python virtual environment. The browser test records silence and a short calibration pulse in separate takes. It decodes the videos, checks the first and last frames, track timestamps and operation logs, then removes the temporary files. It uses no microphone, camera or backend.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium webkit
python3 tests/browser_capture.py --engine chromium
python3 tests/browser_capture.py --engine webkit
node tests/program_archive.mjs
```

Create one recorder per performance. After the user selects a new empty file, pass its handle to `archive.location(handle)`. Set `archive.state.auto` before the show or call `archive.start()` during playback. With no file selected, the recorder uses a 640 MiB memory buffer. If the file is unavailable before the first successful write, check `state.fallback` and offer a download. A later write failure requires a visible `state.message`. Preserve the log and never present a fragment as a complete recording.

After `archive.stop()`, keep the window open until `state.phase` reaches `ready` or `failed`. A cached take is available as `state.blob`. A committed file sets `state.savedMedia` to true. Call `archive.summary()` to retrieve the operation log. See the [browser test](tests/browser_capture.py) for a minimal integration.

</details>

## Follow a vote through the engine

The [rehearsal entry point](rehearse.py) validates the score and opens an in-memory room. After the room publishes its result, the [route script](tools/trace.mjs) passes the chosen option to the conductor. The individual votes stay in the room.

| Task | Start here |
| --- | --- |
| Arrange scenes, branches and tracks | [Score tree](web/score.js) · [Editing](web/studio-focus/arrange.js) · [Tracks](web/scene/model.js) |
| Check references, assets and timing | [Validation](engine/commands.py) · [Media rules](engine/arrangement.py) |
| Admit seats, tally votes and moderate posts | [Specifications](engine/participation.py) · [Rooms](engine/interact.py) · [Projection](web/interact/vote-program.js) |
| Trace a path and review a rehearsal | [Graph](web/run/graph.js) · [Routes](web/run/draft-route.js) · [Virtual clock](web/run/virtual.js) · [Log](web/run/visit-timeline.js) |
| Locate a Cue and review playback across GO | [Search](web/scene/cue-search.js) · [Recorder](web/scene/cue-passages.js) · [Offline lab](web/run/cue-lab.js) |
| Handle cues, jumps and recovery | [Conductor](web/run/conductor.js) · [Restart plan](web/run/restart-plan.js) |
| Synchronize timecode and play media | [LTC / MTC](web/run/smpte.js) · [Player](web/playback.js) · [Program output](web/run/program-output.js) |

[Version 0.6.1](https://github.com/Pzhz2231/ZestLab-Open/releases/tag/v0.6.1) ships engine modules and offline examples. The full Studio app, device deployment, AI features, hosted accounts and billing are maintained separately. The player expects same-origin media from a host. Test your hardware separately before a live show.

## Welcome the audience

Create an audience page with [ZestSDK](https://github.com/Pzhz2231/ZestSDK). Edit `welcome` and `farewell` to change what the audience sees before and after a rehearsal. [Read the integration guide →](https://github.com/Pzhz2231/ZestSDK/blob/main/docs/audience.en.md)

<details>
<summary><strong>Connect a local checkout of ZestSDK 0.11+</strong></summary>

Start in the engine repository. Keep the repositories in the same parent directory. Skip the first command if you already have ZestSDK. Edit `harbor.json` before packaging.

```sh
git clone https://github.com/Pzhz2231/ZestSDK.git ../ZestSDK
cd ../ZestSDK
python3 -m zestsdk init audience harbor.json --author demo --id harbor
python3 -m zestsdk pack harbor.json harbor.zplug
cd ../ZestLab-Open
PYTHONPATH=../ZestSDK python3 tools/build_preview.py --audience ../ZestSDK/harbor.zplug --output my-show.html
```

Open `my-show.html`. Harbor reads the validated text, palette, font and alignment. A compatible host renders optional layers and widgets. The page cannot change the count or select a branch.

</details>

## Contribute

```sh
python3 -m unittest discover -s tests
node --test tests/*.mjs
```

[Report a bug](https://github.com/Pzhz2231/ZestLab-Open/issues/new) with a synthetic example or follow the [contribution guide](CONTRIBUTING.md). Keep real shows, credentials and audience data private. [Apply for Starlight](https://show.zjtalker.cloud/zestlab/starlight/) to try the full workstation.

The engine uses [AGPL-3.0-only](LICENSE). [ZestSDK](https://github.com/Pzhz2231/ZestSDK/blob/main/LICENSE) uses Apache-2.0. [Cover mark attribution](docs/brand/NOTICE.md)
