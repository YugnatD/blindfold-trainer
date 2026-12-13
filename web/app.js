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

// ------------------------------------------------------------------ état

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
  wrongAt: 0, // instant où le cube est sorti de la séquence attendue (0 = sur la voie)
  tab: 'bld', // 'bld' | 'train'
  bt: null, // {conn, synced}
};

function store(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* stockage indisponible */ } }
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
// Réglages enregistrés : on les ignore s'ils viennent d'un préréglage qui n'existe plus (anciennes versions)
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

/** "L D M E" -> ['L','D','M','E'] (vide = tous les mouvements) ; refuse un nom de mouvement inconnu. */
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
    for (const [type, name] of [['edge', 'Arêtes'], ['corner', 'Coins']]) {
      const t = solver.types[type];
      info.push(`${name} : buffer ${L(type)}, cible de l'algo ${T(type)}${t.rotation ? ` (algo tourné : ${t.rotation})` : ''}`);
      info.push(`  ${algToString(t.tokens)}`);
    }
    const un = solver.unreachable;
    if (un.edge.length || un.corner.length) info.push(`⚠ lettres sans mise en place : arêtes ${un.edge.join('') || '—'}, coins ${un.corner.join('') || '—'}`);
    $('#solverInfo').textContent = info.join('\n');
    setStatus('Réglages appliqués');
    return true;
  } catch (e) {
    setStatus(`Réglages invalides : ${e.message}`, true);
    $('#solverInfo').textContent = e.message;
    return false;
  }
}

// ------------------------------------------------------------------ cube virtuel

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

// ---- vue 3D : chaque sticker est placé par sa géométrie (position de la pièce + normale de la face).
// Axes CSS : x droite, y VERS LE BAS, z vers l'observateur ; ceux du moteur : y vers le haut.
const sticker3d = [];
const cubieEls = new Map(); // "x,y,z" -> élément
const view = { rx: -26, ry: -38 };

function applyView() {
  $('#scene').style.transform = `rotateX(${view.rx}deg) rotateY(${view.ry}deg)`;
}

// Chaque petite pièce est un vrai bloc : 6 faces noires + ses stickers incrustés. Une couche qui
// tourne emporte donc ses pièces entières (côtés noirs compris) au lieu de stickers qui flottent.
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
    // au doigt, le glissement vertical fait défiler la page (touch-action: pan-y) : on ne tourne qu'à l'horizontale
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

// ---- animation : file d'attente de tours ; plus la file est longue, plus on accélère.
const CAN_ANIM = typeof window !== 'undefined';
const animQueue = [];
let anim = null;
let shown = Cube.solved(); // état affiché par la vue 3D (en retard sur S.cube pendant une animation)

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
  void $('#scene').offsetWidth; // force le recalcul avant de lancer la transition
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

/** Coupe toute animation en cours et affiche l'état courant tout de suite. */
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
 * Le cube à afficher. Pendant l'exécution, c'est le cube tel que tu le tiens : après une tranche (M, E) un cube
 * connecté se rapporte par rapport à ses centres, et le suivi sait de combien il est tourné.
 */
function displayCube() {
  return activeTracker()?.spatial ?? S.cube;
}

/** Le suivi qui pilote l'affichage : celui de l'exécution BLD, ou celui du cas d'entraînement en cours. */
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
  if (anim || animQueue.length) paintAll(sticker3d, shown); // pendant une animation, la vue 3D garde l'état affiché
  else { shown = displayCube(); paintAll(sticker3d, shown); }
  document.body.classList.toggle('blind', S.opts.blind);
  document.body.classList.toggle('v3d', S.opts.view3d);
}

