// dim.contact: intro gate, orrery camera, planet zoom, ripple field and live GitHub numbers
const $ = (s, r = document) => r.querySelector(s);
const body = document.body;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const VIEW_W = 1440, VIEW_H = 900, STAGES = 3;

const state = { phase: 'gate', stage: 0, focus: null, mx: 0, my: 0, inside: false };
const cam = $('#cam');

// ------------------------------------------------------------ geometry: the visible part of the 1440x900 view
function visible() {
  const w = innerWidth, h = innerHeight, k = Math.max(w / VIEW_W, h / VIEW_H);
  const vw = w / k, vh = h / k;
  return { k, x0: (VIEW_W - vw) / 2, y0: (VIEW_H - vh) / 2, w: vw, h: vh, narrow: w < 860 };
}
function toView(clientX, clientY) {
  const v = visible();
  return { x: v.x0 + clientX / v.k, y: v.y0 + clientY / v.k };
}

// where the orrery sits for each stage: centre x, centre y and scale
function camFor(stage) {
  const v = visible(), cx = v.x0 + v.w / 2;
  if (v.narrow) {
    const s = Math.min(1, v.w / 1000, v.h / 900);
    return [[cx, v.y0 + v.h * .5, s * 1.1], [cx, v.y0 + v.h * .2, s * .55], [cx, v.y0 + v.h * .24, s * .5]][stage];
  }
  return [[v.x0 + v.w * .53, v.y0 + v.h * .52, Math.min(1, v.h / 900)],
          [v.x0 + v.w * .76, v.y0 + v.h * .5, .78],
          [cx, v.y0 + v.h * .32, .5]][stage];
}

// ------------------------------------------------------------ ripple field: M3E shapes drawn on a canvas
// m3e-shape stores each shape as a normalised clip-path polygon (every shape has the same point count, so they morph).
// The field reads those polygons back from the library and draws ~800 morphing dots per frame on one canvas.
const MORPH = ['circle', '12-sided-cookie', 'sunny', '12-sided-cookie', 'circle'];
const CYCLE = 4, FRAMES = 64;
function bezier(p1x, p1y, p2x, p2y) {
  const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx, cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
  const X = t => ((ax * t + bx) * t + cx) * t, Y = t => ((ay * t + by) * t + cy) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx;
  return x => { let t = x; for (let i = 0; i < 8; i++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; } return Y(Math.min(1, Math.max(0, t))); };
}
const ease = bezier(.2, 0, 0, 1);
let frames = null;     // per animation frame: [Path2D, scale, alpha]
function buildFrames(shapes) {
  frames = [];
  for (let f = 0; f < FRAMES; f++) {
    const t = f / FRAMES;
    const seg = Math.min(3, Math.floor(t * 4)), u = ease(t * 4 - seg);
    const A = shapes[MORPH[seg]], B = shapes[MORPH[seg + 1]];
    const path = new Path2D();
    for (let i = 0; i < A.length; i++) {
      const x = A[i][0] + (B[i][0] - A[i][0]) * u, y = A[i][1] + (B[i][1] - A[i][1]) * u;
      i ? path.lineTo(x, y) : path.moveTo(x, y);
    }
    path.closePath();
    const half = t < .5 ? ease(t * 2) : 1 - ease(t * 2 - 1);
    frames.push([path, .24 + .28 * half, .3 + .6 * half]);
  }
}
function circlePoints(n) { return Array.from({ length: n }, (_, i) => [10 * Math.cos(2 * Math.PI * i / n), 10 * Math.sin(2 * Math.PI * i / n)]); }
buildFrames({ circle: circlePoints(60), '12-sided-cookie': circlePoints(60), sunny: circlePoints(60) });   // until M3E has loaded

async function m3eShapes() {
  try {
    await customElements.whenDefined('m3e-shape');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-200px;top:0;visibility:hidden';
    host.innerHTML = [...new Set(MORPH)].map(n => `<m3e-shape name="${n}"></m3e-shape>`).join('');
    document.body.append(host);
    const els = [...host.children];
    await Promise.all(els.map(e => e.updateComplete));
    const shapes = {};
    for (const el of els) {
      const cp = getComputedStyle(el.shadowRoot.querySelector('.wrapper')).clipPath;
      const pts = [...cp.matchAll(/(-?[\d.]+)%\s+(-?[\d.]+)%/g)].map(m => [m[1] / 5 - 10, m[2] / 5 - 10]);
      if (pts.length < 12) throw new Error('no polygon');
      const step = Math.max(1, Math.floor(pts.length / 60));      // 300 points is more than a small dot needs
      shapes[el.getAttribute('name')] = pts.filter((_, i) => i % step === 0);
    }
    host.remove();
    const n = Math.min(...Object.values(shapes).map(p => p.length));
    for (const k in shapes) shapes[k] = shapes[k].slice(0, n);
    buildFrames(shapes);
    body.classList.add('m3e-shapes');
  } catch (e) { /* the dots stay as plain circles */ }
}

