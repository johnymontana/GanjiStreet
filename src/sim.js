// GanjiStreet rules and physics. No rendering in here, so it runs in Node too.
//
// The loop: pull a brick out of a tower (Jenga), it turns into a tetromino,
// land that on a roof (Tetris). Fill a 3x3 floor and it becomes three fresh bricks.

export const ROWS = 7;          // same tower height as the 2015 version
export const SPACING = 6.5;     // distance between tower centres
export const PULLED = 2.5;      // how far a brick must slide to count as out
const FALLEN_FLOORS = 2.6;      // losing this many floors at once is a collapse
const GRAVITY = 20;
const BRICK_GRIP = 0.6;
const PULL_GRIP = 0.16;         // a steady hand: the brick being pulled drags less on its neighbours
export const DT = 1 / 60;

export const SHAPES = {
  I: { cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [2, 0, 0]], color: 0x25d9f5 },
  O: { cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], color: 0xffd52e },
  T: { cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [0, 0, 1]], color: 0xc65bff },
  S: { cells: [[0, 0, 0], [1, 0, 0], [-1, 0, 1], [0, 0, 1]], color: 0x4be36a },
  Z: { cells: [[-1, 0, 0], [0, 0, 0], [0, 0, 1], [1, 0, 1]], color: 0xff4d5e },
  J: { cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [1, 0, 1]], color: 0x4f7dff },
  L: { cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [-1, 0, 1]], color: 0xff9130 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const len = (v) => Math.hypot(v.x, v.y, v.z);

export function rotateVec(q, [x, y, z]) {
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return [
    x + q.w * tx + q.y * tz - q.z * ty,
    y + q.w * ty + q.z * tx - q.x * tz,
    z + q.w * tz + q.x * ty - q.y * tx,
  ];
}

export class Sim {
  constructor(RAPIER, { random = Math.random, on = () => {} } = {}) {
    this.R = RAPIER;
    this.random = random;
    this.on = on;               // on(eventName, details)
    this.reset();
  }

  reset() {
    this.world?.free();
    const R = this.R;
    this.world = new R.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    this.world.integrationParameters.numSolverIterations = 10;
    this.world.createCollider(R.ColliderDesc.cuboid(60, 1, 60).setTranslation(0, -1, 0).setFriction(0.8));
    this.items = new Map();
    this.nextId = 1;
    this.bag = [];
    this.next = this.draw();
    this.score = 0;
    this.landed = 0;
    this.fused = 0;
    this.best = ROWS;           // tallest tower this game
    this.time = 0;
    this.phase = 'pull';        // pull -> drop -> settle -> pull ... -> over
    this.grab = null;
    this.piece = null;
    const h = SPACING / 2;
    this.towers = [[-h, -h], [h, -h], [-h, h], [h, h]].map(([x, z], id) => ({ id, x, z, alive: true, height: ROWS, settled: ROWS, low: 0 }));
    for (const t of this.towers) for (let y = 0; y < ROWS; y++) this.addLayer(t, y + 0.5, y % 2 === 0, true);
  }

  draw() {
    if (!this.bag.length) {
      this.bag = Object.keys(SHAPES);
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop();
  }

  // ---- bodies ----------------------------------------------------------

  addLayer(tower, y, alongX, varied, ox = 0, oz = 0) {
    // As in a real set, some bricks are a hair thin. Those carry no load and slide easily.
    const thin = varied && this.random() < 0.75 ? Math.floor(this.random() * 3) : -1;
    for (let i = 0; i < 3; i++) {
      const hy = i === thin ? 0.492 : 0.5;
      const off = i - 1;
      const pos = { x: tower.x + ox + (alongX ? 0 : off), y: y - (0.5 - hy), z: tower.z + oz + (alongX ? off : 0) };
      const s = Math.SQRT1_2;
      const rot = alongX ? { x: 0, y: s, z: 0, w: s } : { x: 0, y: 0, z: 0, w: 1 };
      const body = this.world.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(rot).setCcdEnabled(true));
      this.world.createCollider(this.R.ColliderDesc.cuboid(0.488, hy, 1.49).setFriction(BRICK_GRIP).setRestitution(0.02), body);
      this.track({ kind: 'brick', body, tower: tower.id, hy, hue: this.random() });
    }
  }

