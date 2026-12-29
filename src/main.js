// Input, HUD and the frame loop.
import * as THREE from '../libs/three.module.min.js';
import RAPIER from '../libs/rapier3d.js';
import { Sim, DT, SHAPES } from './sim.js';
import { View, reduced } from './scene.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
await RAPIER.init();

const view = new View($('view'));
let playing = false, focus = 0, slow = 0, note = null, clock = 0, last = performance.now();
let record = 0;
try { record = Number(localStorage.getItem('ganjistreet-best')) || 0; } catch {}

const say = (text, seconds = 2.2) => { note = { text, until: performance.now() + seconds * 1000 }; };

const sim = new Sim(RAPIER, {
  on(name, d) {
    if (!playing) return;
    if (name === 'hit') audio.hit(d.force);
    if (name === 'pulled') { audio.pulled(); focus = d.tower.id; view.burst(d.at, null, 60, 5); navigator.vibrate?.(15); }
    if (name === 'missed') say('Missed the roof. No points.');
    if (name === 'score') say(`+${d.points} for floor ${d.points}`, 1.4);
    if (name === 'fused') { audio.fused(); view.burst(d.at, 0xffffff, 120, 7); say('Full floor! Three fresh bricks, +50', 2.6); }
    if (name === 'swept') view.burst(d.at, 0x8fb7c9, 10, 2);
    if (name === 'collapse') {
      audio.collapse();
      slow = reduced ? 0 : 1.7;
      view.shake = 1;
      focus = d.tower.id;
      navigator.vibrate?.([40, 40, 90]);
      const left = sim.towers.filter((t) => t.alive).length;
      if (left) say(`Tower down. ${left} left standing.`, 3.2);
      setTimeout(() => { if (!sim.towers[focus].alive) focus = (sim.piece?.tower ?? sim.towers.find((t) => t.alive))?.id ?? focus; }, 3200);
    }
    if (name === 'over') { audio.over(); setTimeout(finish, 3400); }
  },
});

// ---- HUD ---------------------------------------------------------------

$('lots').innerHTML = [0, 1, 2, 3].map((i) => `<button data-lot="${i}"></button>`).join('');
const lots = [...$('lots').children];
const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };

function hud() {
  set($('points'), String(sim.score));
  set($('record'), record ? `Best ${record}` : '');
  $('lots').style.transform = `rotate(${view.yaw}rad)`;
  lots.forEach((b, i) => {
    const t = sim.towers[i], floors = Math.round(t.settled);
    set(b, t.alive ? String(floors) : '×');
    b.disabled = !t.alive;
    b.ariaPressed = String(i === focus);
    b.ariaLabel = t.alive ? `Tower ${i + 1}, ${floors} floors` : `Tower ${i + 1}, fallen`;
    b.style.transform = `rotate(${-view.yaw}rad)`;
  });
  const shape = SHAPES[sim.next];
  if ($('shape').dataset.type !== sim.next) {
    $('shape').dataset.type = sim.next;
    const xs = shape.cells.map((c) => c[0]), min = Math.min(...xs), wide = Math.max(...xs) - min + 1;
    $('shape').innerHTML = shape.cells.map(([x, , z]) => `<rect x="${(x - min) * 12 + (48 - wide * 12) / 2 + 0.5}" y="${z * 12 + 1}" width="11" height="11" rx="2" fill="#${shape.color.toString(16).padStart(6, '0')}"/>`).join('');
  }
  $('keys').hidden = sim.phase !== 'drop';
  if (note && performance.now() > note.until) note = null;
  const pulledFar = sim.grab && Math.abs(sim.grab.moved) > 0.8;
  set($('hint'), note?.text ?? {
    pull: sim.grab ? (pulledFar ? 'Keep going, almost out' : sim.grab.strain > 0.75 ? 'Tight one. Pull harder or let go' : 'Slide it out') : 'Drag out a brick, not the roof',
    drop: 'Drag to aim. Tap a tower to switch.',
    settle: 'Hold your breath',
    over: 'There goes the street',
  }[sim.phase]);
}

