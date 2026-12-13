import { Cube, FACES, FACE_MOVES, parseAlg, algToString, simplifyAlg, invertAlg, moveToString, TYPE_OF, STICKERS } from '../src/cube.js';
import { BldSolver, describeAlg, formatDescription } from '../src/bld.js';
import { presets } from '../src/presets.js';
import { Tracker } from '../src/tracker.js';
import { GROUPS, buildCase, Stats, pickCase } from '../src/trainer.js';
import { deriveMoves } from '../src/giiker.js';
import { sound } from './sound.js';
import { GiikerConnection, bluetoothSupported, explainError } from './bluetooth.js';
import { CUBIE_POSITIONS, cubieKey, cubieTransform, plateTransform, stickerLocalTransform, moveAnimation, cubieAnimTransform } from '../src/view3d.js';

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ------------------------------------------------------------------ state

const S = {
  cube: Cube.solved(),
  solver: null,
  plan: null,
  tracker: null,
  mode: 'free', // free | exec | record
  hist: [],
  rec: [],
  wide: false,
  stepRanges: [],
  opts: { letters: true, blind: false, hints: true, view3d: true, anim: true, sound: true },
  wrongAt: 0, // time when the cube left the expected sequence (0 = on track)
  tab: 'bld', // 'bld' | 'train'
  bt: null, // {conn, synced}
};

function store(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } }
function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }

function setStatus(msg, isErr = false) {
  const s = $('#status');
  s.textContent = msg;
  s.className = isErr ? 'err' : '';
}

// ------------------------------------------------------------------ configuration

const DEFAULT_PRESET = 'tPerm';
const presetFields = (name) => {
  const p = presets[name];
  return {
    preset: name,
    edgeBuf: p.edges.buffer, edgeAlg: p.edges.alg, edgeSetup: (p.edges.setupBases ?? []).join(' '),
    cornerBuf: p.corners.buffer, cornerAlg: p.corners.alg, cornerSetup: (p.corners.setupBases ?? []).join(' '),
  };
};
const DEFAULT_CFG = { ...presetFields(DEFAULT_PRESET), parity: 'preset', parityAlg: '', lettering: '' };
// Saved settings: ignored if they come from a preset that no longer exists (older versions)
const storedCfg = load('bld-cfg', {});
let cfg = presets[storedCfg.preset] || storedCfg.preset === 'custom' ? { ...DEFAULT_CFG, ...storedCfg } : { ...DEFAULT_CFG };

function cfgToFields() {
  $('#cfgPreset').value = cfg.preset;
  $('#cfgEdgeBuf').value = cfg.edgeBuf; $('#cfgEdgeAlg').value = cfg.edgeAlg; $('#cfgEdgeSetup').value = cfg.edgeSetup;
  $('#cfgCornerBuf').value = cfg.cornerBuf; $('#cfgCornerAlg').value = cfg.cornerAlg; $('#cfgCornerSetup').value = cfg.cornerSetup;
  $('#cfgParity').value = cfg.parity; $('#cfgParityAlg').value = cfg.parityAlg;
  $('#cfgLettering').value = cfg.lettering;
}
function fieldsToCfg() {
  cfg = {
    preset: $('#cfgPreset').value,
    edgeBuf: $('#cfgEdgeBuf').value.trim(), edgeAlg: $('#cfgEdgeAlg').value.trim(), edgeSetup: $('#cfgEdgeSetup').value.trim(),
    cornerBuf: $('#cfgCornerBuf').value.trim(), cornerAlg: $('#cfgCornerAlg').value.trim(), cornerSetup: $('#cfgCornerSetup').value.trim(),
    parity: $('#cfgParity').value, parityAlg: $('#cfgParityAlg').value.trim(),
    lettering: $('#cfgLettering').value.trim(),
  };
}

/** "L D M E" -> ['L','D','M','E'] (empty = all moves); rejects an unknown move name. */
function parseBases(text) {
  const list = text.split(/[\s,]+/).filter(Boolean);
  if (!list.length) return undefined;
  return list.map((b) => parseAlg(b)[0].base);
}

function solverConfig() {
  const presetParity = presets[cfg.preset]?.parity ?? 'auto';
  const parity = { preset: presetParity, auto: 'auto', none: null, custom: cfg.parityAlg || null }[cfg.parity];
  return {
    edges: { buffer: cfg.edgeBuf, alg: cfg.edgeAlg, setupBases: parseBases(cfg.edgeSetup) },
    corners: { buffer: cfg.cornerBuf, alg: cfg.cornerAlg, setupBases: parseBases(cfg.cornerSetup) },
    parity,
    lettering: cfg.lettering ? JSON.parse(cfg.lettering) : undefined,
  };
}

function buildSolver() {
  try {
    const solver = new BldSolver(solverConfig());
    S.solver = solver;
    store('bld-cfg', cfg);
    const L = (t) => solver.lettering.letter(solver.types[t].bufferLoc);
    const T = (t) => solver.lettering.letter(solver.types[t].target);
    const info = [];
    for (const [type, name] of [['edge', 'Edges'], ['corner', 'Corners']]) {
      const t = solver.types[type];
      info.push(`${name}: buffer ${L(type)}, algorithm target ${T(type)}${t.rotation ? ` (rotated algorithm: ${t.rotation})` : ''}`);
      info.push(`  ${algToString(t.tokens)}`);
    }
    const un = solver.unreachable;
    if (un.edge.length || un.corner.length) info.push(`⚠ letters without a setup move: edges ${un.edge.join('') || '—'}, corners ${un.corner.join('') || '—'}`);
    $('#solverInfo').textContent = info.join('\n');
    setStatus('Settings applied');
    return true;
  } catch (e) {
    setStatus(`Invalid settings: ${e.message}`, true);
    $('#solverInfo').textContent = e.message;
    return false;
  }
}

