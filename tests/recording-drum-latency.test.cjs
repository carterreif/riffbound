const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const {setup}=require('./helpers/editor-recording.cjs');
const Sounds=require('../public/song-drum-sounds.js'),Original=require('../public/drum-sounds.js'),Shared=require('../public/shared-drum-kit.js'),Kits=require('../public/drum-kit-library.js'),D=require('../public/chart-difficulties.js');
const id='e'.repeat(64);
function song({copy=true}={}){return {id,title:'Recording sound latency',instrument:'drums',musicEnd:16,bpm:120,beat:.5,audioBlob:new Blob(['unchanged original audio']),charts:{drums:D.build([],'drums',.5)},quality:{recordingProject:true,drumLayout:'five',...(copy?{songDrumSounds:Sounds.empty(id)}:{})}};}
function instrumented(){
 const calls={extract:0,liveSet:0,livePrepare:0};let live=false;
 return {calls,setLive:value=>live=value,api:{...Sounds,extract(...args){calls.extract++;return Sounds.extract(...args);},create(options){const player=Sounds.create(options);return {...player,set(...args){if(live)calls.liveSet++;return player.set(...args);},prepare(...args){if(live)calls.livePrepare++;return player.prepare(...args);}};}}};
}
async function begin(r){r.editor.open({mode:'record'});r.nodes.editorRecordCountIn.value='0';r.nodes.editorAutoPreviewTake.checked=false;await r.nodes.editorRecordStart.emit('click');r.advance(1.08);}
async function hit(r,lane,input,owner){
 if(input==='touch'){const pad=r.nodes.editorRecordPads.children.find(node=>Number(node.dataset.recordLane)===lane);await pad.emit('pointerdown',{pointerId:owner});await pad.emit('pointerup',{pointerId:owner});}
 else if(input==='keys'){const key=['KeyD','KeyF','KeyJ','KeyK','KeyL','Space'][lane];await r.key('keydown',key);await r.key('keyup',key);}
 else{const action=lane===5?'kick':'lane'+lane;r.editor.input(action,true,'controller:'+owner,{source:'controller'});r.editor.input(action,false,'controller:'+owner,{source:'controller'});}
}
for(const input of ['touch','keys','controller'])for(const layout of ['four','five'])test(`${input} ${layout}-lane recorder starts prepared kit sounds in the input handler without extraction or extra canvas work`,async()=>{
 const kit=Kits.active(Shared),probe=instrumented(),initial=song(),r=setup({layout,initialSong:{...initial,quality:{...initial.quality,drumLayout:layout}},getDrumKit:()=>kit,browserOverrides:{RiffSongDrumSounds:probe.api,RiffDrumSounds:Original,matchMedia:()=>({matches:input==='touch'})}});
 await begin(r);probe.setLive(true);const canvas=r.nodes.editorCanvas.getContext();let draws=0;canvas.clearRect=()=>draws++;
 const lanes=layout==='four'?[0,1,2,3,5]:[0,1,2,3,4,5],before=r.sources.length;
 for(let i=0;i<48;i++){
  const lane=lanes[i%lanes.length],previous=r.sources.length,painted=draws;
  await hit(r,lane,input,i+1);
  assert.equal(r.sources.length,previous+1,'every rapid input sounds before another animation frame');
  const source=r.sources.at(-1),clip=kit.voices[Sounds.voiceForLane(lane,layout==='four')],bytes=Buffer.from(clip.pcm,'base64'),pcm=source.buffer.getChannelData(0);
  assert.equal(source.when,r.output.currentTime,'no added scheduling delay');assert.equal(pcm.length,clip.frames);
  for(let sample=0;sample<pcm.length;sample+=997)assert.ok(Math.abs(pcm[sample]-bytes.readInt16LE(sample*2)/32767)<.00001,'selected kit/color remains unchanged');
  assert.equal(draws,painted,'recording already paints once per animation frame');r.advance(.04);
 }
 assert.equal(r.sources.length,before+48);assert.equal(r.nodes.editorRecordCount.textContent,'48 notes recorded');
 assert.deepEqual(probe.calls,{extract:0,liveSet:0,livePrepare:0},'a tap never analyzes song audio or rebuilds the kit');
 probe.setLive(false);await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');
 assert.equal(r.saved[0].notes.length,48);assert.equal(await r.song.audioBlob.text(),'unchanged original audio');
});
test('copying new song sounds is postponed until Stop; the first unsampled hit uses its matching built-in voice',async()=>{
 const probe=instrumented(),rate=22050,pcm=new Float32Array(rate*16),hitPcm=Original.sample('snare',rate);pcm.set(hitPcm,rate);
 const buffer={sampleRate:rate,numberOfChannels:1,length:pcm.length,duration:16,getChannelData:()=>pcm};
 const r=setup({initialSong:song(),audioBuffer:buffer,browserOverrides:{RiffSongDrumSounds:probe.api,RiffDrumSounds:Original}});await begin(r);probe.setLive(true);
 await hit(r,0,'touch',1);assert.equal(probe.calls.extract,0);assert.equal(r.sources.at(-1).buffer.duration,.25);assert.equal(r.saved.length,0);
 probe.setLive(false);await r.nodes.editorRecordStop.emit('click');await r.nodes.editorSave.emit('click');
 assert.ok(r.song.quality.songDrumSounds.voices.snare);assert.equal(r.song.charts.drums.expert[0].time,1);
});
test('recording resumes audio within the start gesture, waits for the saved kit, and uses that kit on its first hit',async()=>{
 let resolve,kit=null;const ready=new Promise(done=>resolve=done),r=setup({initialSong:song({copy:false}),getDrumKit:()=>kit,getDrumKitReady:()=>ready,browserOverrides:{RiffSongDrumSounds:Sounds,RiffDrumSounds:Original}});r.output.state='suspended';
 r.editor.open({mode:'record'});r.nodes.editorRecordCountIn.value='0';r.nodes.editorAutoPreviewTake.checked=false;
 const pending=r.nodes.editorRecordStart.emit('click');await new Promise(done=>setImmediate(done));
 assert.equal(r.output.state,'running');assert.equal(r.sources.length,0,'do not start the backing track with a stale or absent kit');
 kit=Kits.active(Shared);resolve();await pending;r.advance(1.08);await hit(r,2,'touch',4);
 assert.equal(r.sources.at(-1).buffer.getChannelData(0).length,kit.voices.tom.frames);
 await r.nodes.editorRecordStop.emit('click');
});
test('canceling while the saved kit loads prevents a late recording or stray sound',async()=>{
 let resolve;const ready=new Promise(done=>resolve=done),r=setup({getDrumKitReady:()=>ready});r.editor.open({mode:'record'});r.nodes.editorRecordCountIn.value='0';
 const pending=r.nodes.editorRecordStart.emit('click');await new Promise(done=>setImmediate(done));await r.nodes.editorRecordStop.emit('click');resolve();await pending;
 assert.equal(r.editor.recording,false);assert.equal(r.sources.length,0);assert.equal(r.saved.length,0);
});
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup:gameSetup}=new Function('require',prefix+'\nreturn {setup};')(createRequire(adapter));
test('the background stage and game highway stop repainting while recording, then resume afterward',()=>{
 let stageDraws=0;const editor={recording:false,inputContext:null,suspend(){},open(){}};
 const app=gameSetup({
  chartFixture:[],
  browserOverrides:{RiffChartEditor:{mount:()=>editor},RiffStage:{create:()=>({resize(){},draw(){stageDraws++;}})}}
 });
 app.tick(0);assert.ok(stageDraws>0);const before=stageDraws;
 editor.recording=true;editor.inputContext='drums-five';app.nodes.chartEditorDialog.open=true;app.tick(1000);app.tick(1020);
 assert.equal(stageDraws,before,'the recorder receives the render budget');
 editor.recording=false;editor.inputContext=null;app.nodes.chartEditorDialog.open=false;app.tick(1040);assert.equal(stageDraws,before+1);
});
