"""Optional browser checks. Run on a locally built single HTML file or a release download."""
from pathlib import Path
import argparse
import json
import tempfile
from playwright.sync_api import sync_playwright, expect


def check(browser, page_path, out):
    page = browser.new_page(viewport={"width": 1024, "height": 640}, locale="zh-CN",
                            service_workers="block", accept_downloads=True)
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
    page.route("http{,s}://**/*", lambda route: route.abort())
    page.goto(page_path.resolve().as_uri())
    q = page.locator
    rail, rows = q(".over"), q("#rows li")
    visible = q("#rows li:visible")
    query = q("#query")

    def shot(label):
        if out:
            out.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=out / (label + ".jpg"), quality=94, animations="disabled")

    def pin(index):
        center = q("#pins i").nth(index).bounding_box()
        page.mouse.click(center["x"], center["y"] + 9)

    expect(visible).to_have_count(5)
    pin(2)
    expect(rail).to_be_focused()
    expect(rail).to_have_attribute("aria-valuenow", "3")
    expect(q("#rows [data-picked]")).to_contain_text("灯塔亮起")
    rail.press("ArrowLeft")
    expect(q("#rows [data-picked]")).to_contain_text("等导演放行")
    rail.press("Enter")
    expect(q("#edit [name=name]")).to_have_value("等导演放行")
    page.keyboard.press("Escape")
    expect(rail).to_be_focused()
    rail.press("End")
    expect(q("#rows [data-picked]")).to_contain_text("落幕")
    expect(q("#rows [aria-current]")).to_have_count(0)
    expect(q("#rows [data-picked]")).to_have_count(1)
    shot("rail")
    expect(q("#undo")).to_be_disabled()

    for width, height in ((1024, 640), (320, 680), (1440, 900)):
        page.set_viewport_size({"width": width, "height": height})
        q("#find").click()
        expect(query).to_be_focused()
        query.fill("潮声 音量")
        expect(visible).to_have_count(2)
        expect(q("#matches")).to_have_text("1 / 2")
        query.press("ArrowDown")
        expect(q("#matches")).to_have_text("2 / 2")
        expect(q("#rows [data-picked]")).to_contain_text("85%")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert query.bounding_box()["width"] > 80
        expect(q("#rows [data-picked]")).to_be_in_viewport()
        shot("search-" + str(width))
        query.press("Enter")
        expect(q("dialog[open] [name=seconds]")).to_have_value("4.6")
        q("#cancel").click()
        expect(query).to_be_focused()
        query.fill("<img src='no'>[?]")
        expect(visible).to_have_count(0)
        expect(q("#noCues")).to_be_visible()
        query.press("Escape")
        expect(q("#find")).to_be_focused()
        expect(visible).to_have_count(5)

    page.keyboard.press("Control+k")
    query.fill("go")
    expect(visible).to_have_count(1)
    expect(visible).to_contain_text("导演 GO")
    query.fill("00:03.1")
    expect(visible).to_contain_text("灯塔亮起")
    query.fill("条件 B")
    expect(visible).to_contain_text("浪潮回升")
    q("#play").click()
    expect(q("#find")).to_be_disabled()
    expect(query).to_be_hidden()
    expect(visible).to_have_count(5)
    expect(rail).to_have_attribute("aria-disabled", "true")
    expect(q("#rows [data-state=waiting]")).to_have_count(1, timeout=6500)
    expect(q("#rows [aria-current=step]")).to_have_count(1)
    expect(q("#rows [data-picked]")).to_have_count(0)
    page.keyboard.press("Control+k")
    expect(query).to_be_hidden()
    summary = q("#rows .cuePassage summary")
    expect(summary).to_have_count(0)
    q("#play").click()
    expect(summary).to_contain_text("1 段续播")
    q("#pause").click()
    summary.press("Enter")
    expect(q("#rows .cuePassage dt")).to_have_text("潮声")
    expect(q("#rows .cuePassage dd")).to_have_text("继续播放")
    expect(q("#rows .cuePassage dd")).to_be_in_viewport()
    assert q("#rows").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    shot("go-review")
    summary.press("Space")
    expect(q("#rows .cuePassage dd")).to_be_hidden()
    expect(q("#pause")).to_have_text("继续")
    q("#stop").click()
    expect(summary).to_have_count(0)
    expect(q("#find")).to_be_enabled()
    expect(q("#undo")).to_be_disabled()
    print("PASS text, time, mode, compound search, search cancellation, GO and read-only navigation")

    many = {"title": "灯塔练习", "format": "zestlab.cue-lab/1",
            "cues": [{"name": "灯光 " + str(i + 1), "ms": (i // 2) * 1000,
                      "mode": "auto", "actions": []} for i in range(64)]}
    q("#file").set_input_files({"name": "lights.json", "mimeType": "application/json",
                                "buffer": json.dumps(many).encode()})
    expect(rows).to_have_count(64)
    expect(q("#add")).to_be_disabled()
    pin(26)
    expect(rail).to_have_attribute("aria-valuenow", "27")
    pin(26)
    expect(rail).to_have_attribute("aria-valuenow", "28")
    rail.press("End")
    expect(rows.last).to_be_in_viewport()
    expect(rail).to_have_attribute("aria-valuenow", "64")
    page.keyboard.press("Meta+k")
    query.fill("灯光 64")
    expect(visible).to_have_count(1)
    query.press("Enter")
    q("dialog [name=name]").fill("最后一束光")
    q("dialog [type=submit]").click()
    expect(visible).to_have_count(64)
    expect(rows.last.locator("button")).to_be_focused()
    expect(rows.last).to_contain_text("最后一束光")
    q("#undo").click()
    expect(rows.last).to_contain_text("灯光 64")
    q("#redo").click()
    expect(rows.last).to_contain_text("最后一束光")
    with tempfile.TemporaryDirectory() as temp, page.expect_download() as transfer:
        q("#save").click()
        download = transfer.value
        target = Path(temp) / "score.json"
        download.save_as(target)
        many["cues"][-1]["name"] = "最后一束光"
        assert json.loads(target.read_text(encoding="utf-8")) == many
        page.reload()
        q("#file").set_input_files(target)
        expect(rows.last).to_contain_text("最后一束光")
    assert not errors, errors
    page.close()
    print("PASS 64 cues, coincident marks, stable order, undo/redo and offline export/reopen")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("html", type=Path)
    cli.add_argument("--engine", choices=["chromium", "webkit"], default="chromium")
    cli.add_argument("--out", type=Path)
    args = cli.parse_args()
    with sync_playwright() as pw:
        engine = getattr(pw, args.engine).launch()
        try:
            check(engine, args.html, args.out)
        finally:
            engine.close()