// ------------------------------------------------------------------ virtual cube

const ORIGIN = { U: [3, 0], L: [0, 3], F: [3, 3], R: [6, 3], B: [9, 3], D: [3, 6] };
const stickerEls = [];
function buildCube() {
  const host = $('#cube');
  for (let i = 0; i < 54; i++) {
    const fi = Math.floor(i / 9), r = Math.floor((i % 9) / 3), c = i % 3;
    const [cx, cy] = ORIGIN[FACES[fi]];
    const d = el('div', 'st');
    d.style.gridColumn = cx + c + 1;
    d.style.gridRow = cy + r + 1;
    stickerEls.push(d);
    host.appendChild(d);
  }
}

// ---- 3D view: each sticker is placed by its geometry (piece position + face normal).
// CSS axes: x right, y DOWN, z toward the viewer; the engine's: y up.
const sticker3d = [];
const cubieEls = new Map(); // "x,y,z" -> element
const view = { rx: -26, ry: -38 };

function applyView() {
  $('#scene').style.transform = `rotateX(${view.rx}deg) rotateY(${view.ry}deg)`;
}

// Each little piece is a real block: 6 black faces + its inlaid stickers. A layer that
// turns therefore carries its whole pieces (black sides included) instead of floating stickers.
function build3D() {
  const scene = $('#scene');
  for (const pos of CUBIE_POSITIONS) {
    const c = el('div', 'cubie');
    c.style.transform = cubieTransform(pos);
    for (const f of FACES) {
      const plate = el('div', 'plate');
      plate.style.transform = plateTransform(f);
      c.appendChild(plate);
    }
    cubieEls.set(cubieKey(pos), c);
    scene.appendChild(c);
  }
  for (let i = 0; i < 54; i++) {
    const st = STICKERS[i];
    const d = el('div', 'st s3');
    d.dataset.f = st.face;
    d.style.transform = stickerLocalTransform(st.face);
    sticker3d.push(d);
    cubieEls.get(cubieKey(st.pos)).appendChild(d);
  }
  applyView();

  const host = $('#view3d');
  let drag = null;
  host.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; host.setPointerCapture?.(e.pointerId); });
  host.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.ry += (e.clientX - drag.x) * 0.5;
    // with a finger, vertical dragging scrolls the page (touch-action: pan-y): we only rotate horizontally
    if (e.pointerType !== 'touch') view.rx = Math.max(-90, Math.min(90, view.rx - (e.clientY - drag.y) * 0.5));
    drag = { x: e.clientX, y: e.clientY };
    applyView();
  });
  const end = () => { drag = null; };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
  host.addEventListener('dblclick', resetView);
}

function resetView() {
  view.rx = -26; view.ry = -38;
  applyView();
}

// ---- animation: queue of turns; the longer the queue, the faster we play.
const CAN_ANIM = typeof window !== 'undefined';
const animQueue = [];
let anim = null;
let shown = Cube.solved(); // state shown by the 3D view (lags behind S.cube during an animation)

function resetCubieTransforms(cubies) {
  for (const pos of cubies) {
    const c = cubieEls.get(cubieKey(pos));
    c.style.transition = 'none';
    c.style.transform = cubieTransform(pos);
  }
}

function pumpAnim() {
  if (anim || !animQueue.length) return;
  const item = animQueue.shift();
  const a = moveAnimation(item.token);
  shown = item.before;
  paintAll(sticker3d, shown);
  resetCubieTransforms(a.cubies);
  void $('#scene').offsetWidth; // force a reflow before starting the transition
  const ms = Math.max(55, Math.round(a.ms / (1 + animQueue.length * 0.8)));
  for (const pos of a.cubies) {
    const c = cubieEls.get(cubieKey(pos));
    c.style.transition = `transform ${ms}ms cubic-bezier(.3,.6,.25,1)`;
    c.style.transform = cubieAnimTransform(a, pos);
  }
  anim = { cubies: a.cubies, timer: setTimeout(() => endAnim(item), ms + 25) };
}

function endAnim(item) {
  resetCubieTransforms(anim.cubies);
  anim = null;
  shown = item.after;
  if (animQueue.length) pumpAnim();
  else { shown = displayCube(); paintAll(sticker3d, shown); }
}

/** Cuts any running animation and shows the current state right away. */
function resetAnim() {
  animQueue.length = 0;
  if (anim) { clearTimeout(anim.timer); resetCubieTransforms(anim.cubies); anim = null; }
  shown = displayCube();
  paintAll(sticker3d, shown);
}

function queueAnim(token, before, after) {
  if (!CAN_ANIM || !S.opts.view3d || !S.opts.anim) return;
  animQueue.push({ token, before, after });
  pumpAnim();
}

/**
 * The cube to display. During execution, it is the cube as you hold it: after a slice (M, E) a connected cube
 * reports relative to its centers, and the tracker knows by how much it is rotated.
 */
function displayCube() {
  return activeTracker()?.spatial ?? S.cube;
}

/** The tracker driving the display: the BLD execution one, or the current training case's. */
function activeTracker() {
  if (S.mode === 'exec') return S.tracker;
  if (S.mode === 'train' && (T.phase === 'scramble' || T.phase === 'solve')) return T.tracker;
  return null;
}

function currentStep() {
  if (S.mode !== 'exec' || !S.plan || !S.tracker) return null;
  const si = S.tracker.currentTag?.si;
  return si == null ? null : S.plan.steps[si];
}