const canvas = $('#field'), ctx = canvas.getContext('2d');
const trailCanvas = $('#trail'), tctx = trailCanvas.getContext('2d');
const trail = [], sparks = [];
const TRAIL_MS = 260, SPARK_MS = 750, SPARK_GAP = 16;
let lastSpark = null;
addEventListener('pointermove', e => {
  if (e.pointerType === 'touch' || reduced) return;
  const now = performance.now();
  trail.push([e.clientX, e.clientY, now]);
  if (!lastSpark) lastSpark = [e.clientX, e.clientY];
  let gap = Math.hypot(e.clientX - lastSpark[0], e.clientY - lastSpark[1]);
  while (gap >= SPARK_GAP && sparks.length < 160) {
    const f = SPARK_GAP / gap;
    lastSpark = [lastSpark[0] + (e.clientX - lastSpark[0]) * f, lastSpark[1] + (e.clientY - lastSpark[1]) * f];
    const a = Math.random() * Math.PI * 2, v = 8 + Math.random() * 18;
    sparks.push({ x: lastSpark[0], y: lastSpark[1], vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: now, size: .45 + Math.random() * .4, phase: Math.random() });
    gap -= SPARK_GAP;
  }
}, { passive: true });
document.addEventListener('mouseleave', () => { trail.length = 0; lastSpark = null; });
let trailDirty = false;
function drawTrail(now) {
  while (trail.length && now - trail[0][2] > TRAIL_MS) trail.shift();
  while (sparks.length && now - sparks[0].born > SPARK_MS) sparks.shift();
  if (!trail.length && !sparks.length) {
    if (trailDirty) { tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, trailCanvas.width, trailCanvas.height); trailDirty = false; }
    return;
  }
  trailDirty = true;
  tctx.setTransform(1, 0, 0, 1, 0, 0);
  tctx.clearRect(0, 0, trailCanvas.width, trailCanvas.height);
  tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // the streak: segments thin out and fade towards the tail
  tctx.lineCap = 'round'; tctx.strokeStyle = '#fff';
  for (let i = 1; i < trail.length; i++) {
    const life = 1 - (now - trail[i][2]) / TRAIL_MS;
    tctx.globalAlpha = life * .7; tctx.lineWidth = .5 + life * 2.2;
    tctx.beginPath(); tctx.moveTo(trail[i - 1][0], trail[i - 1][1]); tctx.lineTo(trail[i][0], trail[i][1]); tctx.stroke();
  }
  // shed shapes: drift outward, morph through the M3E shapes, shrink and fade
  tctx.fillStyle = '#fff';
  for (const s of sparks) {
    const age = (now - s.born) / SPARK_MS, k = 1 - ease(age), dt = (now - s.born) / 1000;
    const [path] = frames[Math.floor((s.phase + age) * FRAMES) % FRAMES];
    tctx.globalAlpha = .85 * k;
    const sc = s.size * k * .5;
    tctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (s.x + s.vx * dt), dpr * (s.y + s.vy * dt));
    tctx.fill(path);
  }
}
const dots = [];
for (let y = 20; y < VIEW_H; y += 40) for (let x = 20; x < VIEW_W; x += 40) dots.push({ x, y, off: 0 });
let rippleKey = '';
function ripple(ox, oy) {
  const key = Math.round(ox) + ',' + Math.round(oy);
  if (key === rippleKey) return;
  rippleKey = key;
  // waves travel outward from the centre of the orbit
  for (const d of dots) d.off = (Math.hypot(d.x - ox, d.y - oy) / 90) % CYCLE;
}
let dpr = 1;
function sizeCanvas() {
  dpr = Math.min(2, devicePixelRatio || 1);
  for (const c of [canvas, trailCanvas]) { c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr); }
}
function drawField(now) {
  if (state.phase === 'live' || reduced) {
    const v = visible(), k = v.k * dpr, time = reduced ? 1 : now / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    for (const d of dots) {
      const px = (d.x - v.x0) * k, py = (d.y - v.y0) * k;
      if (px < -20 || py < -20 || px > canvas.width + 20 || py > canvas.height + 20) continue;
      const t = (((time - d.off) % CYCLE) + CYCLE) % CYCLE / CYCLE;
      const [path, sc, a] = frames[Math.floor(t * FRAMES) % FRAMES];
      ctx.globalAlpha = a;
      ctx.setTransform(k * sc, 0, 0, k * sc, px, py);
      ctx.fill(path);
    }
  }
  flick();
  if (state.phase === 'live') drawTrail(now);
  if (!reduced) requestAnimationFrame(drawField);
}

