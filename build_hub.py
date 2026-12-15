#!/usr/bin/env python3
"""Regenerates index.html (global hub) and each market's landing page from manifest.json.

The site is three live pages, each read from Supabase when it opens:
  Booking pipeline   /pipeline/<market>/      every market
  Covers pace        /<market>-pace-tracker   London, Hong Kong, USA
  Daily bookings     /london/daily/           London
Never hand-edit the index pages; change manifest.json and run this.
"""
import html
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(HERE, "manifest.json")))

CSS = """@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'DM Sans',system-ui,sans-serif;background:#fff;color:#0f172a;padding:40px 16px;max-width:1040px;margin:0 auto}
h1{font-size:26px;font-weight:700}.sub{color:#64748b;margin:6px 0 28px;font-size:14px;line-height:1.5}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.card{border:1px solid #e2e8f0;border-radius:12px;padding:16px 18px}
.card h2{font-size:16px;font-weight:700;display:flex;justify-content:space-between;align-items:baseline}
.card h2 a{color:inherit;text-decoration:none}.card h2 span{font-size:12px;color:#94a3b8;font-weight:500}
.links{display:flex;flex-direction:column;gap:8px;margin-top:12px}
a.livelink{display:flex;align-items:center;gap:9px;font-size:14px;font-weight:600;color:#2563eb;text-decoration:none;
 border:1px solid #bfdbfe;background:#eff6ff;padding:10px 13px;border-radius:10px}
a.livelink:hover{background:#dbeafe;border-color:#2563eb}
a.livelink .dot{width:7px;height:7px;border-radius:50%;background:#16a34a;flex:none}
a.livelink b{font-weight:600;white-space:nowrap}
a.livelink small{margin-left:auto;font-weight:500;color:#64748b;font-size:12px;text-align:right}
a.open{display:block;margin-top:12px;font-size:13px;font-weight:600;color:#0f172a;text-decoration:none}
a.open:hover{color:#2563eb}
a.back{font-size:12px;color:#2563eb;text-decoration:none}
footer{margin-top:34px;color:#94a3b8;font-size:11px;border-top:1px solid #eef2f6;padding-top:12px;line-height:1.5}"""

FOOT = ("All pages read live data when they open: SevenRooms reservations from Supabase, refreshed through the day, "
        "and ad and website figures written each morning.")


def links(mk):
    return "".join(
        f'<a class="livelink" href="{html.escape(x["href"])}"><span class="dot"></span><b>{html.escape(x["label"])}</b>'
        f'<small>{html.escape(x.get("note", ""))}</small></a>' for x in mk["live"])


def page(title, body):
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>'
            f'<style>{CSS}</style></head><body>{body}<footer>{FOOT}</footer></body></html>\n')


cards = "".join(
    f'<div class="card"><h2><a href="/{mk["slug"]}/">{html.escape(mk["name"])}</a><span>{mk["ccy"]}</span></h2>'
    f'<div class="links">{links(mk)}</div><a class="open" href="/{mk["slug"]}/">Open {html.escape(mk["name"])} dashboard \u2192</a></div>' for mk in M["markets"])
with open(os.path.join(HERE, "index.html"), "w") as f:
    f.write(page("Aqua: Live Reports",
                 '<h1>Aqua: Live Reports</h1><div class="sub">Bookings created and where they are for, covers '
                 'on the books against last year, and yesterday\'s bookings, by market. Open a market for all its reports in one place.</div>'
                 f'<div class="grid">{cards}</div>'
                 '<script>fetch("/.netlify/functions/report-auth",{cache:"no-store"}).then(function(r){return r.ok?r.json():null})'
                 '.then(function(v){if(v&&v.markets&&v.markets.length===1)location.replace("/"+v.markets[0]+"/")}).catch(function(){})</script>'))

