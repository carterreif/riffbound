const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../public/chart-performance.js'),E=require('../public/chart-editor.js'),D=require('../public/chart-difficulties.js'),L=require('../public/song-library.js');
const take=(part,extra={})=>P.createTake({part,lanes:part==='drums'?[0,1,2,3,4,5]:[0,1,2,3,4],end:20,...extra});
const hit=(t,action,time,owner=action)=>{t.input(action,true,owner,time);t.input(action,false,owner,time+.01);};
test('five-lane recording retains drum roles, kick and simultaneous hits; fast repeats stay separate',()=>{
  const t=take('drums');for(const [action,time] of [['lane0',1],['lane4',1],['kick',1],['lane1',2],['lane1',2.04],['lane2',3],['lane3',4]])hit(t,action,time);
  const notes=t.finish(5);assert.equal(notes.length,7);assert.deepEqual(notes.filter(n=>n.time===1).map(n=>n.drumVoice).sort(),['floor','kick','snare']);assert.ok(notes.every(n=>n.duration===0&&n.voiceMapped===true&&!Object.hasOwn(n,'pitch')));assert.equal(notes.find(n=>n.lane===3).drumVoice,'cymbal');assert.equal(notes.filter(n=>n.drumVoice==='hihat').length,2);
});
test('four-lane recording has no Orange; Green stays floor tom and Kick stays a separate lane',()=>{
  const t=take('drums',{lanes:[0,1,2,3,5]});for(const lane of [0,1,2,3,4,5])hit(t,lane===5?'kick':'lane'+lane,1);
  const notes=t.finish(2);assert.equal(notes.length,5);assert.equal(notes.find(n=>n.lane===3).drumVoice,'floor');assert.ok(!notes.some(n=>n.lane===4));
});
for(const part of ['guitar','bass','vocals'])test(`${part} records onsets, chords and held tails without key-repeat duplicates`,()=>{
  const t=take(part);t.input('lane0',true,'D',1);t.input('lane0',true,'D',1.1);t.input('lane2',true,'J',1);assert.equal(t.snapshot(1.5)[0].duration,.5);t.input('lane0',false,'D',1.75);t.input('lane2',false,'J',2);hit(t,'lane1',3);
  const notes=t.finish(4);assert.equal(notes.length,3);assert.deepEqual(notes.slice(0,2).map(n=>n.duration),[.75,1]);assert.equal(notes[2].duration,0);assert.equal(notes[0].time,1);if(part==='vocals')assert.deepEqual(notes.map(n=>n.pitch),[48,54,51]);
});
for(const part of ['guitar','bass'])test(`${part} hold + strum creates notes only on strums, preserves chords and ends an old hold at a repeated strum`,()=>{
  const t=take(part,{style:'strum'});t.input('lane0',true,'D',1);t.input('lane3',true,'K',1.1);assert.equal(t.count,0);hit(t,'strum',1.2,'S1');hit(t,'strum',1.6,'S2');t.input('lane0',false,'D',2);t.input('lane3',false,'K',2.5);const notes=t.finish(3);
  assert.deepEqual(notes.map(n=>[n.lane,n.time,n.duration]),[[0,1.2,.4],[3,1.2,.4],[0,1.6,.4],[3,1.6,.9]]);
});
test('held frets shared by two input owners are not released until both owners release',()=>{
  const t=take('guitar');t.input('lane0',true,'key',1);t.input('lane0',true,'pad',1.01);t.input('lane0',false,'key',1.5);assert.equal(t.snapshot(2)[0].duration,1);t.input('lane0',false,'pad',2.2);assert.equal(t.finish(3)[0].duration,1.2);
});
test('a duplicate snapped strum does not cut off an existing sustain',()=>{
  const t=take('guitar',{style:'strum',snap:.1});t.input('lane0',true,'D',1);hit(t,'strum',1.2,'S1');hit(t,'strum',1.21,'S2');t.input('lane0',false,'D',2);const notes=t.finish(3);assert.equal(notes.length,1);assert.equal(notes[0].duration,.8);
});
test('input correction and slow playback use song time; snaps are explicit and notes cannot exceed the song',()=>{
  const t=take('guitar',{rate:.5,offsetMs:100,snap:.05,end:5});t.input('lane0',true,'key',1.07);t.input('lane0',false,'key',1.57);t.input('lane4',true,'last',4.9);const notes=t.finish(5);assert.deepEqual(notes.map(n=>[n.time,n.duration]),[[1,.5],[4.85,.1]]);assert.ok(notes.every(n=>n.time+n.duration<=5));assert.equal(t.input('lane1',true,'late',7),false);
});
test('blank take leaves the source intact until committed, and one Undo restores the entire prior draft',()=>{
  const source=[{lane:0,time:2,duration:0}],m=E.createModel(source,{end:20,lanes:[0,1,2,3,4,5],drums:true}),t=take('drums');hit(t,'lane3',4);hit(t,'kick',4);assert.deepEqual(m.notes,source);m.replace(t.finish(5));assert.equal(m.notes.length,2);m.undo();assert.deepEqual(m.notes,source);m.redo();assert.equal(m.notes[0].drumVoice,'cymbal');assert.deepEqual(source,[{lane:0,time:2,duration:0}]);
});
test('overdub keeps prior voice metadata and rejects duplicate attacks without rewriting original notes',()=>{
  const base=[{lane:2,time:1,duration:0,drumVoice:'cymbal',voiceMapped:true}],t=take('drums',{lanes:[0,1,2,3,5],base});hit(t,'lane2',1);hit(t,'lane3',2);const notes=t.finish(3);assert.equal(t.count,1);assert.deepEqual(notes[0],base[0]);assert.equal(notes[1].drumVoice,'floor');
});
test('recorded parts retain note times and song bytes through backup and provide playable difficulties for a new part',async()=>{
  const t=take('bass');t.input('lane4',true,'L',1);t.input('lane4',false,'L',1.7);const notes=t.finish(2),song={id:'a'.repeat(64),title:'My take',instrument:'bass',musicEnd:20,bpm:120,beat:.5,audioBlob:new Blob(['unchanged song audio']),charts:{bass:D.build(notes,'bass',.5)},quality:{manualEdits:{bass:{expert:{recorded:{input:'tap'}}}}}};
  const backup=await L.unpack(L.pack(song));assert.equal(await backup.audioBlob.text(),'unchanged song audio');assert.equal(backup.charts.bass.expert[0].time,1);assert.equal(backup.charts.bass.expert[0].duration,.7);assert.ok(backup.charts.bass.easy.length);assert.ok(backup.charts.bass.medium.every(n=>n.lane<4));
});
test('singing produces stable pitched phrases and holds; brief noise or pitch flicker adds no extra notes',()=>{
  const t=take('vocals',{pitchBase:60});t.voice({midi:60.05,confidence:.98},1);t.voice({midi:60.04,confidence:.98},1.04);assert.equal(t.count,0);t.voice({midi:60,confidence:.98},1.08);t.voice({midi:60.1,confidence:.96},1.3);t.voice({midi:65,confidence:.97},1.32);t.voice({midi:60.1,confidence:.96},1.35);t.voice(null,1.5);t.voice({midi:66,confidence:.96},2);t.voice({midi:66.02,confidence:.96},2.08);t.voice({midi:66.1,confidence:.96},2.5);t.voice(null,2.7);
  assert.deepEqual(t.finish(3).map(n=>[n.lane,n.pitch,n.time,n.duration]),[[0,60,1,.35],[2,66,2,.5]]);
});
test('silent and uncertain vocal frames never fabricate notes, and finishing a take is idempotent',()=>{
  const t=take('vocals');for(let time=0;time<2;time+=.05)t.voice(time%2?{midi:60,confidence:.6}:null,time);assert.deepEqual(t.finish(2),[]);assert.deepEqual(t.finish(4),[]);
});
for(const rate of [44100,48000])test(`microphone pitch detection tracks different sung fundamentals at ${rate} Hz`,()=>{
  for(const hz of [82.4069,130.8128,220,440,880]){const samples=Float32Array.from({length:2048},(_,i)=>.2*Math.sin(2*Math.PI*hz*i/rate)),result=P.detectPitch(samples,rate);assert.ok(result);assert.ok(Math.abs(result.midi-(69+12*Math.log2(hz/440)))<.08);assert.ok(result.confidence>.8);}
});
test('microphone detector rejects silence, low-level background noise, unpitched noise and invalid samples',()=>{
  let seed=123;const noise=Float32Array.from({length:2048},()=>{seed=(1664525*seed+1013904223)>>>0;return (seed/2**32-.5)*.3;});assert.equal(P.detectPitch(noise,48000),null);assert.equal(P.detectPitch(new Float32Array(2048),48000),null);assert.equal(P.detectPitch(Float32Array.from(noise,v=>v*.01),48000),null);noise[0]=NaN;assert.equal(P.detectPitch(noise,48000),null);
});
test('the live view can request only upcoming notes, while finishing retains the full take',()=>{
  const t=take('drums');for(let i=0;i<15;i++)hit(t,'lane0',i);assert.equal(t.snapshot(10,{from:9.5,to:12.5}).length,3);assert.equal(t.finish(15).length,15);
});
