const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const Lyrics=require('../public/vocal-lyrics.js'),C=require('../public/community-charts.js'),R=require('../public/recording-alignment.js'),D=require('../public/chart-difficulties.js'),Library=require('../public/song-library.js'),F=require('./helpers/community-fixture.cjs');
const words='one two three four five six seven eight nine ten eleven twelve'.split(' ');
const early=()=>Lyrics.fromText('[00:02]'+words.slice(0,6).join(' ')+'\n[00:05]'+words.slice(6).join(' '),{end:16,source:'lrclib'});
const native=()=>Lyrics.fromChart({end:16,syllables:words.map((text,i)=>({time:4+i*.5,end:4.3+i*.5,text}))});
const reference=()=>Lyrics.timingReference(native(),{duration:16,sourceMd5:F.row.md5});
const midi=()=>F.midi([{name:'PART VOCALS',notes:words.map((text,i)=>({tick:3840+i*480,code:60+i%5,length:300})),events:words.map((text,i)=>({tick:3840+i*480,data:F.meta(5,text)}))}]);
function noise(seed=1){let s=seed;return Float32Array.from({length:16*22050},()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return (s/2**32-.5)*.3;});}
const buffer=pcm=>({duration:16,sampleRate:22050,numberOfChannels:1,getChannelData:()=>pcm});
function shifted(source,seconds){const out=new Float32Array(source.length),shift=Math.round(seconds*22050);for(let i=0;i<source.length;i++)if(i+shift>=0&&i+shift<out.length)out[i+shift]=source[i];return out;}
async function match({source=noise(),target=shifted(source,.5),Community=C,Recording=R,packageMd5='',guide=early(),...options}={}){
 const net=F.network({container:F.sng(midi())}),before=JSON.stringify(guide);
 const result=await Lyrics.matchRecording({guide,title:F.row.name,artist:F.row.artist,buffer:buffer(target),recordingId:'e'.repeat(64),Community,Recording,packageMd5,decode:async()=>buffer(source),fetcher:net.fetcher,...options});
 assert.equal(JSON.stringify(guide),before);return {result,net};
}
test('native word times correct early lyrics only after real waveform windows verify the recording',async()=>{
 const {result}=await match();assert.equal(result.matched,true);assert.ok(Math.abs(result.guide.cues.find(c=>c.text).time-4.5)<.002);assert.ok(Math.abs(result.guide.cues.filter(c=>c.text)[1].time-7.5)<.002);assert.equal(result.receipt.matchedWindows,5);assert.equal(result.receipt.recordingId,'e'.repeat(64));assert.deepEqual(result.guide.cues.filter(c=>c.text).map(c=>c.text),early().cues.map(c=>c.text));assert.equal(result.reference.sourceMd5,F.row.md5);
});
test('an identical package receipt uses its native times without another audio download',async()=>{
 const {result}=await match({packageMd5:F.row.md5,Recording:{...R,fromBuffer(){throw Error('Package identity already matches');},review(){throw Error('Do not compare an already matching package');}}});assert.equal(result.matched,true);assert.equal(result.guide.cues.find(c=>c.text).time,4);assert.equal(result.receipt.scope,'matching-package');
});
test('unrelated audio and another package ID cannot move lyrics even when title and length match',async()=>{
 for(const packageMd5 of ['', 'b'.repeat(32)]){const {result}=await match({target:noise(19),packageMd5});assert.equal(result.matched,false);assert.match(result.message,/Could not verify/);assert.equal(result.guide,undefined);}
});
test('a weak isolated voice can fall back to the complete matching mix within the download budget',async()=>{
 const {result}=await match({Community:{...C,referenceFeatures:async function*(){}}});assert.equal(result.matched,true);assert.equal(result.receipt.scope,'full-recording');assert.equal(result.receipt.matchedWindows,5);
 let decodes=0;const bounded=await match({Community:{...C,referenceFeatures:async function*(downloaded,options){options.budget.remaining=10;}},decode:async()=>{decodes++;return buffer(noise());}});assert.equal(bounded.result.matched,false);assert.equal(decodes,0);
});
test('a verified waveform cannot assign timestamps to different words, and cancellation returns no correction',async()=>{
 const {result}=await match({packageMd5:F.row.md5,guide:Lyrics.fromText('[00:02]Completely different words for another song',{end:16,source:'lrclib'})});assert.equal(result.matched,false);assert.match(result.message,/words do not match/);
 const controller=new AbortController();controller.abort();await assert.rejects(match({signal:controller.signal}),/Canceled/);
});

