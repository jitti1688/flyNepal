import {loadWindGrid} from './wind_grid.mjs';
import {DatabaseSync} from 'node:sqlite';
const navigation=new DatabaseSync('nepal.sqlite',{readOnly:true});
import {readFileSync} from 'node:fs';
const airports=JSON.parse(readFileSync('airports.json'));
const airways={type:'FeatureCollection',features:navigation.prepare('SELECT properties,geometry FROM airway_route ORDER BY name').all().map(r=>({type:'Feature',properties:JSON.parse(r.properties),geometry:JSON.parse(r.geometry)}))};
const ids=airports.map(a=>a[0]);
const embed=data=>JSON.stringify(data).replaceAll('<','\\u003c');
const html=readFileSync('index.html','utf8').replace('STATIONS',()=>embed(airports)).replace('AIRWAYS',()=>embed(airways));
// Fetch observations server-side so browsers can request a same-origin endpoint.
const cache=new Map();
export default {async fetch(request){
 const url=new URL(request.url);
 if(url.pathname==='/wind_grid.mjs')return new Response(readFileSync('wind_grid.mjs'),{headers:{'Content-Type':'text/javascript'}});
 const wind=url.pathname.match(/^\/upper-wind\/(850|700|500|300|250|200)$/);
 if(wind){
  const key=wind[0];let entry=cache.get(key);
  if(!entry||Date.now()-entry.time>=21600000){entry={time:Date.now(),promise:loadWindGrid(Number(wind[1]))};cache.set(key,entry)}
  try{return Response.json(await entry.promise)}catch{cache.delete(key);return new Response('Weather service unavailable',{status:503})}
 }
 if(url.pathname==='/')return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}});
 if(url.pathname==='/provinces.json')return new Response(readFileSync('provinces.json'),{headers:{'Content-Type':'application/geo+json','Cache-Control':'public, max-age=86400'}});
 if(url.pathname==='/api/opennav')return Response.json(navigation.prepare('SELECT * FROM navigation_point ORDER BY kind,ident').all());
 if(url.pathname==='/sources')return new Response(readFileSync('README.md','utf8'),{headers:{'Content-Type':'text/plain; charset=utf-8'}});
 if(url.pathname==='/COPYING-airways.txt')return new Response(readFileSync('COPYING-airways.txt'));
 if(url.pathname==='/airways.json')return Response.json(airways);
 if(url.pathname==='/api/reporting-airports'){
  let entry=cache.get('reporting');
  if(!entry||Date.now()-entry.time>60000){
   try{
    const params=new URLSearchParams({ids:ids.filter(id=>/^VN[A-Z]{2}$/.test(id)).join(','),format:'json',hours:'6'});
    const response=await fetch('https://aviationweather.gov/api/data/metar?'+params,{headers:{Accept:'application/json','User-Agent':'FlyNepal educational map'},signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error();
    const rows=response.status===204?[]:await response.json(),latest=new Map();
    for(const r of rows){if(ids.includes(r.icaoId)&&r.rawOb&&r.obsTime>(latest.get(r.icaoId)?.obsTime||0))latest.set(r.icaoId,{icaoId:r.icaoId,rawOb:r.rawOb,obsTime:r.obsTime})}
    entry={time:Date.now(),value:[...latest.values()]};cache.set('reporting',entry);
   }catch{return new Response('Weather service unavailable',{status:502})}
  }
  return Response.json(entry.value,{headers:{'Cache-Control':'public, max-age=60'}});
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