function paintAll(list, cube) {
  const tgt = currentStep()?.loc ?? -1;
  const bufs = S.solver ? [S.solver.types.edge.bufferLoc, S.solver.types.corner.bufferLoc] : [];
  for (let i = 0; i < 54; i++) {
    const d = list[i];
    d.dataset.c = cube.s[i];
    d.textContent = S.opts.letters && TYPE_OF[i] !== 'center' && S.solver ? S.solver.lettering.letterOfLoc[i] ?? '' : '';
    d.classList.toggle('buf', bufs.includes(i));
    d.classList.toggle('tgt', i === tgt && !S.tracker?.done);
  }
}

function renderCube() {
  paintAll(stickerEls, displayCube());
  if (anim || animQueue.length) paintAll(sticker3d, shown); // during an animation, the 3D view keeps the state it is showing
  else { shown = displayCube(); paintAll(sticker3d, shown); }
  document.body.classList.toggle('blind', S.opts.blind);
  document.body.classList.toggle('v3d', S.opts.view3d);
}

// ------------------------------------------------------------------ moves

function doMove(token, { undo = false } = {}) {
  const prev = S.cube;
  S.cube = S.cube.apply([token]);
  let show = { token, before: prev, after: S.cube };
  if (undo) S.hist.pop(); else S.hist.push(token);
  if (S.mode === 'record') {
    if (undo) S.rec.pop(); else S.rec.push(token);
    renderRecorder();
  }
  if (S.mode === 'exec') {
    S.tracker.move(token);
    checkError(S.tracker);
    show = S.tracker.lastDisplay; // in the orientation the cube is held (null token = no animation, direct display)
    if (S.tracker.onTrack) S.wrongAt = 0;
    else if (!S.wrongAt) {
      S.wrongAt = Date.now();
      if (S.bt) setTimeout(render, WRONG_DELAY_MS + 30); // the error is only shown if it lasts
    }
  } else if (activeTracker()) {
    const res = T.tracker.move(token);
    show = T.tracker.lastDisplay;
    trainOnMove(res);
  }
  if (show.token) queueAnim(show.token, show.before, show.after);
  render();
}

function undoMove() {
  const last = S.hist[S.hist.length - 1];
  if (last) doMove(invertAlg([last])[0], { undo: true });
}

// With a connected cube, a slice (M, E) arrives in two packets: between them, the state is not yet the expected
// one. So we only show "wrong move" if the deviation lasts longer than this delay.
const WRONG_DELAY_MS = 350;

// Error buzzer. We buzz on every NEW wrong move (not once per error), so that with your eyes closed you
// know you are digging deeper; it goes quiet as soon as you are back on track. With a connected cube, a slice arrives in
// two packets (wrong state in between): so we wait for the deviation to last, as for the red display.
const feedback = { buzzedLen: 0, timer: null };
function resetFeedback() {
  clearTimeout(feedback.timer);
  feedback.buzzedLen = 0;
}
function checkError(tracker) {
  if (tracker.onTrack) { resetFeedback(); return; }
  const fire = () => {
    if (!tracker.onTrack && tracker.wrong.length > feedback.buzzedLen) {
      feedback.buzzedLen = tracker.wrong.length;
      if (S.opts.sound) sound.buzz();
    }
  };
  if (S.bt) { clearTimeout(feedback.timer); feedback.timer = setTimeout(fire, WRONG_DELAY_MS + 30); } else fire();
}

const KEY_FACE = { u: 'U', d: 'D', l: 'L', r: 'R', f: 'F', b: 'B' };
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.key === 'Backspace') { e.preventDefault(); undoMove(); return; }
  const k = e.key.toLowerCase();
  if (k === 'w') { e.preventDefault(); S.wide = true; setStatus('wide move: press a face key'); return; }
  let base = KEY_FACE[k] ?? ('mesxyz'.includes(k) && k.length === 1 ? (k === 'm' || k === 'e' || k === 's' ? k.toUpperCase() : k) : null);
  if (!base) return;
  e.preventDefault();
  if (S.wide && KEY_FACE[k]) base += 'w';
  S.wide = false;
  setStatus('');
  doMove({ base, amt: e.shiftKey ? 3 : 1 });
});

function buildMoveButtons() {
  // the 12 face moves are always visible; wide moves, slices and rotations are collapsed (useful on a phone)
  const groups = [
    [$('#moveButtons'), [['U', "U'", 'D', "D'", 'L', "L'"], ['R', "R'", 'F', "F'", 'B', "B'"]]],
    [$('#moveButtonsMore'), [['Uw', "Uw'", 'Dw', "Dw'", 'Lw', "Lw'"], ['Rw', "Rw'", 'Fw', "Fw'", 'Bw', "Bw'"],
      ['M', "M'", 'E', "E'", 'S', "S'"], ['x', "x'", 'y', "y'", 'z', "z'"]]],
  ];
  for (const [host, rows] of groups) {
    for (const row of rows) for (const name of row) {
      const b = el('button', null, name);
      b.addEventListener('click', () => doMove(parseAlg(name)[0]));
      host.appendChild(b);
    }
  }
  // large screen: everything visible; phone: collapsed
  $('#moreMoves').open = typeof matchMedia !== 'function' || matchMedia('(min-width: 701px)').matches;
}

// ------------------------------------------------------------------ scramble / memo

function randomScramble(n = 22) {
  const out = [];
  let last = '', prev = '';
  const opp = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' };
  while (out.length < n) {
    const f = FACE_MOVES[Math.floor(Math.random() * 6)];
    if (f === last || (opp[f] === last && f === prev)) continue;
    prev = last; last = f;
    out.push(f + ['', '2', "'"][Math.floor(Math.random() * 3)]);
  }
  return out.join(' ');
}

