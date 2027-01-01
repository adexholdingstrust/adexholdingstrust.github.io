"""Exercise site navigation and the private portal with local fixtures only."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import json
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
 tab=browser.new_page()
 tab.set_default_timeout(3500)
 history=[]
 def fixture(route):
  req=route.request
  url=urlsplit(req.url)
  path=url.path.lstrip('/')
  if url.hostname!='adexholdings.com':return route.abort()
  if path in ('api/investor','api/admin/investors'):
   b=req.post_data_json
   if b.get('action')=='compliance':return route.fulfill(json={'scan':None,'reviews':{}})
   if b.get('action')=='review':return route.fulfill(json={'status':b['status'],'at':1700000000000})
   history.append(b)
   return route.fulfill(json={'grants':[],'people':[],'audit':[],'email':'sample@example.invalid','items':[{'title':'Sample entry','id':'one','details':'Sample value'}]})
  if path=='api/finance-api/financials' and url.query:
   return route.fulfill(json={'rentals':[{'name':'Sample unit','id':'sample','country':'USA','state':'CA'}],'lands':[]})
  if path.startswith('api/'):return route.fulfill(json={'ok':True,'roles':['admin'],'events':[],'financials':{'sample':{'rent':50}},'visits':[]})
  if '..' not in Path(path).parts and not path.startswith('/') and Path(path).is_file():return route.fulfill(path=path)
  route.fulfill(status=404,body='{}')
 tab.route('**/*',fixture)
 for size in [390,1440]:
  tab.set_viewport_size({'width':size,'height':900})
  for page in ['admin','investor-portal','finance','financials','report','hoa-monitor']:
   tab.goto('https://adexholdings.com/'+page+'.html',wait_until='load')
   tab.wait_for_timeout(300)
   if page=='admin':
    tab.locator('#riskBody .riskGrid article').first.wait_for()
    assert tab.locator('#riskBody .riskGrid article').count()==7
    tab.once('dialog',lambda d:d.accept())
    tab.locator('#riskBody button').first.click()
    tab.wait_for_function("document.querySelector('#riskMessage').textContent.includes('saved')")
    tab.locator('#vaContent').wait_for()
    assert not tab.locator('#vaChoices input').is_checked()
    tab.locator('#vaEmail').fill('example@example.invalid')
    tab.locator('#vaChoices input').check()
    tab.once('dialog',lambda d:d.accept())
    tab.locator('#vaSave').click()
    tab.get_by_text('Access saved for',exact=False).wait_for()
    assert any(x.get('ids')==['one'] for x in history)
   elif page=='investor-portal':tab.get_by_text('Sample value').wait_for()
   elif page=='finance':
    tab.locator('#financeBody tr').first.click()
    tab.locator('#propertyModal').wait_for()
    tab.keyboard.press('Escape')
   elif page=='financials':
    tab.select_option('#propertySelect','sample')
    assert tab.locator('#rent').input_value()=='50'
   print('Workspace',size,page,tab.evaluate('document.documentElement.scrollWidth'),flush=True)
 browser.close()
