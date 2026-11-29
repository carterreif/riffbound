const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const C=require('../public/community-charts.js'),F=require('./helpers/community-fixture.cjs'),B=require('./helpers/bundled-audio.cjs');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0];
const {setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
async function chartOnly({mobile=false,missingControls=[]}={}){
  const net=F.network({container:B.sng()}),opened=[],contexts=[];let failure='Temporary audio download failure',pending=null,wrongIdentity=false,streams=0;
  class OfflineDecoder{
    constructor(...args){contexts.push(args);}
    async decodeAudioData(bytes){return B.decoded(new Uint8Array(bytes)[0]);}
  }
  const app=setup({mobile,missingControls,chartFixture:[],referenceDecoder:bytes=>bytes[0]===82?B.wave(bytes):B.decoded(bytes[0]),browserOverrides:{OfflineAudioContext:OfflineDecoder,RiffCommunityCharts:{
    identify:C.identify,lookup:q=>C.lookup({...q,fetcher:net.fetcher}),
    openAudioContainer:async(row,fetcher,signal)=>{opened.push(row.md5);const source=await C.openAudioContainer(row,net.fetcher,signal);return wrongIdentity?{...source,metadata:{...source.metadata,artist:'Different artist'}}:source;},
    download:()=>{throw Error('Recovery must not fetch or replace chart notes');},
    songAudio:async function*(container,options){streams++;if(pending)await pending;if(failure)throw Error(failure);yield* C.songAudio(container,{...options,fetcher:net.fetcher});}
  }}}),n=app.nodes;
  await n.addSongButton.click();n.addLookupTitle.value=F.row.name;n.addLookupArtist.value=F.row.artist;n.addSongPart.value='drums';await n.confirmAddSong.click();await until(()=>!n.saveCurrentButton.disabled);
  return {app,n,net,opened,contexts,get streams(){return streams;},allow(){failure=null;},fail(message){failure=message;},hold(){pending=new Promise(resolve=>this.release=resolve);},wrong(){wrongIdentity=true;}};
}
for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} chart-only track can recover exact-package audio and start scored playback from its main button`,async()=>{
  const state=await chartOnly({mobile}),{app,n,net,opened,contexts}=state,original=[...app.savedSongs.values()][0],notes=JSON.stringify(original.charts),before=net.requests.length;
  assert.equal(original.chartOnly,true);assert.equal(n.playButton.disabled,true,'Ordinary playback remains blocked without real audio');assert.equal(n.setlistPlayTrack.disabled,false);assert.match(n.setlistPlayText.textContent,/GET AUDIO & PLAY/);assert.equal(n.trackAudioRecovery.hidden,false);assert.match(n.trackPlaybackHint.textContent,/Temporary audio download failure/);assert.match(n.playPartStatus.textContent,/audio is missing/);assert.equal(app.sources.length,0);
  state.allow();await (mobile?n.mobilePlayButton:n.setlistPlayTrack).click();await until(()=>n.playText.textContent==='RESTART TRACK');
  const saved=[...app.savedSongs.values()][0];assert.equal(app.savedSongs.size,1);assert.notEqual(saved.chartOnly,true);assert.ok(saved.audioBlob.size>44);assert.equal(JSON.stringify(saved.charts),notes);assert.deepEqual(app.requests,[]);assert.deepEqual(opened,[F.row.md5]);assert.equal(n.trackAudioRecovery.hidden,true);assert.equal(n.playButton.disabled,false);assert.equal(app.sources.at(-1).buffer.duration,16);
  const ranges=net.requests.slice(before).filter(r=>r.url.endsWith('.sng')),noteFile=C.sngHeader(B.sng()).files.find(f=>f.name==='notes.mid');assert.ok(ranges.length>0);assert.ok(ranges.every(r=>r.options.headers.Range!==`bytes=${noteFile.offset}-${noteFile.offset+noteFile.length-1}`),'Audio recovery must not download chart notes again');assert.ok(contexts.length>=2);assert.ok(contexts.every(args=>JSON.stringify(args)==='[2,1,22050]'),'Long songs use a one-frame decode context, not a second full-song timeline');
});
test('failed recovery leaves all notes saved and shows the actual error beside the main action without silent playback',async()=>{
  const state=await chartOnly(),{app,n}=state,notes=JSON.stringify([...app.savedSongs.values()][0].charts);
  state.fail('Audio download timed out');await n.setlistPlayTrack.click();assert.equal(app.sources.length,0);assert.equal(app.savedSongs.size,1);assert.equal(JSON.stringify([...app.savedSongs.values()][0].charts),notes);assert.equal(n.playButton.disabled,true);assert.equal(n.setlistPlayTrack.disabled,false);assert.match(n.trackPlaybackHint.textContent,/Audio download timed out/);assert.match(n.setlistPlayText.textContent,/GET AUDIO & PLAY/);
});
test('canceling a pending recovery stops automatic play and ignores a late download; repeated clicks do not start another recovery',async()=>{
  const state=await chartOnly(),{app,n,opened}=state,original=[...app.savedSongs.values()][0];state.allow();state.hold();const task=n.setlistPlayTrack.click();await until(()=>state.streams===2);
  assert.equal(n.setlistPlayTrack.disabled,true);await n.setlistPlayTrack.click();assert.equal(opened.length,1);await n.setlistCancelUpload.click();state.release();await task;
  assert.equal(app.sources.length,0);assert.equal(app.savedSongs.size,1);assert.equal([...app.savedSongs.values()][0].id,original.id);assert.equal(n.setlistPlayTrack.disabled,false);assert.equal(n.trackAudioRecovery.hidden,false);
});
test('recovery rejects a package with changed identity before downloading music or starting a track',async()=>{
  const state=await chartOnly(),{app,n}=state;state.allow();state.wrong();await n.setlistPlayTrack.click();assert.equal(state.streams,1);assert.equal(app.sources.length,0);assert.equal([...app.savedSongs.values()][0].chartOnly,true);assert.match(n.trackPlaybackHint.textContent,/identity no longer matches/);
});
test('a chart without a downloadable source opens audio attachment instead of presenting an unusable Play Track button',async()=>{
  const {app}=await chartOnly(),record=structuredClone([...app.savedSongs.values()][0]);record.quality.communityReferences={};delete record.quality.audioRecovery.sourceMd5;
  const savedSongs=new Map([[record.id,record]]),fresh=setup({chartFixture:[],savedSongs}),n=fresh.nodes;await until(()=>n.setlistEntries.children.length===2);await n.setlistEntries.children[1].click();
  assert.match(n.setlistPlayText.textContent,/ADD AUDIO TO PLAY/);assert.equal(n.setlistPlayTrack.disabled,false);assert.equal(n.trackAttachAudio.hidden,true);assert.doesNotMatch(n.setlistAddStatus.textContent,/then Play track/);await n.setlistPlayTrack.click();assert.equal(n.libraryDialog.open,true);assert.equal(n.reconnectAudioButton.disabled,false);assert.equal(fresh.sources.length,0);assert.deepEqual(fresh.requests,[]);
});
test('reopening a failed chart keeps its reason and recovery action; attaching audio remains a direct alternative',async()=>{
  const {app}=await chartOnly(),savedSongs=app.savedSongs,fresh=setup({chartFixture:[],savedSongs,browserOverrides:{RiffCommunityCharts:C}}),n=fresh.nodes;
  await until(()=>n.setlistEntries.children.length===2);await n.setlistEntries.children[1].click();assert.match(n.setlistPlayText.textContent,/GET AUDIO & PLAY/);assert.match(n.trackPlaybackHint.textContent,/Temporary audio download failure/);assert.match(n.mainPreviewHint.textContent,/Audio missing/);await n.trackAttachAudio.click();assert.equal(n.reconnectAudioFile.clicked,true);assert.equal(fresh.sources.length,0);
});
test('older cached HTML without the new recovery hint still imports and recovers its chart',async()=>{
  const state=await chartOnly({missingControls:['trackAudioRecovery','trackPlaybackHint','trackAttachAudio']}),{app,n}=state;state.allow();await n.setlistPlayTrack.click();await until(()=>app.sources.length);assert.notEqual([...app.savedSongs.values()][0].chartOnly,true);assert.equal(n.playButton.disabled,false);
});
