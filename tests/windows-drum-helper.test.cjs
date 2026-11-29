const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const code=fs.readFileSync('public/windows-drum-helper.js','utf8');
test('browser helper only starts on explicit click after pairing and keeps controls usable after stop',async()=>{
 const nodes=new Map(),calls=[],timers=[],saved=new Map();
 const get=id=>{if(!nodes.has(id))nodes.set(id,{disabled:false,textContent:'',open:true,addEventListener(type,fn){this[type]=fn;}});return nodes.get(id);};
 const sandbox={document:{getElementById:get,hidden:false},sessionStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},setTimeout,clearTimeout,setInterval:fn=>timers.push(fn),AbortController,TypeError,fetch:async(url,options)=>{calls.push([url,options]);return {ok:true,status:200,json:async()=>url.endsWith('/pair')?{token:'abc',installed:true,running:false}:{installed:true,running:url.endsWith('/start')}};}};
 vm.runInNewContext(code,sandbox);assert.equal(calls.length,0);assert.equal(get('drumHelperStart').disabled,true);
 await get('drumHelperConnect').click();assert.equal(calls.length,1);assert.equal(get('drumHelperStart').disabled,false);
 await get('drumHelperStart').click();assert.equal(calls.at(-1)[1].headers['X-Riffbound-Token'],'abc');assert.match(get('drumHelperStatus').textContent,/mapper running/);
 await get('drumHelperStop').click();assert.match(get('drumHelperStatus').textContent,/mapper stopped/);
 get('drumHelperDisconnect').click();assert.equal(saved.size,0);assert.equal(get('drumHelperStart').disabled,true);
});