// ------------------------------------------------------------------ mouvements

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
    show = S.tracker.lastDisplay; // dans le sens où le cube est tenu (token nul = pas d'animation, affichage direct)
    if (S.tracker.onTrack) S.wrongAt = 0;
    else if (!S.wrongAt) {
      S.wrongAt = Date.now();
      if (S.bt) setTimeout(render, WRONG_DELAY_MS + 30); // l'erreur ne s'affiche que si elle dure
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

// Avec un cube connecté, une tranche (M, E) arrive en deux paquets : entre les deux, l'état n'est pas encore celui
// attendu. On n'affiche donc « mauvais mouvement » que si l'écart dure plus que ce délai.
const WRONG_DELAY_MS = 350;

// Buzzer d'erreur. On buzze à chaque NOUVEAU mauvais mouvement (pas une fois par erreur), pour que les yeux fermés on
// sache qu'on s'enfonce ; il se tait dès qu'on est revenu sur la voie. Avec un cube connecté, une tranche arrive en
// deux paquets (état faux entre les deux) : on attend donc que l'écart dure, comme pour l'affichage rouge.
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
  if (k === 'w') { e.preventDefault(); S.wide = true; setStatus('double couche : tape une face'); return; }
  let base = KEY_FACE[k] ?? ('mesxyz'.includes(k) && k.length === 1 ? (k === 'm' || k === 'e' || k === 's' ? k.toUpperCase() : k) : null);
  if (!base) return;
  e.preventDefault();
  if (S.wide && KEY_FACE[k]) base += 'w';
  S.wide = false;
  setStatus('');
  doMove({ base, amt: e.shiftKey ? 3 : 1 });
});

function buildMoveButtons() {
  // les 12 mouvements de faces toujours visibles ; doubles couches, tranches et rotations repliés (utile sur téléphone)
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
  // grand écran : tout est visible ; téléphone : replié
  $('#moreMoves').open = typeof matchMedia !== 'function' || matchMedia('(min-width: 701px)').matches;
}

// ------------------------------------------------------------------ mélange / mémo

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
    setStatus(`Calcul impossible : ${e.message}`, true);
  }
  if (S.mode !== 'train') S.mode = 'free';
  S.tracker = null;
}

function newState(scrambleStr) {
  try {
    S.cube = Cube.solved().apply(scrambleStr);
  } catch (e) {
    setStatus(`Mélange invalide : ${e.message}`, true);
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
  par.replaceChildren(el('span', `tag${m?.parity ? ' yes' : ''}`, !m ? '—' : m.parity ? 'OUI : arêtes et coins impairs' : 'non'));
  const cyc = (name, mm) => mm.cycles.map((c) => `${name} ${{ buffer: 'depuis le buffer', cycle: 'nouveau cycle', twist: 'pièce vrillée' }[c.kind]} : ${c.letters.join('') || '(rien)'}`).join('\n');
  $('#memoCycles').textContent = m ? `${cyc('Arêtes', m.edges)}\n${cyc('Coins', m.corners)}${S.plan.warnings.length ? '\n⚠ ' + S.plan.warnings.join('\n⚠ ') : ''}` : '';
}

// ------------------------------------------------------------------ exécution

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
    li.append(el('span', 'letter', st.letter ?? '⇄'), el('span', 'phase', { edges: 'arêtes', corners: 'coins', parity: 'parité' }[st.phase]));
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
    group('swap', st.alg, st.phase === 'parity' ? 'parité' : 'échange');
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
      ? S.plan.steps.length ? 'Mémorise le mémo, puis appuie sur « Commencer ».' : 'Rien à faire : le cube est déjà résolu.'
      : 'Fais un mélange, mémorise, puis commence.';
    return;
  }
  const step = currentStep();
  if (t.done) {
    const ok = S.cube.isSolved();
    b.classList.add(ok ? 'ok' : 'bad');
    b.textContent = ok ? '✓ Terminé : le cube est résolu !' : 'Séquence terminée mais le cube n\'est pas résolu (rotation du cube ?).';
    return;
  }
  if (!t.onTrack && !(S.bt && Date.now() - S.wrongAt < WRONG_DELAY_MS)) {
    b.classList.add('bad');
    b.append('Mauvais mouvement. Corrige avec :', el('span', 'big', algToString(t.correction)));
    return;
  }
  const n = S.plan.steps.indexOf(step) + 1;
  const what = step.letter ? `Lettre ${step.letter}` : 'Parité';
  b.append(`${what}  (${n}/${S.plan.steps.length})`);
  if (S.opts.hints && t.next) b.append(el('span', 'big', moveToString(t.next)));
}

