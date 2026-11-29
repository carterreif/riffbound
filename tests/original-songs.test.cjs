const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const P=require('../public/part-charts.js'),D=require('../public/chart-difficulties.js');
const parts=['guitar','drums','bass','vocals'];
const melody=Array.from({length:100},(_,i)=>({id:i,lane:i%5,time:1+i*.1,duration:0,pitch:50+i%12}));
melody.push({id:100,lane:4,time:1,duration:0,pitch:64});melody.sort((a,b)=>a.time-b.time||a.lane-b.lane);
const charts=Object.fromEntries(parts.map(part=>[part,D.build(part==='drums'?[{time:1,lane:0,duration:0}]:melody,part)]));
test('original-song density keeps every phrase color, chord and retained timestamp and never alters other instruments',()=>{
 const r=P.original({charts,quality:{}},{title:'Our recording',artist:'Our band'});assert.ok(r.charts.guitar.expert.length<charts.guitar.expert.length);assert.deepEqual(new Set(r.charts.guitar.expert.map(n=>n.lane)),new Set(melody.map(n=>n.lane)));
 for(const n of r.charts.guitar.expert)assert.ok(melody.some(old=>old.lane===n.lane&&old.time===n.time));assert.equal(r.charts.guitar.expert.filter(n=>n.time===1).length,2);
 for(const part of ['drums','bass','vocals'])assert.deepEqual(r.charts[part],charts[part]);assert.deepEqual(r.quality.originalSong.availableParts,parts);
});
const adapter=require.resolve('./upload-flow.test.cjs'),code=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',code+'\nreturn {setup,until};')(createRequire(adapter));
const file=()=>({name:'Our band.wav',size:4,type:'audio/wav',arrayBuffer:async()=>new Uint8Array([9,8,7,6]).buffer});
for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} Original song charts four separate stems without catalog lookups`,async()=>{
 const values={guitar:.125,drums:.25,bass:.375,vocals:.5};let searches=0;
 const app=setup({mobile,chartFixture:part=>charts[part],separationResult:({samples,parts})=>({stems:Object.fromEntries(parts.map(p=>[p,new Float32Array(samples.length).fill(values[p])])),model:'fixture'}),browserOverrides:{RiffCommunityCharts:{lookup:async()=>{searches++;throw Error('Original recording must bypass catalogs');}}}}),n=app.nodes;
 await n.addSongButton.click();n.addSongPart.value='original';n.addSongFile.files=[file()];n.addIsolateInstruments.checked=false;n.addLookupTitle.value='Our recording';n.addLookupArtist.value='Our band';await n.confirmAddSong.click();await until(()=>app.savedSongs.size===1);
 assert.equal(searches,0);assert.deepEqual(app.requests,parts);assert.deepEqual(app.requestSamples,parts.map(p=>values[p]));assert.ok(app.requestModes.every(m=>m===false));
 const s=[...app.savedSongs.values()][0];assert.equal(s.title,'Our recording');assert.deepEqual(Object.keys(s.charts),parts);assert.ok(s.charts.guitar.expert.length<charts.guitar.expert.length);for(const p of ['drums','bass','vocals'])assert.deepEqual(JSON.parse(JSON.stringify(s.charts[p])),charts[p]);assert.ok(s.quality.originalSong.estimated);
});
test('failed isolation creates no original-song chart and cannot analyze the full mix instead',async()=>{
 const app=setup({chartFixture:part=>charts[part],separationFailure:'Cannot isolate this recording'}),n=app.nodes;await n.addSongButton.click();n.addSongPart.value='original';n.addSongFile.files=[file()];n.addIsolateInstruments.checked=false;await n.confirmAddSong.click();assert.equal(app.savedSongs.size,0);assert.deepEqual(app.requests,[]);assert.match(n.chartStatus.textContent,/Cannot isolate/);
});
