#!/usr/bin/env python3
"""Generates the README screenshots (docs/screenshots/*.png) with a headless Chromium.

The screenshots start from a fixed scramble and scripted actions (apply the scramble, start the execution, make the
first moves, start a training case...), so they are reproducible.

Usage: python3 scripts/screenshots.py
A snap-installed Chromium can only write inside your home folder: the images are first written to
~/blindfold-shots-tmp, copied to docs/screenshots, then the temporary folder is deleted.
The server only exists while the script runs (nothing is left running in the background).
"""
import http.server, json, os, shutil, socket, subprocess, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEST = os.path.join(ROOT, 'docs', 'screenshots')
TMP = os.path.expanduser('~/blindfold-shots-tmp')

# Scramble from the example on jperm.net/bld, to get a representative memo.
SCRAMBLE = "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U"

WRAPPER = """<!doctype html><meta charset=utf-8>
<style>
  html, body { margin: 0; height: 100%; }
  body.desktop iframe { width: 100vw; height: 100vh; border: 0; display: block; }
  body.phones { background: linear-gradient(135deg, #dfe4ec, #f4f6fa); display: flex; gap: 44px; justify-content: center; align-items: center; }
  .phone { border: 9px solid #15171b; border-radius: 34px; overflow: hidden; box-shadow: 0 14px 38px rgba(20,30,50,.35); background: #fff; }
  .phone iframe { width: 390px; height: 800px; border: 0; display: block; }
</style>
<body class="__KIND__">__FRAMES__
<script>
const SCRAMBLE = __SCRAMBLE__;
const SHOT = new URLSearchParams(location.search).get('shot');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = [...document.querySelectorAll('iframe')];
const ready = (f) => new Promise((res) => { const go = () => setTimeout(res, 1200); f.contentDocument?.readyState === 'complete' && f.contentDocument.getElementById('cube') ? go() : f.addEventListener('load', go); });

// --- helpers that drive the app the way a user would
const api = (f) => {
  const w = f.contentWindow, d = f.contentDocument, $ = (s) => d.querySelector(s);
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
  return {
    w, d, $,
    click: (s) => $(s).click(),
    setScramble: async () => { $('#scrambleInput').value = SCRAMBLE; $('#btnApply').click(); await sleep(400); },
    check: async (s, on) => { const e = $(s); if (e.checked !== on) { e.checked = on; fire(e, 'change'); } await sleep(100); },
    // a move like "R'" or "M2" -> key presses (lowercase = clockwise, Shift = counterclockwise, twice for a half turn)
    move: async (tok) => {
      const m = /^([A-Za-z]+)(2|')?$/.exec(tok.trim()); if (!m) return;
      const key = m[1][0].toLowerCase(), n = m[2] === '2' ? 2 : 1, prime = m[2] === "'";
      for (let i = 0; i < n; i++) { d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: prime ? key.toUpperCase() : key, shiftKey: prime, bubbles: true })); await sleep(260); }
    },
    chips: (s) => [...d.querySelectorAll(s + ' .chip')].map((c) => c.textContent),
  };
};

(async () => {
  await Promise.all(frames.map(ready));
  const [A, B] = frames.map(api);
  if (SHOT === 'blind') {
    await A.setScramble();
  } else if (SHOT === 'execution') {
    await A.setScramble();
    A.click('#btnStart'); await sleep(500);
    for (const t of A.chips('#steps').slice(0, 3)) await A.move(t);
  } else if (SHOT === 'training') {
    A.click('#tabTrain'); await sleep(300);
    await A.check('#trShowAlg', true);
    const jb = [...A.d.querySelectorAll('#trCases .trCase')].find((b) => b.textContent === 'Jb');
    jb.dispatchEvent(new A.w.MouseEvent('dblclick', { bubbles: true })); await sleep(500);
    for (const t of A.chips('#trSeq').slice(0, 7)) await A.move(t);
    await sleep(1200);
  } else if (SHOT === 'mobile') {
    // headless Chromium never reports a touch screen, so (pointer: coarse) does not match: hide the keyboard help by hand
    for (const X of [A, B]) { const st = X.d.createElement('style'); st.textContent = '.help.keys { display: none; }'; X.d.head.appendChild(st); }
    // left phone: execution; right phone: training
    await A.setScramble();
    A.click('#btnStart'); await sleep(500);
    for (const t of A.chips('#steps').slice(0, 2)) await A.move(t);
    A.w.scrollTo(0, 330);
    B.click('#tabTrain'); await sleep(300);
    await B.check('#trShowAlg', true);
    const ua = [...B.d.querySelectorAll('#trCases .trCase')].find((b) => b.textContent === 'Ua');
    ua.dispatchEvent(new B.w.MouseEvent('dblclick', { bubbles: true })); await sleep(400);
    for (const t of B.chips('#trSeq').slice(0, 3)) await B.move(t);
    // scroll so the case chips, banner, timer and algorithm sit just under the pinned cube
    B.w.scrollTo(0, B.$('#trCases').getBoundingClientRect().top + B.w.scrollY - 235);
  }
  await sleep(800);
  document.title = 'ready';
})();
</script>"""


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.startswith('/__shot.html'):
            phones = 'shot=mobile' in self.path
            frames = ('<div class="phone"><iframe src="/web/?a=1"></iframe></div>' * 2) if phones else '<iframe src="/web/"></iframe>'
            body = (WRAPPER.replace('__KIND__', 'phones' if phones else 'desktop').replace('__FRAMES__', frames)
                    .replace('__SCRAMBLE__', json.dumps(SCRAMBLE))).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()


def main():
    if not shutil.which('chromium'):
        sys.exit('Chromium not found (sudo snap install chromium).')
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    os.makedirs(TMP, exist_ok=True)
    os.makedirs(DEST, exist_ok=True)
    # (name, window size, scale, virtual-time budget in ms). The budget is how long the page "lives" before the capture.
    # For the training shot it must end soon after the scripted moves: the case timer keeps running until the capture.
    shots = [
        ('blind', '1280,1000', 2, 15000),
        ('execution', '1280,1000', 2, 15000),
        ('training', '1280,1000', 2, 7500),
        ('mobile', '960,900', 2, 8500),
    ]
    ok = True
    try:
        for name, size, scale, budget in shots:
            out = os.path.join(TMP, f'{name}.png')
            r = subprocess.run(
                ['chromium', '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
                 f'--force-device-scale-factor={scale}', f'--virtual-time-budget={budget}', f'--window-size={size}',
                 f'--screenshot={out}', f'http://127.0.0.1:{port}/__shot.html?shot={name}'],
                capture_output=True, text=True, timeout=180)
            if os.path.exists(out):
                shutil.copy(out, os.path.join(DEST, f'{name}.png'))
                print(f'{name}.png  {os.path.getsize(out) // 1024} KB')
            else:
                ok = False
                print(f'{name}: failed', r.stderr[-300:])
    finally:
        server.shutdown()
        shutil.rmtree(TMP, ignore_errors=True)
    print('screenshots in', DEST)
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