function startExec() {
  if (!S.solver) return;
  stopTrain();
  resetFeedback();
  S.cube = S.cube.normalizeOrientation(); // le plan suppose le cube tenu blanc dessus, vert devant
  S.wrongAt = 0;
  computePlan(); // repart de l'état actuel du cube
  if (!S.plan || !S.plan.steps.length) { render(); return; }
  if (!S.plan.verified) setStatus(`Attention : ${S.plan.warnings.join(' ')}`, true);
  S.tracker = new Tracker(S.cube, flatTokens());
  S.mode = 'exec';
  render();
}

function stopExec() {
  S.mode = 'free';
  S.tracker = null;
  render();
}

// ------------------------------------------------------------------ enregistreur

function renderRecorder() {
  const alg = algToString(simplifyAlg(S.rec));
  $('#recAlg').textContent = alg || (S.mode === 'record' ? '… fais tes mouvements' : '—');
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
  setStatus('Enregistrement : cube remis à zéro');
  render();
}

function stopRecord() {
  if (S.mode !== 'record') return;
  S.mode = 'free';
  const alg = algToString(simplifyAlg(S.rec));
  if (!alg) { $('#recOut').textContent = 'Aucun mouvement enregistré.'; render(); return; }
  const d = describeAlg(alg);
  $('#recOut').textContent = formatDescription(d) + '\n\n' + (d.isPureSwap
    ? "→ échange propre d'une seule paire de pièces."
    : '→ effet plus complexe qu\'un échange simple (des pièces sont déplacées en plus : effets de bord).');
  setStatus('');
  render();
}

// ------------------------------------------------------------------ cube physique (Bluetooth)

function setBtState(text, on = false) {
  const e = $('#btState');
  e.textContent = text;
  e.className = `btState${on ? ' on' : ''}`;
  $('#btnBt').textContent = S.bt ? 'Déconnecter' : '🔵 Connecter le cube';
}

/** Un paquet du cube physique : on en déduit les mouvements et on les rejoue sur le cube virtuel. */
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
    setStatus('Cube physique synchronisé');
    return;
  }
  const r = deriveMoves(S.cube, pkt);
  if (r.resync) {
    // le cube a changé de façon inexplicable (mouvements manqués) : on s'aligne sur son état
    S.cube = Cube.fromFacelets(pkt.facelets);
    resetAnim();
    S.hist = [];
    const wasExec = S.mode === 'exec' || S.mode === 'train';
    stopTrain();
    computePlan();
    rebuildAll();
    setStatus(wasExec ? 'Mouvements manqués : exécution arrêtée, cube resynchronisé' : 'Cube resynchronisé', wasExec);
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
  if (S.bt) { S.bt.conn.disconnect(); S.bt = null; setBtState('déconnecté'); return; }
  if (!bluetoothSupported()) {
    btLog(`Web Bluetooth indisponible dans ce navigateur : ${typeof navigator !== 'undefined' ? navigator.userAgent : '?'}`);
    setStatus("Web Bluetooth indisponible : utilise Chrome, Chromium ou Edge (Firefox ne le gère pas ; sur Linux, active chrome://flags/#enable-web-bluetooth).", true);
    return;
  }
  const conn = new GiikerConnection({
    onPacket: onCubePacket,
    onDisconnect: () => { if (S.bt?.conn === conn) { S.bt = null; setBtState('déconnecté'); setStatus('Cube déconnecté', true); } },
    onError: (e) => setStatus(`Paquet illisible : ${e.message}`, true),
    onStatus: (msg) => { setStatus(msg); setBtState('connexion…'); },
    onLog: btLog,
  });
  btLog(`──── nouvelle connexion ${new Date().toLocaleTimeString()} ────`);
  $('#btLogCard').open = true;
  S.bt = { conn, synced: false };
  setBtState('connexion…');
  setStatus('Connexion en cours… tourne le cube régulièrement pour qu\'il reste éveillé (si du son passe sur un casque Bluetooth, mets-le en pause le temps de la connexion)');
  try {
    await conn.connect();
    setBtState(`${conn.name} connecté`, true);
    conn.battery().then((b) => { if (b != null && S.bt?.conn === conn) setBtState(`${conn.name} · batterie ${b}%`, true); });
  } catch (e) {
    conn.disconnect();
    S.bt = null;
    setBtState('non connecté');
    btLog(`ÉCHEC : ${e?.name} — ${e?.message}`);
    setStatus(explainError(e), true);
  }
}

