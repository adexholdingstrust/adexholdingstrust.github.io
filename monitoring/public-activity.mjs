export function adexNotice(body, event, inventory, now = new Date()) {
  const type = body.eventType;
  const pages = new Map(Object.entries({
    '/investors.html':'Investor relations','/portfolio.html':'Portfolio','/':'Home','/index.html':'Home','/properties.html':'Rental properties','/lands.html':'Land listings',
    '/about.html':'About Adex','/contact.html':'Contact','/tenant-faq.html':'Tenant FAQ',
    '/tenant-portal.html':'Tenant portal','/careers-vendors.html':'Careers and vendors','/privacy.html':'Privacy'
  }));
  const data = body.data || {};
  const land = type === 'view_land' || type === 'lands_filter';
  const list = land ? inventory.lands : inventory.rentals;
  let path = body.path, category, title, rows = [], key;
  if (type === 'page_view' && pages.has(path)) {
    category = 'Website visit';
    title = pages.get(path);
    if (['/investors.html','/portfolio.html','/','/index.html'].includes(path)) {
      if(data.interest==='pdf'){category='Portfolio download requested';title='Portfolio summary'}
      if(data.interest==='email'){category='Partnership inquiry started';title='Email link selected'}
      if(data.interest==='phone'){category='Partnership inquiry started';title='Phone link selected'}
    }
    key = category+' '+title;
  } else if (type === 'view_land' || type === 'view_rental') {
    const item = list.find(x=>x.id===(body.id || data.id));
    if (!item) return;
    category = land ? (data.map ? 'Land map selection' : 'Land viewed') : 'Rental viewed';
    path = (land ? '/land.html?id=' : '/property.html?id=') + encodeURIComponent(item.id);
    title = item.name;
    key = item.id + (data.map ? ':map' : '');
    if (land) rows.push(['County',item.county],['Size',item.acres+' acres'],['Parcel number',item.parcelId]);
    else {
      rows.push(['Location',[item.city,item.state,item.country].filter(Boolean).join(', ')]);
      if (['Available','Rented'].includes(data.status)) rows.push(['Listing status',data.status]);
    }
  } else if ((type === 'properties_filter' || type === 'lands_filter') && data.applied === true) {
    path = land ? '/lands.html' : '/properties.html';
    category = land ? 'Land search' : 'Rental search';
    const {country,county,minA,maxA} = data;
    if (country!=null && !list.some(x=>x.country===country)) return;
    if (!land && [county,minA,maxA].some(v=>v!=null)) return;
    if (county!=null && !list.some(x=>x.county===county)) return;
    if ([minA,maxA].some(n=>n!=null && (!Number.isFinite(n)||n<0||n>10000000))) return;
    const matches = list.filter(x=>(!country||x.country===country)&&(!county||x.county===county)&&(minA==null||x.acres>=minA)&&(maxA==null||x.acres<=maxA));
    const size = minA!=null && maxA!=null ? `${minA}–${maxA} acres` : minA!=null ? `${minA}+ acres` : maxA!=null ? `Up to ${maxA} acres` : '';
    title = [county,country,size].filter(Boolean).join(' · ') || 'Filters cleared';
    key = title;
    rows.push(['Results',matches.length+' of '+list.length+' listings']);
    if (matches.length && matches.length <= 4) rows.push(['Matches',matches.map(x=>x.name).join(' • ')]);
  } else return;
  const place = [event.city,event.region,event.country].filter(Boolean).join(', ') || 'Unavailable';
  const time = new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(now);
  const j=body.journey;
  if(typeof j?.id==='string' && /^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(j.id)){
    rows.push(['Visitor ID','ADEX-'+j.id.slice(0,8).toUpperCase()]);
    if(typeof j.source==='string' && /^[a-z0-9. /_-]{1,152}$/i.test(j.source))rows.push(['Visit source',j.source]);
  }
  rows.push(['Approx. visitor location',place],['Time',time]);
  const url='https://adexholdings.com'+path;
  const esc = x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const subject = `${category} | ${title} | Adex`;
  const text = [category,title,...rows.map(([k,v])=>`${k}: ${v}`),url].join('\n');
  const action = type.startsWith('view_')?'View listing':type==='page_view'?'Open page':'Browse listings';
  const html = `<html><body style="margin:0;background:#f3f5f6;font:15px Arial,sans-serif;color:#182c39"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:white;border:1px solid #d8dfe3">
<tr><td style="padding:18px 24px;border-bottom:3px solid #b29156"><img src="https://adexholdings.com/assets/logo.png" width="72" height="72" alt="Adex Holdings Trust"></td></tr>
<tr><td style="padding:24px"><div style="color:#506270">${esc(category)} · Adex Holdings Trust</div><h1 style="font-size:26px;line-height:1.25;margin:10px 0 22px">${esc(title)}</h1>
${rows.map(([k,v])=>`<p style="margin:12px 0;line-height:1.5"><strong>${esc(k)}</strong><br>${esc(v)}</p>`).join('')}</td></tr>
<tr><td style="background:#f6f8f9;padding:20px 24px"><a style="color:#204e69;font-weight:bold" href="${esc(url)}">${action}</a></td></tr></table></td></tr></table></body></html>`;
  return {key,subject,text,html};
}
