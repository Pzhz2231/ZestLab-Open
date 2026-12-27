"""Generate the editable, standalone ZestLab Open Cue Lab with no network I/O."""
import argparse
import html
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
MODULES = ("web/score.js", "web/run/graph.js", "web/run/conductor.js", "web/run/virtual.js",
           "web/scene/cue-plan.js", "web/scene/cue-search.js",
           "web/scene/cue-passages.js", "web/run/cue-lab.js",
           "web/run/output-window.js", "tools/cue-lab-output.js",
           "tools/cue-lab-find.js", "tools/cue-lab-ui.js")


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def build():
    # Only static, local modules in this explicit list are included. Data and
    # license notices are escaped independently from the trusted source.
    scripts = ["'use strict';", "const uuid=()=>crypto.randomUUID();"]
    for name in MODULES:
        js = re.sub(r"^import .+$", "", read(name), flags=re.M)
        js = re.sub(r"^export ", "", js, flags=re.M)
        if re.search(r"</script|^\s*import\b", js, re.I | re.M):
            raise ValueError(f"Unsafe or unbundled module: {name}")
        scripts.append(f"// {name}\n{js}\n")
    doc = json.loads(read("examples/tide.cue.json"))
    scripts = "\n".join(scripts).replace("/* TIDE */ null", json.dumps(doc, ensure_ascii=False).replace("<", "\\u003c"))
    output = read("tools/cue-lab-output.css") + "\n" + read("web/run/output-window.css")
    scripts = scripts.replace("/* OUTPUT_STYLE */ ''", json.dumps(output).replace("<", "\\u003c"))
    cover = read("docs/brand/cover.svg")
    paths = cover.split("<defs>", 1)[1].split("</g>", 1)[0] + "</g>"
    if '<g id="mark">' not in paths or "</defs>" in paths:
        raise ValueError("Cannot find cover mark")
    notice = "\n".join(read(n) for n in ("LICENSE", "docs/brand/NOTICE.md", "docs/brand/Apache-2.0.txt"))
    return (read("tools/cue-lab.template.html")
            .replace("<!-- MARK -->", paths)
            .replace("/* STYLE */", read("tools/cue-lab.css") + "\n" + read("web/scene/cue-passages.css"))
            .replace("/* LOGIC */", scripts)
            .replace("<!-- LICENSES -->", html.escape(notice, quote=False)))


def main():
    cli = argparse.ArgumentParser(description="生成独立的离线 Cue 排练台。")
    cli.add_argument("--output", type=Path, default=ROOT / "cue-lab.html")
    args = cli.parse_args()
    if args.output.suffix.lower() != ".html":
        cli.error("请指定 .html 文件名")
    try:
        result = build()
        with args.output.open("x", encoding="utf-8", newline="\n") as f:
            f.write(result)
    except FileExistsError:
        cli.error("文件已存在，请用 --output 另选文件名")
    except (ValueError, OSError) as exc:
        cli.error(str(exc))
    print(args.output.name)


if __name__ == "__main__":
    main()
