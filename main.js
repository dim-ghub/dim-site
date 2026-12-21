// dim.contact: intro gate, orrery camera, planet zoom, ripple field and live GitHub numbers
const $ = (s, r = document) => r.querySelector(s);
const body = document.body;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const VIEW_W = 1440, VIEW_H = 900, STAGES = 3;

const state = { phase: 'gate', stage: 0, focus: null, compose: false };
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
    const life = Math.min(1, 1 - (now - trail[i][2]) / TRAIL_MS);
    tctx.globalAlpha = life * .7; tctx.lineWidth = .5 + life * 2.2;
    tctx.beginPath(); tctx.moveTo(trail[i - 1][0], trail[i - 1][1]); tctx.lineTo(trail[i][0], trail[i][1]); tctx.stroke();
  }
  // shed shapes: drift outward, morph through the M3E shapes, shrink and fade
  tctx.fillStyle = '#fff';
  for (const s of sparks) {
    // the frame time can be a little older than a spark born in this frame's pointermove; a negative age would index
    // frames[-1], throw, and stop the animation loop with the trail frozen on screen
    const ms = Math.max(0, now - s.born), age = ms / SPARK_MS, k = 1 - ease(age), dt = ms / 1000;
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
  for (const d of dots) { d.dist = Math.hypot(d.x - ox, d.y - oy); d.off = (d.dist / 90) % CYCLE; }
}
let dpr = 1;
function sizeCanvas() {
  dpr = Math.min(2, devicePixelRatio || 1);
  for (const c of [canvas, trailCanvas]) { c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr); }
}
function drawField(now) {
  if (!reduced) requestAnimationFrame(drawField);   // queue the next frame first, so one bad frame can't stop the loop
  if (state.phase === 'live' || reduced) {
    const v = visible(), k = v.k * dpr, time = reduced ? 1 : now / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    // easter eggs: a shockwave ring, or the field spelling a word
    const waveR = nova ? (now - nova) * .9 : -1;
    if (waveR > 2200) nova = 0;
    const wordK = wordAt ? Math.min(1, (now - wordAt) / 400, Math.max(0, (wordAt + 4200 - now) / 700)) : 0;
    if (wordAt && now > wordAt + 4200) wordAt = 0;
    for (const d of dots) {
      const px = (d.x - v.x0) * k, py = (d.y - v.y0) * k;
      if (px < -20 || py < -20 || px > canvas.width + 20 || py > canvas.height + 20) continue;
      const t = (((time - d.off) % CYCLE) + CYCLE) % CYCLE / CYCLE;
      let [path, sc, a] = frames[Math.floor(t * FRAMES) % FRAMES];
      if (waveR > 0) { const w = Math.exp(-((((d.dist || 0) - waveR) / 70) ** 2)); sc *= 1 + 1.4 * w; a = Math.min(1, a + w); }
      if (wordK) { if (d.word) { sc += (.62 - sc) * wordK; a += (1 - a) * wordK; } else a *= 1 - .7 * wordK; }
      ctx.globalAlpha = a;
      ctx.setTransform(k * sc, 0, 0, k * sc, px, py);
      ctx.fill(path);
    }
  }
  flick();
  if (state.phase === 'live') drawTrail(now);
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
  if (state.compose) return v.narrow ? [v.x0 + v.w / 2, v.y0 + v.h * .14, Math.min(1, v.w / 1000) * .36]
                                     : [v.x0 + v.w * .27, v.y0 + v.h * .5, Math.min(.8, v.h / 1100)];
  return camFor(state.stage);
}
// the scroll / swipe hint: shown on the first page until the visitor moves between pages once, then fades out for good
let hintDone = false, hintT;
try { hintDone = localStorage.getItem('dim-hint') === '1'; } catch {}
function hint(show) {
  const el = $('#hint');
  clearTimeout(hintT);
  if (show) { el.hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on'))); }
  else if (!el.hidden) { el.classList.remove('on'); hintT = setTimeout(() => { el.hidden = true; }, 600); }
}
function render() {
  const c = camera();
  cam.style.transform = `translate(${c[0].toFixed(1)}px, ${c[1].toFixed(1)}px) scale(${c[2]})`;
  ripple(c[0], c[1]);
  const f = state.focus;
  body.classList.toggle('labels', state.phase === 'live' && state.stage === 0 && !f);
  body.classList.toggle('focused', !!f);
  for (const k of ['b', 'd']) { const r = $('#ring-' + k); if (r) r.style.opacity = f ? (f.ring === k ? 1 : .2) : 1; }
  hint(state.phase === 'live' && !f && !state.compose && state.stage === 0 && !hintDone);
  document.querySelectorAll('.stage').forEach(el => el.classList.toggle('on', state.phase === 'live' && !f && !state.compose && +el.dataset.stage === state.stage));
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

// ------------------------------------------------------------ content: site.json drives the orbit, chips, links and services
let SITE = null;
const PROJ = {};                      // visible projects by name
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function orbitSVG(items, r, key, filled, stars) {
  let s = `<g id="ring-${key}" class="ring"><circle r="${r}" fill="none" stroke="#fff" stroke-width="1.3" opacity=".55"/><g class="orbit orbit-${key}">`;
  items.forEach((p, i) => {
    const st = stars ? `  ${p.stars ?? 0}★` : '';
    const w = (p.name.length + (stars ? String(p.stars ?? 0).length + 3 : 0)) * 8.2 + 28;
    const ang = 2 * Math.PI * i / items.length + (key === 'd' ? .4 : 0);
    const dot = filled ? '<circle class="dot" r="8" fill="#fff"/>' : '<circle class="dot" r="8" fill="#000" stroke="#fff" stroke-width="2"/>';
    s += `<g transform="translate(${(r * Math.cos(ang)).toFixed(1)} ${(r * Math.sin(ang)).toFixed(1)})"><g class="upright upright-${key}">` +
      `<g class="node" role="button" tabindex="0" aria-label="Zoom in on ${esc(p.name)}" data-name="${esc(p.name)}">` +
      `<circle r="22" fill="transparent"/>${dot}<g class="lbl">` +
      `<rect x="16" y="-15" width="${w.toFixed(0)}" height="30" rx="15" fill="#000" stroke="rgba(255,255,255,.45)" stroke-width="1.3"/>` +
      `<rect class="hl" x="16" y="-15" width="${w.toFixed(0)}" height="30" rx="15" fill="#fff"/>` +
      `<text x="${(16 + w / 2).toFixed(0)}" y="5" text-anchor="middle" font-size="13.5" fill="#fff"><tspan font-weight="600">${esc(p.name)}</tspan>` +
      (stars ? `<tspan class="stars" data-repo="${esc(p.repo)}">${st}</tspan>` : '') + '</text></g></g></g></g>';
  });
  return s + '</g></g>';
}
function renderSite(site) {
  SITE = site;
  for (const k in PROJ) delete PROJ[k];
  const shown = (site.projects || []).filter(p => !p.hidden);
  shown.forEach(p => { PROJ[p.name] = p; });
  $('#orbits').innerHTML = orbitSVG(shown.filter(p => p.ring === 'b'), 210, 'b', true, true) +
                           orbitSVG(shown.filter(p => p.ring !== 'b'), 330, 'd', false, false);
  spinners = null;
  if (site.name) { $('h1').textContent = site.name; document.title = site.name; }
  if (site.chips) $('#chips').innerHTML = site.chips.map(c => `<m3e-chip variant="outlined">${esc(c)}</m3e-chip>`).join('');
  if (site.email) { $('#email-btn').setAttribute('href', 'mailto:' + site.email); $('#email-btn').textContent = site.email; }
  if (site.links) $('#links').innerHTML = site.links.map(l => `<m3e-button variant="outlined" size="medium" href="${esc(l.href)}">${esc(l.label)}</m3e-button>`).join('');
  for (const [k, v] of Object.entries(site.stats || {})) {
    const el = document.querySelector(`[data-stat="${k}"]`);
    if (el && v != null) el.textContent = Number(v).toLocaleString('en-US');
  }
  const gc = site.services && site.services.goatcounter;
  if (gc && !/^(localhost|127\.)/.test(location.hostname) && !document.querySelector('script[data-goatcounter]')) {
    const s = document.createElement('script');
    s.async = true; s.src = 'https://gc.zgo.at/count.js';
    s.dataset.goatcounter = `https://${gc}.goatcounter.com/count`;
    document.head.append(s);
  }
  render();
}

// ------------------------------------------------------------ stages and planets
function go(i) {
  if (!hintDone) { hintDone = true; try { localStorage.setItem('dim-hint', '1'); } catch {} }
  state.stage = (i + STAGES) % STAGES;
  state.focus = null;
  $('#detail').hidden = true;
  closeCompose(true);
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
  const name = node.dataset.name, d = PROJ[name];
  if (!d) return;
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
  $('#d-meta').textContent = [d.note, d.updated ? 'Updated ' + d.updated : ''].filter(Boolean).join('  ·  ');
  const link = $('#d-link');
  link.setAttribute('href', d.href || (d.repo ? 'https://github.com/' + d.repo : '#'));
  link.textContent = d.repo ? 'Open on GitHub' : 'Open';
  const det = $('#detail');
  det.hidden = true; void det.offsetWidth; det.hidden = false;   // replay the rise animations
  render();
}
// planets are re-rendered from site.json, so listen on the orbit group
$('#orbits').addEventListener('click', e => { const n = e.target.closest('.node'); if (n) { e.stopPropagation(); focusOn(n); } });
$('#orbits').addEventListener('keydown', e => {
  const n = e.target.closest('.node');
  if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); focusOn(n); }
});
$('#hint').addEventListener('click', e => { e.stopPropagation(); go(state.stage + 1); });
$('#d-back').addEventListener('click', e => { e.stopPropagation(); unfocus(); });
$('#root').addEventListener('click', e => {
  if (state.phase === 'gate') return enter();
  if (e.target.closest('a, button, m3e-button, m3e-chip, #detail, #compose, m3e-snackbar, .node')) return;
  unfocus();
});