DASH_CSS = """@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{font-family:'DM Sans',system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:flex;flex-direction:column}
header{background:#fff;border-bottom:1px solid #e2e8f0;padding:12px 16px 0}
.top{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding-right:260px;min-height:28px}
.top h1{font-size:18px;font-weight:700;white-space:nowrap}
.top h1 a{color:inherit;text-decoration:none}
.mk{display:flex;gap:4px;flex-wrap:wrap}
.mk a{font-size:12px;font-weight:600;color:#64748b;text-decoration:none;padding:4px 10px;border-radius:99px;border:1px solid transparent}
.mk a:hover{color:#0f172a;border-color:#e2e8f0}
.mk a.on{background:#0f172a;color:#fff}
nav.tabs{display:flex;gap:2px;overflow-x:auto;margin-top:10px;scrollbar-width:none}
nav.tabs::-webkit-scrollbar{display:none}
nav.tabs a{flex:none;font-size:14px;font-weight:600;color:#64748b;text-decoration:none;padding:9px 14px 11px;border-bottom:2px solid transparent}
nav.tabs a:hover{color:#0f172a}
nav.tabs a.on{color:#2563eb;border-bottom-color:#2563eb}
nav.tabs a.out{margin-left:auto;font-weight:500;font-size:12px;color:#94a3b8}
main{flex:1;min-height:0}
iframe{display:block;width:100%;height:100%;border:0;background:#fff}
@media(max-width:720px){header{padding-top:44px}.top{padding-right:0}.top h1{font-size:16px}}"""

DASH_JS = """(function(){
var tabs=[].slice.call(document.querySelectorAll('nav.tabs a[data-key]')),f=document.getElementById('rep'),out=document.getElementById('out');
function show(){var k=location.hash.slice(1),t=tabs.filter(function(a){return a.dataset.key===k})[0]||tabs[0];
 tabs.forEach(function(a){a.classList.toggle('on',a===t)});
 var src=t.getAttribute('data-src');if(f.getAttribute('src')!==src)f.setAttribute('src',src);
 out.href=src;document.title=t.textContent+' \u00b7 '+document.body.dataset.market+' \u00b7 Aqua';}
tabs.forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();history.replaceState(null,'','#'+a.dataset.key);show();})});
show();})();"""


def dashboard(mk):
    others = "".join(
        f'<a href="/{o["slug"]}/"{" class=\"on\"" if o is mk else ""}>{html.escape(o["name"])}</a>' for o in M["markets"])
    tabs = "".join(
        f'<a href="#{x["key"]}" data-key="{x["key"]}" data-src="{html.escape(x["href"])}" title="{html.escape(x.get("note", ""))}">'
        f'{html.escape(x["label"])}</a>' for x in mk["live"])
    first = html.escape(mk["live"][0]["href"])
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1"><title>Aqua {html.escape(mk["name"])}</title>'
            f'<style>{DASH_CSS}</style></head><body data-market="{html.escape(mk["name"])}">'
            f'<header><div class="top"><h1><a href="/">Aqua</a> {html.escape(mk["name"])}</h1><div class="mk">{others}</div></div>'
            f'<nav class="tabs">{tabs}<a id="out" class="out" href="{first}" target="_blank" rel="noopener">Open in new tab \u2197</a></nav></header>'
            f'<main><iframe id="rep" title="Report" src="{first}"></iframe></main>'
            f'<script>{DASH_JS}</script></body></html>\n')


for mk in M["markets"]:
    d = os.path.join(HERE, mk["slug"])
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w") as f:
        f.write(dashboard(mk))
# Ads monitor: one page per market from a single template; each reads its own market's data.
TPL = open(os.path.join(HERE, "aqua", "templates", "ads.html")).read()
for mk in M["markets"]:
    d = os.path.join(HERE, "ads", mk["slug"])
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w") as f:
        f.write(TPL.replace("__SLUG__", mk["slug"]).replace("__MARKET__", html.escape(mk["name"])))
print("hub,", len(M["markets"]), "market pages and", len(M["markets"]), "ads monitor pages written")
