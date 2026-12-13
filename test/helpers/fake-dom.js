// Minimal fake DOM to test web/app.js without a browser.
// Importing this module installs `document` globally; import it BEFORE web/app.js.

export const all = []; // all created elements (elements removed from the tree are marked `detached`)
const registry = new Map(); // "#id" -> element
export const docListeners = {};

const detach = (n) => {
  if (typeof n === 'object') { n.detached = true; n.children.forEach(detach); }
};

class FakeEl {
  constructor(tag) {
    this.tag = tag; this.children = []; this.style = {}; this.dataset = {}; this.listeners = {};
    this._text = ''; this._cls = new Set(); this.value = ''; this.checked = false; this.disabled = false; this.open = false;
    this.classList = {
      toggle: (n, force) => { const on = force ?? !this._cls.has(n); on ? this._cls.add(n) : this._cls.delete(n); return on; },
      add: (n) => this._cls.add(n),
      remove: (n) => this._cls.delete(n),
      contains: (n) => this._cls.has(n),
    };
    all.push(this);
  }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  append(...n) { this.children.push(...n); }
  appendChild(n) { this.children.push(n); return n; }
  replaceChildren(...n) { this.children.forEach(detach); this.children = n; this._text = ''; } // like a real DOM: the text is cleared too
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  scrollIntoView() {}
  click() { return Promise.all((this.listeners.click ?? []).map((f) => f({ target: this }))); }
}

const bySelector = (sel) => {
  if (sel.startsWith('#')) {
    if (!registry.has(sel)) registry.set(sel, new FakeEl('div'));
    return [registry.get(sel)];
  }
  const classes = sel.split('.').filter(Boolean);
  return all.filter((e) => !e.detached && classes.every((c) => e._cls.has(c)));
};

globalThis.document = {
  body: new FakeEl('body'),
  querySelector: (s) => bySelector(s)[0] ?? null,
  querySelectorAll: (s) => bySelector(s),
  createElement: (t) => new FakeEl(t),
  addEventListener: (t, f) => { (docListeners[t] ??= []).push(f); },
};

export const $ = (s) => document.querySelector(s);

export const key = (k, shift = false) =>
  docListeners.keydown.forEach((f) => f({ key: k, shiftKey: shift, target: { tagName: 'BODY' }, preventDefault() {} }));

/** Simulates typing a move {base, amt} (w + face for wide moves, Shift for counter-clockwise). */
export const press = (m) => {
  const reps = m.amt === 2 ? 2 : 1;
  for (let i = 0; i < reps; i++) {
    if (m.base.endsWith('w')) key('w');
    const k = m.base[0].toLowerCase();
    key(m.amt === 3 ? k.toUpperCase() : k, m.amt === 3);
  }
};