// ------------------------------------------------------------ render
function camera() {
  const v = visible();
  if (state.focus) {
    const fs = v.narrow ? 1.7 : 2.4;
    const tx = v.narrow ? v.x0 + v.w / 2 : v.x0 + v.w * .28, ty = v.narrow ? v.y0 + v.h * .24 : v.y0 + v.h / 2;
    return [tx - fs * state.focus.lx, ty - fs * state.focus.ly, fs];
  }
  if (state.phase !== 'live') return [v.x0 + v.w / 2, v.y0 + v.h / 2, Math.min(2.6, v.h / 340, v.w / 300)];
  return camFor(state.stage);
}
function render() {
  const c = camera();
  cam.style.transform = `translate(${c[0].toFixed(1)}px, ${c[1].toFixed(1)}px) scale(${c[2]})`;
  ripple(c[0], c[1]);
  const f = state.focus;
  body.classList.toggle('labels', state.phase === 'live' && state.stage === 0 && !f);
  body.classList.toggle('focused', !!f);
  $('#ring-b').style.opacity = f ? (f.ring === 'b' ? 1 : .2) : 1;
  $('#ring-d').style.opacity = f ? (f.ring === 'd' ? 1 : .2) : 1;
  document.querySelectorAll('.stage').forEach(el => el.classList.toggle('on', state.phase === 'live' && !f && +el.dataset.stage === state.stage));
}
// ------------------------------------------------------------ intro: press any key, the avatar plays once, the orrery assembles
function setPhase(p) {
  state.phase = p;
  body.className = body.className.replace(/phase-\w+/, 'phase-' + p);
  render();
}
let entered = false;
function enter() {
  if (entered) return;
  entered = true;
  setPhase('fade');
  const img = new Image();
  // a fresh URL each visit, so the GIF starts from its first (black) frame
  img.src = 'assets/avatar-reveal.gif?v=' + Date.now();
  const loaded = img.decode().catch(() => {});
  setTimeout(async () => {
    let settled = false;
    const settle = () => { if (!settled) { settled = true; setPhase('live'); $('#gate').remove(); } };
    const safety = setTimeout(settle, 7000);
    await loaded;
    clearTimeout(safety);
    $('#av-once').setAttribute('href', img.src);
    setPhase('play');
    setTimeout(settle, reduced ? 300 : 2500);
  }, 650);
}
$('#gate').addEventListener('click', enter);

// ------------------------------------------------------------ stages and planets
function go(i) {
  state.stage = (i + STAGES) % STAGES;
  state.focus = null;
  $('#detail').hidden = true;
  render();
}
function unfocus() {
  if (!state.focus) return;
  state.focus = null;
  $('#detail').hidden = true;
  render();
}
function focusOn(node) {
  if (state.phase !== 'live') return;
  const name = node.dataset.name, d = window.DETAILS[name];
  const b = node.querySelector('.dot').getBoundingClientRect();
  const v = toView(b.left + b.width / 2, b.top + b.height / 2);
  const c = camera();
  // the planet's position inside the orrery, so the camera can fly to it
  state.focus = { name, ring: node.closest('.ring').id.slice(-1), lx: (v.x - c[0]) / c[2], ly: (v.y - c[1]) / c[2] };
  $('#halo').setAttribute('transform', `translate(${state.focus.lx.toFixed(1)} ${state.focus.ly.toFixed(1)})`);
  $('#d-kind').textContent = d.kind;
  $('#d-name').textContent = d.name;
  $('#d-desc').textContent = d.desc;
  $('#d-lang').textContent = d.lang;
  $('#d-stars').textContent = d.stars != null ? d.stars.toLocaleString('en-US') : '–';
  $('#d-forks').textContent = d.forks != null ? d.forks.toLocaleString('en-US') : '–';
  $('#d-meta').textContent = [d.note, d.upd ? 'Updated ' + d.upd : ''].filter(Boolean).join('  ·  ');
  const link = $('#d-link');
  link.setAttribute('href', d.href);
  link.textContent = d.repo ? 'Open on GitHub' : 'Join the server';
  const det = $('#detail');
  det.hidden = true; void det.offsetWidth; det.hidden = false;   // replay the rise animations
  render();
}
document.querySelectorAll('.node').forEach(n => {
  n.addEventListener('click', e => { e.stopPropagation(); focusOn(n); });
  n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); focusOn(n); } });
});
$('#d-back').addEventListener('click', e => { e.stopPropagation(); unfocus(); });
$('#root').addEventListener('click', e => {
  if (state.phase === 'gate') return enter();
  if (e.target.closest('a, button, m3e-button, m3e-chip, #detail, .node')) return;
  unfocus();
});

