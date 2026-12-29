// Everything you see. Bricks keep the rainbow wireframe look of the 2015 demo.
import * as THREE from '../libs/three.module.min.js';
import { SPACING, rotateVec } from './sim.js';

const MAX_BRICKS = 240, MAX_CUBES = 900, SPARKS = 420;
const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;

// Draws glowing edges (and windows, for bricks) from the position inside the box,
// so lines stay crisp at any size and pixel density.
function boxMaterial(half, body) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
  m.customProgramCacheKey = () => body.glow;   // otherwise three.js shares one shader between both
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float seed; attribute float hot; varying vec3 vP; flat varying float vSeed; flat varying float vHot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vSeed = seed; vHot = hot;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vP; flat varying float vSeed; flat varying float vHot;
        const vec3 H = vec3(${half.map((n) => n.toFixed(3)).join(',')});
        float rnd(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        // distance to the closest edge: the middle one of the three face distances
        float edge() { vec3 d = H - abs(vP); return d.x + d.y + d.z - min(d.x, min(d.y, d.z)) - max(d.x, max(d.y, d.z)); }`)
      .replace('#include <color_fragment>', body.diffuse)
      .replace('#include <emissivemap_fragment>', body.glow);
  };
  return m;
}

const BRICK = {
  diffuse: 'vec3 tint = vColor.rgb; diffuseColor.rgb = mix(vec3(.035, .04, .055), tint, .07 + .25 * vHot);',
  glow: `float e = edge();
    float line = 1. - smoothstep(.028, .045, e);
    float halo = exp(-e * 11.) * .34;
    totalEmissiveRadiance += tint * (line * 1.15 + halo) * (1. + vHot * .9) + tint * vHot * .16;
    // Lit windows on the four sides
    vec3 fd = H - abs(vP);
    if (fd.y > .002) {
      bool wide = fd.x < fd.z;
      float u = wide ? vP.z : vP.x, n = wide ? 5. : 2., w = wide ? H.z : H.x;
      float cell = floor((u / w * .5 + .5) * n), f = fract((u / w * .5 + .5) * n);
      float pane = step(.27, f) * step(f, .73) * step(abs(vP.y + .02), .19);
      float side = wide ? sign(vP.x) : sign(vP.z) * 3.;
      float lit = step(.45, rnd(vec2(cell + side * 7., floor(vSeed * 997.))));
      totalEmissiveRadiance += pane * mix(vec3(.02, .03, .05), vec3(1., .74, .36) * .8, lit * (1. - vHot));
    }`,
};
const CUBE = {
  diffuse: 'vec3 tint = vColor.rgb; diffuseColor.rgb = tint * .82;',
  glow: `float e = edge();
    float bevel = 1. - smoothstep(.035, .06, e);
    float inner = smoothstep(.17, .19, e);
    diffuseColor.rgb = mix(diffuseColor.rgb, tint * .45, bevel);
    totalEmissiveRadiance += tint * (.16 + .16 * inner);`,
};

class Boxes {
  constructor(scene, size, half, body, max) {
    const g = new THREE.BoxGeometry(...size);
    this.seed = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.hot = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    g.setAttribute('seed', this.seed);
    g.setAttribute('hot', this.hot);
    this.mesh = new THREE.InstancedMesh(g, boxMaterial(half, body), max);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.ids = [];
    this.max = max;
    scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  put(matrix, color, seed, hot, id) {
    if (this.n >= this.max) return;
    this.mesh.setMatrixAt(this.n, matrix);
    this.mesh.setColorAt(this.n, color);
    this.seed.array[this.n] = seed;
    this.hot.array[this.n] = hot;
    this.ids[this.n++] = id;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true;
    this.seed.needsUpdate = this.hot.needsUpdate = true;
  }
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function street(scene) {
  const SIZE = 60, PX = 2048, u = PX / SIZE, mid = PX / 2, half = 1.35 * u;
  const map = canvasTexture(PX, PX, (g) => {
    g.fillStyle = '#1b1f29'; g.fillRect(0, 0, PX, PX);                       // pavement
    g.strokeStyle = '#262b38'; g.lineWidth = 2;
    for (let i = 0; i < PX; i += u * 1.5) { g.strokeRect(i, -5, u * 1.5, PX + 10); g.strokeRect(-5, i, PX + 10, u * 1.5); }
    g.fillStyle = '#0b0d13';                                                // two crossing roads
    g.fillRect(mid - half, 0, half * 2, PX); g.fillRect(0, mid - half, PX, half * 2);
    g.strokeStyle = '#59617a'; g.lineWidth = 4;
    for (const s of [-1, 1]) for (const e of [0, 1]) {
      const a = e ? mid + half : 0, b = e ? PX : mid - half, at = mid + s * half;
      g.beginPath(); g.moveTo(at, a); g.lineTo(at, b); g.moveTo(a, at); g.lineTo(b, at); g.stroke();
    }
    g.strokeStyle = '#ffd52e'; g.lineWidth = 4; g.setLineDash([u * 0.8, u * 0.7]);
    g.beginPath(); g.moveTo(mid, 0); g.lineTo(mid, mid - half * 2.2); g.moveTo(mid, mid + half * 2.2); g.lineTo(mid, PX);
    g.moveTo(0, mid); g.lineTo(mid - half * 2.2, mid); g.moveTo(mid + half * 2.2, mid); g.lineTo(PX, mid); g.stroke();
    g.setLineDash([]); g.fillStyle = '#c9d0e2';                              // zebra crossings
    for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
      const a = mid + i * half * 0.38 - u * 0.12, b = mid + s * half * 1.55 - u * 0.4;
      g.fillRect(a, b, u * 0.24, u * 0.8); g.fillRect(b, a, u * 0.8, u * 0.24);
    }
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshStandardMaterial({ map, roughness: 0.8 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const far = canvasTexture(128, 256, (g) => {
    g.fillStyle = '#0a0d15'; g.fillRect(0, 0, 128, 256);
    for (let y = 8; y < 250; y += 14) for (let x = 8; x < 120; x += 14) {
      g.fillStyle = Math.random() < 0.28 ? ['#e0a55a', '#7fb6c9', '#d8d3b8'][Math.floor(Math.random() * 3)] : '#121724';
      g.fillRect(x, y, 6, 8);
    }
  });
  const skyline = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ map: far }), 60);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, r = 33 + (i % 3) * 5, h = 6 + ((i * 37) % 17);
    m.makeRotationY(-a).setPosition(Math.cos(a) * r, h / 2, Math.sin(a) * r);
    skyline.setMatrixAt(i, m.multiply(new THREE.Matrix4().makeScale(3.6, h, 3.4)));
  }
  scene.add(skyline);

  // Street sign on the corner
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2), new THREE.MeshStandardMaterial({ color: 0x8c93a6 }));
  pole.position.set(1.62, 1.6, 1.62);
  const plate = canvasTexture(512, 96, (g) => {
    g.fillStyle = '#0c7a4a'; g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(7, 7, 498, 82);
    g.fillStyle = '#fff'; g.font = '700 58px Outfit, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Ganji Street', 256, 51);
  });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2, 0.38, 0.05), new THREE.MeshBasicMaterial({ map: plate }));
  sign.position.set(1.62, 3.1, 1.62);
  sign.rotation.y = Math.PI / 4;
  scene.add(pole, sign);
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = canvasTexture(4, 512, (g) => {
      const s = g.createLinearGradient(0, 0, 0, 512);
      s.addColorStop(0, '#04050a'); s.addColorStop(0.45, '#07131c'); s.addColorStop(0.7, '#123440'); s.addColorStop(1, '#07131c');
      g.fillStyle = s; g.fillRect(0, 0, 4, 512);
    });
    this.scene.fog = new THREE.Fog(0x07131c, 34, 75);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 160);
    this.scene.add(new THREE.HemisphereLight(0xbfe6ff, 0x1a1420, 1.5));
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
    sun.position.set(9, 26, 13);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(matchMedia('(pointer:coarse)').matches ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 20, bottom: -13, near: 1, far: 60 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    street(this.scene);

    this.bricks = new Boxes(this.scene, [0.976, 0.99, 2.98], [0.488, 0.495, 1.49], BRICK, MAX_BRICKS);
    this.cubes = new Boxes(this.scene, [0.97, 0.99, 0.97], [0.485, 0.495, 0.485], CUBE, MAX_CUBES);
    this.ghosts = Array.from({ length: 4 }, () => {
      const g = new THREE.BoxGeometry(0.98, 1, 0.98);
      const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.26, depthWrite: false }));
      fill.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })));
      fill.visible = false;
      this.scene.add(fill);
      return fill;
    });

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    this.sparks = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparks.frustumCulled = false;
    this.scene.add(this.sparks);
    this.spark = Array.from({ length: SPARKS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color() }));
    this.sparkAt = 0;

    this.yaw = 0.62; this.pitch = 0.34; this.zoom = 1;
    this.look = new THREE.Vector3(0, 3.6, 0); this.dist = 26; this.shake = 0;
    this.ray = new THREE.Raycaster();
    this.hue = new THREE.Color();
    this.inset = { top: 0, bottom: 0 };
    this.density = Math.min(devicePixelRatio, 2); this.pace = 16; this.settle = 0;
    this.resize();
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
  }

  resize() {
    const w = this.w = this.canvas.clientWidth || innerWidth, h = this.h = this.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(this.density);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Slow phone? Draw fewer pixels until the frame rate holds.
  adapt(ms) {
    if (ms > 200) return;                       // a pause, not a slow frame
    this.pace += (ms - this.pace) * 0.04;
    this.settle += ms;
    if (this.settle < 2500 || this.pace < 23 || this.density <= 1) return;
    this.density = Math.max(1, this.density - 0.35);
    this.settle = 0; this.pace = 16;
    this.resize();
  }

  // Move the camera towards a framing that shows `tall` x `wide` units around `at`.
  frame(at, tall, wide, inset, dt, hold) {
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const want = Math.max((tall * this.h) / (this.h - inset.top - inset.bottom) / 2 / half, wide / 2 / half / this.camera.aspect) * this.zoom + 1.5;
    if (!hold) {
      const k = 1 - Math.exp(-dt * 4.5);
      this.look.lerp(at, k);
      this.dist += (want - this.dist) * k;
      // Centre the action in the space the buttons and score leave free.
      this.inset.top += (inset.top - this.inset.top) * k;
      this.inset.bottom += (inset.bottom - this.inset.bottom) * k;
      this.camera.setViewOffset(this.w, this.h, 0, (this.inset.bottom - this.inset.top) / 2, this.w, this.h);
    }
    this.shake = Math.max(0, this.shake - dt * 1.4);
    const j = reduced ? 0 : this.shake * this.shake * 0.35, cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.look.x + Math.sin(this.yaw) * cp * this.dist + (Math.random() - 0.5) * j,
      Math.max(0.6, this.look.y + Math.sin(this.pitch) * this.dist + (Math.random() - 0.5) * j),
      this.look.z + Math.cos(this.yaw) * cp * this.dist,
    );
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();
  }

  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (0.5 - v.y * 0.5) * this.h };
  }

  pick(px, py) {
    this.ray.setFromCamera({ x: (px / this.w) * 2 - 1, y: 1 - (py / this.h) * 2 }, this.camera);
    // Instance bounds go stale as bodies move, so drop them before testing.
    this.bricks.mesh.boundingSphere = this.cubes.mesh.boundingSphere = null;
    const hits = this.ray.intersectObjects([this.bricks.mesh, this.cubes.mesh]);
    if (hits.length) return { id: (hits[0].object === this.bricks.mesh ? this.bricks : this.cubes).ids[hits[0].instanceId], point: hits[0].point };
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    return d.y < 0 ? { id: 0, point: o.clone().addScaledVector(d, -o.y / d.y) } : null;
  }

  // Fingers are blunt: if the exact spot is no use, try a ring of spots around it.
  pickNear(px, py, wanted) {
    const first = this.pick(px, py);
    if (wanted(first)) return first;
    for (const r of [9, 18]) for (let a = 0; a < 8; a++) {
      const hit = this.pick(px + Math.cos(a * 0.785) * r, py + Math.sin(a * 0.785) * r);
      if (wanted(hit)) return hit;
    }
    return first;
  }

  burst(at, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const s = this.spark[this.sparkAt = (this.sparkAt + 1) % SPARKS];
      s.life = 0.5 + Math.random() * 0.6;
      s.p.set(at.x + (Math.random() - 0.5) * 2, at.y + (Math.random() - 0.5), at.z + (Math.random() - 0.5) * 2);
      s.v.randomDirection().multiplyScalar(speed * (0.4 + Math.random()));
      s.v.y += speed * 0.5;
      color === null ? s.c.setHSL(Math.random(), 1, 0.6) : s.c.set(color);
    }
  }

  draw(sim, blend, dt, hotId) {
    const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Vector3();
    this.bricks.begin(); this.cubes.begin();
    for (const item of sim.items.values()) {
      const p = item.body.translation(), r = item.body.rotation(), o = item.prev;
      pos.set(p.x, p.y, p.z); q.set(r.x, r.y, r.z, r.w);
      if (o) { c.set(o.p.x, o.p.y, o.p.z); q2.set(o.r.x, o.r.y, o.r.z, o.r.w); pos.lerpVectors(c, pos.clone(), blend); q2.slerp(q, blend); q.copy(q2); }
      if (item.kind === 'brick') {
        this.bricks.put(m.compose(pos, q, one), this.hue.setHSL(item.hue, 0.95, 0.6), item.hue, item.id === hotId ? 1 : 0, item.id);
      } else {
        this.hue.set(item.color);
        for (const cell of item.cells) {
          const [x, y, z] = rotateVec(q, cell);
          this.cubes.put(m.compose(c.set(pos.x + x, pos.y + y, pos.z + z), q, one), this.hue, 0, 0, item.id);
        }
      }
    }
    const piece = sim.piece;
    this.ghosts.forEach((g) => { g.visible = !!piece; });
    if (piece) {
      this.hue.set(piece.color);
      q.identity();
      const gap = piece.gap ?? sim.clearance();
      sim.cellPositions().forEach((cell, i) => {
        this.cubes.put(m.compose(c.set(cell.x, cell.y, cell.z), q, one), this.hue, 0, 0, -1);
        const g = this.ghosts[i];
        g.position.set(cell.x, cell.y - gap, cell.z);
        g.material.color.set(piece.color);
      });
    }
    this.bricks.end(); this.cubes.end();

    const sp = this.sparks.geometry.attributes.position, sc = this.sparks.geometry.attributes.color;
    this.spark.forEach((s, i) => {
      if (s.life > 0) { s.life -= dt; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt); }
      const a = Math.max(0, Math.min(1, s.life * 2));
      sp.setXYZ(i, s.p.x, s.life > 0 ? s.p.y : -50, s.p.z);
      sc.setXYZ(i, s.c.r * a, s.c.g * a, s.c.b * a);
    });
    sp.needsUpdate = sc.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }
}
export { SPACING, reduced };
