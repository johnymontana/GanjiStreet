// Small synthesised sounds, so there are no audio files to load.
let ctx = null, out = null, noise = null, lastHit = 0;
export let enabled = true;

export function unlock() {
  if (!ctx) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    ctx = new Audio();
    out = ctx.createGain();
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  out.gain.value = enabled ? 0.5 : 0;
  ctx.resume?.().catch(() => {});
}
export function toggle() { enabled = !enabled; unlock(); return enabled; }

function burst(freq, q, seconds, level) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.5, seconds);
}
function tone(freq, at, seconds, level, type = 'triangle') {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + seconds + 0.05);
}
export function hit(force) {
  const now = performance.now();
  if (now - lastHit < 28) return;
  lastHit = now;
  burst(500 + Math.random() * 900, 5, 0.09, Math.min(1.6, force * 0.16));
}
export function pulled() { [330, 440, 660].forEach((f, i) => tone(f, i * 0.06, 0.18, 0.25)); }
export function fused() { [392, 494, 587, 784, 988].forEach((f, i) => tone(f, i * 0.07, 0.6, 0.28)); }
export function collapse() { burst(90, 0.8, 1, 3); tone(70, 0, 1.4, 0.7, 'sine'); }
export function over() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4 + i * 0.22, 0.5, 0.25)); }
