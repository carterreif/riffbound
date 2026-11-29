const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
const C=require('../public/community-charts.js'),F=require('./helpers/community-fixture.cjs'),B=require('./helpers/bundled-audio.cjs'),{container}=require('./helpers/reference-container.cjs'),D=require('../public/chart-difficulties.js'),L=require('../public/song-library.js');
const identity={title:F.row.name,artist:F.row.artist},parts=['guitar','drums','bass','vocals'],charts=Object.fromEntries(parts.map((p,i)=>[p,D.build([{time:1+i,lane:i,duration:0,...(p==='vocals'?{pitch:60}:{})}],p)]));
const blob=()=>container({'song.opus':Buffer.from([1,8,9]),'notes.mid':Buffer.from('Not a chart and never downloaded')});
function appWith(options={}){
 const net=options.net||F.network({rows:[F.row],container:blob()}),browser={RiffCommunityCharts:{...C,findAudio:q=>C.findAudio({...q,fetcher:net.fetcher}),songAudio:(c,q)=>C.songAudio(c,{...q,fetcher:net.fetcher}),lookup:()=>assert.fail('Must not import a chart')},RiffFullBandSources:{fill:()=>assert.fail('No chart search')},RiffAdditionalDrumSources:{fill:()=>assert.fail('No drum search')},RiffSheetMusic:{fill:()=>assert.fail('No score search')}};
 return {net,app:setup({chartFixture:part=>charts[part],referenceDecoder:bytes=>bytes[0]===82?B.wave(bytes):B.decoded(bytes[0]),...options,browserOverrides:{...browser,...options.browserOverrides}})};
}
async function enter(app,part='whole'){
 const n=app.nodes;await n.addSongButton.click();n.addChartSource.value='audio';n.addSongFile.files=[];n.addSongPart.value=part;n.addLookupTitle.value=identity.title;await n.addLookupTitle.emit('input');assert.equal(n.confirmAddSong.disabled,true);
 n.addLookupArtist.value=identity.artist;await n.addLookupArtist.emit('input');assert.equal(n.confirmAddSong.disabled,false);assert.match(n.confirmAddSong.textContent,/Find audio & create charts/);return n.confirmAddSong.click();
}
for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} title/artist alone downloads audio and independently generates all selected charts`,async()=>{
 const {app,net}=appWith({mobile,separationResult:({samples,parts})=>({stems:Object.fromEntries(parts.map((p,i)=>[p,new Float32Array(samples.length).fill((i+1)/8)])),model:'fixture'})});app.nodes.addIsolateInstruments.checked=true;
 await enter(app);await until(()=>!app.nodes.saveCurrentButton.disabled);const saved=[...app.savedSongs.values()][0];
 assert.deepEqual(app.requests,parts);assert.deepEqual(app.requestSamples,[.125,.25,.375,.5]);assert.ok(app.requestIds.every(id=>id===''));assert.ok(app.requestPolicies.every(p=>p==='audio-only-v1'));
 assert.deepEqual(Object.keys(saved.charts),parts);assert.equal(saved.title,identity.title);assert.equal(saved.quality.lookupIdentity.artist,identity.artist);assert.equal(saved.quality.audioSource.policy,'audio-only-download-v1');assert.equal(saved.quality.packageAudio.sourceMd5,F.row.md5);
 for(const p of parts){assert.equal(saved.quality.imports[p],undefined);assert.equal(saved.quality.communityReferences[p],undefined);assert.equal(saved.quality.audioReviews[p].chartOrigin,'audio-only-v1');assert.equal(saved.quality.audioReviews[p].separation.model,'fixture');}
 assert.ok(saved.audioBlob.size>44);assert.equal(app.nodes.playButton.disabled,false);
 const unpacked=await L.unpack(L.pack(saved));assert.deepEqual(await unpacked.audioBlob.arrayBuffer(),await saved.audioBlob.arrayBuffer());assert.deepEqual(JSON.parse(JSON.stringify(unpacked.charts)),JSON.parse(JSON.stringify(saved.charts)));
 const requests=net.requests.length;await app.nodes.libraryButton.click();await until(()=>app.nodes.songList.children.length);await app.nodes.songList.children[0].children[2].children[0].click();assert.equal(net.requests.length,requests,'Reopen must use saved audio');
});
test('a title-only Drums selection creates only Drums even if the source contains guitar chart metadata',async()=>{
 const {app}=appWith();await enter(app,'drums');await until(()=>!app.nodes.saveCurrentButton.disabled);const saved=[...app.savedSongs.values()][0];assert.deepEqual(app.requests,['drums']);assert.deepEqual(Object.keys(saved.charts),['drums']);assert.equal(saved.quality.imports.drums,undefined);assert.deepEqual(JSON.parse(JSON.stringify(saved.charts.drums)),charts.drums);
});
test('unavailable audio keeps the open song and clearly asks for an optional file',async()=>{
 const {app}=appWith({net:F.network({rows:[]})});await app.upload('Keep this.wav');await until(()=>!app.nodes.saveCurrentButton.disabled);const before=JSON.stringify([...app.savedSongs.values()][0].charts),jobs=app.requests.length;await enter(app);assert.equal(app.savedSongs.size,1);assert.equal(JSON.stringify([...app.savedSongs.values()][0].charts),before);assert.equal(app.requests.length,jobs);assert.match(app.nodes.addSongError.textContent,/Upload the recording/);assert.equal(app.nodes.addSongDialog.open,true);
});
test('undecodable matching audio cannot invent a chart or save an empty song',async()=>{
 const {app}=appWith({referenceDecoder:()=>{throw Error('Unsupported audio codec');}});await enter(app);assert.equal(app.savedSongs.size,0);assert.deepEqual(app.requests,[]);assert.match(app.nodes.addSongError.textContent,/codec/);assert.equal(app.nodes.addSongDialog.open,true);
});
test('audio found but failed instrument detection keeps the previous song and reports the chart failure',async()=>{
 const {app}=appWith({chartFailures:{drums:'No clear percussion'}});await app.upload();await until(()=>!app.nodes.saveCurrentButton.disabled);const previous=[...app.savedSongs.values()][0];await enter(app,'drums');assert.equal(app.savedSongs.size,1);assert.equal([...app.savedSongs.values()][0].id,previous.id);assert.match(app.nodes.addSongError.textContent,/Audio was found.*No clear percussion/);
});
test('cancel during audio download cannot start charting or replace the setlist',async()=>{
 let release;const {app}=appWith({browserOverrides:{RiffCommunityCharts:{...C,findAudio:async()=>({audioContainer:{},duration:16,reference:{md5:F.row.md5}}),songAudio:async function*(){await new Promise(resolve=>release=resolve);yield {name:'song.opus',data:new Uint8Array([1])};},lookup:()=>assert.fail('No charts')}}});await app.upload();await until(()=>!app.nodes.saveCurrentButton.disabled);const id=[...app.savedSongs.keys()][0],jobs=app.requests.length,task=enter(app);await until(()=>release);await app.nodes.setlistCancelUpload.click();release();await task;assert.equal(app.savedSongs.size,1);assert.equal([...app.savedSongs.keys()][0],id);assert.equal(app.requests.length,jobs);
});