// ------------------------------------------------------------------ entraînement (PLL et algos du blind)

const trainStats = new Stats({ load: () => load('bld-train-stats', {}), save: (d) => store('bld-train-stats', d) });
const allIds = (g) => GROUPS[g].cases.map((c) => c.id);
const T = {
  group: 'pll', auf: true, showAlg: false, auto: true,
  sel: { pll: allIds('pll'), bld: allIds('bld') }, // cas inclus dans l'entraînement
  phase: 'idle', // idle | scramble (cube physique : on le met dans l'état du cas) | solve | done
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
  if (prev) { t.frame = prev.frame; t.spatial = prev.spatial; } // le cube est déjà tenu dans une certaine orientation
  T.tracker = t;
}

function trainNext(forceId = null) {
  clearInterval(T.timer);
  clearTimeout(T.nextTimer);
  const entries = trainEntries();
  if (!entries.length && !forceId) { stopTrain(); setStatus('Sélectionne au moins un cas', true); render(); return; }
  const id = forceId ?? pickCase(entries.map((e) => e.id), trainStats, Math.random, T.lastId);
  const entry = GROUPS[T.group].cases.find((e) => e.id === id);
  T.kase = buildCase(entry, { auf: T.auf && entry.auf !== false });
  Object.assign(T, { lastId: id, revealed: false, mistakes: 0, t0: 0, ms: 0, wrongAt: 0, counted: false });
  setStatus('');
  resetFeedback();
  if (S.mode === 'exec') { S.tracker = null; }
  S.mode = 'train';
  if (S.bt) {
    // cube physique : on ne peut pas lui imposer un état. On lui fait faire le mélange du cas, depuis le cube résolu.
    if (!S.cube.isSolved()) {
      stopTrain();
      setStatus('Remets d\'abord le cube physique à l\'état résolu', true);
      render();
      return;
    }
    T.phase = 'scramble';
    T.tracker = new Tracker(S.cube, T.kase.scramble.map((m) => ({ ...m })));
  } else {
    S.cube = T.kase.start; // cube virtuel : on pose directement l'état du cas
    S.hist = [];
    beginSolve();
    resetAnim();
  }
  render();
}

/** Appelé après chaque mouvement quand un cas est en cours. */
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
    // avec un cube connecté, une tranche arrive en 2 paquets : l'écart ne compte comme une erreur que s'il dure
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
    banner.textContent = 'Choisis une série et clique sur « Cas suivant ».';
  } else if (T.phase === 'scramble') {
    banner.append('Mélange d\'abord ton cube (depuis l\'état résolu) :');
    seq = k.scramble;
  } else if (T.phase === 'solve') {
    if (wrongNow) {
      banner.classList.add('bad');
      banner.append('Mauvais mouvement. Corrige avec :', el('span', 'big', algToString(tracker.correction)));
    } else {
      banner.append(T.revealed || k.entry.auf === false ? `Cas : ${name}` : 'Cas : ? — reconnais-le et fais l\'algo');
    }
    seq = T.showAlg || T.revealed ? k.solution : null;
  } else if (T.phase === 'done') {
    banner.classList.add('ok');
    banner.append(`✓ ${fmtMs(T.ms)} — ${name}${T.mistakes ? ` (${T.mistakes} erreur${T.mistakes > 1 ? 's' : ''})` : ''}`);
    seq = k.solution;
  }
  $('#trTimer').textContent = T.phase === 'solve' && T.t0 ? fmtMs(nowMs() - T.t0) : T.phase === 'done' ? fmtMs(T.ms) : '0.00 s';
  $('#trErrors').textContent = T.mistakes ? `${T.mistakes} erreur${T.mistakes > 1 ? 's' : ''}` : '';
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

// ------------------------------------------------------------------ rendu global