const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
function song(id='a',quality={}){return {id:id.repeat(64),title:F.row.name,instrument:'vocals',musicEnd:16,bpm:120,beat:.5,charts:Object.fromEntries(['guitar','drums','bass','vocals'].map(part=>[part,D.build([{time:4,lane:0,duration:.5,pitch:60},{time:8,lane:1,duration:.5,pitch:62}],part,.5)])),audioBlob:new Blob([Uint8Array.from([1,2,3])],{type:'audio/wav'}),quality:{lookupIdentity:{title:F.row.name,artist:F.row.artist},vocalLyrics:early(),...quality}};}
function correction(query){return {matched:true,guide:Lyrics.alignToChart(query.guide,reference(),16),reference:reference(),receipt:{version:1,policy:'recording-lyric-alignment-v1',recordingId:query.recordingId,sourceMd5:F.row.md5,shiftSeconds:0,scope:'full-recording',matchedWindows:5}};}
async function rig({records=[song()],matcher=async query=>correction(query),...options}={}){
 const savedSongs=new Map(records.map(record=>[record.id,record])),calls=[];
 const app=setup({savedSongs,preferences:{vocalDisplay:'lyrics'},...options,browserOverrides:{RiffVocalLyrics:{...Lyrics,matchRecording:query=>{calls.push(query);return matcher(query);}},RiffCommunityCharts:C,RiffRecordingAlignment:R,fetch:async()=>{throw Error('No unexpected lyric or audio request');}}});
 await until(()=>app.nodes.setlistEntries.children.some(row=>row.dataset.songId===records[0].id));await app.nodes.setlistEntries.children.find(row=>row.dataset.songId===records[0].id).click();return {app,n:app.nodes,savedSongs,calls,record:records[0]};
}
test('opening Vocals repairs saved external lyric timing automatically while chart, audio and scoring clock stay intact',async()=>{
 const record=song(),notes=JSON.stringify(Library.validate(record).charts),r=await rig({records:[record]});await until(()=>r.savedSongs.get(record.id).quality.lyricRecordingMatch&&!r.n.saveCurrentButton.disabled);
 const saved=r.savedSongs.get(record.id);assert.equal(r.calls.length,1);assert.equal(saved.quality.vocalLyrics.cues.find(c=>c.text).time,4);assert.equal(saved.quality.lyricRecordingMatch.matchedWindows,5);assert.equal(JSON.stringify(saved.charts),notes);assert.deepEqual(new Uint8Array(await saved.audioBlob.arrayBuffer()),new Uint8Array(await record.audioBlob.arrayBuffer()));
 await r.n.playButton.click();await until(()=>r.app.sources.length);const source=r.app.sources.at(-1);r.app.tick(source.when+2.1);assert.equal(r.n.stageVocalLyricsCurrent.textContent,'♪');r.app.tick(source.when+4.1);assert.equal(r.n.stageVocalLyricsCurrent.textContent,words.slice(0,6).join(' '));assert.equal(source.playbackRate.value,1);
 const restored=await Library.unpack(Library.pack(saved));assert.equal(restored.quality.vocalLyrics.cues.find(c=>c.text).time,4);assert.deepEqual(restored.quality.lyricRecordingMatch,saved.quality.lyricRecordingMatch);
});
test('a result received during playback waits for a pause rather than jumping the words mid-line',async()=>{
 let finish;const r=await rig({matcher:query=>new Promise(resolve=>finish=()=>resolve(correction(query)))});assert.equal(r.calls.length,1);await r.n.playButton.click();await until(()=>r.app.sources.length);const source=r.app.sources[0];r.app.tick(source.when+2.1);finish();await new Promise(resolve=>setImmediate(resolve));assert.equal(r.savedSongs.get(r.record.id).quality.vocalLyrics.cues[0].time,2);assert.equal(r.app.sources[0],source);
 await r.n.pauseButton.click();r.app.tick(source.when+2.2);await until(()=>r.savedSongs.get(r.record.id).quality.lyricRecordingMatch);assert.equal(r.savedSongs.get(r.record.id).quality.vocalLyrics.cues[0].time,4);assert.equal(r.app.sources.length,1);
});
test('manual timing edits require an explicit Match action and a late result cannot overwrite newer words',async()=>{
 const edited=await rig({records:[song('a',{lyricTimingEdited:true})]});assert.equal(edited.calls.length,0);await edited.n.readLyricsButton.click();await edited.n.lyricsMatchRecording.click();await until(()=>edited.savedSongs.get(edited.record.id).quality.lyricRecordingMatch);assert.equal(edited.calls.length,1);
 let finish;const r=await rig({matcher:query=>new Promise(resolve=>finish=()=>resolve(correction(query)))});await r.n.readLyricsButton.click();r.n.lyricsEditText.value='My new words';await r.n.lyricsEditText.emit('input');finish();await new Promise(resolve=>setImmediate(resolve));await r.n.lyricsSave.click();assert.equal(r.savedSongs.get(r.record.id).quality.vocalLyrics.plainText,'My new words');assert.equal(r.savedSongs.get(r.record.id).quality.lyricRecordingMatch,undefined);assert.equal(r.n.lyricsMatchRecording.disabled,true,'Untimed new words cannot start an automatic timing check');
});
test('switching songs cancels a pending comparison and save failure keeps the corrected guide available',async()=>{
 const other=song('b',{lookupIdentity:{title:'Second song',artist:F.row.artist}});other.title='Second song';
 let finish;const r=await rig({records:[song('a'),other],matcher:query=>query.recordingId==='a'.repeat(64)?new Promise(resolve=>finish=()=>resolve(correction(query))):Promise.resolve({matched:false,message:'No match'})});
 await r.app.nodes.setlistEntries.children.find(row=>row.dataset.songId==='b'.repeat(64)).click();assert.equal(r.calls[0].signal.aborted,true);finish();await new Promise(resolve=>setImmediate(resolve));assert.equal(r.savedSongs.get('a'.repeat(64)).quality.vocalLyrics.cues[0].time,2);assert.equal(r.savedSongs.get('b'.repeat(64)).quality.lyricRecordingMatch,undefined);
 const failed=await rig({storageFailure:true});await until(()=>failed.n.lyricsMatchStatus.textContent.includes('could not be saved'));assert.equal(failed.savedSongs.get(failed.record.id).quality.vocalLyrics.cues[0].time,2);assert.equal(failed.app.updateSafety.canReload(),false);await failed.n.readLyricsButton.click();assert.match(failed.n.lyricsEditText.value,/\[00:04.000\]/);
});
