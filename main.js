// DiM — the README's line-art pieces (profile/build.py), drawn live in the page.
const NS = 'http://www.w3.org/2000/svg';
const LOGIN = 'dim-ghub';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const f1 = n => n.toFixed(1);

// Material 3 Expressive shapes as polar curves: [lobes, depth, sharpness]
const SHAPES = { cookie4: [4, .09, 1], cookie12: [12, .04, 1], sunny: [8, .09, .6], clover4: [4, .22, 1], circle: [1, 0, 1] };
function blob(cx, cy, R, name, steps = 48, nd = 1) {
  const [n, k, sharp] = SHAPES[name];
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = 2 * Math.PI * i / steps;
    let c = Math.cos(n * t);
    c = Math.sign(c) * Math.abs(c) ** sharp;
    const r = R * (1 + k * c);
    pts.push(`${(cx + r * Math.cos(t)).toFixed(nd)},${(cy + r * Math.sin(t)).toFixed(nd)}`);
  }
  return 'M' + pts.join(' ') + 'Z';
}

// ------------------------------------------------------------ banner: rings and star trails around the avatar
function sky() {
  const el = document.getElementById('sky');
  const AX = 92.6, AY = 240;
  const radii = [112, 146, 184, 226, 272, 322, 376, 434, 496, 562, 632, 708, 790];
  let rings = '', trails = '';
  radii.forEach((r, i) => {
    rings += `<circle cx="${AX}" cy="${AY}" r="${r}" fill="none" stroke="#fff" stroke-width="1.05" opacity=".32"/>`;
    const phi = (190 + (i * 47.3) % 160) * Math.PI / 180;
    const tr = (22 + 10 * (i % 2)) / r, sr = 1.9 + .5 * (i % 3);
    for (const p of [phi, phi + Math.PI]) {
      const x = AX + r * Math.cos(p), y = AY + r * Math.sin(p);
      const x0 = AX + r * Math.cos(p - tr), y0 = AY + r * Math.sin(p - tr);
      trails += `<path d="M${f1(x0)},${f1(y0)} A${r},${r} 0 0 1 ${f1(x)},${f1(y)}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity=".75"/>`
              + `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(sr)}" fill="#fff"/>`;
    }
  });
  const spin = calm ? '' : `<animateTransform attributeName="transform" type="rotate" from="0 ${AX} ${AY}" to="180 ${AX} ${AY}" dur="14s" repeatCount="indefinite"/>`;
  el.innerHTML = rings + `<g>${trails}${spin}</g>`
    + `<circle cx="${AX}" cy="${AY}" r="87" fill="none" stroke="#fff" stroke-width="2.1"/>`;
}

// ------------------------------------------------------------ divider: a ripple of morphing dots
function dividers() {
  const seq = ['circle', 'cookie12', 'sunny', 'cookie12', 'circle'].map(n => blob(0, 0, 10, n));
  const dv = seq.join(';'), T = 3.2, ks = Array(4).fill('.2 0 0 1').join(';');
  document.querySelectorAll('.divider').forEach(host => {
    const w = host.clientWidth || 840;
    const N = Math.max(8, Math.round(w / 20));
    const step = w / N;
    let dots = '';
    for (let i = 0; i < N; i++) {
      const b = (-(N - i) * 0.11).toFixed(2);
      const anim = calm ? '' :
        `<animate attributeName="d" values="${dv}" dur="${T}s" begin="${b}s" repeatCount="indefinite" calcMode="spline" keySplines="${ks}"/>`
        + `<animateTransform attributeName="transform" type="scale" values=".2;.4;.65;.4;.2" dur="${T}s" begin="${b}s" repeatCount="indefinite" calcMode="spline" keySplines="${ks}"/>`
        + `<animate attributeName="opacity" values=".25;.6;1;.6;.25" dur="${T}s" begin="${b}s" repeatCount="indefinite"/>`;
      dots += `<g transform="translate(${f1(step / 2 + i * step)} 14)"><path d="${seq[0]}" fill="currentColor" transform="scale(${calm ? .35 : .2})" opacity="${calm ? .5 : .25}">${anim}</path></g>`;
    }
    host.innerHTML = `<svg viewBox="0 0 ${w} 28" width="${w}" height="28">${dots}</svg>`;
  });
}

// ------------------------------------------------------------ section glyphs
function glyphs() {
  document.querySelectorAll('.glyph').forEach(el => {
    el.innerHTML = `<path d="${blob(11, 20, 8.5, el.dataset.glyph, 96)}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`;
  });
}

// ------------------------------------------------------------ stats: M3 wavy progress bars
function waves() {
  const F = 16, T = 1.6, x0 = 2, x1 = 118, y = 8;
  const frame = ph => {
    const pts = [];
    for (let j = 0; j <= x1 - x0; j += 2) {
      const u = j / (x1 - x0), amp = 4 * Math.min(1, u * 6, (1 - u) * 6);
      pts.push(`${x0 + j},${f1(y + amp * Math.sin(j / 7 + ph))}`);
    }
    return 'M' + pts.join(' ');
  };
  const frames = Array.from({ length: F + 1 }, (_, j) => frame(2 * Math.PI * j / F));
  const anim = calm ? '' : `<animate attributeName="d" values="${frames.join(';')}" dur="${T}s" repeatCount="indefinite"/>`;
  document.querySelectorAll('.wave').forEach(el => {
    el.innerHTML = `<path d="${frames[0]}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${anim}</path>`
      + `<line x1="${x1 + 14}" y1="${y}" x2="168" y2="${y}" stroke="currentColor" stroke-width="4" stroke-linecap="round" opacity=".22"/>`
      + `<circle cx="168" cy="${y}" r="2.2" fill="currentColor"/>`;
  });
}

// ------------------------------------------------------------ live GitHub numbers (cached for an hour)
async function live() {
  const KEY = 'dim-gh-v1', HOUR = 36e5;
  let data;
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c && Date.now() - c.at < HOUR) data = c.data;
  } catch {}
  if (!data) {
    const get = p => fetch('https://api.github.com/' + p, { headers: { Accept: 'application/vnd.github+json' } })
      .then(r => r.ok ? r.json() : Promise.reject(r.status));
    try {
      const extra = [...document.querySelectorAll('[data-repo]')].map(a => a.dataset.repo).filter(r => !r.startsWith(LOGIN + '/'));
      const [user, repos, ...others] = await Promise.all([
        get(`users/${LOGIN}`),
        get(`users/${LOGIN}/repos?type=owner&per_page=100`),
        ...extra.map(r => get(`repos/${r}`)),
      ]);
      const stars = {};
      repos.forEach(r => { stars[r.full_name] = r.stargazers_count; });
      others.forEach(r => { stars[r.full_name] = r.stargazers_count; });
      data = {
        repos: user.public_repos,
        followers: user.followers,
        stars: repos.filter(r => !r.fork).reduce((s, r) => s + r.stargazers_count, 0),
        repoStars: stars,
      };
      localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data }));
    } catch { return; }              // offline or rate limited: keep the numbers baked into the page
  }
  for (const k of ['repos', 'followers', 'stars']) {
    const el = document.querySelector(`[data-stat="${k}"]`);
    if (el && data[k] != null) el.textContent = data[k].toLocaleString('en-US');
  }
  document.querySelectorAll('[data-repo]').forEach(a => {
    const s = data.repoStars[a.dataset.repo];
    const el = a.querySelector('.stars');
    if (el && s != null) el.textContent = `${s.toLocaleString('en-US')} ★`;
  });
}

sky(); glyphs(); waves(); dividers(); live();
let rt;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(dividers, 150); });
