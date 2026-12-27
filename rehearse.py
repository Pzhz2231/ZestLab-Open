"""Run the sample score with real in-memory ballot rules and a virtual clock."""
import argparse
import json
from pathlib import Path
import subprocess
from uuid import uuid4

from engine.commands import score
from engine.interact import Room
from engine.participation import canonical
from engine.projects import Fault

ROOT = Path(__file__).resolve().parent


def load_show():
    document = json.loads((ROOT / "examples/harbor.json").read_text(encoding="utf-8"))
    nodes = document["content"]["score"]["nodes"]
    score(nodes, document["assetRefs"], ready=True)
    return document


def rehearse(votes):
    document = load_show()
    cue = document["content"]["score"]["nodes"][0]["nodes"][0]
    room = Room(canonical(cue["interaction"]), cue["id"])
    room.direct("open", None, str(uuid4()))
    for option in votes:
        seat = str(uuid4())
        room.join(seat, 0)
        room.participate(seat, {"seq": 1, "value": [ord(option) - ord("A")]})
    room.direct("end", None, str(uuid4()))
    if not room.chosen:
        raise ValueError(room.reason)
    published = room.direct("publish", None, str(uuid4()))
    packet = {"document": document, "result": published["result"]}
    run = subprocess.run(
        ["node", str(ROOT / "tools/trace.mjs")],
        input=json.dumps(packet).encode("utf-8"), stdout=subprocess.PIPE,
        timeout=10, check=True,
    )
    return {"counts": published["counts"], "result": published["result"], **json.loads(run.stdout)}


def main():
    cli = argparse.ArgumentParser(description="《归港》本机投票与预演。每个字母代表一个模拟席位。")
    cli.add_argument("--votes", help="例如 AAB 或 ABB。省略时各演示一次。")
    args = cli.parse_args()
    if args.votes is not None and not (1 <= len(args.votes) <= 100 and set(args.votes) <= {"A", "B"}):
        cli.error("请提供 1 到 100 个 A 或 B。")
    try:
        for votes in ([args.votes] if args.votes else ["AAB", "ABB"]):
            run = rehearse(votes)
            a, b = run["counts"]
            print(f"A {a} 票 · B {b} 票   {' → '.join(run['scenes'])}   {run['phase']}")
    except FileNotFoundError as exc:
        cli.error("请安装 Node.js 22.12+。" if exc.filename == "node" else str(exc))
    except (ValueError, Fault, subprocess.SubprocessError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()