// keyboard, wheel and swipe travel between stages
const interactive = el => el && el.closest && el.closest('a, button, m3e-button, .node, input, textarea');
addEventListener('keydown', e => {
  if (state.phase === 'gate') { if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Tab') { e.preventDefault(); enter(); } return; }
  if (state.phase !== 'live') return;
  if (e.key === 'Escape') return unfocus();
  if (state.focus) return;
  if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !interactive(e.target))) { e.preventDefault(); go(state.stage + 1); }
  if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(state.stage - 1); }
});
let wheelAt = 0;
addEventListener('wheel', e => {
  if (state.phase !== 'live') return;
  const now = Date.now();
  if (Math.abs(e.deltaY) < 8 || now - wheelAt < 900) return;
  wheelAt = now;
  if (state.focus) return unfocus();
  go(state.stage + (e.deltaY > 0 ? 1 : -1));
}, { passive: true });
let touchY = null;
addEventListener('touchstart', e => { touchY = e.touches[0].clientY; }, { passive: true });
addEventListener('touchend', e => {
  if (touchY == null) return;
  const dy = touchY - e.changedTouches[0].clientY; touchY = null;
  if (state.phase !== 'live' || Math.abs(dy) < 50 || dragged) return;
  if (state.focus) return unfocus();
  go(state.stage + (dy > 0 ? 1 : -1));
}, { passive: true });

// ------------------------------------------------------------ mouse effects
// orbit flick: fast mouse movement spins the rings faster, then they ease back to their normal speed
let speed = 0, rate = 1, lastMove = null;
addEventListener('mousemove', e => {
  if (lastMove) speed += Math.hypot(e.clientX - lastMove[0], e.clientY - lastMove[1]);
  lastMove = [e.clientX, e.clientY];
  magnet(e.clientX, e.clientY);
}, { passive: true });
document.addEventListener('mouseleave', () => { lastMove = null; magnet(-1e4, -1e4); });
// the ring animations, with how many seconds of animation equal one full turn and which way they run
let spinners = null;
function getSpinners() {
  if (spinners) return spinners;
  const groups = [['.orbit-b, .upright-b', 70, 1], ['.orbit-d, .upright-d', 110, -1], ['.spin', 28, 1]];
  spinners = groups.flatMap(([sel, turn, dir]) =>
    [...document.querySelectorAll(sel)].flatMap(el => el.getAnimations()).map(anim => ({ anim, turn, dir, period: anim.effect.getComputedTiming().duration / 1000 })));
  return spinners;
}
// turn every ring by an angle (radians, clockwise on screen); each label turns with its ring, so it stays upright
function rotateRings(rad) {
  for (const s of getSpinners()) {
    const ms = rad / (2 * Math.PI) * s.turn * 1000 * s.dir, p = s.period * 1000;
    const t = (s.anim.currentTime || 0) + ms;
    s.anim.currentTime = ((t % p) + p) % p + p * 50;     // stay well inside the active phase
  }
}
function flick() {
  if (reduced || state.phase !== 'live') return;
  const now = performance.now(), dt = Math.min(.05, (now - (flick.last || now)) / 1000);
  flick.last = now;
  // momentum from a drag release, slowed by friction
  if (!drag && Math.abs(spinVel) > .02) { rotateRings(spinVel * dt); spinVel *= Math.exp(-dt * 1.6); }
  const target = drag ? 0 : 1 + Math.min(speed / 25, 14);     // speed is px moved since the last frame
  speed = 0;
  rate += (target - rate) * (drag ? 1 : target > rate ? .18 : .035);
  if (Math.abs(rate - (getSpinners()._r ?? 1)) > .01) { getSpinners().forEach(s => { s.anim.playbackRate = rate; }); getSpinners()._r = rate; }
}

