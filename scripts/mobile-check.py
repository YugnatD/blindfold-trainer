#!/usr/bin/env python3
"""Checks the app at phone width (390 px) in a headless Chromium.

For each situation (home, execution, training):
  - measures: horizontal overflow, touch targets that are too small, cube properly pinned at the top when scrolling;
  - saves two screenshots: the full page, and the screen after scrolling.

Usage: python3 scripts/mobile-check.py [screenshots_folder]
By default the screenshots go to ~/blind-mobile-check (a snap-installed Chromium can only write inside your home
folder). The server only exists while measuring: nothing is left running in the background.
"""
import functools, http.server, json, os, re, socket, subprocess, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/blind-mobile-check')
os.makedirs(OUT, exist_ok=True)

WRAPPER = """<!doctype html><meta charset=utf-8><body style="margin:0;overflow:hidden">
<iframe id=f src="/web/" style="width:390px;height:__H__px;border:0;display:block"></iframe>
<pre id=out style="display:none">…</pre><script>
const q = new URLSearchParams(location.search), state = q.get('state') || 'idle', scrolled = q.get('mode') === 'scrolled';
const f = document.getElementById('f');
f.onload = () => setTimeout(() => {
  const d = f.contentDocument, w = f.contentWindow;
  const click = (id) => d.getElementById(id).click();
  if (state === 'exec') click('btnStart');
  if (state === 'train') { click('tabTrain'); click('trNext'); }
  setTimeout(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width && r.height && cs.display !== 'none' && cs.visibility !== 'hidden'; };
    const small = [];
    d.querySelectorAll('button, summary, select, input:not([type=checkbox]), label, input[type=checkbox]').forEach((e) => {
      if (!vis(e)) return;
      const r = e.getBoundingClientRect();
      const box = e.matches('input[type=checkbox]') ? e.closest('label')?.getBoundingClientRect() ?? r : r; // a checkbox is tapped through its label
      if (box.height < 38 || box.width < 38) small.push((e.id || e.className || e.tagName) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height));
    });
    const over = [];
    d.querySelectorAll('body *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && vis(e) && r.right > w.innerWidth + 1 && over.length < 6) over.push((e.id || e.className || e.tagName) + ' right=' + Math.round(r.right) + ' width=' + Math.round(r.width)); });
    w.scrollTo(0, 600);
    setTimeout(() => {
      const de = d.documentElement, wrap = d.getElementById('cubeWrap').getBoundingClientRect();
      const banner = d.getElementById(state === 'train' ? 'trBanner' : 'banner').getBoundingClientRect();
      const res = {
        state: state, width: w.innerWidth, scrollWidth: de.scrollWidth, overflowsHorizontally: de.scrollWidth > w.innerWidth + 1,
        pageHeight: de.scrollHeight, scrolled: Math.round(w.scrollY),
        cubePinnedAtTopAfterScroll: Math.abs(wrap.top) < 1 && wrap.height > 100, cubeHeight: Math.round(wrap.height),
        bannerVisibleWithoutScrolling: banner.top >= 0 && banner.bottom <= w.innerHeight,
        smallTouchTargets: small.slice(0, 12), smallTouchTargetCount: small.length,
        focusMode: d.body.dataset.mode, tab: d.body.dataset.tab, overflowingElements: over,
      };
      if (!scrolled) w.scrollTo(0, 0);
      document.getElementById('out').textContent = JSON.stringify(res);
    }, 300);
  }, 600);
}, 1500);
</script>"""


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.startswith('/__check.html'):
            h = re.search(r'h=(\d+)', self.path)
            body = WRAPPER.replace('__H__', h.group(1) if h else '844').encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()


s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
server = http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()

BASE = ['chromium', '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
        '--virtual-time-budget=9000']
ok = True
try:
    for state in ('idle', 'exec', 'train'):
        url = f'http://127.0.0.1:{port}/__check.html?state={state}'
        # measurements (phone window, 390 x 844)
        r = subprocess.run(BASE + ['--window-size=500,844', '--dump-dom', url + '&mode=scrolled&h=844'], capture_output=True, text=True, timeout=120)
        m = re.search(r'<pre id="out"[^>]*>(.*?)</pre>', r.stdout, re.S)
        if not m or m.group(1).strip() == '…':
            print(state, ': no measurement', r.stderr[-300:]); ok = False; continue
        res = json.loads(m.group(1))
        print(json.dumps(res, ensure_ascii=False, indent=1))
        # screenshots: screen after scrolling, and full page
        subprocess.run(BASE + ['--window-size=500,844', f'--screenshot={OUT}/{state}-scrolled-screen.png', url + '&mode=scrolled&h=844'], capture_output=True, timeout=120)
        subprocess.run(BASE + ['--window-size=500,2400', f'--screenshot={OUT}/{state}-full-page.png', url + '&h=2400'], capture_output=True, timeout=120)
finally:
    server.shutdown()
print('screenshots in', OUT)
sys.exit(0 if ok else 1)
