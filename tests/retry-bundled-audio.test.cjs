const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const C=require('../public/community-charts.js'),F=require('./helpers/community-fixture.cjs'),B=require('./helpers/bundled-audio.cjs');
const file=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(file,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(file));
for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} failed title search can retry exact-package audio without changing any chart notes`,async()=>{
 const net=F.network({container:B.sng()}),downloads=[];let fail=true;
 const app=setup({mobile,chartFixture:[],referenceDecoder:bytes=>bytes[0]===82?B.wave(bytes):B.decoded(bytes[0]),browserOverrides:{RiffCommunityCharts:{identify:C.identify,lookup:q=>C.lookup({...q,fetcher:net.fetcher}),download:(row,fetcher,signal)=>{downloads.push(row.md5);return C.download(row,net.fetcher,signal);},songAudio:async function*(container,options){if(fail)throw Error('Temporary audio download failure');yield* C.songAudio(container,{...options,fetcher:net.fetcher});}}}}),n=app.nodes;
 await n.addSongButton.click();n.addLookupTitle.value=F.row.name;n.addLookupArtist.value=F.row.artist;n.addSongPart.value='drums';await n.confirmAddSong.click();await until(()=>!n.saveCurrentButton.disabled);
 const original=[...app.savedSongs.values()][0],notes=JSON.stringify(original.charts);assert.equal(original.chartOnly,true);assert.match(n.audioAttachmentStatus.textContent,/Temporary audio download failure/);assert.equal(n.retryBundledAudio.hidden,false);
 await n.retryBundledAudio.click();assert.equal(JSON.stringify([...app.savedSongs.values()][0].charts),notes);assert.match(n.libraryStatus.textContent,/Your chart is kept/);
 fail=false;await n.retryBundledAudio.click();await until(()=>!n.saveCurrentButton.disabled);assert.equal(app.savedSongs.size,1);const saved=[...app.savedSongs.values()][0];assert.notEqual(saved.chartOnly,true);assert.ok(saved.audioBlob.size>44);assert.equal(JSON.stringify(saved.charts),notes);assert.equal(saved.quality.packageAudio.sourceMd5,F.row.md5);assert.deepEqual(downloads,[F.row.md5,F.row.md5]);assert.deepEqual(app.requests,[]);assert.equal(n.playButton.disabled,false);assert.match(n.libraryStatus.textContent,/notes are unchanged/);
});
test('already playable song does not offer an unnecessary audio retry',async()=>{
 const app=setup({chartFixture:[{time:1,lane:0,duration:0}]});await app.upload();assert.equal(app.nodes.retryBundledAudio.hidden,true);
});