  addPiece(cells, color, pos, rot, vel, spin, tower) {
    const body = this.world.createRigidBody(this.R.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z).setRotation(rot)
      .setLinvel(vel.x, vel.y, vel.z).setAngvel(spin).setCcdEnabled(true));
    for (const [x, y, z] of cells) {
      this.world.createCollider(this.R.ColliderDesc.cuboid(0.485, 0.5, 0.485).setTranslation(x, y, z).setFriction(0.7).setRestitution(0.02), body);
    }
    return this.track({ kind: 'piece', body, cells, color, tower });
  }

  track(item) {
    item.id = this.nextId++;
    item.last = { x: 0, y: 0, z: 0 };
    item.litter = 0;
    this.items.set(item.id, item);
    return item;
  }

  remove(item) {
    if (this.grab?.item === item) this.grab = null;
    this.world.removeRigidBody(item.body);
    this.items.delete(item.id);
  }

  // Highest point of an item, used for tower heights.
  top(item) {
    const p = item.body.translation();
    if (item.kind === 'brick') return p.y + item.hy;
    const q = item.body.rotation();
    return Math.max(...item.cells.map((c) => p.y + rotateVec(q, c)[1])) + 0.5;
  }

  nearest(x, z) {
    return this.towers.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
  }

  measure() {
    for (const t of this.towers) t.height = 0;
    for (const item of this.items.values()) {
      const p = item.body.translation();
      if (Math.abs(item.body.linvel().y) > 2) continue;
      const t = this.nearest(p.x, p.z);
      if (Math.max(Math.abs(p.x - t.x), Math.abs(p.z - t.z)) < 2.1) t.height = Math.max(t.height, this.top(item));
    }
  }

  calm() {
    for (const { body } of this.items.values()) {
      if (!body.isSleeping() && (len(body.linvel()) > 0.12 || len(body.angvel()) > 0.12)) return false;
    }
    return true;
  }

  // ---- pulling (the Jenga half) ----------------------------------------

  canPull(item) {
    if (this.phase !== 'pull' || item?.kind !== 'brick') return false;
    const p = item.body.translation();
    const t = this.nearest(p.x, p.z);
    return t.alive && t.height > this.top(item) + 0.6;   // not from the roof
  }

  startPull(item) {
    if (!this.canPull(item)) return false;
    const p = item.body.translation();
    const [x, , z] = rotateVec(item.body.rotation(), [0, 0, 1]);
    const l = Math.hypot(x, z) || 1;
    const t = this.nearest(p.x, p.z);
    this.grab = { item, tower: t, axis: { x: x / l, z: z / l }, from: { x: p.x, y: p.y, z: p.z }, target: 0, moved: 0, strain: 0 };
    this.setGrip(item, true);
    item.body.wakeUp();
    return true;
  }

  setGrip(item, pulling) {
    const c = item.body.collider(0), rule = this.R.CoefficientCombineRule;
    c.setFriction(pulling ? PULL_GRIP : BRICK_GRIP);
    c.setFrictionCombineRule(pulling ? rule.Min : rule.Average);
  }

  dragPull(target) { if (this.grab) this.grab.target = clamp(target, -3.6, 3.6); }

  endPull() {
    if (!this.grab) return;
    const { body } = this.grab.item;
    this.setGrip(this.grab.item, false);
    body.setGravityScale(1, true);
    body.setAngularDamping(0);
    this.grab = null;
  }

  stepPull() {
    const g = this.grab;
    if (!g) return;
    const { body } = g.item, p = body.translation(), v = body.linvel(), a = g.axis;
    g.moved = (p.x - g.from.x) * a.x + (p.z - g.from.z) * a.z;
    const speed = v.x * a.x + v.z * a.z;
    // A spring from the finger to the brick: drag further to pull harder.
    const force = clamp(420 * (g.target - g.moved) - 75 * speed, -1300, 1300);
    g.strain = Math.abs(force) / 1300;
    body.applyImpulse({ x: a.x * force * DT, y: 0, z: a.z * force * DT }, true);
    const offset = (p.x - g.tower.x) * a.x + (p.z - g.tower.z) * a.z;
    if (Math.abs(offset) > 1.35) {        // past tipping point: the hand holds it up
      body.setGravityScale(0, true);
      body.setAngularDamping(12);
      body.applyImpulse({ x: 0, y: (90 * (g.from.y - p.y) - 25 * v.y) * DT, z: 0 }, true);
    }
    if (Math.abs(offset) > PULLED) {
      const at = { ...p }, { tower } = g;
      this.remove(g.item);
      this.on('pulled', { at, tower });
      this.spawn(tower.alive ? tower : this.towers.find((t) => t.alive));
    }
  }

  // ---- dropping (the Tetris half) --------------------------------------

  spawn(tower) {
    if (!tower) return;
    const type = this.next;
    this.next = this.draw();
    this.phase = 'drop';
    this.piece = { type, color: SHAPES[type].color, cells: SHAPES[type].cells.map((c) => [...c]), tower, gx: 0, gz: 0, y: 0, fast: false };
    this.fit();
    this.piece.y = this.hoverHeight(tower);
    this.on('spawn', { type });
  }

  hoverHeight(t) { return Math.max(t.height, t.settled) + 6; }

  // Keep the piece over its tower, with at most one cell hanging past the edge.
  fit() {
    const p = this.piece;
    for (const [k, g] of [[0, 'gx'], [2, 'gz']]) {
      const v = p.cells.map((c) => c[k]);
      p[g] = clamp(p[g], -2 - Math.min(...v), 2 - Math.max(...v));
    }
  }

  movePiece(dx, dz) {
    if (!this.piece) return;
    this.piece.gx += dx;
    this.piece.gz += dz;
    this.fit();
  }

  sendPiece(tower) {
    const p = this.piece;
    if (!p || p.fast || !tower.alive || tower === p.tower) return;
    p.tower = tower;
    p.gx = p.gz = 0;
    p.y = Math.max(p.y, this.hoverHeight(tower) - 1);
    this.fit();
  }

  turnPiece(tip = false) {
    const p = this.piece;
    if (!p || p.fast) return;
    p.cells = p.cells.map(([x, y, z]) => (tip ? [x, -z, y] : [z, y, -x]));
    // Recentre so repeated turns do not walk the piece sideways.
    for (const k of [0, 1, 2]) {
      const v = p.cells.map((c) => c[k]), mid = Math.floor((Math.min(...v) + Math.max(...v)) / 2);
      if (mid) p.cells.forEach((c) => { c[k] -= mid; });
    }
    this.fit();
    p.y += Math.max(0, 0.1 - this.clearance());
  }

  dropPiece() { if (this.piece) this.piece.fast = true; }

  cellPositions(p = this.piece) {
    return p.cells.map(([x, y, z]) => ({ x: p.tower.x + p.gx + x, y: p.y + y, z: p.tower.z + p.gz + z }));
  }

  // Free space below the falling piece.
  clearance() {
    const shape = new this.R.Cuboid(0.46, 0.5, 0.46);
    let d = 60;
    for (const c of this.cellPositions()) {
      const hit = this.world.castShape(c, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -1, z: 0 }, shape, 0, 60, true);
      if (hit) d = Math.min(d, hit.time_of_impact);
    }
    return d;
  }

  get fallSpeed() { return Math.min(0.7 + this.landed * 0.035, 3); }

  stepPiece() {
    const p = this.piece;
    if (!p) return;
    if (!p.tower.alive) {
      const t = this.towers.find((o) => o.alive);
      if (!t) return;
      p.fast = false;
      this.sendPiece(t);
    }
    p.gap = this.clearance();
    const step = (p.fast ? 26 : this.fallSpeed) * DT;
    if (p.gap > step + 0.01) { p.y -= step; return; }
    p.y -= Math.max(0, p.gap - 0.005);
    const at = { x: p.tower.x + p.gx, y: p.y, z: p.tower.z + p.gz };
    const item = this.addPiece(p.cells, p.color, at, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: p.fast ? -5 : -1, z: 0 }, { x: 0, y: 0, z: 0 }, p.tower.id);
    this.on('land', { at, hard: p.fast });
    this.piece = null;
    this.phase = 'settle';
    this.settling = { item, since: this.time };
  }

  stepSettle() {
    const waited = this.time - this.settling.since;
    if (waited < 0.6 || (waited < 4 && !this.calm())) return;
    const { item } = this.settling;
    this.settling = null;
    if (this.items.has(item.id)) {
      const p = item.body.translation(), t = this.nearest(p.x, p.z);
      const on = t.alive && p.y > 1.5 && Math.max(Math.abs(p.x - t.x), Math.abs(p.z - t.z)) < 2.6;
      if (on) {
        this.landed++;
        const points = Math.round(this.top(item));
        this.score += points;
        this.on('score', { points, at: { ...p } });
      } else this.on('missed', { at: { ...p } });
    }
    for (const t of this.towers) if (t.alive) this.fuse(t);
    this.measure();
    for (const t of this.towers) if (t.alive) { t.settled = t.height; this.best = Math.max(this.best, t.height); }
    if (this.phase === 'over') return;
    this.phase = 'pull';
    // Nothing left to pull anywhere: the street hands you a free piece.
    if (![...this.items.values()].some((i) => this.canPull(i))) this.spawn(this.towers.find((t) => t.alive));
  }

  // A full 3x3 floor of tetromino cells becomes three new bricks.
  fuse(tower) {
    const floors = new Map();
    for (const item of this.items.values()) {
      if (item.kind !== 'piece') continue;
      const p = item.body.translation(), q = item.body.rotation();
      item.cells.forEach((cell, i) => {
        const [cx, cy, cz] = rotateVec(q, cell);
        const x = p.x + cx - tower.x, y = p.y + cy, z = p.z + cz - tower.z;
        const gx = Math.round(x), gz = Math.round(z), gy = Math.round(y - 0.5);
        if (Math.abs(gx) > 1 || Math.abs(gz) > 1 || Math.abs(y - 0.5 - gy) > 0.35) return;
        if (!floors.has(gy)) floors.set(gy, new Map());
        floors.get(gy).set(`${gx},${gz}`, { item, i, x, y, z, gx, gz });
      });
    }
    for (const [gy, cells] of [...floors].sort((a, b) => b[0] - a[0])) {
      if (cells.size < 9) continue;
      const list = [...cells.values()];
      if (list.some((c) => !this.items.has(c.item.id))) continue;   // already split this pass
      const mean = (f) => list.reduce((s, c) => s + f(c), 0) / 9;
      const ox = mean((c) => c.x), oz = mean((c) => c.z), y = mean((c) => c.y);
      const used = new Map();
      for (const c of list) used.set(c.item, (used.get(c.item) ?? new Set()).add(c.i));
      for (const [item, gone] of used) this.split(item, gone);
      this.addLayer(tower, y, gy % 2 === 0, false, ox, oz);
      this.fused++;
      this.score += 50;
      this.on('fused', { at: { x: tower.x, y, z: tower.z }, tower });
      return this.fuse(tower);
    }
  }

  // Remove some cells from a piece. Whatever is left breaks into connected parts.
  split(item, gone) {
    let left = item.cells.filter((_, i) => !gone.has(i));
    const pos = { ...item.body.translation() }, rot = { ...item.body.rotation() };
    const vel = { ...item.body.linvel() }, spin = { ...item.body.angvel() };
    this.remove(item);
    while (left.length) {
      const part = [left.pop()];
      for (let i = 0; i < part.length; i++) {
        left = left.filter((c) => {
          const near = Math.abs(c[0] - part[i][0]) + Math.abs(c[1] - part[i][1]) + Math.abs(c[2] - part[i][2]) === 1;
          if (near) part.push(c);
          return !near;
        });
      }
      this.addPiece(part, item.color, pos, rot, vel, spin, item.tower);
    }
  }

  // ---- collapse --------------------------------------------------------

  checkTowers() {
    this.measure();
    for (const t of this.towers) {
      if (!t.alive) {
        if (t.sweepAt && this.time > t.sweepAt) {
          t.sweepAt = 0;
          for (const item of [...this.items.values()]) {
            const p = item.body.translation(), n = this.nearest(p.x, p.z);
            if (!n.alive) { this.on('swept', { at: { ...p } }); this.remove(item); }
          }
        }
        continue;
      }
      const down = t.height < t.settled - FALLEN_FLOORS || t.height < 2.5;
      t.low = down ? t.low + DT : 0;
      if (t.low < 0.25) continue;
      t.alive = false;
      t.sweepAt = this.time + 4.5;
      if (this.grab?.tower === t) this.endPull();
      this.on('collapse', { tower: t, floors: t.settled });
      if (!this.towers.some((o) => o.alive)) {
        this.endPull();
        this.piece = null;
        this.phase = 'over';
        this.on('over', { score: this.score });
      }
    }
  }

  clearLitter() {
    for (const item of [...this.items.values()]) {
      const p = item.body.translation(), t = this.nearest(p.x, p.z);
      const out = Math.max(Math.abs(p.x - t.x), Math.abs(p.z - t.z)) > 2.6 && p.y < 2;
      item.litter = out && this.grab?.item !== item ? item.litter + DT : 0;
      if (item.litter > 3.5 || p.y < -5) { this.on('swept', { at: { ...p } }); this.remove(item); }
    }
  }

  step() {
    this.time += DT;
    this.stepPull();
    this.stepPiece();
    this.world.step();
    for (const item of this.items.values()) {
      if (item.body.isSleeping()) continue;
      const v = item.body.linvel(), l = item.last;
      const hit = Math.hypot(v.x - l.x, v.y - l.y, v.z - l.z);
      if (hit > 1.6) this.on('hit', { force: hit, kind: item.kind });
      item.last = { x: v.x, y: v.y, z: v.z };
    }
    this.checkTowers();
    this.clearLitter();
    if (this.phase === 'settle') this.stepSettle();
  }
}
