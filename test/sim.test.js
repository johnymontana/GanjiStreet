import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '../libs/rapier3d.js';
import { Sim, ROWS, SHAPES } from '../src/sim.js';

await RAPIER.init();

function seeded(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const make = (seed = 1) => {
  const log = [];
  const sim = new Sim(RAPIER, { random: seeded(seed), on: (name, d) => log.push([name, d]) });
  return { sim, log, run: (s) => { for (let i = 0; i < s * 60; i++) sim.step(); }, count: (n) => log.filter((e) => e[0] === n).length };
};
// Pull a brick the way a finger does: a steady drag along its length.
function pull(sim, item, dir = 1, seconds = 5) {
  if (!sim.startPull(item)) return false;
  for (let i = 0; i < seconds * 60 && sim.grab; i++) { sim.dragPull(dir * Math.min(3.6, i / 40)); sim.step(); }
  sim.endPull();
  return sim.phase === 'drop';
}
const land = (sim) => { sim.dropPiece(); for (let i = 0; i < 600 && (sim.phase === 'drop' || sim.phase === 'settle'); i++) sim.step(); };

test('four towers stand on their own', () => {
  const { sim, run, count } = make();
  assert.equal(sim.items.size, 4 * ROWS * 3);
  run(20);
  assert.equal(count('collapse'), 0);
  for (const t of sim.towers) assert.ok(Math.abs(t.height - ROWS) < 0.1, `height ${t.height}`);
});

test('most first pulls come out clean', () => {
  let out = 0, fell = 0, tried = 0;
  for (let i = 3; i < 18; i++) {
    const { sim, run, count } = make(i);
    run(0.5);
    const item = [...sim.items.values()][i];
    tried++;
    if (pull(sim, item)) { out++; land(sim); }
    fell += count('collapse');
  }
  console.log(`  pulled ${out}/${tried}, towers lost ${fell}`);
  assert.ok(out >= tried * 0.8);
  assert.ok(fell <= 2);
});

test('the roof is off limits', () => {
  const { sim, run } = make();
  run(0.5);
  const roof = [...sim.items.values()].slice(18, 21);
  assert.ok(roof.every((b) => !sim.canPull(b)));
});

test('a pulled brick becomes a piece that lands and scores', () => {
  const { sim, run } = make(2);
  run(0.5);
  assert.ok(pull(sim, [...sim.items.values()][10]));
  assert.ok(sim.piece);
  land(sim);
  assert.equal(sim.phase, 'pull');
  assert.equal(sim.landed, 1);
  assert.ok(sim.score >= ROWS);
});

test('a full floor turns into three bricks and spares the leftovers', () => {
  const { sim, run, count } = make(4);
  run(0.5);
  const t = sim.towers[0], q = { x: 0, y: 0, z: 0, w: 1 }, o = { x: 0, y: 0, z: 0 };
  const put = (cells) => sim.addPiece(cells, 0xffffff, { x: t.x, y: ROWS + 0.5, z: t.z }, q, o, o, 0);
  put([[-1, 0, -1], [0, 0, -1], [1, 0, -1], [1, 0, 0]]);
  put([[-1, 0, 0], [0, 0, 0], [-1, 0, 1], [0, 0, 1]]);
  put([[1, 0, 1], [1, 1, 1], [1, 2, 1]]);
  run(0.5);
  sim.fuse(t);
  assert.equal(count('fused'), 1);
  const pieces = [...sim.items.values()].filter((i) => i.kind === 'piece');
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].cells.length, 2);
  assert.equal([...sim.items.values()].filter((i) => i.kind === 'brick').length, 4 * ROWS * 3 + 3);
  run(3);
  assert.equal(count('collapse'), 0);
});

test('gutting a tower brings it down, and losing all four ends the game', () => {
  const { sim, run, count } = make(5);
  run(0.5);
  for (const t of sim.towers) {
    [...sim.items.values()].filter((i) => i.tower === t.id && i.body.translation().y < 1).slice(0, 2).forEach((i) => sim.remove(i));
    for (const i of sim.items.values()) if (i.tower === t.id) i.body.wakeUp();
  }
  run(8);
  assert.equal(count('collapse'), 4);
  assert.equal(sim.phase, 'over');
  run(6);
  assert.equal(sim.items.size, 0);
});

test('turning a piece never loses cells or leaves the tower', () => {
  const { sim, run } = make();
  run(0.2);
  for (const type of Object.keys(SHAPES)) {
    sim.next = type;
    sim.spawn(sim.towers[0]);
    for (let i = 0; i < 24; i++) {
      sim.turnPiece(i % 3 === 0);
      sim.movePiece(i % 5 - 2, i % 7 - 3);
      const cells = sim.piece.cells;
      assert.equal(new Set(cells.map(String)).size, 4);
      for (const c of cells) for (const [k, g] of [[0, 'gx'], [2, 'gz']]) assert.ok(Math.abs(c[k] + sim.piece[g]) <= 2);
    }
  }
});

test('a careless bot can play whole games', () => {
  const results = [];
  for (let seed = 20; seed < 26; seed++) {
    const rnd = seeded(seed), { sim, run } = make(seed);
    run(0.5);
    for (let turn = 0; turn < 60 && sim.phase !== 'over'; turn++) {
      const options = [...sim.items.values()].filter((i) => sim.canPull(i));
      if (options.length) pull(sim, options[Math.floor(rnd() * options.length)], rnd() < 0.5 ? 1 : -1, 4);
      if (sim.phase === 'drop') { sim.movePiece(Math.floor(rnd() * 3) - 1, Math.floor(rnd() * 3) - 1); land(sim); }
      run(1);
    }
    results.push(`${sim.phase} after ${sim.landed} landed, score ${sim.score}, tallest ${sim.best.toFixed(1)}, fused ${sim.fused}, towers left ${sim.towers.filter((t) => t.alive).length}`);
  }
  console.log('  ' + results.join('\n  '));
});