// click and drag to spin the rings; let go to fling them
let drag = null, spinVel = 0, dragged = false;
function orbitCentre() {
  const c = camera(), v = visible();
  return [(c[0] - v.x0) * v.k, (c[1] - v.y0) * v.k, 560 * c[2] * v.k];
}
$('#root').addEventListener('pointerdown', e => {
  dragged = false;
  if (state.phase !== 'live' || state.focus || e.button !== 0 || e.target.closest('a, button, m3e-button, m3e-chip, #detail')) return;
  const [cx, cy, reach] = orbitCentre();
  if (Math.hypot(e.clientX - cx, e.clientY - cy) > reach) return;
  const a = Math.atan2(e.clientY - cy, e.clientX - cx);
  drag = { cx, cy, a, samples: [[performance.now(), 0]], total: 0, id: e.pointerId };
  spinVel = 0;
  body.classList.add('spinning');
});
addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
  let d = a - drag.a;
  if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
  drag.a = a; drag.total += d;
  if (!dragged && Math.abs(drag.total) > .03) { dragged = true; $('#root').setPointerCapture?.(e.pointerId); }
  if (dragged) rotateRings(d);
  const now = performance.now();
  drag.samples.push([now, drag.total]);
  while (drag.samples.length > 2 && now - drag.samples[0][0] > 90) drag.samples.shift();
});
function release(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const sm = drag.samples, f = sm[0], l = sm[sm.length - 1], dt = (l[0] - f[0]) / 1000;
  if (dragged && dt > 0 && performance.now() - l[0] < 80) spinVel = Math.max(-40, Math.min(40, (l[1] - f[1]) / dt));
  drag = null;
  body.classList.remove('spinning');
}
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
// a drag is not a click: don't zoom into a planet or close details after spinning
addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);

// magnetic controls: buttons and chips lean towards the cursor as it comes near
const MAGNET_R = 110, PULL = .28;
function magnet(x, y) {
  for (const el of document.querySelectorAll('.stage.on m3e-button, .stage.on m3e-chip, #detail:not([hidden]) m3e-button')) {
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = x - cx, dy = y - cy, reach = MAGNET_R + Math.max(r.width, r.height) / 2;
    const d = Math.hypot(dx, dy);
    el.style.translate = d < reach && !reduced ? `${(dx * PULL * (1 - d / reach)).toFixed(1)}px ${(dy * PULL * (1 - d / reach)).toFixed(1)}px` : '0 0';
  }
}

let rt;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { sizeCanvas(); render(); if (reduced) drawField(0); }, 120); });

// ------------------------------------------------------------ live GitHub numbers (cached for an hour)
async function live() {
  const KEY = 'dim-gh-v2', HOUR = 36e5, LOGIN = 'dim-ghub';
  let data;
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c && Date.now() - c.at < HOUR) data = c.data;
  } catch {}
  if (!data) {
    const get = p => fetch('https://api.github.com/' + p, { headers: { Accept: 'application/vnd.github+json' } })
      .then(r => r.ok ? r.json() : Promise.reject(r.status));
    try {
      const extra = Object.values(window.DETAILS).map(d => d.repo).filter(r => r && !r.startsWith(LOGIN + '/'));
      const [user, repos, ...others] = await Promise.all([
        get(`users/${LOGIN}`), get(`users/${LOGIN}/repos?type=owner&per_page=100`), ...extra.map(r => get(`repos/${r}`)),
      ]);
      const repo = {};
      [...repos, ...others].forEach(r => { repo[r.full_name] = { stars: r.stargazers_count, forks: r.forks_count }; });
      data = { repos: user.public_repos, followers: user.followers,
               stars: repos.filter(r => !r.fork).reduce((s, r) => s + r.stargazers_count, 0), repo };
      localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data }));
    } catch { return; }            // offline or rate limited: keep the numbers baked into the page
  }
  for (const k of ['repos', 'followers', 'stars']) {
    const el = document.querySelector(`[data-stat="${k}"]`);
    if (el && data[k] != null) el.textContent = data[k].toLocaleString('en-US');
  }
  for (const d of Object.values(window.DETAILS)) {
    const r = d.repo && data.repo[d.repo];
    if (r) { d.stars = r.stars; d.forks = r.forks; }
  }
  document.querySelectorAll('.stars[data-repo]').forEach(t => {
    const r = data.repo[t.dataset.repo];
    if (r) t.textContent = `  ${r.stars}★`;
  });
}

sizeCanvas();
render();
requestAnimationFrame(drawField);
m3eShapes().then(() => { if (reduced) drawField(0); });
live();
