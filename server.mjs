import http from 'node:http';
import {readFileSync} from 'node:fs';
import handler from './handler.mjs';
const port=process.env.PORT || 8000;
http.createServer(async(req,res)=>{
 try{
 const result=await handler.fetch(new Request(new URL(req.url,'http://localhost')));
 res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch{res.writeHead(500);res.end('Service unavailable')}
}).listen(port,'0.0.0.0');
