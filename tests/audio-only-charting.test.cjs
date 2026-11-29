const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
const P=require('../public/part-charts.js'),D=require('../public/chart-difficulties.js'),L=require('../public/song-library.js');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0];
const {setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
const parts=['guitar','drums','bass','vocals'],values={guitar:.125,drums:.25,bass:.375,vocals:.5},plain=x=>JSON.parse(JSON.stringify(x));
const charts=Object.fromEntries(parts.map((part,i)=>[part,D.build([{lane:i,time:1+i,duration:0,...(part!=='drums'?{pitch:50+i}:{} )}],part,.5)]));
const audioFile={name:'Metallica - Orion.wav',size:4,arrayBuffer:async()=>new Uint8Array([1,1,2,3]).buffer};
const noCatalogs={
 RiffCommunityCharts:{identify:()=>({title:'Orion',artist:'Metallica'}),lookup:()=>assert.fail('Audio charting must not download existing notes')},
 RiffFullBandSources:{fill:()=>assert.fail('No full-band chart download')},RiffAdditionalDrumSources:{fill:()=>assert.fail('No drum chart download')},
 RiffSheetMusic:{fill:()=>assert.fail('No automatic notation search')},RiffAuthoredReuse:{reuse:()=>assert.fail('No implicit authored-chart reuse')},
 RiffAuthoredDrums:{upgrade:song=>song},
};
const separated=({samples,parts})=>({stems:Object.fromEntries(parts.map(p=>[p,new Float32Array(samples.length).fill(values[p])])),model:'fixture',revision:'fixture',sha256:'fixture'});
for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} default whole-song upload ignores old search preferences and charts each stem on the original clock`,async()=>{
 const app=setup({mobile,chartFixture:part=>charts[part],separationResult:separated,preferences:{communityLookup:true,sheetMusicLookup:true},browserOverrides:noCatalogs}),n=app.nodes;
 await n.addSongButton.click();n.addSongPart.value='whole';n.addSongFile.files=[audioFile];n.addLookupTitle.value='Orion';n.addLookupArtist.value='Metallica';n.addIsolateInstruments.checked=true;
 await n.confirmAddSong.click();await until(()=>!n.saveCurrentButton.disabled);
 const saved=[...app.savedSongs.values()][0];assert.deepEqual(app.requests,parts);assert.deepEqual(app.requestSamples,parts.map(p=>values[p]));assert.ok(app.requestIds.every(id=>id===''));assert.ok(app.requestPolicies.every(p=>p==='audio-only-v1'));
 assert.ok(app.requestModes.every(mode=>!mode));assert.deepEqual(Object.keys(saved.charts),parts);assert.equal(saved.title,'Orion');
 for(const part of parts){assert.deepEqual(plain(saved.charts[part].expert),charts[part].expert);assert.equal(saved.quality.imports[part],undefined);assert.equal(saved.quality.communityReferences[part],undefined);assert.equal(saved.quality.audioReviews[part].chartOrigin,'audio-only-v1');assert.equal(saved.quality.audioReviews[part].estimated,true);assert.equal(saved.quality.audioReviews[part].separation.model,'fixture');}
 assert.deepEqual([...new Uint8Array(await saved.audioBlob.arrayBuffer())],[1,1,2,3]);
 const restored=await L.unpack(L.pack(saved));assert.deepEqual(plain(restored.charts),plain(saved.charts));assert.equal(restored.quality.audioReviews.drums.chartOrigin,'audio-only-v1');
 n.backupFile.files=[L.pack(saved)];await n.backupFile.emit('change');assert.deepEqual(plain([...app.savedSongs.values()][0].charts),plain(saved.charts));assert.equal(app.requests.length,4,'Restoring a backup cannot trigger any charting or lookups');
});
for(const action of ['rechartButton','repairDrumsButton'])test(`${action} uses fresh drum audio rather than a catalog and preserves all other parts`,async()=>{
 const app=setup({chartFixture:p=>charts[p],separationResult:separated,browserOverrides:noCatalogs}),n=app.nodes;n.chartScope.value='whole';n.addIsolateInstruments.checked=true;
 await app.upload();await until(()=>!n.saveCurrentButton.disabled);const before=plain([...app.savedSongs.values()][0]);
 await app.radios.instrument.find(r=>r.value==='drums').emit('change');await until(()=>!n.saveCurrentButton.disabled);await n[action].click();await until(()=>!n.saveCurrentButton.disabled);
 const after=[...app.savedSongs.values()][0];assert.deepEqual(app.requests,[...parts,'drums']);assert.equal(app.requestSamples.at(-1),values.drums);assert.equal(app.requestPolicies.at(-1),'audio-only-v1');
 for(const part of ['guitar','bass','vocals'])assert.deepEqual(plain(after.charts[part]),before.charts[part]);assert.equal(after.quality.imports.drums,undefined);
});
test('reupload builds selected parts from audio even when the same recording previously had an imported chart',async()=>{
 const first=setup({chartFixture:p=>charts[p],browserOverrides:noCatalogs});await first.upload();await until(()=>!first.nodes.saveCurrentButton.disabled);
 const old=[...first.savedSongs.values()][0];old.charts.guitar=D.build([{lane:4,time:12,duration:0}],'guitar',.5);old.quality.imports.guitar={id:'a'.repeat(64),filename:'old.chart',layout:'five',levels:['easy','medium','hard','expert'],derived:[]};old.quality.communityReferences.guitar={charter:'old'};old.quality.chartAdjustments.guitar=100;
 const app=setup({savedSongs:first.savedSongs,chartFixture:p=>charts[p],browserOverrides:noCatalogs});await app.upload();await until(()=>!app.nodes.saveCurrentButton.disabled);
 const saved=[...app.savedSongs.values()][0];assert.deepEqual(app.requests,['guitar']);assert.deepEqual(plain(saved.charts.guitar.expert),charts.guitar.expert);assert.equal(saved.quality.imports.guitar,undefined);assert.equal(saved.quality.communityReferences.guitar,undefined);assert.equal(saved.quality.chartAdjustments.guitar,undefined);
});
test('name-only Add a Song searches only audio and asks for a file when no recording is available',async()=>{
 const app=setup({chartFixture:[],browserOverrides:{...noCatalogs,RiffCommunityCharts:{...noCatalogs.RiffCommunityCharts,findAudio:async()=>({message:'No matching audio file found. Upload your recording.'})}}}),n=app.nodes;await n.addSongButton.click();n.addChartSource.value='audio';n.addLookupTitle.value='Orion';n.addLookupArtist.value='Metallica';await n.addLookupArtist.emit('input');
 assert.equal(n.confirmAddSong.disabled,false);assert.match(n.addSongAudioHint.textContent,/Finds matching audio/);await n.confirmAddSong.click();assert.match(n.addSongError.textContent,/audio file/);assert.equal(app.savedSongs.size,0);assert.deepEqual(app.requests,[]);
});
test('saving title and artist for an open recording only renames it',async()=>{
 const app=setup({chartFixture:p=>charts[p],browserOverrides:noCatalogs}),n=app.nodes;await app.upload();await until(()=>!n.saveCurrentButton.disabled);const before=plain([...app.savedSongs.values()][0].charts);
 await n.addSongButton.click();n.addLookupTitle.value='Our Song';n.addLookupArtist.value='Our Band';await n.addLookupArtist.emit('input');await n.findForOpenSong.click();await until(()=>!n.saveCurrentButton.disabled);
 const saved=[...app.savedSongs.values()][0];assert.equal(saved.title,'Our Song');assert.equal(saved.quality.lookupIdentity.artist,'Our Band');assert.deepEqual(plain(saved.charts),before);assert.deepEqual(app.requests,['guitar']);
});
test('an unavailable part is reported without substituting another instrument or source chart',async()=>{
 const app=setup({chartFixture:p=>charts[p],chartFailures:{vocals:'No clear vocal melody'},separationResult:separated,browserOverrides:noCatalogs}),n=app.nodes;n.chartScope.value='whole';n.addIsolateInstruments.checked=true;
 await app.upload();await until(()=>!n.saveCurrentButton.disabled);const saved=[...app.savedSongs.values()][0];assert.deepEqual(Object.keys(saved.charts),['guitar','drums','bass']);assert.match(saved.quality.unavailable.vocals,/No clear vocal/);assert.match(n.chartStatus.textContent,/Could not chart Vocals/);
});
test('actual drum worker in audio-only mode never loads or queries song-specific references',()=>{
 const fixture=require('./fixtures/drum-colors.cjs').fixture(),messages=[],sandbox={Math,Float32Array,postMessage:m=>messages.push(m),RiffDifficulties:D,RiffDrumSeparation:require('../public/drum-separation.js'),RiffReferenceCharts:{match:()=>assert.fail('Cannot use a known song chart')},importScripts:()=>assert.fail('Cannot download song-specific reference scripts')};
 sandbox.self=sandbox;vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require.resolve('../public/autochart.js'),'utf8'),sandbox);sandbox.onmessage({data:{...fixture,instrument:'drums',audioId:'known-recording',sourcePolicy:'audio-only-v1'}});
 const complete=messages.find(m=>m.type==='complete');assert.ok(complete,messages.find(m=>m.type==='error')?.message);assert.ok(complete.result.charts.drums.expert.length>20);assert.equal(complete.result.quality.scoreReview,undefined);assert.ok(complete.result.charts.drums.expert.every(n=>n.duration===0));
});
test('audio-only drums cannot be replaced by either legacy automatic reference updater',async()=>{
 const U=require('../public/reference-updates.js'),A=require('../public/authored-drums.js'),song={id:'551b1a24c46298a1467c11c1cceffa5e7fb7cc6be63c16a378a34b755b7960c3',musicEnd:272.66185941043085,charts:{drums:charts.drums},quality:{audioReviews:{drums:{chartOrigin:'audio-only-v1'}}}};
 assert.equal(U.upgrade(song),song);const other={...song,id:A.alignment.audioId,musicEnd:A.alignment.duration,quality:{...song.quality,imports:{drums:{id:A.alignment.sourceId}}}};assert.equal(await A.upgrade(other,()=>assert.fail('No reference download')),other);
});