function finish() {
  const best = sim.score > record;
  if (best) { record = sim.score; try { localStorage.setItem('ganjistreet-best', String(record)); } catch {} }
  playing = false;
  $('title').textContent = String(sim.score);
  $('pitch').textContent = `${best ? 'A new best. ' : ''}You landed ${sim.landed} ${sim.landed === 1 ? 'piece' : 'pieces'}, filled ${sim.fused} ${sim.fused === 1 ? 'floor' : 'floors'} and reached ${Math.round(sim.best)} floors before the street came down.`;
  $('play').textContent = 'Rebuild and play again';
  $('cover').hidden = false;
  for (const id of ['score', 'side', 'low']) $(id).hidden = true;
}

function start() {
  audio.unlock();
  sim.reset();
  playing = true; focus = 3; slow = 0; note = null;
  view.zoom = 1; view.pitch = 0.34;
  $('cover').hidden = true;
  for (const id of ['score', 'side', 'low']) $(id).hidden = false;
}
$('play').addEventListener('click', start);
$('sound').addEventListener('click', () => { const on = audio.toggle(); $('sound').ariaPressed = String(on); });
$('turn').addEventListener('click', () => sim.turnPiece(false));
$('tip').addEventListener('click', () => sim.turnPiece(true));
$('drop').addEventListener('click', () => sim.dropPiece());

function choose(i) {
  if (!sim.towers[i]?.alive) return;
  focus = i;
  if (sim.phase === 'drop') sim.sendPiece(sim.towers[i]);
}
$('lots').addEventListener('click', (e) => { const b = e.target.closest('[data-lot]'); if (b) choose(Number(b.dataset.lot)); });

// ---- pointer: pull a brick, aim a piece, or orbit -------------------------

const canvas = $('view'), pointers = new Map();
let drag = null, pinch = 0;

const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

// How many pixels one unit along a direction covers on screen, as a 2D vector.
function onScreen(p, dir) {
  const a = view.project(p.x, p.y, p.z), b = view.project(p.x + dir.x, p.y, p.z + dir.z);
  return { x: b.x - a.x, y: b.y - a.y };
}
function nearPiece(x, y) {
  if (!sim.piece) return false;
  const c = sim.cellPositions(), mid = { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, z: (c[0].z + c[1].z + c[2].z + c[3].z) / 4, y: sim.piece.y };
  const a = view.project(mid.x, mid.y, mid.z), b = view.project(mid.x, mid.y - (sim.piece.gap ?? 0), mid.z);
  const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / l));
  return Math.hypot(a.x + t * (b.x - a.x) - x, a.y + t * (b.y - a.y) - y) < 85;
}

canvas.addEventListener('pointerdown', (e) => {
  if (!playing) return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { sim.endPull(); drag = null; pinch = spread(); return; }
  if (pointers.size > 2) return;
  drag = { mode: 'orbit', id: e.pointerId, x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, far: 0 };
  if (sim.phase === 'drop' && nearPiece(e.clientX, e.clientY)) {
    const p = sim.piece, at = { x: p.tower.x, y: p.y, z: p.tower.z };
    Object.assign(drag, { mode: 'aim', gx: p.gx, gz: p.gz, ax: onScreen(at, { x: 1, z: 0 }), az: onScreen(at, { x: 0, z: 1 }), dx: 0, dz: 0 });
  } else if (sim.phase === 'pull') {
    const item = sim.items.get(view.pickNear(e.clientX, e.clientY, (hit) => sim.canPull(sim.items.get(hit?.id)))?.id);
    if (item && sim.startPull(item)) {
      const v = onScreen(sim.grab.from, sim.grab.axis), l = Math.max(Math.hypot(v.x, v.y), 1), k = Math.max(l, 24);
      Object.assign(drag, { mode: 'pull', ux: v.x / l / k, uy: v.y / l / k });
    } else if (item?.kind === 'brick') say('The roof stays. Pick a brick lower down.', 1.6);
    else if (item) say('Only bricks come out, not pieces.', 1.6);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const s = spread();
    view.zoom = Math.max(0.55, Math.min(2.2, view.zoom * (pinch / s)));
    pinch = s;
    return;
  }
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.far = Math.max(drag.far, Math.hypot(dx, dy));
  if (drag.mode === 'pull') sim.dragPull(dx * drag.ux + dy * drag.uy);
  if (drag.mode === 'orbit' && drag.far > 6) {
    view.yaw = drag.yaw - dx * 0.0075;
    view.pitch = Math.max(0.06, Math.min(1.25, drag.pitch + dy * 0.006));
  }
  if (drag.mode === 'aim' && sim.piece) {
    // Undo the camera: which ground move matches this finger move?
    const { ax, az } = drag, det = ax.x * az.y - ax.y * az.x;
    if (Math.abs(det) < 40) return;
    const nx = Math.round((dx * az.y - dy * az.x) / det), nz = Math.round((dy * ax.x - dx * ax.y) / det);
    if (nx !== drag.dx || nz !== drag.dz) { sim.movePiece(nx - drag.dx, nz - drag.dz); drag.dx = nx; drag.dz = nz; }
  }
});

