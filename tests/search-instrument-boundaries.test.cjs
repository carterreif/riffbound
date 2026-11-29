const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const P=require('../public/part-charts.js'),D=require('../public/chart-difficulties.js');
const parts=['guitar','drums','bass','vocals'];
const chart=part=>D.build([{time:1,lane:0,duration:part==='drums'?0:.3,...(part==='drums'?{}:{pitch:60})}],part);
for(const part of parts)test(part+' lookup rejects every other source owner and excludes unrequested charts',()=>{
 for(const other of parts.filter(p=>p!==part)){
  const r=P.lookup({charts:{[part]:chart(part),[other]:chart(other)},imports:{[part]:{sourcePart:other}},sources:{[part]:'wrong source'}},[part]);
  assert.deepEqual(r.charts,{});assert.deepEqual(r.sources,{});assert.match(r.issues[part],/Rejected/);
 }
 const r=P.lookup({charts:Object.fromEntries(parts.map(p=>[p,chart(p)])),imports:{[part]:{sourcePart:part}}},[part]);assert.deepEqual(Object.keys(r.charts),[part]);
});
test('a guitar-like result under the Drums key is rejected even with a drum label',()=>{
 const r=P.lookup({charts:{drums:chart('guitar')},imports:{drums:{sourcePart:'drums'}},audioContainer:{song:true}},['drums']);
 assert.deepEqual(r.charts,{});assert.match(r.issues.drums,/pitched or sustained/);assert.ok(r.audioContainer);
});
const adapter=require.resolve('./upload-flow.test.cjs'),code=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',code+'\nreturn {setup,until};')(createRequire(adapter));
for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} searched missing parts must isolate even when mixed estimates are selected`,async()=>{
 const values={guitar:.125,drums:.25,bass:.375,vocals:.5},app=setup({mobile,preferences:{communityLookup:true},chartFixture:part=>chart(part),separationResult:({samples,parts})=>({stems:Object.fromEntries(parts.map(p=>[p,new Float32Array(samples.length).fill(values[p])])),model:'fixture'})});
 app.nodes.addIsolateInstruments.checked=false;app.nodes.chartScope.value='whole';await app.upload('Unknown whole band.wav');await until(()=>app.savedSongs.size===1);
 assert.deepEqual(app.requestSamples,app.requests.map(p=>values[p]));assert.ok(app.requestModes.every(mode=>mode===false));
});
test('search fallback isolation failure cannot create a drum chart from mixed guitar audio',async()=>{
 const app=setup({preferences:{communityLookup:true},chartFixture:part=>chart(part),separationFailure:'Own instrument isolation unavailable'});
 app.nodes.addIsolateInstruments.checked=false;await app.radios.chartTarget.find(r=>r.value==='drums').emit('change');await app.upload('Unknown drums.wav');
 assert.equal(app.savedSongs.size,0);assert.deepEqual(app.requests,[]);assert.match(app.nodes.chartStatus.textContent,/isolation unavailable/);
});
