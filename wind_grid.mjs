 export async function loadWindGrid(level){
  const lats=[24,26,28,30,32],lons=[78,80,82,84,86,88,90];
  const pts=lats.flatMap(lat=>lons.map(lon=>[lat,lon]));
  const speed='wind_speed_'+level+'hPa',dir='wind_direction_'+level+'hPa';
  let times;const cells=[];
  for(let i=0;i<pts.length;i+=20){
   const batch=pts.slice(i,i+20),params=new URLSearchParams({latitude:batch.map(p=>p[0]).join(','),longitude:batch.map(p=>p[1]).join(','),hourly:[speed,dir,'surface_pressure'].join(','),wind_speed_unit:'kn',timezone:'GMT',cell_selection:'nearest',forecast_days:2});
   const rows=await fetch('https://api.open-meteo.com/v1/gfs?'+params,{signal:AbortSignal.timeout(20000)}).then(r=>{if(!r.ok)throw Error('Weather provider unavailable');return r.json()});
   if(rows.length!==batch.length)throw Error('Incomplete grid');
   for(const {hourly} of rows){times=times||hourly.time;if(times.join()!==hourly.time.join())throw Error('Forecast times differ');cells.push([hourly[speed].map((s,i)=>hourly.surface_pressure[i]>=level?s:null),hourly[dir]])}
  }
  return {lats,lons,times,cells,fetched_at:Date.now()};
 }
