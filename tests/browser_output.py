"""Local Cue Lab device-free stage, fullscreen, clock and teardown checks."""
from pathlib import Path
import argparse
from playwright.sync_api import expect, sync_playwright


def exercise(browser, file, out):
    ctx = browser.new_context(viewport={"width": 1250, "height": 764}, locale="zh-CN")
    ctx.set_default_timeout(6000)
    errors = []
    ctx.on("page", lambda page: page.on("pageerror", lambda exc: errors.append(str(exc))))
    ctx.on("request", lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
    ctx.on("requestfailed", lambda req: errors.append(req.failure))
    ctx.route("http{,s}://**/*", lambda route: route.abort())
    lab = ctx.new_page()
    lab.goto(file.resolve().as_uri())
    project = lab.locator("#project")

    def snap(page, label):
        if out:
            out.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=out / (label + ".jpg"), quality=90, animations="disabled")

    def open_stage():
        with ctx.expect_page() as popup:
            project.click()
        stage = popup.value
        expect(project).to_have_attribute("aria-pressed", "true")
        assert ctx.pages == [lab, stage], "unexpected additional popup"
        expect(stage.locator("canvas")).to_be_visible()
        assert stage.evaluate("!window.opener && !document.querySelector('input,form,ol,script')")
        assert stage.locator("body").inner_text().strip() in ("进入全屏", "退出全屏")
        assert lab.locator("#title").inner_text() not in stage.title()
        return stage

    def close_stage(stage, action):
        # Closing a popup may complete within the click or navigation.
        # Subscribe before the action and verify the owning context, too.
        assert not stage.is_closed()
        with stage.expect_event("close"):
            action()
        assert stage.is_closed() and ctx.pages == [lab]
        expect(project).to_have_attribute("aria-pressed", "false")

    def signature(stage):
        return stage.locator("canvas").evaluate("""c=>{
           const dst=document.createElement('canvas')
           dst.width=96;dst.height=54
           const g=dst.getContext('2d')
           g.drawImage(c,0,0,96,54)
           const pixels=g.getImageData(0,0,96,54).data
           if(!pixels.some((n,i)=>i%4===2 && n>80))throw Error('blank projection')
           return pixels.reduce((a,b)=>(Math.imul(a,31)+b)>>>0,0)
        }""")

    try:
        for width in (375, 900, 1024, 1250):
            lab.set_viewport_size({"width": width, "height": 764})
            assert project.evaluate("""b=>{const r=b.getBoundingClientRect()
                const clock=document.querySelector('.meters').getBoundingClientRect()
                return r.left>clock.right&&r.right<=innerWidth&&b.contains(document.elementFromPoint(r.left+5,r.top+10))
            }""")
        original = lab.locator("#title").inner_text()
        lab.evaluate("() => { window.normalOpen=window.open; window.open=()=>null }")
        project.click()
        expect(lab.locator("#message")).to_contain_text("允许打开弹窗")
        expect(project).to_have_attribute("aria-pressed", "false")
        # A bare assignment returns window.open. Playwright would then call
        # it with null, opening a spurious file:///.../null error window.
        lab.evaluate("() => { window.open=window.normalOpen; delete window.normalOpen }")
        stage = open_stage()
        full = "!!(document.fullscreenElement||document.webkitFullscreenElement)"
        if stage.evaluate("!!(document.fullscreenEnabled||document.webkitFullscreenEnabled)"):
            if not stage.evaluate(full):
                stage.keyboard.press("f")
            expect(stage.locator("#crewFullscreen")).to_have_text("退出全屏")
            stage.keyboard.press("f")
            expect(stage.locator("#crewFullscreen")).to_have_text("进入全屏")
            stage.locator("canvas").dblclick()
            expect(stage.locator("#crewFullscreen")).to_have_text("退出全屏")
        snap(lab, "operator")
        lab.click("#play")
        expect(lab.locator("#phase")).to_have_text("等待导演 GO", timeout=8000)
        before = signature(stage)
        lab.click("#play")
        expect(lab.locator('[data-clip=light]')).to_have_attribute("data-on", "true")
        lab.click("#pause")
        expect(lab.locator("#phase")).to_have_text("暂停")
        frozen = signature(stage)
        assert frozen != before
        stage.wait_for_timeout(270)
        assert signature(stage) == frozen
        snap(stage, "light")
        close_stage(stage, project.click)
        expect(lab.locator("#phase")).to_have_text("暂停")
        stage = open_stage()
        close_stage(stage, lab.locator("#stop").click)
        expect(lab.locator("#title")).to_have_text(original)
        stage = open_stage()
        close_stage(stage, lab.reload)
        expect(lab.locator("#play")).to_be_enabled()
        assert not errors, errors
        print("PASS stage only, blocked popup, fullscreen, director GO, pause, stop and reload")
    finally:
        ctx.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("html", type=Path)
    cli.add_argument("--engine", choices=("chromium", "webkit"), default="chromium")
    cli.add_argument("--out", type=Path)
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = getattr(pw, args.engine).launch()
        try:
            exercise(browser, args.html, args.out)
        finally:
            browser.close()
