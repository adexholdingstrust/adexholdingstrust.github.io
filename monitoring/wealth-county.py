"""Read county reference values. These never stand in for resale estimates."""
import json, re, runpy, concurrent.futures
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
here=Path(__file__).parent
elko=runpy.run_path(str(here/'elko-tax-extractor.py'))
valencia=runpy.run_path(str(here/'valencia-tax-extractor.py'))
year=str(datetime.now(ZoneInfo('America/Los_Angeles')).year)
def amount(text):
    if not re.fullmatch(r'\$[\d,]+(?:\.\d{2})?',text): raise ValueError()
    return float(text[1:].replace(',',''))
def read(id):
    try:
        if id in valencia['ACCOUNTS']:
            page,_=valencia['read_account'](id)
            hits=re.findall(r'Actual Value\s*\((\d{4})\)\s*(\$[\d,.]+)',' '.join(page.text))
            if len(hits)!=1: return
            y,value=hits[0]
            if int(year)-1<=int(y)<=int(year):return [id,amount(value),y]
        else:
            url=elko['PARCELS'][id].replace('/tax/','/parcel/')
            with elko['urlopen'](url,timeout=15) as response:
                if response.url!=url:return
                p=elko['Text']()
                p.feed(response.read(1200000).decode())
            text=' '.join(p.parts)
            if url.split('/')[-1] not in re.sub(r'[-\s]','',text):return
            years=re.findall(r'Value History ((?:20\d\d )+)',text)
            values=re.findall(r'Total Land Value ((?:\$[\d,.]+ )+)',text)
            if len(years)!=1 or len(values)!=1:return
            idx=years[0].split().index(year)
            return [id,amount(values[0].split()[idx]),year]
    except Exception:
        return
if __name__=='__main__':
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        print(json.dumps([row for row in pool.map(read,[*elko['PARCELS'],*valencia['ACCOUNTS']]) if row]))
