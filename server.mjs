import http from 'node:http';
import {spawn} from 'node:child_process';
// Only the public Node listener is exposed. Aggregate statistics use the same
// Python handler on both sites, with the Nepal service bound to loopback.
const statPort=18673;
const stats=spawn('python3',['visit_stats.py'],{stdio:'inherit'});
process.on('exit',()=>stats.kill());
stats.on('exit',()=>process.exit(1));
import {readFileSync} from 'node:fs';
import handler from './handler.mjs';
const port=process.env.PORT || 8000;
http.createServer(async(req,res)=>{
 if(['/visit','/preferences.js','/stat','/stat/data','/stat/login','/stat/logout'].includes(req.url.split('?')[0])){
  const proxy=http.request({hostname:'127.0.0.1',port:statPort,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});
  proxy.on('error',()=>{res.writeHead(503);res.end()});req.pipe(proxy);return;
 }
 try{
 const result=await handler.fetch(new Request(new URL(req.url,'http://localhost')));
 res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch{res.writeHead(500);res.end('Service unavailable')}
}).listen(port,'0.0.0.0');
