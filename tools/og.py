#!/usr/bin/env python3
"""Render assets/og.png, the 1200x630 link-preview card (Discord, Slack, X...).

Reads site.json so the name, projects and stats match the site.
Needs Python Playwright and Google Chrome:  python3 tools/og.py
"""
import base64, html, json, math, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
site = json.loads((ROOT / 'site.json').read_text(encoding='utf-8'))
avatar = base64.b64encode((ROOT / 'assets/avatar.png').read_bytes()).decode()
esc = html.escape

W, H = 1200, 630
CX, CY = 875, 315          # orrery centre
AV = 92                    # avatar radius


def ring(items, r, filled, stars, offset):
    out = [f'<circle cx="{CX}" cy="{CY}" r="{r}" fill="none" stroke="#fff" stroke-width="1.3" opacity=".55"/>']
    for i, p in enumerate(items):
        a = 2 * math.pi * i / len(items) + offset
        x, y = CX + r * math.cos(a), CY + r * math.sin(a)
        label = esc(p['name'])
        st = f'  {p.get("stars", 0)}★' if stars else ''
        w = (len(p['name']) + (len(str(p.get('stars', 0))) + 3 if stars else 0)) * 8.2 + 28
        # labels point away from the avatar, and never off the right edge
        left = math.cos(a) < -0.3 or x + 16 + w > W - 24
        lx = x - 16 - w if left else x + 16
        dot = (f'<circle cx="{x:.1f}" cy="{y:.1f}" r="8" fill="#fff"/>' if filled else
               f'<circle cx="{x:.1f}" cy="{y:.1f}" r="8" fill="#000" stroke="#fff" stroke-width="2"/>')
        out.append(dot +
                   f'<rect x="{lx:.1f}" y="{y - 15:.1f}" width="{w:.0f}" height="30" rx="15" fill="#000" stroke="rgba(255,255,255,.45)" stroke-width="1.3"/>'
                   f'<text x="{lx + w / 2:.1f}" y="{y + 5:.1f}" text-anchor="middle" font-size="13.5" fill="#fff">'
                   f'<tspan font-weight="600">{label}</tspan>{esc(st)}</text>')
    return ''.join(out)


shown = [p for p in site['projects'] if not p.get('hidden')]
build = [p for p in shown if p.get('ring') == 'b']
design = [p for p in shown if p.get('ring') != 'b']

# faint dot field, brighter near the orrery, like the site's ripple field
dots = []
for gy in range(12, H, 26):
    for gx in range(12, W, 26):
        d = math.hypot(gx - CX, gy - CY)
        o = max(0.05, 0.32 - d / 2400)
        if d > AV + 8:
            dots.append(f'<circle cx="{gx}" cy="{gy}" r="1.4" fill="#fff" opacity="{o:.2f}"/>')

stats = site.get('stats', {})
stat_items = [(stats.get('stars'), 'stars'), (stats.get('contributions'), 'contributions'),
              (stats.get('repos'), 'repos')]
stat_html = ''.join(f'<div class="stat"><b>{v:,}</b><span>{k}</span></div>' for v, k in stat_items if v is not None)
chips = ''.join(f'<span class="chip">{esc(c)}</span>' for c in site.get('chips', []))

page = f'''<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400;500;600;700&display=swap">
<style>
html,body{{margin:0;width:{W}px;height:{H}px;background:#000;color:#fff;overflow:hidden;
  font-family:'Google Sans Flex','Google Sans',system-ui,sans-serif}}
svg{{position:absolute;inset:0}}
text{{font-family:inherit}}
.copy{{position:absolute;left:76px;top:0;bottom:0;width:470px;display:flex;flex-direction:column;justify-content:center;gap:22px}}
.site{{font-size:22px;font-weight:500;color:rgba(255,255,255,.6);letter-spacing:.02em}}
h1{{margin:0;font-size:148px;line-height:.9;font-weight:700;letter-spacing:-.03em}}
.chips{{display:flex;gap:10px}}
.chip{{font-size:20px;padding:6px 16px;border-radius:999px;border:1.3px solid rgba(255,255,255,.45)}}
.tag{{font-size:32px;line-height:1.25;font-weight:500;color:rgba(255,255,255,.88)}}
.stats{{display:flex;gap:34px;margin-top:8px}}
.stat{{display:flex;flex-direction:column}}
.stat b{{font-size:34px;font-weight:600}}
.stat span{{font-size:17px;color:rgba(255,255,255,.55)}}
</style></head><body>
<svg width="{W}" height="{H}" viewBox="0 0 {W} {H}">
  <rect width="{W}" height="{H}" fill="#000"/>
  {''.join(dots)}
  <defs><clipPath id="av"><circle cx="{CX}" cy="{CY}" r="{AV}"/></clipPath></defs>
  {ring(design, 262, False, False, .4)}
  {ring(build, 168, True, True, -.35)}
  <image href="data:image/png;base64,{avatar}" x="{CX - AV}" y="{CY - AV}" width="{AV * 2}" height="{AV * 2}" clip-path="url(#av)"/>
  <circle cx="{CX}" cy="{CY}" r="{AV}" fill="none" stroke="#fff" stroke-width="1.3" opacity=".55"/>
</svg>
<div class="copy">
  <div class="site">dim.contact</div>
  <h1>{esc(site.get('name', 'DiM'))}</h1>
  <div class="chips">{chips}</div>
  <div class="tag">Shells and material design apps for Linux</div>
  <div class="stats">{stat_html}</div>
</div>
</body></html>'''

with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome')
    pg = b.new_page(viewport={'width': W, 'height': H})
    pg.set_content(page, wait_until='networkidle')
    pg.evaluate('document.fonts.ready')
    pg.screenshot(path=str(ROOT / 'assets/og.png'))
    b.close()
print('wrote', ROOT / 'assets/og.png')
