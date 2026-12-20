// dim.contact API (Cloudflare Worker)
//   POST /contact               public: filter and store a contact-form message; says whether to email it
//   GET  /me                    admin: check the password
//   GET  /messages              admin: list messages, newest first
//   PATCH/DELETE /messages/:id  admin: mark read/unread, delete
//   POST /messages/:id/spam     admin: delete it and block the sender's address
//   GET  /blocked, DELETE /blocked/:email   admin: blocked senders
//   GET  /stats?days=30         admin: GoatCounter numbers, with the token kept here
//   GET/PUT /content            admin: read or commit site.json in the site repo
// Secrets: ADMIN_TOKEN (the admin password), GH_TOKEN (fine-grained, contents read/write on the repo), GC_TOKEN (optional),
//          TURNSTILE_SECRET (optional: when set, every message needs a valid Cloudflare Turnstile token)
// Vars: ALLOWED_ORIGINS, GH_REPO, GC_SITE.  KV binding: KV

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAILY_CAP = 100;          // messages a day across everyone, so a flood can't use up the free KV quota
const MIN_FILL_MS = 3000;       // people take longer than this to write a message
const MAX_LINKS = 3;

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = allowed.includes(origin) ? {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-max-age': '86400',
      vary: 'origin',
    } : { vary: 'origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await route(req, env, new URL(req.url)); }
    catch (e) { res = json({ error: 'Something went wrong on the server.' }, 500); }
    res = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
};

async function route(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';

  if (path === '/contact' && req.method === 'POST') return contact(req, env, ip);
  if (path === '/') return json({ ok: true, service: 'dim.contact api' });

  // everything else needs the admin password
  const fails = +(await env.KV.get('fail:' + ip) || 0);
  if (fails >= 10) return json({ error: 'Too many wrong passwords. Try again in an hour.' }, 429);
  if (!(await authorised(req, env))) {
    await env.KV.put('fail:' + ip, String(fails + 1), { expirationTtl: 3600 });
    return json({ error: 'Wrong password.' }, 401);
  }

  if (path === '/me') return json({ ok: true });
  if (path === '/messages' && req.method === 'GET') return listMessages(env);
  const m = path.match(/^\/messages\/(msg:[\w-]+)$/);
  if (m && req.method === 'PATCH') return markMessage(req, env, m[1]);
  if (m && req.method === 'DELETE') { await env.KV.delete(m[1]); return json({ ok: true }); }
  const sp = path.match(/^\/messages\/(msg:[\w-]+)\/spam$/);
  if (sp && req.method === 'POST') return markSpam(env, sp[1]);
  if (path === '/blocked' && req.method === 'GET') return listBlocked(env);
  const bl = path.match(/^\/blocked\/(.+)$/);
  if (bl && req.method === 'DELETE') { await env.KV.delete('block:' + decodeURIComponent(bl[1]).toLowerCase()); return json({ ok: true }); }
  if (path === '/stats' && req.method === 'GET') return stats(env, url);
  if (path === '/content' && req.method === 'GET') return getContent(env);
  if (path === '/content' && req.method === 'PUT') return putContent(req, env);
  return json({ error: 'Not found.' }, 404);
}

async function authorised(req, env) {
  const given = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!given || !env.ADMIN_TOKEN) return false;
  // compare digests so the check takes the same time whatever the input
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, env.ADMIN_TOKEN].map(s => crypto.subtle.digest('SHA-256', enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

async function contact(req, env, ip) {
  if (+(req.headers.get('content-length') || 0) > 20000) return json({ error: 'Too long.' }, 413);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  const name = String(b.name || '').trim().slice(0, 100);
  const email = String(b.email || '').trim().slice(0, 200);
  const message = String(b.message || '').trim().slice(0, 5000);
  if (!name || !EMAIL.test(email) || !message) return json({ error: 'Name, a valid email and a message are needed.' }, 400);

  if (env.TURNSTILE_SECRET) {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET);
    form.append('response', String(b.turnstile || ''));
    form.append('remoteip', ip);
    const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form }).then(r => r.json()).catch(() => ({}));
    if (!v.success) return json({ error: "Couldn't confirm you're human. Reload the page and try again." }, 403);
  }

  // quiet drops: answer like a success so bots learn nothing, but don't store or email it
  const drop = () => json({ ok: true, deliver: false });
  if (b.company) return drop();                                               // honeypot
  if (typeof b.elapsed === 'number' && b.elapsed < MIN_FILL_MS) return drop(); // filled in faster than a person could
  if ((message.match(/https?:\/\/|www\./gi) || []).length > MAX_LINKS) return drop();
  if (/<a\s+href|\[url=/i.test(message)) return drop();                       // HTML or BBCode links: link spam
  if (await env.KV.get('block:' + email.toLowerCase())) return drop();

  const sent = +(await env.KV.get('rl:' + ip) || 0);
  if (sent >= 5) return json({ error: 'Too many messages. Try again later.' }, 429);
  const dayKey = 'day:' + new Date().toISOString().slice(0, 10);
  const today = +(await env.KV.get(dayKey) || 0);
  if (today >= DAILY_CAP) return json({ error: 'The inbox is full for today.' }, 429);
  await Promise.all([
    env.KV.put('rl:' + ip, String(sent + 1), { expirationTtl: 3600 }),
    env.KV.put(dayKey, String(today + 1), { expirationTtl: 2 * 86400 }),
  ]);
  const at = Date.now();
  // keys sort ascending, so count down from a large number to list the newest first
  const id = `msg:${String(1e13 - at).padStart(13, '0')}-${crypto.randomUUID().slice(0, 8)}`;
  await env.KV.put(id, JSON.stringify({ id, name, email, message, at, read: false, country: req.cf?.country || '' }));
  return json({ ok: true, deliver: true });
}

