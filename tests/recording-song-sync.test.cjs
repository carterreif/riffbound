const test=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('./helpers/editor-recording.cjs'),{Transport}=require('../public/chart-performance.js');
const Sounds=require('../public/song-drum-sounds.js'),Kits=require('../public/drum-kit-library.js'),Shared=require('../public/shared-drum-kit.js');
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.0011,`${actual} should equal ${expected}`);
async function begin(r,{offset=0,rate=1,beats=0}={}){
 r.output.baseLatency=.02;r.output.outputLatency=.12;
 r.editor.open({mode:'record'});r.nodes.editorAutoPreviewTake.checked=false;r.nodes.editorRecordCountIn.value=String(beats);r.nodes.editorRate.value=String(rate);r.nodes.editorJumpTime.value=String(offset);await r.nodes.editorJump.emit('click');await r.nodes.editorRecordStart.emit('click');
 return r.sources.find(source=>source.buffer===r.song.buffer);
}
for(const part of ['drums','guitar','bass','vocals'])for(const rate of [1,.5])test(`${part} at ${rate} speed records the audible beat, with seek and count-in`,async()=>{
 const r=setup({part,duration:40}),source=await begin(r,{offset:6,rate,beats:4});
 r.advance(source.when+.14+2/rate+.035);
 const timeStamp=r.performance.now()-35;
 await r.key('keydown','KeyD',{timeStamp});r.advance(.2);await r.key('keyup','KeyD',{timeStamp:r.performance.now()-35});
 await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');
 near(r.saved[0].notes[0].time,8);if(part!=='drums')near(r.saved[0].notes[0].duration,.2*rate<.12*rate?0:.2*rate);
 assert.equal(await r.song.audioBlob.text(),'original song bytes');assert.deepEqual(r.song.charts[part].easy,r.original.charts[part].easy);
});
test('mobile pointer timestamps preserve rapid hits even when their event handlers run late',async()=>{
 const r=setup(),source=await begin(r),pad=r.nodes.editorRecordPads.children[1];
 r.advance(source.when+.14+1+.028);
 for(let i=0;i<7;i++){
  const timeStamp=r.performance.now()-28;await pad.emit('pointerdown',{pointerId:i,timeStamp});await pad.emit('pointerup',{pointerId:i,timeStamp});r.advance(.08);
 }
 await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');
 assert.equal(r.saved[0].notes.length,7);r.saved[0].notes.forEach((n,i)=>near(n.time,1+i*.08));
});
test('audio detector age and input latency apply once on top of the audible clock',async()=>{
 const r=setup(),source=await begin(r,{rate:.5});r.nodes.editorDrumInput.value='audio';r.advance(source.when+.14+2+.06);
 r.editor.input('lane2',true,'audio:1',{source:'audio',ageSeconds:.04,latencyMs:20});r.editor.input('lane2',false,'audio:1',{source:'audio'});
 await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');near(r.saved[0].notes[0].time,1);
});
test('count-in inputs are rejected until the song reaches the output device',async()=>{
 const r=setup(),source=await begin(r);r.advance(source.when+.02);await r.key('keydown','KeyD');await r.key('keyup','KeyD');assert.equal(r.nodes.editorRecordCount.textContent,'0 notes recorded');r.advance(.14);await r.key('keydown','KeyD');await r.key('keyup','KeyD');await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');near(r.saved[0].notes[0].time,.02);
});
test('queued count-in events stay rejected and manual timing adjustment is applied only once',async()=>{
 const r=setup();r.output.baseLatency=.02;r.output.outputLatency=.12;r.editor.open({mode:'record'});r.nodes.editorAutoPreviewTake.checked=false;r.nodes.editorRecordCountIn.value='0';r.nodes.editorRecordOffset.value='30';await r.nodes.editorRecordStart.emit('click');const source=r.sources[0];r.advance(source.when+.14+.02);
 await r.key('keydown','KeyD',{timeStamp:r.performance.now()-40});await r.key('keyup','KeyD');assert.equal(r.nodes.editorRecordCount.textContent,'0 notes recorded');r.advance(.98);await r.key('keydown','KeyD',{timeStamp:r.performance.now()});await r.key('keyup','KeyD');await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');near(r.saved[0].notes[0].time,.97);
});
function sampledPreview(){const kit=Kits.active(Shared),r=setup({getDrumKit:()=>kit,browserOverrides:{RiffSongDrumSounds:Sounds}});r.output.baseLatency=.02;r.output.outputLatency=.12;r.editor.open();return r;}
test('a freshly recorded mobile hit previews on its original audible beat and saves that exact note',async()=>{
 const r=sampledPreview(),music=await begin(r);r.advance(music.when+.14+1+.03);const pad=r.nodes.editorRecordPads.children[4],timeStamp=r.performance.now()-30;await pad.emit('pointerdown',{pointerId:9,timeStamp});await pad.emit('pointerup',{pointerId:9,timeStamp});r.advance(.5);await r.nodes.editorRecordStop.emit('click');await r.nodes.editorPreviewTake.emit('click');const preview=r.sources.at(-1);
 while(r.output.currentTime<preview.when+1-.08)r.advance(.02);const sample=r.sources.at(-1);assert.notEqual(sample,preview);near(sample.when,preview.when+1);await r.nodes.editorListen.emit('click');await r.nodes.editorSave.emit('click');near(r.saved[0].notes[0].time,1);assert.equal(r.saved[0].notes[0].drumVoice,'floor');
});
for(const rate of [1,.5])test(`sampled drum preview at ${rate} speed schedules hits with the song, before the visible hit line`,async()=>{
 const r=sampledPreview();r.nodes.editorRate.value=String(rate);await r.nodes.editorListen.emit('click');const music=r.sources[0];assert.equal(music.buffer,r.song.buffer);assert.equal(r.previews.length,0,'one audio graph plays both the song and samples');
 while(r.output.currentTime<music.when+2/rate-.08)r.advance(.02);
 const sample=r.sources.find(s=>s!==music);assert.ok(sample,'schedule before the audible beat');near(sample.when,music.when+2/rate);assert.ok(sample.when>r.output.currentTime);assert.ok(Number(r.nodes.editorPlayhead.textContent.replace('Position ','').replace('s',''))<2);
 await r.nodes.editorListen.emit('click');assert.ok(r.sources.every(s=>s.stopped));
});
test('sampled preview rate changes restart both sources together and pause cancels scheduled hits',async()=>{
 const r=sampledPreview();await r.nodes.editorListen.emit('click');r.advance(1);const first=r.sources[0],position=1-.08-.14;r.nodes.editorRate.value='.5';await r.nodes.editorRate.emit('change');const second=r.sources[1];assert.equal(first.stopped,true);near(second.offset,position);assert.equal(second.playbackRate.value,.5);
 while(r.output.currentTime<second.when+(2-position)/.5-.08)r.advance(.02);
 const sample=r.sources.at(-1);assert.notEqual(sample,second);near(sample.when,second.when+(2-position)/.5);await r.nodes.editorListen.emit('click');assert.ok(r.sources.every(s=>s.stopped));
});
test('sampled preview loops on the same clock and never schedules samples beyond the section',async()=>{
 const r=sampledPreview();r.nodes.editorLoop.checked=true;r.nodes.editorSpan.value='2.5';await r.nodes.editorListen.emit('click');const first=r.sources[0];
 for(let i=0;i<145;i++){r.advance(.02);await Promise.resolve();await Promise.resolve();}
 const songs=r.sources.filter(s=>s.buffer===r.song.buffer);assert.equal(songs.length,2);assert.equal(first.stopped,true);assert.equal(songs[1].offset,0);assert.equal(r.sources.filter(s=>s.buffer!==r.song.buffer).length,1,'the 3-second hi-hat is outside the loop');await r.nodes.editorListen.emit('click');
});
function outputRig(){
 const timers=new Map();let timer=0,ended=0,at=1000;
 const context={currentTime:10,state:'running',baseLatency:.02,outputLatency:.12,destination:{},resume:async()=>{},createBufferSource(){return {playbackRate:{value:1},connect(){},disconnect(){},start(){},stop(){}};}};
 const t=new Transport({context,buffer:{duration:5},now:()=>at,onEnded:()=>ended++,setTimer:(fn,ms)=>{timers.set(++timer,{fn,ms});return timer;},clearTimer:id=>timers.delete(id)});
 return {context,t,timers,get ended(){return ended;},setNow:value=>at=value};
}
test('accurate output timestamps take precedence over estimated output latency',async()=>{
 const r=outputRig();await r.t.start({beats:0});r.context.currentTime=11.5;r.context.getOutputTimestamp=()=>({contextTime:11.2,performanceTime:980});near(r.t.position,11.22-r.t.startAt);
 r.context.getOutputTimestamp=()=>({contextTime:0,performanceTime:0});near(r.t.position,11.36-r.t.startAt);r.t.stop();
});
test('render completion keeps the last audible notes recordable, and Stop cancels pending completion',async()=>{
 const r=outputRig();await r.t.start({beats:0});const source=r.t.source;r.context.currentTime=r.t.startAt+5;source.onended();assert.equal(r.ended,0);near(r.t.position,4.86);assert.ok(r.t.audible);const pending=[...r.timers.values()][0];near(pending.ms/1000,.14);r.context.currentTime+=.14;pending.fn();assert.equal(r.ended,1);near(r.t.position,5);
 await r.t.start({beats:0});r.context.currentTime=r.t.startAt+5;r.t.source.onended();const stale=[...r.timers.values()].at(-1).fn;r.t.stop();stale();assert.equal(r.ended,1);assert.equal(r.timers.size,0);
});
