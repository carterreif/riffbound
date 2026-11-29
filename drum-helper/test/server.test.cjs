const {test}=require('node:test'),assert=require('node:assert/strict');
const {createServer}=require('../server.cjs');
test('loopback helper requires native pairing and origin-bound tokens for all commands',async()=>{
 let running=false,approvals=0,starts=0,stops=0,allow=true;
 const helper=createServer({port:0,bridge:{state:()=>({installed:true,running}),start:()=>{starts++;running=true;return {running};},stop:()=>{stops++;running=false;return {running};}},approve:async()=>{approvals++;return allow;}});
 const address=await helper.listen();assert.equal(address.address,'127.0.0.1');const base='http://127.0.0.1:'+address.port,origin='https://riffbound.net';
 const request=(path,extra={})=>fetch(base+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...extra},body:'{}'});
 try{
  assert.equal((await request('/start')).status,401);assert.equal(starts,0);
  assert.equal((await request('/pair',{Origin:'https://evil.example'})).status,403);assert.equal(approvals,0);
  const hostStatus=await new Promise(resolve=>{const req=require('node:http').request(base+'/pair',{method:'POST',headers:{Host:'evil.example',Origin:origin,'Content-Type':'application/json'}},res=>{res.resume();resolve(res.statusCode);});req.end('{}');});assert.equal(hostStatus,403);
  const preflight=await fetch(base+'/start',{method:'OPTIONS',headers:{Origin:origin}});assert.equal(preflight.headers.get('access-control-allow-private-network'),'true');
  const pair=await request('/pair'),data=await pair.json();assert.equal(pair.status,200);assert.equal(data.token.length,64);assert.equal(approvals,1);
  const auth={'X-Riffbound-Token':data.token};
  assert.equal((await request('/start',{...auth,Origin:'https://www.riffbound.net'})).status,401);
  assert.equal((await request('/start',auth)).status,200);assert.equal(starts,1);
  assert.equal((await (await request('/status',auth)).json()).running,true);
  assert.equal((await request('/anything',auth)).status,404);assert.equal(starts,1);
  assert.equal((await request('/stop',auth)).status,200);assert.equal(stops,1);
  helper.revoke();assert.equal((await request('/start',auth)).status,401);
 }finally{await helper.close();}
});
test('canceled native pairing cannot enable commands',async()=>{
 const helper=createServer({port:0,bridge:{state:()=>({}),start:()=>assert.fail('must not start')},approve:async()=>false});const a=await helper.listen();
 try{const r=await fetch('http://127.0.0.1:'+a.port+'/pair',{method:'POST',headers:{Origin:'https://riffbound.net','Content-Type':'application/json'},body:'{}'});assert.equal(r.status,403);}finally{await helper.close();}
});
