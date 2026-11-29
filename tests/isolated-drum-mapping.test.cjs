const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../public/chart-difficulties.js'),L=require('../public/song-library.js');
const hit=(lane,time)=>({lane,drumVoice:D.drumVoice(lane),voiceMapped:true,time,duration:0,velocity:.8});
test('detected drum identities retain the requested colors on all levels and both layouts',()=>{
 const expert=Array.from({length:18},(_,i)=>hit(i%6,1+i));
 const levels=D.build(expert,'drums');
 for(const notes of Object.values(levels)){
  const four=D.fourDrums(notes);
  for(const n of four)assert.equal(n.lane,{snare:0,hihat:1,tom:2,cymbal:3,floor:3,kick:5}[n.drumVoice]);
  assert.deepEqual(D.fourDrums(four),four);
  const five=D.playDrums(four,{drumLayout:'four',drumPlayLayout:'five'});
  for(const n of five)assert.equal(n.lane,D.DRUM_VOICES.indexOf(n.drumVoice));
  assert.deepEqual(five.map(n=>n.time),notes.map(n=>n.time));
 }
});
test('simultaneous isolated cymbal and floor tom keep Green floor, separate Blue cymbal and kick',()=>{
 const notes=[hit(3,1),hit(4,1),hit(5,1),hit(0,2),hit(4,2)],four=D.fourDrums(notes);
 assert.deepEqual(four.map(n=>[n.drumVoice,n.lane]),[['cymbal',2],['floor',3],['kick',5],['snare',0],['floor',3]]);
 assert.deepEqual(D.fourDrums(four),four);
 assert.deepEqual(D.playDrums(four,{drumLayout:'four',drumPlayLayout:'five'}).map(n=>[n.drumVoice,n.lane]),notes.map(n=>[n.drumVoice,n.lane]));
});
test('voice identity survives saving and backup without changing other instrument colors',async()=>{
 const drums=D.fourDrumLevels(D.build([hit(4,1),hit(1,2),hit(2,3),hit(0,4)],'drums'));
 const guitar=D.build([{lane:4,time:1,duration:.5,pitch:72}],'guitar'),bass=D.build([{lane:1,time:2,duration:.3,pitch:40}],'bass'),vocals=D.build([{lane:2,time:3,duration:.5,pitch:60}],'vocals');
 const song={id:'a'.repeat(64),title:'Isolated kit',instrument:'drums',musicEnd:16,bpm:120,beat:.5,charts:{drums,guitar,bass,vocals},quality:{drumLayout:'four'},audioBlob:new Blob(['audio'])};
 const restored=await L.unpack(L.pack(song));
 assert.deepEqual(restored.charts.drums.expert.map(n=>[n.lane,n.drumVoice]),[[3,'floor'],[1,'hihat'],[2,'tom'],[0,'snare']]);
 for(const part of ['guitar','bass','vocals'])assert.deepEqual(restored.charts[part],song.charts[part]);
});