// ------------------------------------------------------------ contact form: the worker keeps a copy for the admin panel, Web3Forms emails it
const compose = $('#compose');
let composeAt = 0, tsWidget = null;
// Cloudflare Turnstile, only when site.json has a site key (the worker then requires it)
function turnstile() {
  const key = SITE?.services?.turnstile;
  if (!key || tsWidget !== null) return;
  tsWidget = false;
  window.onTurnstileLoad = () => { tsWidget = window.turnstile.render('#c-ts', { sitekey: key, theme: 'dark', size: 'flexible' }); };
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';
  s.async = true;
  document.head.append(s);
}
function openCompose() {
  if (state.phase !== 'live') return;
  state.compose = true;
  composeAt = composeAt || Date.now();
  compose.hidden = true; void compose.offsetWidth; compose.hidden = false;
  turnstile();
  render();
  setTimeout(() => $('#c-name').focus?.(), 450);
}
function closeCompose(quiet) {
  if (!state.compose) return;
  state.compose = false;
  compose.hidden = true;
  if (!quiet) render();
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.open = false;
  requestAnimationFrame(() => { t.open = true; });
}
$('#c-open').addEventListener('click', e => { e.stopPropagation(); openCompose(); });
$('#c-cancel').addEventListener('click', e => { e.stopPropagation(); closeCompose(); });
for (const id of ['#c-name', '#c-email']) $(id).addEventListener('input', () => $(id).removeAttribute('error'));
$('#c-msg').addEventListener('input', () => $('#c-msg-field').removeAttribute('error'));
let sending = false;
async function send() {
  if (sending) return;
  const nameEl = $('#c-name'), emailEl = $('#c-email'), msgEl = $('#c-msg');
  const v = { name: String(nameEl.value || '').trim(), email: String(emailEl.value || '').trim(), message: msgEl.value.trim() };
  const badName = !v.name, badEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email), badMsg = !v.message;
  nameEl.toggleAttribute('error', badName);
  emailEl.toggleAttribute('error', badEmail);
  $('#c-msg-field').toggleAttribute('error', badMsg);
  if (badName || badEmail || badMsg) return;
  const done = () => {
    nameEl.value = ''; emailEl.value = ''; msgEl.value = '';
    closeCompose();
    toast('Sent. Thanks for the message!');
  };
  if ($('#c-form .hp').value) return done();            // a bot filled the hidden field
  const svc = (SITE && SITE.services) || {};
  if (!svc.api && !svc.web3forms) {
    location.href = `mailto:${SITE?.email || 'dim@dim.contact'}?subject=${encodeURIComponent('Hi from ' + v.name)}&body=${encodeURIComponent(v.message)}`;
    return;
  }
  sending = true;
  $('#c-wait').hidden = false; $('#c-send').setAttribute('disabled', '');
  const finish = () => { sending = false; $('#c-wait').hidden = true; $('#c-send').removeAttribute('disabled'); };
  const email = () => fetch('https://api.web3forms.com/submit', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ access_key: svc.web3forms, subject: `New message from ${v.name} via dim.contact`, from_name: 'dim.contact',
                           name: v.name, email: v.email, replyto: v.email, message: v.message, botcheck: '' }),
  }).then(r => r.json()).then(j => { if (!j.success) throw new Error(j.message); });
  // the worker filters first; the email only goes out for messages it accepted
  let deliver = !!svc.web3forms, stored = false;
  if (svc.api) {
    try {
      const token = tsWidget ? window.turnstile.getResponse(tsWidget) : undefined;
      const r = await fetch(svc.api.replace(/\/$/, '') + '/contact', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...v, elapsed: Date.now() - composeAt, turnstile: token }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status >= 400 && r.status < 500) {
        finish();
        if (tsWidget) window.turnstile.reset(tsWidget);
        return toast(`${j.error || "That didn't send."} You can email ${SITE?.email || 'dim@dim.contact'} instead.`);
      }
      if (r.ok) { stored = true; deliver = deliver && j.deliver !== false; }
      // a 5xx or network failure falls through: the email still goes out
    } catch {}
  }
  let mailed = false;
  if (deliver) { try { await email(); mailed = true; } catch {} }
  finish();
  if (stored || mailed) { composeAt = 0; done(); }
  else toast(`That didn't send. You can email ${SITE?.email || 'dim@dim.contact'} instead.`);
}
$('#c-send').addEventListener('click', e => { e.stopPropagation(); send(); });
$('#c-form').addEventListener('submit', e => { e.preventDefault(); send(); });