function computePlan() {
  if (!S.solver) return;
  try {
    S.plan = S.solver.plan(S.cube);
  } catch (e) {
    S.plan = null;
    setStatus(`Cannot compute: ${e.message}`, true);
  }
  if (S.mode !== 'train') S.mode = 'free';
  S.tracker = null;
}

function newState(scrambleStr) {
  try {
    S.cube = Cube.solved().apply(scrambleStr);
  } catch (e) {
    setStatus(`Invalid scramble: ${e.message}`, true);
    return;
  }
  resetAnim();
  S.hist = [];
  setStatus('');
  computePlan();
  render();
}

function renderMemo() {
  const m = S.plan?.memo;
  const pairs = (host, p) => { host.replaceChildren(...(p ? p.split(' ').map((x) => el('span', null, x)) : [el('span', null, '—')])); };
  pairs($('#memoEdges'), m?.edges.pairs);
  pairs($('#memoCorners'), m?.corners.pairs);
  const par = $('#memoParity');
  par.replaceChildren(el('span', `tag${m?.parity ? ' yes' : ''}`, !m ? '—' : m.parity ? 'yes: odd edges and corners' : 'no'));
  const cyc = (name, mm) => mm.cycles.map((c) => `${name} ${{ buffer: 'from the buffer', cycle: 'new cycle', twist: 'twisted piece' }[c.kind]}: ${c.letters.join('') || '(nothing)'}`).join('\n');
  $('#memoCycles').textContent = m ? `${cyc('Edges', m.edges)}\n${cyc('Corners', m.corners)}${S.plan.warnings.length ? '\n⚠ ' + S.plan.warnings.join('\n⚠ ') : ''}` : '';
}

// ------------------------------------------------------------------ execution

function flatTokens() {
  return S.plan.steps.flatMap((st, si) => [
    ...st.setup.map((m) => ({ ...m, tag: { si, part: 'setup' } })),
    ...st.alg.map((m) => ({ ...m, tag: { si, part: st.phase === 'parity' ? 'parity' : 'swap' } })),
    ...st.undo.map((m) => ({ ...m, tag: { si, part: 'undo' } })),
  ]);
}

function renderSteps() {
  const ol = $('#steps');
  ol.replaceChildren();
  S.stepRanges = [];
  if (!S.plan) return;
  let g = 0;
  S.plan.steps.forEach((st, si) => {
    const li = el('li', 'step');
    li.dataset.si = si;
    li.append(el('span', 'letter', st.letter ?? '⇄'), el('span', 'phase', { edges: 'edges', corners: 'corners', parity: 'parity' }[st.phase]));
    const moves = el('span', 'moves');
    const start = g;
    const group = (cls, tokens, label) => {
      if (!tokens.length && cls !== 'swap') return;
      const grp = el('span', `grp ${cls}`);
      if (label) grp.append(el('span', 'swapLabel', label));
      const chips = el('span', 'chips');
      for (const t of tokens) {
        const c = el('span', 'chip', moveToString(t));
        c.dataset.g = g++;
        chips.append(c);
      }
      grp.append(chips);
      moves.append(grp);
    };
    group('setup', st.setup);
    group('swap', st.alg, st.phase === 'parity' ? 'parity' : 'swap');
    group('undo', st.undo);
    li.append(moves);
    ol.append(li);
    S.stepRanges.push([start, g]);
  });
}

function renderProgress() {
  const t = S.tracker;
  const { tokensDone, partial } = t ? t.progress : { tokensDone: 0, partial: false };
  const cur = t ? t.currentTag?.si : -1;
  document.querySelectorAll('.step').forEach((li) => {
    const si = +li.dataset.si;
    const [, end] = S.stepRanges[si];
    li.classList.toggle('cur', t && !t.done && si === cur);
    li.classList.toggle('done', !!t && tokensDone >= end);
  });
  document.querySelectorAll('.chip').forEach((c) => {
    const g = +c.dataset.g;
    c.classList.toggle('done', !!t && g < tokensDone);
    c.classList.toggle('cur', !!t && !t.done && g === tokensDone);
    c.classList.toggle('half', !!t && g === tokensDone && partial);
  });
  const curLi = document.querySelector('.step.cur');
  if (curLi) curLi.scrollIntoView({ block: 'nearest' });
}

function renderBanner() {
  const b = $('#banner');
  const t = S.tracker;
  b.className = 'banner';
  b.replaceChildren();
  if (S.mode !== 'exec' || !t) {
    b.textContent = S.plan
      ? S.plan.steps.length ? 'Memorize the memo, then press "Start".' : 'Nothing to do: the cube is already solved.'
      : 'Make a scramble, memorize, then start.';
    return;
  }
  const step = currentStep();
  if (t.done) {
    const ok = S.cube.isSolved();
    b.classList.add(ok ? 'ok' : 'bad');
    b.textContent = ok ? '✓ Done: the cube is solved!' : 'Sequence finished but the cube is not solved (cube rotation?).';
    return;
  }
  if (!t.onTrack && !(S.bt && Date.now() - S.wrongAt < WRONG_DELAY_MS)) {
    b.classList.add('bad');
    b.append('Wrong move. Fix it with:', el('span', 'big', algToString(t.correction)));
    return;
  }
  const n = S.plan.steps.indexOf(step) + 1;
  const what = step.letter ? `Letter ${step.letter}` : 'Parity';
  b.append(`${what}  (${n}/${S.plan.steps.length})`);
  if (S.opts.hints && t.next) b.append(el('span', 'big', moveToString(t.next)));
}

