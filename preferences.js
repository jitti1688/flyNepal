(()=>{
 const read=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}};
 const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
 const banner=document.createElement('aside');banner.hidden=true;
 banner.setAttribute('aria-label','Cookie preferences');banner.lang='en';
 banner.style.cssText='position:fixed;bottom:12px;left:12px;z-index:3000;width:min(430px,calc(100vw - 24px));padding:18px;border-radius:12px;background:#fff;color:#183642;box-shadow:0 5px 35px #15384455;font:15px/1.45 system-ui';
 banner.innerHTML='<strong>Cookie preferences</strong><p>May we use an optional analytics cookie to estimate unique visitors? We count map opens by country and device type in aggregate. Your map preferences are saved on this device. You can change your choice at any time.</p>';
 const settings=document.createElement('button');settings.textContent='Cookie settings';settings.style.cssText='float:left;background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer';document.querySelector('footer').prepend(settings);
 let counted=false,identified=false;
 function choice(allow){
  save('fly-consent',allow);banner.hidden=true;
  let id='';
  if(allow){
   id=document.cookie.match(/(?:^|; )fly_visit=([a-f0-9]{32})(?:;|$)/)?.[1]||crypto.randomUUID().replaceAll('-','');
   document.cookie='fly_visit='+id+'; Max-Age=15552000; Path=/; Secure; SameSite=Strict';
  }else document.cookie='fly_visit=; Max-Age=0; Path=/; Secure; SameSite=Strict';
  count(id);
 }
 function count(id){
  if(!counted||(id&&!identified)){
   const unique_only=counted;counted=true;if(id)identified=true;
   const ua=navigator.userAgent;
   const mobile=/Mobi|Android|iPad|iPhone/i.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
   const device=mobile?'Mobile':/Macintosh|Mac OS/.test(ua)?'Mac':/Windows|Linux|CrOS/.test(ua)?'PC':'Unknown';
   fetch('/visit',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,device,unique_only}),keepalive:true}).catch(()=>{});
  }
 }
 for(const [text,allow] of [['Accept analytics cookie',true],['Decline analytics cookie',false]]){
  const b=document.createElement('button');b.textContent=text;b.style.cssText='margin:3px;padding:8px 10px;border:1px solid #14605c;border-radius:6px;background:white;color:#155957;cursor:pointer';b.onclick=()=>choice(allow);banner.append(b);
 }
 document.body.append(banner);settings.onclick=()=>{banner.hidden=false};
 const opt=read('fly-consent');if(typeof opt==='boolean')choice(opt);else {count('');banner.hidden=false;}
 const prefs=read('fly-map')||{};
 const panel=document.querySelector('#layerControl,#layers');
 // Stored choices override the first-visit profile, including explicit false values.
 const profile={'NAVAID · เครื่องช่วยการเดินอากาศ':false,'ATS Route':false,'RNAV Route':false,'Domestic ATS Route':false,'OpenNav waypoints':false};
 for(const section of panel.querySelectorAll('details')){
  const title=section.querySelector('summary').textContent.trim(),id='section:'+title;
  section.open=prefs[id]??true;
  section.addEventListener('toggle',()=>{prefs[id]=section.open;save('fly-map',prefs)});
 }
 const key=i=>(i.getAttribute('aria-label')||i.closest('label')?.textContent||i.id).trim().replace(/\s*\(\d+\)\s*$/,'');
 // Leaflet rebuilds its input elements when a layer changes. Capture the user
 // action before its handler runs, and ignore our own restoration clicks.
 let restoring=false;
 function restore(){
  restoring=true;
  try{
   for(const i of panel.querySelectorAll('input')){
    const value=prefs[key(i)]??profile[key(i)];
    if(typeof value==='boolean'&&i.checked!==value&&(i.type!=='radio'||value))i.click();
   }
  }finally{restoring=false}
 }
 panel.addEventListener('click',e=>{
  if(restoring||!e.target.matches('input'))return;
  if(e.target.type==='radio')for(const r of panel.querySelectorAll('input[type=radio]'))prefs[key(r)]=r.checked;
  prefs[key(e.target)]=e.target.checked;save('fly-map',prefs);
 },true);
 restore();new MutationObserver(restore).observe(panel,{childList:true,subtree:true});
 const wind=document.querySelector('.wind-card');
 if(wind){
  // Configure the pressure surfaces before enabling the master switch so the
  // initial fetch requests only the levels the visitor will see.
  for(const i of wind.querySelectorAll('#wind-levels input')){
   const enabled=prefs[key(i)]??['500 hPa','300 hPa','250 hPa','200 hPa'].includes(key(i));
   if(i.checked!==enabled)i.click();
  }
  const master=document.getElementById('wind-on');
  if(master.checked!==(prefs[key(master)]??true))master.click();
  for(const id of ['wind-mode','wind-hour']){const i=document.getElementById(id);if((id!=='wind-hour'||prefs['wind-mode']==='manual')&&[...i.options].some(o=>o.value===prefs[id])){i.value=prefs[id];i.dispatchEvent(new Event('change'))}}
  wind.addEventListener('change',()=>{for(const i of wind.querySelectorAll('input'))prefs[key(i)]=i.checked;for(const id of ['wind-hour','wind-mode'])prefs[id]=document.getElementById(id).value;save('fly-map',prefs)});
 }
})();