// keyboard, wheel and swipe travel between stages
const typing = e => e.composedPath().some(n => n.tagName === 'INPUT' || n.tagName === 'TEXTAREA');
const interactive = el => el && el.closest && el.closest('a, button, m3e-button, .node, input, textarea');
addEventListener('keydown', e => {
  if (state.phase === 'gate') { if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Tab') { e.preventDefault(); enter(); } return; }
  if (state.phase !== 'live') return;
  if (e.key === 'Escape') { if (state.compose) return closeCompose(); return unfocus(); }
  if (typing(e)) return;
  egg(e);
  if (state.focus || state.compose) return;
  if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !interactive(e.target))) { e.preventDefault(); go(state.stage + 1); }
  if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(state.stage - 1); }
});
let wheelAt = 0;
addEventListener('wheel', e => {
  if (state.phase !== 'live' || state.compose) return;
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
  if (state.phase !== 'live' || state.compose || Math.abs(dy) < 50 || dragged) return;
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
  if (spinners && spinners.length) return spinners;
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
  if (state.phase !== 'live' || state.focus || state.compose || e.button !== 0 || e.target.closest('a, button, m3e-button, m3e-chip, #detail, #compose, m3e-snackbar')) return;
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
  if (Math.abs(spinVel) >= 30) found('velocity');
}
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
// a drag is not a click: don't zoom into a planet or close details after spinning
addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);