function startExec() {
  if (!S.solver) return;
  stopTrain();
  resetFeedback();
  S.cube = S.cube.normalizeOrientation(); // the plan assumes the cube is held white on top, green in front
  S.wrongAt = 0;
  computePlan(); // start again from the cube's current state
  if (!S.plan || !S.plan.steps.length) { render(); return; }
  if (!S.plan.verified) setStatus(`Warning: ${S.plan.warnings.join(' ')}`, true);
  S.tracker = new Tracker(S.cube, flatTokens());
  S.mode = 'exec';
  render();
}

function stopExec() {
  S.mode = 'free';
  S.tracker = null;
  render();
}

// ------------------------------------------------------------------ recorder

function renderRecorder() {
  const alg = algToString(simplifyAlg(S.rec));
  $('#recAlg').textContent = alg || (S.mode === 'record' ? '… make your moves' : '—');
}

function startRecord() {
  stopTrain();
  S.cube = Cube.solved();
  resetAnim();
  S.hist = [];
  S.rec = [];
  S.mode = 'record';
  S.tracker = null;
  $('#recOut').textContent = '';
  setStatus('Recording: cube reset');
  render();
}

function stopRecord() {
  if (S.mode !== 'record') return;
  S.mode = 'free';
  const alg = algToString(simplifyAlg(S.rec));
  if (!alg) { $('#recOut').textContent = 'No moves recorded.'; render(); return; }
  const d = describeAlg(alg);
  $('#recOut').textContent = formatDescription(d) + '\n\n' + (d.isPureSwap
    ? '→ a clean swap of a single pair of pieces.'
    : '→ effect more complex than a simple swap (see above).');
  setStatus('');
  render();
}

// ------------------------------------------------------------------ physical cube (Bluetooth)

function setBtState(text, on = false) {
  const e = $('#btState');
  e.textContent = text;
  e.className = `btState${on ? ' on' : ''}`;
  $('#btnBt').textContent = S.bt ? 'Disconnect' : '🔵 Connect the cube';
}

/** A packet from the physical cube: we derive the moves from it and replay them on the virtual cube. */
function onCubePacket(pkt) {
  if (!S.bt) return;
  if (!S.bt.synced) {
    S.bt.synced = true;
    S.cube = Cube.fromFacelets(pkt.facelets);
    resetAnim();
    S.hist = [];
    if (S.mode === 'exec') { S.mode = 'free'; S.tracker = null; }
    stopTrain();
    computePlan();
    rebuildAll();
    setStatus('Physical cube synchronized');
    return;
  }
  const r = deriveMoves(S.cube, pkt);
  if (r.resync) {
    // the cube changed in an unexplained way (missed moves): we align with its state
    S.cube = Cube.fromFacelets(pkt.facelets);
    resetAnim();
    S.hist = [];
    const wasExec = S.mode === 'exec' || S.mode === 'train';
    stopTrain();
    computePlan();
    rebuildAll();
    setStatus(wasExec ? 'Missed moves: execution stopped, cube resynchronized' : 'Cube resynchronized', wasExec);
    return;
  }
  r.moves.forEach((m) => doMove(m));
}

const btLogLines = [];
function btLog(line) {
  btLogLines.push(line);
  if (btLogLines.length > 400) btLogLines.shift();
  $('#btLog').textContent = btLogLines.join('\n');
}

async function toggleBluetooth() {
  if (S.bt) { S.bt.conn.disconnect(); S.bt = null; setBtState('disconnected'); return; }
  if (!bluetoothSupported()) {
    btLog(`Web Bluetooth is not available in this browser: ${typeof navigator !== 'undefined' ? navigator.userAgent : '?'}`);
    setStatus("Web Bluetooth is not available: use Chrome, Chromium or Edge (Firefox does not support it; on Linux enable chrome://flags/#enable-web-bluetooth).", true);
    return;
  }
  const conn = new GiikerConnection({
    onPacket: onCubePacket,
    onDisconnect: () => { if (S.bt?.conn === conn) { S.bt = null; setBtState('disconnected'); setStatus('Cube disconnected', true); } },
    onError: (e) => setStatus(`Unreadable packet: ${e.message}`, true),
    onStatus: (msg) => { setStatus(msg); setBtState('connecting…'); },
    onLog: btLog,
  });
  btLog(`──── new connection ${new Date().toLocaleTimeString()} ────`);
  $('#btLogCard').open = true;
  S.bt = { conn, synced: false };
  setBtState('connecting…');
  setStatus('Connecting… turn the cube regularly to keep it awake (if audio is playing on a Bluetooth headset, pause it while connecting)');
  try {
    await conn.connect();
    setBtState(`${conn.name} connected`, true);
    conn.battery().then((b) => { if (b != null && S.bt?.conn === conn) setBtState(`${conn.name} · battery ${b}%`, true); });
  } catch (e) {
    conn.disconnect();
    S.bt = null;
    setBtState('not connected');
    btLog(`FAILED: ${e?.name} — ${e?.message}`);
    setStatus(explainError(e), true);
  }
}

// ------------------------------------------------------------------ training (PLLs and BLD algorithms)

