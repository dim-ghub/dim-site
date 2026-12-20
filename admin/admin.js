// dim.contact admin: messages, visitor stats, and editing site.json through the worker
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'dim-admin-token';
let API = '', TOKEN = localStorage.getItem(KEY) || '';

async function api(path, opts = {}) {
  const r = await fetch(API + path, { ...opts, headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed (' + r.status + ')'), { status: r.status });
  return j;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.open = false; requestAnimationFrame(() => { t.open = true; }); }
const when = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// ------------------------------------------------------------ sign in
async function start() {
  try {
    const site = await fetch('../site.json', { cache: 'no-cache' }).then(r => r.json());
    API = (localStorage.getItem('dim-admin-api') || site.services?.api || '').replace(/\/$/, '');
  } catch {}
  if (!API) {
    $('#login').hidden = false;
    $('#login-form').hidden = true;
    $('#login-note').textContent = "The admin API isn't set up yet. Run worker/setup.sh in the site repo, then come back.";
    return;
  }
  if (TOKEN) {
    try { await api('/me'); return open(); } catch { TOKEN = ''; localStorage.removeItem(KEY); }
  }
  $('#login').hidden = false;
  setTimeout(() => $('#pw').focus?.(), 300);
}
async function signIn() {
  const pw = $('#pw');
  TOKEN = String(pw.value || '');
  if (!TOKEN) return pw.setAttribute('error', '');
  try {
    await api('/me');
    localStorage.setItem(KEY, TOKEN);
    pw.value = '';
    open();
  } catch (e) {
    TOKEN = '';
    pw.setAttribute('error-text', e.message);
    pw.setAttribute('error', '');
  }
}
$('#login-btn').addEventListener('click', signIn);
$('#login-form').addEventListener('submit', e => { e.preventDefault(); signIn(); });
$('#pw').addEventListener('input', () => $('#pw').removeAttribute('error'));
$('#logout').addEventListener('click', () => { localStorage.removeItem(KEY); location.reload(); });

function open() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  loadMessages();
  loadBlocked();
  loadStats();
  loadContent();
}

// ------------------------------------------------------------ messages
let messages = [];
async function loadMessages() {
  $('#m-list').innerHTML = '<m3e-loading-indicator></m3e-loading-indicator>';
  try { messages = (await api('/messages')).messages; renderMessages(); }
  catch (e) { $('#m-list').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
function renderMessages() {
  const unread = messages.filter(m => !m.read).length;
  $('#unread').hidden = !unread; $('#unread').textContent = unread;
  if (!messages.length) { $('#m-list').innerHTML = '<p class="empty">No messages yet.</p>'; return; }
  $('#m-list').innerHTML = messages.map(m => `
    <article class="msg ${m.read ? '' : 'unread'}" data-id="${esc(m.id)}">
      <div class="who">${m.read ? '' : '<i class="dotnew" aria-label="Unread"></i>'}<b>${esc(m.name)}</b>
        <a href="mailto:${esc(m.email)}">${esc(m.email)}</a><span class="when">${when(m.at)}${m.country ? ' · ' + esc(m.country) : ''}</span></div>
      <p>${esc(m.message)}</p>
      <div class="acts">
        <m3e-button variant="tonal" size="small" href="mailto:${esc(m.email)}?subject=${encodeURIComponent('Re: your message on dim.contact')}"><m3e-icon slot="icon" name="reply"></m3e-icon>Reply</m3e-button>
        <m3e-button variant="text" size="small" data-act="read"><m3e-icon slot="icon" name="${m.read ? 'mark_email_unread' : 'mark_email_read'}"></m3e-icon>${m.read ? 'Mark unread' : 'Mark read'}</m3e-button>
        <m3e-button variant="text" size="small" data-act="delete"><m3e-icon slot="icon" name="delete"></m3e-icon>Delete</m3e-button>
        <m3e-button variant="text" size="small" data-act="spam"><m3e-icon slot="icon" name="block"></m3e-icon>Spam</m3e-button>
      </div>
    </article>`).join('');
}
$('#m-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const id = b.closest('.msg').dataset.id, m = messages.find(x => x.id === id);
  try {
    if (b.dataset.act === 'read') { await api('/messages/' + id, { method: 'PATCH', body: JSON.stringify({ read: !m.read }) }); m.read = !m.read; }
    if (b.dataset.act === 'spam') {
      if (!confirm(`Delete this message and block ${m.email}? Their future messages will be dropped quietly.`)) return;
      await api('/messages/' + id + '/spam', { method: 'POST' }); messages = messages.filter(x => x !== m);
      loadBlocked();
    }
    if (b.dataset.act === 'delete') {
      if (!confirm(`Delete the message from ${m.name}? This can't be undone.`)) return;
      await api('/messages/' + id, { method: 'DELETE' }); messages = messages.filter(x => x !== m);
    }
    renderMessages();
  } catch (err) { toast(err.message); }
});
$('#m-refresh').addEventListener('click', () => { loadMessages(); loadBlocked(); });

async function loadBlocked() {
  try {
    const { blocked } = await api('/blocked');
    $('#b-count').textContent = blocked.length ? `(${blocked.length})` : '';
    $('#b-list').innerHTML = blocked.length ? blocked.map(b => `<div class="blk"><span><b>${esc(b.name)}</b> ${esc(b.email)}</span>
      <m3e-button variant="text" size="small" data-email="${esc(b.email)}">Unblock</m3e-button></div>`).join('') : '<p class="muted">Nobody is blocked.</p>';
  } catch (e) { $('#b-list').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
$('#b-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-email]'); if (!b) return;
  try { await api('/blocked/' + encodeURIComponent(b.dataset.email.toLowerCase()), { method: 'DELETE' }); loadBlocked(); toast('Unblocked ' + b.dataset.email); }
  catch (err) { toast(err.message); }
});

// ------------------------------------------------------------ stats
const rangeDays = () => [...document.querySelectorAll('#s-range m3e-button-segment')].find(s => s.checked)?.value || 30;
async function loadStats() {
  $('#s-body').innerHTML = '<m3e-loading-indicator></m3e-loading-indicator>';
  try {
    const s = await api('/stats?days=' + rangeDays());
    if (!s.configured) { $('#s-body').innerHTML = '<p class="empty">Stats aren\'t connected. Re-run worker/setup.sh with your GoatCounter code to add them.</p>'; return; }
    renderStats(s);
  } catch (e) { $('#s-body').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
function renderStats(s) {
  const n = v => Number(v || 0).toLocaleString('en-US');
  const best = s.daily.reduce((a, d) => d.count > (a?.count ?? -1) ? d : a, null);
  const fmtDay = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const rank = (rows, label) => rows.length ? rows.map(r => `<div><span title="${esc(label(r))}">${esc(label(r))}</span><span>${n(r.count)}</span></div>`).join('') : '<p class="muted">Nothing yet.</p>';
  $('#s-body').innerHTML = `
    <div class="tiles">
      <div class="tile"><b>${n(s.total)}</b><span>views in ${s.days} days</span></div>
      <div class="tile"><b>${n(Math.round(s.total / s.days))}</b><span>a day on average</span></div>
      <div class="tile"><b>${best && best.count ? fmtDay(best.day) : '–'}</b><span>busiest day${best && best.count ? ' · ' + n(best.count) : ''}</span></div>
    </div>
    <div class="chart" id="chart"><h3>Views per day</h3>${barChart(s.daily, fmtDay)}</div>
    <div class="cols"><div><h3>Top pages</h3><div class="rank">${rank(s.pages, r => r.title || r.path)}</div></div>
    <div><h3>Where visitors came from</h3><div class="rank">${rank(s.refs, r => r.name)}</div></div></div>`;
  const chart = $('#chart'), tip = $('#tip');
  chart.querySelectorAll('.bar-hit').forEach(h => {
    h.addEventListener('pointerenter', () => {
      const m = chart.querySelector(`.bar-m[data-i="${h.dataset.i}"]`), r = m.getBoundingClientRect();
      chart.classList.add('hovering'); m.classList.add('on');
      tip.textContent = h.dataset.tip; tip.hidden = false;
      tip.style.left = r.left + r.width / 2 + 'px'; tip.style.top = r.top + 'px';
    });
    h.addEventListener('pointerleave', () => { chart.classList.remove('hovering'); chart.querySelectorAll('.on').forEach(x => x.classList.remove('on')); tip.hidden = true; });
  });
}
// single series: white bars on black, 2px gaps, rounded tops on the baseline, a light axis and three value ticks
function barChart(days, fmtDay) {
  const W = 900, H = 220, L = 36, B = 22, T = 8, n = Math.max(1, days.length);
  const max = Math.max(1, ...days.map(d => d.count));
  const step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
  const slot = (W - L) / n, bw = Math.max(2, slot - 2), y = v => T + (H - T - B) * (1 - v / top);
  let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Views per day">`;
  for (const v of [0, top / 2, top]) s += `<line class="axis" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" opacity="${v ? .4 : 1}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${Math.round(v).toLocaleString('en-US')}</text>`;
  days.forEach((d, i) => {
    const x = L + i * slot + 1, h = Math.max(0, y(0) - y(d.count)), r = Math.min(4, bw / 2, h);
    if (h > 0) s += `<path class="bar-m" data-i="${i}" d="M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + bw - r} Q${x + bw},${y(0) - h} ${x + bw},${y(0) - h + r} V${y(0)} Z"/>`;
    else s += `<path class="bar-m" data-i="${i}" d=""/>`;
    s += `<rect class="bar-hit" data-i="${i}" data-tip="${esc(fmtDay(d.day))} · ${d.count.toLocaleString('en-US')} views" x="${L + i * slot}" y="${T}" width="${slot}" height="${H - T}"/>`;
    if (i === 0 || i === n - 1 || (n > 10 && i === Math.floor(n / 2))) s += `<text x="${x + bw / 2}" y="${H - 4}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(fmtDay(d.day))}</text>`;
  });
  return s + '</svg>';
}
$('#s-range').addEventListener('change', loadStats);

// ------------------------------------------------------------ site.json: projects and content share one draft
let draft = null, base = '', sha = '';
const openCards = new Set();
async function loadContent() {
  for (const id of ['#pr-list', '#c-body']) $(id).innerHTML = '<m3e-loading-indicator></m3e-loading-indicator>';
  try {
    const r = await api('/content');
    draft = r.site; sha = r.sha; base = JSON.stringify(draft);
    draft.services ||= {}; draft.links ||= []; draft.chips ||= []; draft.stats ||= {};
    renderProjects(); renderContent(); dirty();
  } catch (e) { for (const id of ['#pr-list', '#c-body']) $(id).innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
function dirty() { $('#savebar').hidden = !draft || JSON.stringify(draft) === base; }

const field = (label, value, attrs = '') => `<m3e-text-field variant="outlined" label="${esc(label)}" value="${esc(value)}" ${attrs}></m3e-text-field>`;
function bind(root, sel, get, set) {
  root.querySelectorAll(sel).forEach((el, i) => el.addEventListener('input', () => { set(i, String(el.value ?? '')); dirty(); }));
}

function renderProjects() {
  const ps = draft.projects;
  $('#pr-list').innerHTML = ps.map((p, i) => `
    <section class="proj ${p.hidden ? 'off' : ''}" data-i="${i}">
      <div class="head">
        <m3e-icon-button data-act="up" aria-label="Move up" ${i ? '' : 'disabled'}><m3e-icon name="arrow_upward"></m3e-icon></m3e-icon-button>
        <m3e-icon-button data-act="down" aria-label="Move down" ${i < ps.length - 1 ? '' : 'disabled'}><m3e-icon name="arrow_downward"></m3e-icon></m3e-icon-button>
        <span class="name" data-act="toggle">${esc(p.name)}<small>${esc(p.repo || 'no repo')}</small></span>
        <m3e-segmented-button data-act="ring">
          <m3e-button-segment value="b" ${p.ring === 'b' ? 'checked' : ''}>Build</m3e-button-segment>
          <m3e-button-segment value="d" ${p.ring !== 'b' ? 'checked' : ''}>Design</m3e-button-segment>
        </m3e-segmented-button>
        <label class="sw"><m3e-switch data-act="shown" ${p.hidden ? '' : 'checked'}></m3e-switch>Shown</label>
        <m3e-icon-button data-act="delete" aria-label="Remove ${esc(p.name)}"><m3e-icon name="delete"></m3e-icon></m3e-icon-button>
      </div>
      <div class="edit" ${openCards.has(p) ? '' : 'hidden'}>
        ${field('Name', p.name, 'data-k="name"')}${field('GitHub repo (owner/name)', p.repo, 'data-k="repo"')}
        <div class="wide">${field('Description', p.desc, 'data-k="desc"')}</div>
        ${field('Language', p.lang, 'data-k="lang"')}${field('Note', p.note, 'data-k="note"')}
        <div class="wide">${field('Link (blank uses the repo)', p.href, 'data-k="href" type="url"')}</div>
      </div>
    </section>`).join('') || '<p class="empty">No projects. Add one.</p>';
  $('#pr-list').querySelectorAll('.proj').forEach(card => {
    const p = ps[+card.dataset.i];
    card.querySelectorAll('m3e-text-field[data-k]').forEach(el => el.addEventListener('input', () => {
      p[el.dataset.k] = String(el.value ?? '');
      if (el.dataset.k === 'name') card.querySelector('.name').firstChild.textContent = p.name;
      dirty();
    }));
    card.querySelector('[data-act="ring"]').addEventListener('change', e => {
      const seg = [...e.currentTarget.querySelectorAll('m3e-button-segment')].find(s => s.checked);
      p.ring = seg ? seg.value : p.ring; p.kind = p.ring === 'b' ? 'Build' : 'Design'; dirty();
    });
    card.querySelector('[data-act="shown"]').addEventListener('change', e => { p.hidden = !e.currentTarget.checked; card.classList.toggle('off', p.hidden); dirty(); });
  });
}
$('#pr-list').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const ps = draft.projects, i = +b.closest('.proj').dataset.i, p = ps[i];
  const act = b.dataset.act;
  if (act === 'toggle') { openCards.has(p) ? openCards.delete(p) : openCards.add(p); b.closest('.proj').querySelector('.edit').hidden = !openCards.has(p); return; }
  if (act === 'up' && i > 0) [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]];
  else if (act === 'down' && i < ps.length - 1) [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]];
  else if (act === 'delete') { if (!confirm(`Remove ${p.name} from the site? You can undo with Discard until you save.`)) return; ps.splice(i, 1); }
  else return;
  renderProjects(); dirty();
});
$('#pr-add').addEventListener('click', () => {
  const p = { name: 'New project', ring: 'd', kind: 'Design', desc: '', lang: '', repo: '', href: '', note: '', stars: null, forks: null, updated: '', hidden: false };
  draft.projects.push(p); openCards.add(p); renderProjects(); dirty();
  $('#pr-list').lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

function renderContent() {
  const d = draft;
  $('#c-body').innerHTML = `
    <h3>Home</h3>
    ${field('Name', d.name, 'id="f-name"')}${field('Chips (comma separated)', d.chips.join(', '), 'id="f-chips"')}
    <h3>Numbers</h3>
    ${field('Contributions (GitHub doesn\'t share this one)', d.stats.contributions ?? '', 'id="f-contrib" type="number"')}
    ${field('GitHub username', d.github || '', 'id="f-github"')}
    <h3>Contact</h3>
    <div class="wide">${field('Email', d.email, 'id="f-email" type="email"')}</div>
    ${d.links.map((l, i) => `<div class="linkrow" data-i="${i}">${field('Label', l.label, 'data-k="label"')}${field('Link', l.href, 'data-k="href" type="url"')}
      <m3e-icon-button data-act="rmlink" aria-label="Remove ${esc(l.label)}"><m3e-icon name="delete"></m3e-icon></m3e-icon-button></div>`).join('')}
    <div class="wide"><m3e-button id="f-addlink" variant="tonal" size="small"><m3e-icon slot="icon" name="add"></m3e-icon>Add link</m3e-button></div>
    <h3>Services</h3>
    <div class="wide">${field('Worker URL', d.services.api || '', 'id="f-api" type="url"')}</div>
    ${field('Web3Forms access key', d.services.web3forms || '', 'id="f-w3f"')}${field('GoatCounter code', d.services.goatcounter || '', 'id="f-gc"')}
    <div class="wide">${field('Turnstile site key (also set TURNSTILE_SECRET on the worker)', d.services.turnstile || '', 'id="f-ts"')}</div>`;
  const on = (id, fn) => $(id).addEventListener('input', e => { fn(String(e.currentTarget.value ?? '')); dirty(); });
  on('#f-name', v => { d.name = v; });
  on('#f-chips', v => { d.chips = v.split(',').map(s => s.trim()).filter(Boolean); });
  on('#f-contrib', v => { d.stats.contributions = v === '' ? null : +v; });
  on('#f-github', v => { d.github = v.trim(); });
  on('#f-email', v => { d.email = v.trim(); });
  on('#f-api', v => { d.services.api = v.trim(); });
  on('#f-w3f', v => { d.services.web3forms = v.trim(); });
  on('#f-gc', v => { d.services.goatcounter = v.trim(); });
  on('#f-ts', v => { d.services.turnstile = v.trim(); });
  $('#c-body').querySelectorAll('.linkrow').forEach(row => {
    const l = d.links[+row.dataset.i];
    row.querySelectorAll('m3e-text-field').forEach(el => el.addEventListener('input', () => { l[el.dataset.k] = String(el.value ?? ''); dirty(); }));
    row.querySelector('[data-act="rmlink"]').addEventListener('click', () => { d.links.splice(+row.dataset.i, 1); renderContent(); dirty(); });
  });
  $('#f-addlink').addEventListener('click', () => { d.links.push({ label: '', href: '' }); renderContent(); dirty(); });
}

$('#discard').addEventListener('click', () => { draft = JSON.parse(base); openCards.clear(); renderProjects(); renderContent(); dirty(); });
$('#save').addEventListener('click', async () => {
  const btn = $('#save'); btn.setAttribute('disabled', '');
  try {
    const r = await api('/content', { method: 'PUT', body: JSON.stringify({ site: draft, sha }) });
    sha = r.sha; base = JSON.stringify(draft); dirty();
    toast('Saved. The site updates in about a minute.');
  } catch (e) { toast(e.message); }
  btn.removeAttribute('disabled');
});
addEventListener('beforeunload', e => { if (draft && JSON.stringify(draft) !== base) e.preventDefault(); });

start();