// magnetic controls: buttons and chips lean towards the cursor as it comes near
const MAGNET_R = 110, PULL = .28;
function magnet(x, y) {
  for (const el of document.querySelectorAll('.stage.on m3e-button, .stage.on m3e-chip, #detail:not([hidden]) m3e-button, #compose:not([hidden]) m3e-button')) {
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
  const KEY = 'dim-gh-v3', HOUR = 36e5, LOGIN = SITE?.github || 'dim-ghub';
  let data;
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c && Date.now() - c.at < HOUR) data = c.data;
  } catch {}
  if (!data) {
    const get = p => fetch('https://api.github.com/' + p, { headers: { Accept: 'application/vnd.github+json' } })
      .then(r => r.ok ? r.json() : Promise.reject(r.status));
    try {
      const extra = (SITE?.projects || []).map(d => d.repo).filter(r => r && !r.startsWith(LOGIN + '/'));
      const [user, repos, ...others] = await Promise.all([
        get(`users/${LOGIN}`), get(`users/${LOGIN}/repos?type=owner&per_page=100`), ...extra.map(r => get(`repos/${r}`)),
      ]);
      const repo = {};
      [...repos, ...others].forEach(r => { repo[r.full_name] = { stars: r.stargazers_count, forks: r.forks_count, pushed: r.pushed_at, lang: r.language }; });
      data = { repos: user.public_repos, followers: user.followers,
               stars: repos.filter(r => !r.fork).reduce((s, r) => s + r.stargazers_count, 0), repo };
      localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data }));
    } catch { return; }            // offline or rate limited: keep the numbers baked into the page
  }
  for (const k of ['repos', 'followers', 'stars']) {
    const el = document.querySelector(`[data-stat="${k}"]`);
    if (el && data[k] != null) el.textContent = data[k].toLocaleString('en-US');
  }
  for (const d of SITE?.projects || []) {
    const r = d.repo && data.repo[d.repo];
    if (!r) continue;
    d.stars = r.stars; d.forks = r.forks;
    if (r.pushed) d.updated = new Date(r.pushed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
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
fetch('site.json', { cache: 'no-cache' }).then(r => r.json()).then(renderSite).then(live).catch(() => {});

// ------------------------------------------------------------ easter eggs
const EGGS = { nova: 'Supernova', encore: 'Encore', word: 'Name in lights', velocity: 'Escape velocity', console: 'Inspector' };
let nova = 0, wordAt = 0;
function found(id) {
  let got = [];
  try { got = JSON.parse(localStorage.getItem('dim-eggs') || '[]'); } catch {}
  const fresh = !got.includes(id);
  if (fresh) { got.push(id); try { localStorage.setItem('dim-eggs', JSON.stringify(got)); } catch {} }
  toast(`${fresh ? 'Easter egg' : 'Again'}: ${EGGS[id]}  ·  ${got.length} of ${Object.keys(EGGS).length} found`);
}
// ↑↑↓↓←→←→ B A: the rings fling at full speed and a shockwave runs through the field
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let konamiAt = 0, typed = '';
function egg(e) {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  konamiAt = key === KONAMI[konamiAt] ? konamiAt + 1 : key === KONAMI[0] ? 1 : 0;
  if (konamiAt === KONAMI.length) { konamiAt = 0; supernova(); }
  if (key.length === 1) {
    typed = (typed + key).slice(-12);
    const name = (SITE?.name || 'dim').toLowerCase();
    if (typed.endsWith(name)) { typed = ''; spell(SITE?.name || 'DiM'); }
  }
}
function supernova() {
  nova = performance.now();
  spinVel = 40;
  body.classList.remove('nova'); void body.offsetWidth; body.classList.add('nova');
  setTimeout(() => body.classList.remove('nova'), 1600);
  found('nova');
}
// typing the name lights up the dots that fall inside its letters
function spell(word) {
  const v = visible(), c = document.createElement('canvas');
  c.width = VIEW_W; c.height = VIEW_H;
  const g = c.getContext('2d'), size = Math.min(v.h * .62, v.w / (word.length * .62));
  g.font = `700 ${size}px 'Google Sans Flex', system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(word, v.x0 + v.w / 2, v.y0 + v.h / 2);
  const px = g.getImageData(0, 0, VIEW_W, VIEW_H).data;
  for (const d of dots) d.word = px[(Math.round(d.y) * VIEW_W + Math.round(d.x)) * 4 + 3] > 128;
  wordAt = performance.now();
  found('word');
}
// clicking the avatar five times quickly plays the reveal again
let avClicks = [];
$('#av').addEventListener('click', () => {
  if (state.phase !== 'live') return;
  const now = Date.now();
  avClicks = avClicks.filter(t => now - t < 2000).concat(now);
  if (avClicks.length < 5) return;
  avClicks = [];
  const img = new Image();
  img.src = 'assets/avatar-reveal.gif?v=' + now;
  img.decode().catch(() => {}).then(() => {
    $('#av-once').setAttribute('href', img.src);
    body.classList.add('encore');
    setTimeout(() => body.classList.remove('encore'), 2500);
    found('encore');
  });
});
// for the curious: open the console
console.log('%cDiM', 'font: 700 48px system-ui; color: #fff; background: #000; padding: 4px 16px; border-radius: 12px');
console.log('Hi there. Five things are hidden on this page. One of them is right here: run dim.secret()');
window.dim = { secret() { found('console'); return 'Found it. Try the arrow keys next: ↑↑↓↓←→←→ B A'; } };
