'use strict';
const http=require('node:http'),{randomBytes,timingSafeEqual}=require('node:crypto');
const ORIGINS=new Set(['https://riffbound.net','https://www.riffbound.net','https://riffbound.aaronreifschneider.chatgpt.site']);
const PORT=37841;
function createServer({bridge,approve,origins=ORIGINS,port=PORT}){
 const tokens=new Map();let pairing=false,lastPrompt=0;
 const server=http.createServer(async(req,res)=>{
  const origin=req.headers.origin;
  const reply=(code,data)=>{if(!res.destroyed){res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}};
  if(req.headers.host!==`127.0.0.1:${server.address().port}`||!origins.has(origin))return reply(403,{error:'Riffbound origin required.'});
  res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
  if(req.method==='OPTIONS'){
   res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Riffbound-Token');
   res.setHeader('Access-Control-Allow-Private-Network','true');res.writeHead(204);return res.end();
  }
  if(req.url==='/health'&&req.method==='GET')return reply(200,{app:'riffbound-drum-helper',version:'0.1.0'});
  if(req.method!=='POST'||req.headers['content-type']!=='application/json')return reply(400,{error:'JSON POST required.'});
  // Commands take no body data, filenames, executable paths or arguments.
  let size=0;try{for await(const chunk of req){size+=chunk.length;if(size>64)return reply(413,{error:'Request too large.'});}}catch{return reply(400,{error:'Incomplete request.'});}
  if(req.url==='/pair'){
   if(pairing||Date.now()-lastPrompt<5000)return reply(429,{error:'Pairing is already pending or was just requested.'});
   pairing=true;lastPrompt=Date.now();
   try{if(!await approve(origin))return reply(403,{error:'Pairing canceled on this PC.'});const token=randomBytes(32).toString('hex');tokens.set(origin,token);return reply(200,{token,...bridge.state()});}
   catch{return reply(500,{error:'Pairing unavailable.'});}finally{pairing=false;}
  }
  const expected=tokens.get(origin),received=req.headers['x-riffbound-token'];
  if(!expected||typeof received!=='string'||received.length!==expected.length||!timingSafeEqual(Buffer.from(expected),Buffer.from(received)))return reply(401,{error:'Pair this browser with the helper again.'});
  try{if(req.url==='/status')return reply(200,bridge.state());if(req.url==='/start')return reply(200,bridge.start());if(req.url==='/stop')return reply(200,bridge.stop());return reply(404,{error:'Unknown command.'});}catch(error){return reply(409,{error:error.message});}
 });
 server.requestTimeout=10000;server.headersTimeout=10000;
 return {server,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address()));}),revoke:()=>tokens.clear(),close:()=>new Promise(resolve=>{tokens.clear();server.close(resolve);server.closeIdleConnections();})};
}
module.exports={createServer,ORIGINS,PORT};
