const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module'),Lyrics=require('../public/vocal-lyrics.js'),Timing=require('../public/lyric-timing.js');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup}=new Function('require',prefix+'\nreturn {setup};')(createRequire(adapter));
function rig({text='Our first line\nOur next line',duration=30}={}){
 const app=setup(),n=app.nodes,contexts=[],sources=[],frames=new Map(),events={},drafts=[];let wall=0,serial=0,dirty=0,holdResume=null;
 let song={id:'e'.repeat(64),musicEnd:duration,buffer:{duration},charts:{vocals:{expert:[{time:5,lane:0,duration:1,pitch:60}]}},quality:{vocalLyrics:Lyrics.fromText(text,{end:duration})}};
 class Context{
  constructor(){this.currentTime=0;this.state='suspended';this.destination={};contexts.push(this);}
  async resume(){if(holdResume)await holdResume;this.state='running';}async close(){this.state='closed';}
  createGain(){return {gain:{value:1},connect(){}};}
  createBufferSource(){const node={playbackRate:{value:1},connect(){},disconnect(){this.disconnected=true;},start(when,offset,duration){Object.assign(this,{when,offset,duration});sources.push(this);},stop(){this.stopped=true;}};return node;}
 }
 const doc={getElementById:id=>n[id],hidden:false,addEventListener:(type,handler)=>(events[type]||=[]).push(handler)};n.lyricsDialog.open=true;n.lyricsTimingDetails.hidden=false;
 const sync=Timing.mount({document:doc,Lyrics,getSong:()=>song,createAudioContext:()=>new Context(),getVolume:()=>.4,performance:{now:()=>wall*1000},requestFrame:fn=>{const id=++serial;frames.set(id,fn);return id;},cancelFrame:id=>frames.delete(id),onDirty:()=>dirty++,onDraft:guide=>drafts.push(guide)});sync.load(song.quality.vocalLyrics);
 const advance=seconds=>{wall+=seconds;for(const context of contexts)if(context.state==='running')context.currentTime+=seconds;for(const source of sources)if(!source.stopped&&!source.ended&&contexts.at(-1).currentTime>=source.when+source.duration/source.playbackRate.value){source.ended=true;source.onended?.();}const pending=[...frames.entries()];for(const [id,fn]of pending){frames.delete(id);fn();}};
 return {n,sync,song,contexts,sources,drafts,doc,advance,get dirty(){return dirty;},setSong:value=>song=value,holdResume:value=>holdResume=value,hide:()=>{doc.hidden=true;events.visibilitychange.forEach(fn=>fn());}};
}
test('timing plain lyrics gives a silent lead-in and follows each sung line without changing the words',()=>{
 const plain=Lyrics.fromText('First original line\nSecond original line'),timed=Lyrics.retime(plain,[4.123,8.456],16);assert.equal(Lyrics.at(timed,4).current,'');assert.equal(Lyrics.at(timed,4.2).current,'First original line');assert.equal(Lyrics.at(timed,8.5).current,'Second original line');assert.equal(timed.plainText,plain.plainText);assert.equal(timed.timing,'synced');assert.throws(()=>Lyrics.retime(plain,[4,null],16),/every lyric line/);assert.throws(()=>Lyrics.retime(plain,[4,3],16),/every lyric line/);
 const boundary=Lyrics.retime(plain,[59.999,60.001],65);assert.match(boundary.text,/\[00:59.999\]/);assert.match(boundary.text,/\[01:00.001\]/);
});
test('aligning the first sung line preserves repeats, line spacing, attribution and instrumental breaks',()=>{
 const original=Lyrics.fromText('[00:00]\n[00:05]Our repeated line\n[00:08]Our repeated line\n[00:10]\n[00:12]Last line',{end:20,source:'lrclib',sourceUrl:'https://lrclib.net/api/get/2'}),shifted=Lyrics.alignFirst(original,7,20);assert.deepEqual(shifted.cues.map(c=>c.time),[2,7,10,12,14]);assert.equal(Lyrics.at(shifted,6).current,'');assert.equal(Lyrics.at(shifted,7).current,'Our repeated line');assert.equal(Lyrics.at(shifted,12).current,'');assert.equal(shifted.sourceUrl,original.sourceUrl);assert.deepEqual(Lyrics.alignFirst(original,3,20).cues.map(c=>c.time),[3,6,8,10]);assert.throws(()=>Lyrics.alignFirst(original,19,20),/outside/);assert.throws(()=>Lyrics.alignFirst(original,NaN,20),/inside/);
});
test('preview, line taps and Use these times stage real audio-clock times without saving or changing note charts',async()=>{
 const r=rig(),notes=JSON.stringify(r.song.charts);await r.n.lyricSyncPlay.click();assert.equal(r.sources[0].offset,3);assert.equal(r.sources[0].duration,27);r.advance(2.08);await r.n.lyricSyncMark.click();assert.equal(r.n.lyricSyncLine.textContent,'Our next line');r.advance(4);await r.n.lyricSyncMark.click();assert.equal(r.n.lyricSyncApply.disabled,false);await r.n.lyricSyncApply.click();assert.equal(r.sync.playing,false);assert.deepEqual(r.drafts[0].cues.map(c=>c.time),[5,9]);assert.equal(r.drafts[0].plainText,'Our first line\nOur next line');assert.equal(JSON.stringify(r.song.charts),notes);assert.equal(r.song.quality.vocalLyrics.timing,'untimed');assert.equal(r.sources[0].stopped,true);assert.match(r.n.lyricSyncStatus.textContent,/Save lyrics/);
});
test('first-line alignment and a vocal-note anchor keep the remaining timed lines together',async()=>{
 const r=rig({text:'[00:04]First line\n[00:08]Next line'});r.n.lyricSyncFirst.value='7';await r.n.lyricSyncAlign.click();assert.deepEqual(r.drafts.at(-1).cues.map(c=>c.time),[7,11]);await r.n.lyricSyncVocal.click();assert.deepEqual(r.drafts.at(-1).cues.map(c=>c.time),[5,9]);assert.equal(r.contexts.length,0,'An alignment does not start audio or request a microphone');
});
test('half-speed audio, pause and seek use song positions rather than elapsed wall time',async()=>{
 const r=rig();r.n.lyricSyncSeek.value='0';r.n.lyricSyncRate.value='.5';await r.n.lyricSyncPlay.click();r.advance(4.08);await r.n.lyricSyncMark.click();await r.n.lyricSyncPause.click();r.advance(5);assert.match(r.n.lyricSyncPosition.textContent,/0:02.00/);r.n.lyricSyncSeek.value='4';await r.n.lyricSyncSeek.emit('change');await r.n.lyricSyncPlay.click();r.advance(4.08);await r.n.lyricSyncMark.click();await r.n.lyricSyncApply.click();assert.deepEqual(r.drafts[0].cues.map(c=>c.time),[2,6]);
});
test('partial or backward timings cannot drop lyric lines; Undo restores the previous line to time',async()=>{
 const r=rig();r.n.lyricSyncSeek.value='0';await r.n.lyricSyncPlay.click();r.advance(1.08);await r.n.lyricSyncMark.click();assert.throws(()=>r.sync.commit(),/every lyric line/);assert.equal(r.drafts.length,0);r.n.lyricSyncSeek.value='.2';await r.n.lyricSyncSeek.emit('change');r.advance(.08);await r.n.lyricSyncMark.click();assert.match(r.n.lyricSyncStatus.textContent,/after the previous/);await r.n.lyricSyncUndo.click();assert.equal(r.n.lyricSyncLine.textContent,'Our first line');assert.equal(r.sync.pending,false);assert.equal(r.drafts.length,0);
});
test('natural audio completion and hidden tabs stop preview without losing timed draft lines',async()=>{
 const r=rig({duration:6,text:'One original line'});r.n.lyricSyncSeek.value='0';await r.n.lyricSyncPlay.click();r.advance(1.08);await r.n.lyricSyncMark.click();r.advance(5);assert.equal(r.sync.playing,false);assert.equal(r.n.lyricSyncMark.disabled,true);r.sync.commit();assert.equal(r.drafts[0].cues[0].time,1);
 const hidden=rig();await hidden.n.lyricSyncPlay.click();hidden.advance(1);hidden.hide();assert.equal(hidden.sync.playing,false);assert.equal(hidden.sources[0].stopped,true);assert.match(hidden.n.lyricSyncStatus.textContent,/background/);
});
test('closing during audio activation cancels late start, and stale end events cannot change another song',async()=>{
 const r=rig();let resume;r.holdResume(new Promise(resolve=>resume=resolve));const pending=r.n.lyricSyncPlay.click();r.sync.close();resume();await pending;assert.equal(r.sources.length,0);assert.equal(r.sync.playing,false);
 const active=rig();await active.n.lyricSyncPlay.click();const ended=active.sources[0].onended;active.sync.close();active.setSong({...active.song,id:'f'.repeat(64)});ended();assert.equal(active.sync.playing,false);assert.equal(active.drafts.length,0);assert.equal(active.contexts[0].state,'closed');
});
