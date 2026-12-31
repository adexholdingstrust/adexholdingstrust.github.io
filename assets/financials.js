// Property metadata is available only from the signed-in finance API.
window.loadAdexProperties=async function(){
 const r=await fetch('/api/finance-api/financials?view=property-metadata',{credentials:'same-origin',cache:'no-store',redirect:'error'});
 if(!r.ok)throw Error('Finance sign-in required');
 const data=await r.json();
 if(!Array.isArray(data.rentals)||!Array.isArray(data.lands))throw Error('Property data unavailable');
 window.ADEX_DATA=data;
};
