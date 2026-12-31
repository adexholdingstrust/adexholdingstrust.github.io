from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
from pathlib import Path
import json
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
 t=b.new_page()
 err=[];ev=[]
 t.on('pageerror',lambda e:err.append(str(e)))
 t.on('dialog',lambda d:(err.append(d.message),d.dismiss()))
 def route(r):
  u=urlsplit(r.request.url).path[1:]
  if u=='api/track-public':ev.append(json.loads(r.request.post_data))
  if not u.startswith("/") and ".." not in Path(u).parts and Path(u).is_file():return r.fulfill(path=u)
  r.fulfill(status=404,body='{}')
 t.route('**/*',route)
 for size in (390,1440):
  t.set_viewport_size(dict(width=size,height=910))
  for f in 'index investors portfolio properties lands property?id=co-condo land?id=pahrump-nv-232 privacy about contact careers-vendors tenant-portal tenant-faq'.split():
   name=f.split('?')[0]
   t.goto('https://adexholdings.com/'+f.replace(name,name+'.html'),wait_until="load")
   t.wait_for_timeout(180)
   w=t.evaluate('document.documentElement.scrollWidth')
   if w>size or err: print("Layout check",f,w,err,flush=True);err.clear()
   if size==390:t.locator('#openMenu').click(timeout=1500);assert t.locator('#menu').is_visible();t.locator('#openMenu').click()
   if name=='portfolio':
    for k in t.locator('#region option').all_text_contents():
     t.select_option('#region',label=k);print(k,t.locator('#holdings a').count(),flush=True)
   if name=='investors':
    t.evaluate("document.querySelectorAll('[data-interest]').forEach(a=>{a.addEventListener('click',e=>e.preventDefault());a.click()})")
 print([(e['path'],e['data'].get('interest')) for e in ev if e['path'] in ['/portfolio.html','/investors.html']])
 assert {'email','pdf','phone'} <= {e['data'].get('interest') for e in ev}
 assert {'/investors.html','/portfolio.html'} <= {e['path'] for e in ev}
