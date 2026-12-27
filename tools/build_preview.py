"""Build a local, standalone Harbor rehearsal. A verified SDK page is optional."""
import argparse
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
MODULES = ("web/score.js", "web/run/graph.js", "web/run/conductor.js",
           "web/run/virtual.js", "web/run/draft-route.js")


def read_page(path):
    try:
        from zestsdk import parse, verify
    except ImportError as err:
        raise ValueError("请将 ZestSDK 0.11+ 的仓库路径加入 PYTHONPATH。") from err
    with path.open("rb") as stream:
        package = parse(stream.read(65537))
    verify(package)
    src = package["source"]
    if src["manifest"].get("extensionPoint") != "audience.page":
        raise ValueError("请选择 audience.page 类型的 .zplug。")
    page = src["recipe"]["page"]
    # Include only the fields drawn by the demo. No plugin code or private metadata.
    return {key: page[key] for key in ("title", "welcome", "farewell", "background",
                                       "accent", "ink", "font", "layout")}


def data(value):
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c")


def build(audience=None):
    scripts = ["const uuid=()=>crypto.randomUUID();"]
    for path in MODULES:
        js = (ROOT / path).read_text(encoding="utf-8")
        js = re.sub(r"^import .+$", "", js, flags=re.M)
        js = re.sub(r"^export ", "", js, flags=re.M)
        scripts.append(f"// {path}\n{js}\n")
    show = json.loads((ROOT / "examples/harbor.json").read_text(encoding="utf-8"))
    template = (ROOT / "tools/preview.template.html").read_text(encoding="utf-8")
    return (template.replace("/* CORE_RUNTIME */", "\n".join(scripts))
            .replace("/* HARBOR_DOC */", data(show))
            .replace("/* AUDIENCE_PAGE */", data(read_page(audience) if audience else None)))


def main():
    cli = argparse.ArgumentParser(description="生成可离线打开的《归港》预演页。")
    cli.add_argument("--audience", type=Path, help="ZestSDK 打包的观众页 .zplug")
    cli.add_argument("--output", type=Path, default=ROOT / "试演归港.html")
    args = cli.parse_args()
    if args.output.suffix.lower() != ".html":
        cli.error("请选用 .html 文件名。")
    try:
        page = build(args.audience)
        with args.output.open("x", encoding="utf-8") as dest:
            dest.write(page)
    except FileExistsError:
        cli.error("文件已存在。请用 --output 指定新文件名。")
    except (OSError, ValueError, KeyError) as err:
        cli.error(str(err))
    print(args.output.name)


if __name__ == "__main__":
    main()
