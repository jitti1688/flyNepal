import {readFileSync} from 'node:fs';
const airports=JSON.parse(readFileSync('airports.json'));
const airways=JSON.parse(readFileSync('airways.json'));
const ids=airports.map(a=>a[0]);
const embed=data=>JSON.stringify(data).replaceAll('<','\\u003c');
const html=readFileSync('index.html','utf8').replace('STATIONS',()=>embed(airports)).replace('AIRWAYS',()=>embed(airways));
// Fetch observations server-side so browsers can request a same-origin endpoint.
const cache=new Map();
export default {async fetch(request){
 const url=new URL(request.url);
 if(url.pathname==='/')return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}});
 if(url.pathname==='/provinces.json')return new Response(readFileSync('provinces.json'),{headers:{'Content-Type':'application/geo+json','Cache-Control':'public, max-age=86400'}});
 if(url.pathname==='/sources')return new Response(readFileSync('README.md','utf8'),{headers:{'Content-Type':'text/plain; charset=utf-8'}});
 if(url.pathname==='/COPYING-airways.txt')return new Response(readFileSync('COPYING-airways.txt'));
 if(url.pathname==='/airways.json')return Response.json(airways);
 if(url.pathname==='/api/point-weather'){
  const lat=url.searchParams.get('lat'),lon=url.searchParams.get('lon');
  if(!lat?.trim()||!lon?.trim()||!Number.isFinite(+lat)||!Number.isFinite(+lon)||Math.abs(+lat)>90||Math.abs(+lon)>180)return new Response('Invalid coordinates',{status:400});
  const params=new URLSearchParams({latitude:(+lat).toFixed(4),longitude:(+lon).toFixed(4),current:'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,cloud_cover,precipitation',wind_speed_unit:'kn',timezone:'GMT'});
  try{
   const result=await fetch('https://api.open-meteo.com/v1/forecast?'+params,{signal:AbortSignal.timeout(15000)});
   if(!result.ok)throw Error();
   return Response.json(await result.json(),{headers:{'Cache-Control':'public, max-age=300'}});
  }catch{return new Response('Location weather unavailable',{status:502})}
 }
 if(url.pathname!=='/api/metar')return new Response('Not found',{status:404});
 const id=url.searchParams.get('station');
 if(!ids.includes(id))return new Response('Unknown station',{status:400});
 let entry=cache.get(id);
 if(!entry||Date.now()-entry.time>=60000){
  try{
   const response=await fetch('https://aviationweather.gov/api/data/metar?ids='+id+'&format=json&hours=6',{headers:{Accept:'application/json','User-Agent':'FlyNepal educational weather map'},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw Error();
   const rows=response.status===204?[]:await response.json();
   const latest=rows.filter(x=>x.icaoId===id&&x.rawOb&&Number(x.obsTime)>0).sort((a,b)=>b.obsTime-a.obsTime)[0];
   entry={time:Date.now(),value:latest?{obsTime:latest.obsTime,rawOb:latest.rawOb}:null};cache.set(id,entry);
  }catch{return new Response('Upstream weather service unavailable',{status:502})}
 }
 return Response.json(entry.value,{headers:{'Cache-Control':'public, max-age=60'}});
}};