function render() {
  renderCube();
  renderMemo();
  renderBanner();
  renderProgress();
  renderTrain();
  // flux audio silencieux : garde le casque Bluetooth éveillé pour que le buzzer ne soit pas avalé. Jamais pendant la
  // connexion du cube : du son sur le casque gêne la connexion Bluetooth (vu plus tôt).
  sound.hold('mode', S.opts.sound && (S.mode === 'exec' || S.mode === 'train') && !(S.bt && !S.bt.synced));
  // pour le CSS : le mode concentration du téléphone masque ce qui ne sert pas pendant une exécution / un entraînement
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

// ------------------------------------------------------------------ branchements

function init() {
  buildCube();
  build3D();
  buildMoveButtons();
  cfgToFields();
  // Les options doivent être relues AVANT de construire le solveur : sinon le plan était calculé sans tenir
  // compte de « mouvements standard » et pouvait demander un Dw2 qu'un cube connecté ne sait pas voir.
  const opts = load('bld-opts', {});
  delete opts.faceOnly; delete opts.noWide; // anciennes options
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
    setStatus(state === 'indisponible' ? 'Ton navigateur ne gère pas le son (Web Audio).' : `Test du son : le buzzer arrive dans une seconde (moteur audio : ${state}). Rien ? Vérifie le volume et la sortie audio du PC.`, state === 'indisponible');
  });
  // le navigateur n'autorise le son qu'après un geste : on le débloque au premier clic / à la première touche
  // (ensuite il marche aussi pour les mouvements qui viennent du cube Bluetooth)
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => sound.unlock());
  $('#optHints').addEventListener('change', (e) => { S.opts.hints = e.target.checked; saveOpts(); render(); });
  $('#btnBt').addEventListener('click', toggleBluetooth);
  $('#btnBtLogCopy').addEventListener('click', (e) => {
    e.preventDefault?.();
    navigator.clipboard?.writeText(btLogLines.join('\n')).then(() => setStatus('Journal copié'), () => setStatus('Copie impossible : sélectionne le texte à la main', true));
  });
  // fermer ou recharger la page doit libérer le cube, sinon il reste accroché à une connexion fantôme et n'émet plus
  if (typeof window !== 'undefined') window.addEventListener?.('pagehide', () => S.bt?.conn.disconnect());
  $('#btnHint').addEventListener('click', () => document.body.classList.toggle('hintOnce'));

  // ---- entraînement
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
    if (typeof confirm === 'function' && !confirm('Effacer toutes les statistiques d\'entraînement ?')) return;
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
    e.target.textContent = hidden ? 'Afficher' : 'Masquer';
  });
  $('#btnStart').addEventListener('click', () => { startExec(); renderSteps(); render(); });
  $('#btnStop').addEventListener('click', stopExec);

  $('#btnRecStart').addEventListener('click', startRecord);
  $('#btnRecStop').addEventListener('click', stopRecord);
  const recAlg = () => algToString(simplifyAlg(S.rec));
  $('#btnRecCopy').addEventListener('click', () => navigator.clipboard?.writeText(recAlg()).then(() => setStatus('Copié'), () => setStatus('Copie impossible', true)));
  const useRec = (field) => {
    const a = recAlg();
    if (!a) return;
    $(field).value = a;
    $('#cfgPreset').value = 'custom';
    $('#settingsCard').open = true;
    setStatus('Algo copié dans les réglages : vérifie le buffer puis « Appliquer »');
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
    if (buildSolver()) { computePlan(); rebuildAll(); setStatus(`Réglages par défaut rétablis (${DEFAULT_PRESET === 'tPerm' ? 'T-Perm' : DEFAULT_PRESET})`); }
  });
  $('#btnCfgApply').addEventListener('click', () => {
    fieldsToCfg();
    if (buildSolver()) { computePlan(); rebuildAll(); }
  });

  // onglet de la dernière visite
  S.tab = load('bld-tab', 'bld') === 'train' ? 'train' : 'bld';
  document.body.dataset.tab = S.tab;
  markTab(S.tab);

  // premier mélange pour avoir quelque chose à l'écran
  const s = randomScramble();
  $('#scrambleInput').value = s;
  newState(s);
  rebuildAll();
}

init();
