"""Record a silent lead-in, a short calibration pulse and a held visual tail.
Run with Playwright, ffmpeg and ffprobe. All programme data is synthetic.
"""
import argparse
from array import array
import base64
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[1] / 'web'
ORIGIN = 'http://127.0.0.1:8775/'
MODULES = {'api.js', 'score.js', 'run/graph.js', 'run/program-output.js', 'run/program-archive.js'}


def serve(route):
    url = route.request.url
    if url == ORIGIN:
        route.fulfill(content_type='text/html', body='<button>Record</button><canvas width="320" height="180"></canvas>')
    elif url.startswith(ORIGIN) and url[len(ORIGIN):] in MODULES:
        route.fulfill(content_type='text/javascript', path=WEB / url[len(ORIGIN):])
    else:
        route.abort()


def record(page, mode):
    page.route('**/*', serve)
    page.goto(ORIGIN)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.evaluate("""async mode=>{
      const {Events}=await import('/run/graph.js')
      const {programOutput}=await import('/run/program-output.js')
      const {programArchive}=await import('/run/program-archive.js')
      document.querySelector('button').onclick=async()=>{
        try{
          const ac=new AudioContext({sampleRate:48000})
          await ac.resume()
          const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
          const show={ready:true},bus=ac.createGain()
          const paint=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,320,180)}
          const relief=programOutput(canvas,()=>({bus,show,ac}),()=>{})
          const run={graph:{doc:{revision:7}},bus:new Events()}
          const archive=programArchive(run,{relief})
          const state=archive.state
          if(!state.supported)throw Error('No programme recorder')
          const tick=kind=>run.bus.fire(kind,{show:0,at:0})
          let pulse
          if(mode==='pulse'){
            const buffer=ac.createBuffer(1,14400,48000)
            const data=buffer.getChannelData(0)
            for(let i=0;i<data.length;i++)data[i]=i%64 < 32 ? .12 : -.12
            pulse=ac.createBufferSource()
            pulse.buffer=buffer
            pulse.connect(bus)
          }
          state.auto=true
          tick('showStart')
          paint('#e53231')
          if(pulse)pulse.start(ac.currentTime+.72)
          await new Promise(resolve=>setTimeout(resolve,1350))
          paint('#284fdf')
          await new Promise(resolve=>setTimeout(resolve,1210))
          tick('stop')
          while(state.phase==='stopping')await new Promise(resolve=>setTimeout(resolve,25))
          if(!state.blob)throw Error(state.message)
          const summary=archive.summary()
          if(summary.revision!==7||summary.events.length!==2||summary.partial)throw Error('Missing operation log')
          const bytes=new Uint8Array(await state.blob.arrayBuffer())
          let binary=''
          for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768))
          await ac.close()
          window.result={duration:state.elapsed/1000,ext:state.extension,data:btoa(binary)}
        }catch(e){window.result={error:String(e)}}
      }
    }""", mode)
    page.locator('button').click()
    page.wait_for_function('!!window.result', timeout=12000)
    assert not errors, errors
    result = page.evaluate('window.result')
    assert 'error' not in result, result.get('error')
    return result


def packets(path, elapsed):
    probe = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries',
        'stream=index,codec_type:packet=stream_index,pts_time,duration_time', '-of', 'json', path]))
    spans = {}
    for stream in probe['streams']:
        group = [p for p in probe['packets'] if p['stream_index'] == stream['index'] and 'pts_time' in p]
        name = stream['codec_type']
        first = min(float(p['pts_time']) for p in group)
        last = max(float(p['pts_time']) + float(p.get('duration_time', 0)) for p in group)
        spans[name] = [round(first, 3), round(last, 3)]
        # Held images get a 500 ms heartbeat. No cropping the tail after a cut.
        tolerance = .65 if name == 'video' else .32
        assert -.2 < first < tolerance and abs(last - elapsed) < tolerance, (name, elapsed, spans)
    assert set(spans) == {'audio', 'video'}
    return spans


def verify(path, elapsed, mode):
    spans = packets(path, elapsed)
    decode = ['ffmpeg', '-v', 'error', '-i', path]
    audio = array('h', subprocess.check_output(decode + [
        '-vn', '-ac', '1', '-ar', '16000', '-af', 'asetpts=N/SR/TB', '-f', 's16le', '-']))
    if sys.byteorder != 'little':
        audio.byteswap()
    assert abs(len(audio) / 16000 - elapsed) < .32, (len(audio), elapsed)
    peak = max(map(abs, audio))
    if mode == 'pulse':
        assert peak > 1000 and max(map(abs, audio[:6400])) < 30 and max(map(abs, audio[-12000:])) < 30
        starts = next(i for i, v in enumerate(audio) if abs(v) > 1000) / 16000
        assert .48 < starts < .94, starts
    else:
        assert peak < 30, peak
    frames = subprocess.check_output(decode + ['-an', '-vf', 'fps=10,scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
    assert frames[0] > 150 and frames[-1] > 150 and frames[-3] < 100, list(frames[:3] + frames[-3:])
    print('PASS', mode, 'seconds', round(elapsed, 3), 'tracks', spans, 'peak', peak, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=['chromium', 'webkit'], default='chromium')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        browser = getattr(p, args.engine).launch()
        try:
            for mode in ['silent', 'pulse']:
                page = browser.new_page(service_workers='block')
                result = record(page, mode)
                page.close()
                path = Path(tmp) / (mode + result['ext'])
                path.write_bytes(base64.b64decode(result['data']))
                verify(path, result['duration'], mode)
        finally:
            browser.close()


if __name__ == '__main__':
    main()
