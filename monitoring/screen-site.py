"""Public site screening. No form submission, private data or real tracking."""
from pathlib import Path
from urllib.parse import urlsplit
import os
from playwright.sync_api import sync_playwright
import re
checks={k:[] for k in ('access','links','policy','claims','consent')}
def issue(k,msg):
 if msg not in checks[k]:checks[k].append(msg)
host='https://adexholdings.com/'
pages='index about contact careers-vendors tenant-faq tenant-portal investor-portal investors lands properties portfolio privacy'.split()
events=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
 t=browser.new_page(viewport={'width':390,'height':880})
 t.set_default_timeout(3500)
 def intercept(route):
  url=urlsplit(route.request.url)
  if url.hostname!='adexholdings.com':
   issue('consent','Unexpected external resource before consent')
   return route.abort()
  path=url.path.lstrip('/')
  if path in ('api/track-public','api/visit-time'):events.append(path)
  if path.startswith('api/'):return route.fulfill(json={})
  if '..' not in Path(path).parts and Path(path).is_file():return route.fulfill(path=path)
  route.fulfill(status=404,body='{}')
 t.route('**/*',intercept)
 def visit(page):
  t.goto(host+page,wait_until='load')
  t.wait_for_timeout(120)
 visit('index.html')
 paths=[p+'.html' for p in pages]+t.evaluate("()=>[...ADEX_DATA.rentals.map(p=>'property.html?id='+p.id),...ADEX_DATA.lands.map(p=>'land.html?id='+p.id)]")
 for page in paths:
  visit(page)
  name=page.split('?')[0]
  if name!='investor-portal.html' and not t.locator('#declineStats').is_visible():issue('consent',name+' missing visitor choice')
  if t.locator('img:not([alt])').count() or t.evaluate("""()=>[...document.querySelectorAll('input:not([type=hidden]),textarea,select')].some(e=>e.getClientRects().length&&!e.labels?.length&&!e.hasAttribute('aria-label')&&!e.hasAttribute('aria-labelledby'))"""):issue('access',name+' missing field or image label')
  if t.evaluate(r"""()=>{
 function lum(rgb){return rgb.slice(0,3).reduce((s,x,i)=>s+[.2126,.7152,.0722][i]*(x<=10?x/3294.6:((x/255+.055)/1.055)**2.4),0)}
 const rgb=s=>s.match(/[\d.]+/g).map(Number);
 let bad=new Set();
 for(const e of document.querySelectorAll('body *')){
 if(!e.getClientRects().length||![...e.childNodes].some(x=>x.nodeType===3&&x.textContent.trim())||e.closest('.vista'))continue;
 let bg=[255,255,255],layers=[],x=e,style=getComputedStyle(e);while(x){layers.unshift(rgb(getComputedStyle(x).backgroundColor));x=x.parentElement}
 for(let c of layers)bg=bg.map((v,i)=>v+(c[i]-v)*(c[3]??1));
 let a=lum(rgb(style.color)),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
 if(ratio<(parseFloat(style.fontSize)>=24||parseFloat(style.fontSize)>=18.67&&+style.fontWeight>=700?3:4.5))bad.add(e.tagName+'.'+e.className+' '+ratio.toFixed(2)+' '+e.textContent.trim().slice(0,22));
 }return [...bad].slice(0,4)
 }"""):issue('access',name+' check text contrast')
  if t.evaluate("document.documentElement.scrollWidth>392"):issue('access',name+' check mobile overflow')
  if not t.locator('a[href*="privacy.html#terms"]').count() or not t.locator('a[href^="mailto:tenantservices@"]').count():issue('links',name+' missing terms or email')
  if re.search(r'(?i)\b(guaranteed returns?|risk.free|best price|guaranteed approval|safest|100% secure)\b',t.locator('body').inner_text()):issue('claims',name+' verify promotional wording')
  for href in t.locator('a[href]').evaluate_all("nodes=>nodes.map(a=>a.href)"):
   u=urlsplit(href)
   if u.hostname!='adexholdings.com':continue
   path=u.path.lstrip('/') or 'index.html'
   if path not in ('privacy.html','contact.html','careers-vendors.html','tenant-faq.html','tenant-portal.html'):continue
   if path==name and u.fragment and t.evaluate("id=>!!document.getElementById(id)",u.fragment):continue
   if not Path(path).is_file() or (u.fragment and not re.search(r"""id=["']"""+re.escape(u.fragment)+r"""["']""",Path(path).read_text())):issue('links',name+' broken internal notice or contact link')
  if t.locator('.rent').count():issue('claims',name+' verify advertised rent and fees')
  if page=='privacy.html':
   for anchor in 'terms choices rights requests accessibility payments housing confidential'.split():
    if t.locator('#'+anchor).count()!=1:issue('policy','Missing notice '+anchor)
  if name=='investor-portal.html' and not t.locator('#vaAgreement[required]').count():issue('policy','Investor agreement missing')
 if events:issue('consent','Activity attempted before consent')
 try:
  visit('privacy.html')
  t.locator('#declineStats').press('Enter')
  if t.evaluate("localStorage.getItem('adex.visitor.v1')"):issue('consent','Identifier after decline')
  t.locator('#visitorChoice').press('Space')
  t.wait_for_timeout(300)
  if not events or not t.evaluate("localStorage.getItem('adex.visitor.v1')"):issue('consent','Opt-in test failed')
  t.locator('#visitorChoice').press('Space')
  n=len(events)
  visit('index.html')
  if len(events)!=n or t.evaluate("localStorage.getItem('adex.visitor.v1')"):issue('consent','Withdrawal test failed')
 except Exception:issue('consent','Could not exercise keyboard choices')
 browser.close()
for name in ['privacy','contact','properties','investor-portal']:
 page=Path(name+'.html').read_text()
 if 'tenantservices@adexholdings.com' not in page:issue('links',name+' contact address missing')
for name in ('privacy','contact','tenant-faq','careers-vendors'):
 if not Path(name+'.html').is_file():issue('links',name+' missing')
print('Pages checked',len(paths),'flags',checks)
with open(os.environ['GITHUB_OUTPUT'],'a') as out:
 print('flags='+''.join('1' if checks[k] else '0' for k in ['consent','links','access','claims','policy']),file=out)