function release(e) {
  pointers.delete(e.pointerId);
  if (!drag || drag.id !== e.pointerId) return;
  const tap = drag.far < 8 && e.type === 'pointerup';
  if (drag.mode === 'pull') sim.endPull();
  drag = null;
  if (tap && playing) {
    const hit = view.pick(e.clientX, e.clientY);
    if (hit && Math.max(Math.abs(hit.point.x), Math.abs(hit.point.z)) < 7) choose(sim.nearest(hit.point.x, hit.point.z).id);
  }
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom = Math.max(0.55, Math.min(2.2, view.zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });

// ---- keyboard ----------------------------------------------------------

addEventListener('keydown', (e) => {
  if (!playing || e.metaKey || e.ctrlKey || e.altKey) return;
  const go = (right, away) => {      // arrows follow the camera, snapped to the grid
    const a = Math.round(view.yaw / (Math.PI / 2)) * (Math.PI / 2), c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
    sim.movePiece(right * c - away * s, -right * s - away * c);
  };
  const act = {
    ArrowLeft: () => go(-1, 0), ArrowRight: () => go(1, 0), ArrowUp: () => go(0, 1), ArrowDown: () => go(0, -1),
    r: () => sim.turnPiece(false), t: () => sim.turnPiece(true), ' ': () => sim.dropPiece(),
    q: () => { view.yaw -= 0.2; }, e: () => { view.yaw += 0.2; },
    1: () => choose(0), 2: () => choose(1), 3: () => choose(2), 4: () => choose(3),
  }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!act || ((e.key === ' ') && e.target.closest?.('button') && e.target.id !== 'play')) return;
  e.preventDefault();
  act();
});

// Let go when the app goes to the background, and wake the sound on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { sim.endPull(); drag = null; pointers.clear(); } else if (playing) audio.unlock();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- loop --------------------------------------------------------------

const at = new THREE.Vector3(), none = { top: 0, bottom: 0 };
function framing() {
  if (!playing) return [at.set(0, sim.phase === 'over' ? 1 : 3.2, 0), 13, 15, view.h > 480 ? { top: 0, bottom: view.h * 0.3 } : none];
  const side = view.h <= 480;      // a phone on its side
  const t = sim.piece?.tower ?? sim.towers[focus], h = Math.max(t.height, 3);
  if (sim.phase === 'drop') {
    const top = Math.max(sim.piece.y + 1.5, h + 3), low = h - 3.5;
    return [at.set(t.x, (top + low) / 2, t.z), top - low + 1, 7.5, side ? { top: 0, bottom: 46 } : { top: 88, bottom: 128 }];
  }
  return [at.set(t.x, h / 2, t.z), h + 2.6, 7, side ? { top: 0, bottom: 46 } : { top: 72, bottom: 64 }];
}

function frame(now) {
  requestAnimationFrame(frame);
  view.adapt(now - last);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  slow = Math.max(0, slow - dt);
  clock += dt * (slow > 0 ? 0.3 : 1);
  const began = performance.now();
  while (clock >= DT) {
    clock -= DT;
    for (const i of sim.items.values()) i.prev = { p: i.body.translation(), r: i.body.rotation() };
    sim.step();
    if (performance.now() - began > 20) clock = 0;   // too slow to catch up: run slower, never freeze
  }
  if (!playing && !reduced) view.yaw += dt * 0.12;
  if (playing) hud();
  view.frame(...framing(), dt, drag?.mode === 'pull');
  view.draw(sim, clock / DT, dt, sim.grab?.item.id);
}
view.frame(...framing(), 10);
requestAnimationFrame(frame);
$('play').disabled = false;
$('play').textContent = 'Play';
window.ganji = { sim, view };   // handy in the console