async function markSpam(env, id) {
  const msg = await env.KV.get(id, 'json');
  if (!msg) return json({ error: 'Not found.' }, 404);
  await env.KV.put('block:' + msg.email.toLowerCase(), JSON.stringify({ email: msg.email, name: msg.name, at: Date.now() }));
  await env.KV.delete(id);
  return json({ ok: true });
}

async function listBlocked(env) {
  const list = await env.KV.list({ prefix: 'block:', limit: 500 });
  const items = await Promise.all(list.keys.map(k => env.KV.get(k.name, 'json')));
  return json({ blocked: items.filter(Boolean) });
}

async function listMessages(env) {
  const list = await env.KV.list({ prefix: 'msg:', limit: 200 });
  const items = await Promise.all(list.keys.map(k => env.KV.get(k.name, 'json')));
  return json({ messages: items.filter(Boolean) });
}

async function markMessage(req, env, id) {
  const msg = await env.KV.get(id, 'json');
  if (!msg) return json({ error: 'Not found.' }, 404);
  const b = await req.json().catch(() => ({}));
  msg.read = !!b.read;
  await env.KV.put(id, JSON.stringify(msg));
  return json({ ok: true });
}

async function stats(env, url) {
  if (!env.GC_SITE || !env.GC_TOKEN) return json({ configured: false });
  const days = Math.min(365, Math.max(1, +(url.searchParams.get('days') || 30)));
  const end = new Date(), start = new Date(end - (days - 1) * 864e5);
  const d = x => x.toISOString().slice(0, 10);
  const q = `start=${d(start)}&end=${d(end)}`;
  const gc = p => fetch(`https://${env.GC_SITE}.goatcounter.com/api/v0/${p}`, {
    headers: { authorization: 'Bearer ' + env.GC_TOKEN, 'content-type': 'application/json' },
  }).then(r => r.ok ? r.json() : Promise.reject(new Error('goatcounter ' + r.status)));
  const [total, hits, refs] = await Promise.all([
    gc(`stats/total?${q}`), gc(`stats/hits?${q}&limit=10`), gc(`stats/toprefs?${q}&limit=10`),
  ]);
  return json({
    configured: true, days,
    total: total.total, daily: (total.stats || []).map(s => ({ day: s.day, count: s.daily })),
    pages: (hits.hits || []).map(h => ({ path: h.path, title: h.title, count: h.count })),
    refs: (refs.stats || []).map(r => ({ name: r.name || '(direct)', count: r.count })),
  });
}

const gh = (env, method, body) => fetch(`https://api.github.com/repos/${env.GH_REPO}/contents/site.json`, {
  method,
  headers: { authorization: 'Bearer ' + env.GH_TOKEN, accept: 'application/vnd.github+json', 'user-agent': 'dim-contact-admin', 'content-type': 'application/json' },
  body: body && JSON.stringify(body),
});
const toB64 = s => { let bin = ''; for (const c of new TextEncoder().encode(s)) bin += String.fromCharCode(c); return btoa(bin); };
const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));

async function getContent(env) {
  const r = await gh(env, 'GET');
  if (!r.ok) return json({ error: 'GitHub said ' + r.status }, 502);
  const f = await r.json();
  return json({ site: JSON.parse(fromB64(f.content)), sha: f.sha });
}

async function putContent(req, env) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b.site !== 'object' || !Array.isArray(b.site.projects) || !b.sha) return json({ error: 'Bad request.' }, 400);
  const r = await gh(env, 'PUT', {
    message: 'Update site content from the admin panel',
    content: toB64(JSON.stringify(b.site, null, 2) + '\n'),
    sha: b.sha,
  });
  if (r.status === 409) return json({ error: 'site.json changed since you loaded it. Reload and try again.' }, 409);
  if (!r.ok) return json({ error: 'GitHub said ' + r.status }, 502);
  const f = await r.json();
  return json({ ok: true, sha: f.content.sha });
}