const trainStats = new Stats({ load: () => load('bld-train-stats', {}), save: (d) => store('bld-train-stats', d) });
const allIds = (g) => GROUPS[g].cases.map((c) => c.id);
const T = {
  group: 'pll', auf: true, showAlg: false, auto: true,
  sel: { pll: allIds('pll'), bld: allIds('bld') }, // cases included in the training
  phase: 'idle', // idle | scramble (physical cube: we put it in the case's state) | solve | done
  kase: null, tracker: null,
  t0: 0, ms: 0, mistakes: 0, wrongAt: 0, counted: false, revealed: false,
  timer: null, nextTimer: null, lastId: null,
};
const saveTrainOpts = () => store('bld-train', { group: T.group, auf: T.auf, showAlg: T.showAlg, auto: T.auto, sel: T.sel });
const fmtMs = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(2)} s`);
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function trainEntries() {
  return GROUPS[T.group].cases.filter((c) => T.sel[T.group].includes(c.id));
}

function stopTrain() {
  clearInterval(T.timer);
  clearTimeout(T.nextTimer);
  T.phase = 'idle';
  T.tracker = null;
  if (S.mode === 'train') S.mode = 'free';
}

const TABS = [['#tabBld', 'bld'], ['#tabTrain', 'train']];
function markTab(tab) {
  for (const [id, t] of TABS) $(id).setAttribute?.('aria-pressed', String(t === tab));
}

function setTab(tab) {
  S.tab = tab;
  document.body.dataset.tab = tab;
  markTab(tab);
  if (tab !== 'train' && S.mode === 'train') { stopTrain(); resetAnim(); }
  store('bld-tab', tab);
  render();
}

function beginSolve(prev = null) {
  T.phase = 'solve';
  resetFeedback();
  const t = new Tracker(S.cube, T.kase.solution.map((m) => ({ ...m })));
  if (prev) { t.frame = prev.frame; t.spatial = prev.spatial; } // the cube is already held in a given orientation
  T.tracker = t;
}

function trainNext(forceId = null) {
  clearInterval(T.timer);
  clearTimeout(T.nextTimer);
  const entries = trainEntries();
  if (!entries.length && !forceId) { stopTrain(); setStatus('Select at least one case', true); render(); return; }
  const id = forceId ?? pickCase(entries.map((e) => e.id), trainStats, Math.random, T.lastId);
  const entry = GROUPS[T.group].cases.find((e) => e.id === id);
  T.kase = buildCase(entry, { auf: T.auf && entry.auf !== false });
  Object.assign(T, { lastId: id, revealed: false, mistakes: 0, t0: 0, ms: 0, wrongAt: 0, counted: false });
  setStatus('');
  resetFeedback();
  if (S.mode === 'exec') { S.tracker = null; }
  S.mode = 'train';
  if (S.bt) {
    // physical cube: we cannot force a state on it. We have it perform the case's scramble, from the solved cube.
    if (!S.cube.isSolved()) {
      stopTrain();
      setStatus('Put the physical cube back in the solved state first', true);
      render();
      return;
    }
    T.phase = 'scramble';
    T.tracker = new Tracker(S.cube, T.kase.scramble.map((m) => ({ ...m })));
  } else {
    S.cube = T.kase.start; // virtual cube: we set the case's state directly
    S.hist = [];
    beginSolve();
    resetAnim();
  }
  render();
}

/** Called after every move while a case is in progress. */
function trainOnMove(res) {
  const t = T.tracker;
  checkError(t);
  if (T.phase === 'scramble') {
    if (res === 'done') { beginSolve(t); resetAnim(); }
    return;
  }
  if (T.phase !== 'solve') return;
  if (!T.t0) { T.t0 = nowMs(); T.timer = setInterval(updateTimer, 50); }
  if (t.onTrack) T.wrongAt = 0;
  else if (!T.wrongAt) {
    T.wrongAt = Date.now();
    T.counted = false;
    // with a connected cube, a slice arrives in 2 packets: the deviation only counts as an error if it lasts
    const count = () => { if (T.phase === 'solve' && !T.tracker.onTrack && !T.counted) { T.counted = true; T.mistakes += 1; render(); } };
    if (S.bt) setTimeout(count, WRONG_DELAY_MS + 30); else count();
  }
  if (res === 'done') finishTrain();
}

function updateTimer() {
  if (T.t0) $('#trTimer').textContent = fmtMs(nowMs() - T.t0);
}

function finishTrain() {
  clearInterval(T.timer);
  T.ms = Math.round(nowMs() - T.t0);
  T.phase = 'done';
  trainStats.record(T.kase.entry.id, { ms: T.ms, mistakes: T.mistakes });
  if (T.auto) T.nextTimer = setTimeout(() => { if (T.phase === 'done' && S.tab === 'train') trainNext(); }, 1500);
}

function renderTrainCases() {
  const host = $('#trCases');
  host.replaceChildren(...GROUPS[T.group].cases.map((c) => {
    const b = el('button', 'trCase', c.id.replace(/^bld-/, ''));
    b.title = c.name;
    b.classList.toggle('sel', T.sel[T.group].includes(c.id));
    b.classList.toggle('cur', T.kase?.entry.id === c.id && T.phase !== 'idle');
    b.addEventListener('click', () => {
      const list = T.sel[T.group];
      T.sel[T.group] = list.includes(c.id) ? list.filter((x) => x !== c.id) : [...list, c.id];
      saveTrainOpts();
      renderTrainCases();
    });
    b.addEventListener('dblclick', () => { if (!T.sel[T.group].includes(c.id)) T.sel[T.group].push(c.id); saveTrainOpts(); trainNext(c.id); });
    return b;
  }));
}

function renderTrainStats() {
  const rows = GROUPS[T.group].cases.map((c) => {
    const s = trainStats.get(c.id);
    const tr = el('tr');
    const avg = trainStats.avg(c.id);
    tr.append(el('td', null, c.id.replace(/^bld-/, '')), el('td', null, String(s.n)), el('td', null, fmtMs(s.best)), el('td', null, fmtMs(avg)), el('td', null, s.n ? `${s.errTrials}/${s.n}` : '—'));
    return tr;
  });
  $('#trStatsBody').replaceChildren(...rows);
}

function renderTrain() {
  if (S.tab !== 'train') return;
  const banner = $('#trBanner');
  banner.className = 'banner';
  banner.replaceChildren();
  const k = T.kase;
  const name = k ? k.entry.name : '';
  const tracker = T.tracker;
  const wrongNow = tracker && !tracker.onTrack && !(S.bt && Date.now() - T.wrongAt < WRONG_DELAY_MS);
  let seq = null;
  if (T.phase === 'idle') {
    banner.textContent = 'Choose a series and click "Next case".';
  } else if (T.phase === 'scramble') {
    banner.append('Scramble your cube first (from the solved state):');
    seq = k.scramble;
  } else if (T.phase === 'solve') {
    if (wrongNow) {
      banner.classList.add('bad');
      banner.append('Wrong move. Fix it with:', el('span', 'big', algToString(tracker.correction)));
    } else {
      banner.append(T.revealed || k.entry.auf === false ? `Case: ${name}` : 'Case: ? — recognize it and do the algorithm');
    }
    seq = T.showAlg || T.revealed ? k.solution : null;
  } else if (T.phase === 'done') {
    banner.classList.add('ok');
    banner.append(`✓ ${fmtMs(T.ms)} — ${name}${T.mistakes ? ` (${T.mistakes} error${T.mistakes > 1 ? 's' : ''})` : ''}`);
    seq = k.solution;
  }
  $('#trTimer').textContent = T.phase === 'solve' && T.t0 ? fmtMs(nowMs() - T.t0) : T.phase === 'done' ? fmtMs(T.ms) : '0.00 s';
  $('#trErrors').textContent = T.mistakes ? `${T.mistakes} error${T.mistakes > 1 ? 's' : ''}` : '';
  const { tokensDone = 0, partial = false } = tracker && T.phase !== 'done' ? tracker.progress : { tokensDone: T.phase === 'done' ? 99 : 0 };
  $('#trSeq').replaceChildren(...(seq ?? []).map((m, i) => {
    const c = el('span', 'chip', moveToString(m));
    c.classList.toggle('done', i < tokensDone);
    c.classList.toggle('cur', tracker && T.phase !== 'done' && i === tokensDone);
    c.classList.toggle('half', tracker && T.phase !== 'done' && i === tokensDone && partial);
    return c;
  }));
  renderTrainCases();
  renderTrainStats();
}

// ------------------------------------------------------------------ global rendering

function render() {
  renderCube();
  renderMemo();
  renderBanner();
  renderProgress();
  renderTrain();
  // silent audio stream: keeps the Bluetooth headset awake so the buzzer is not swallowed. Never while the
  // cube is connecting: audio on the headset interferes with the Bluetooth connection (seen earlier).
  sound.hold('mode', S.opts.sound && (S.mode === 'exec' || S.mode === 'train') && !(S.bt && !S.bt.synced));
  // for the CSS: the phone's focus mode hides what is not needed during an execution / a training session
  document.body.dataset.mode = S.mode;
  document.body.dataset.bt = S.bt?.synced ? '1' : '0';
  $('#btnStop').disabled = S.mode !== 'exec';
  $('#btnStart').disabled = S.mode === 'record' || !S.solver;
  document.body.classList.toggle('nohints', !S.opts.hints);
  if (S.opts.hints) document.body.classList.remove('hintOnce');
}

function rebuildAll() {
  renderSteps();
  render();
}

// ------------------------------------------------------------------ wiring

function init() {
  buildCube();
  build3D();
  buildMoveButtons();
  cfgToFields();
  // The options must be read back BEFORE building the solver: otherwise the plan was computed without taking
  // "standard moves" into account and could ask for a Dw2 that a connected cube cannot see.
  const opts = load('bld-opts', {});
  delete opts.faceOnly; delete opts.noWide; // old options
  Object.assign(S.opts, opts);
  buildSolver();
  $('#optLetters').checked = S.opts.letters;
  $('#optBlind').checked = S.opts.blind;
  $('#optHints').checked = S.opts.hints;
  $('#opt3d').checked = S.opts.view3d;
  $('#optAnim').checked = S.opts.anim;
  $('#optSound').checked = S.opts.sound;
  const saveOpts = () => store('bld-opts', S.opts);

  $('#optLetters').addEventListener('change', (e) => { S.opts.letters = e.target.checked; saveOpts(); render(); });
  $('#optBlind').addEventListener('change', (e) => { S.opts.blind = e.target.checked; saveOpts(); render(); });
  $('#opt3d').addEventListener('change', (e) => { resetAnim(); S.opts.view3d = e.target.checked; saveOpts(); render(); });
  $('#optAnim').addEventListener('change', (e) => { resetAnim(); S.opts.anim = e.target.checked; saveOpts(); });
  $('#btnResetView').addEventListener('click', resetView);
  $('#optSound').addEventListener('change', (e) => { S.opts.sound = e.target.checked; saveOpts(); });
  $('#btnSoundTest').addEventListener('click', () => {
    const { state } = sound.test();
    setStatus(state === 'unavailable' ? 'Your browser does not support sound (Web Audio).' : `Sound test: the buzzer comes in a second (audio engine: ${state}). Nothing? Check the volume and the PC's audio output.`, state === 'unavailable');
  });
  // the browser only allows sound after a gesture: we unlock it on the first click / key press
  // (after that it also works for moves coming from the Bluetooth cube)
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => sound.unlock());
  $('#optHints').addEventListener('change', (e) => { S.opts.hints = e.target.checked; saveOpts(); render(); });
  $('#btnBt').addEventListener('click', toggleBluetooth);
  $('#btnBtLogCopy').addEventListener('click', (e) => {
    e.preventDefault?.();
    navigator.clipboard?.writeText(btLogLines.join('\n')).then(() => setStatus('Log copied'), () => setStatus('Copy failed: select the text by hand', true));
  });
  // closing or reloading the page must release the cube, otherwise it stays stuck on a ghost connection and stops transmitting
  if (typeof window !== 'undefined') window.addEventListener?.('pagehide', () => S.bt?.conn.disconnect());
  $('#btnHint').addEventListener('click', () => document.body.classList.toggle('hintOnce'));

  // ---- training
  const savedTrain = load('bld-train', {});
  for (const g of ['pll', 'bld']) {
    const valid = (savedTrain.sel?.[g] ?? []).filter((id) => allIds(g).includes(id));
    if (savedTrain.sel?.[g]) T.sel[g] = valid;
  }
  if (GROUPS[savedTrain.group]) T.group = savedTrain.group;
  for (const k of ['auf', 'showAlg', 'auto']) if (typeof savedTrain[k] === 'boolean') T[k] = savedTrain[k];
  $('#trGroup').value = T.group;
  $('#trAuf').checked = T.auf; $('#trShowAlg').checked = T.showAlg; $('#trAuto').checked = T.auto;
  $('#trGroup').addEventListener('change', (e) => { stopTrain(); resetAnim(); T.group = e.target.value; T.kase = null; saveTrainOpts(); render(); });
  $('#trAuf').addEventListener('change', (e) => { T.auf = e.target.checked; saveTrainOpts(); });
  $('#trShowAlg').addEventListener('change', (e) => { T.showAlg = e.target.checked; saveTrainOpts(); render(); });
  $('#trAuto').addEventListener('change', (e) => { T.auto = e.target.checked; saveTrainOpts(); });
  $('#trAll').addEventListener('click', () => { T.sel[T.group] = allIds(T.group); saveTrainOpts(); renderTrainCases(); });
  $('#trNone').addEventListener('click', () => { T.sel[T.group] = []; saveTrainOpts(); renderTrainCases(); });
  $('#trNext').addEventListener('click', () => trainNext());
  $('#trReveal').addEventListener('click', () => { T.revealed = true; render(); });
  $('#trStop').addEventListener('click', () => { stopTrain(); resetAnim(); render(); });
  $('#trReset').addEventListener('click', (e) => {
    e.preventDefault?.();
    if (typeof confirm === 'function' && !confirm('Clear all training statistics?')) return;
    trainStats.reset();
    render();
  });
  for (const [id, tab] of TABS) $(id).addEventListener('click', () => setTab(tab));

  $('#btnRandom').addEventListener('click', () => {
    const s = randomScramble();
    $('#scrambleInput').value = s;
    newState(s);
    rebuildAll();
  });
  $('#btnApply').addEventListener('click', () => { newState($('#scrambleInput').value); rebuildAll(); });
  $('#btnRecompute').addEventListener('click', () => { computePlan(); rebuildAll(); });
  $('#btnSolved').addEventListener('click', () => { S.cube = Cube.solved(); resetAnim(); S.hist = []; S.rec = []; computePlan(); rebuildAll(); });
  $('#btnUndo').addEventListener('click', undoMove);
  $('#btnMemoToggle').addEventListener('click', (e) => {
    const hidden = $('#memo').classList.toggle('hidden');
    e.target.textContent = hidden ? 'Show' : 'Hide';
  });
  $('#btnStart').addEventListener('click', () => { startExec(); renderSteps(); render(); });
  $('#btnStop').addEventListener('click', stopExec);

  $('#btnRecStart').addEventListener('click', startRecord);
  $('#btnRecStop').addEventListener('click', stopRecord);
  const recAlg = () => algToString(simplifyAlg(S.rec));
  $('#btnRecCopy').addEventListener('click', () => navigator.clipboard?.writeText(recAlg()).then(() => setStatus('Copied'), () => setStatus('Copy failed', true)));
  const useRec = (field) => {
    const a = recAlg();
    if (!a) return;
    $(field).value = a;
    $('#cfgPreset').value = 'custom';
    $('#settingsCard').open = true;
    setStatus('Algorithm copied to the settings: check the buffer, then "Apply"');
  };
  $('#btnRecEdge').addEventListener('click', () => useRec('#cfgEdgeAlg'));
  $('#btnRecCorner').addEventListener('click', () => useRec('#cfgCornerAlg'));

  $('#cfgPreset').addEventListener('change', (e) => {
    if (!presets[e.target.value]) return;
    const f = presetFields(e.target.value);
    $('#cfgEdgeBuf').value = f.edgeBuf; $('#cfgEdgeAlg').value = f.edgeAlg; $('#cfgEdgeSetup').value = f.edgeSetup;
    $('#cfgCornerBuf').value = f.cornerBuf; $('#cfgCornerAlg').value = f.cornerAlg; $('#cfgCornerSetup').value = f.cornerSetup;
    $('#cfgParity').value = 'preset';
  });
  $('#btnCfgReset').addEventListener('click', () => {
    cfg = { ...DEFAULT_CFG };
    cfgToFields();
    if (buildSolver()) { computePlan(); rebuildAll(); setStatus(`Default settings restored (${DEFAULT_PRESET === 'tPerm' ? 'T-Perm' : DEFAULT_PRESET})`); }
  });
  $('#btnCfgApply').addEventListener('click', () => {
    fieldsToCfg();
    if (buildSolver()) { computePlan(); rebuildAll(); }
  });

  // tab from the last visit
  S.tab = load('bld-tab', 'bld') === 'train' ? 'train' : 'bld';
  document.body.dataset.tab = S.tab;
  markTab(S.tab);

  // first scramble so there is something on screen
  const s = randomScramble();
  $('#scrambleInput').value = s;
  newState(s);
  rebuildAll();
}

init();
