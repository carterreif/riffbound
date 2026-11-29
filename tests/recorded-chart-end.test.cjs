const test=require('node:test'),assert=require('node:assert/strict'),Playback=require('../public/playback-tools.js'),{setup}=require('./helpers/editor-recording.cjs');
const note=(time,duration=0)=>({time,duration,lane:0});
test('recorded parts and derived difficulties use their take end, separately for each instrument',()=>{
 const song={
  charts:{drums:{expert:[note(9)],easy:[note(2)]},guitar:{expert:[note(20)]}},
  quality:{recordingProject:true,manualEdits:{drums:{expert:{recorded:{end:12}}},guitar:{expert:{recorded:{end:24}}}}}
 };
 assert.equal(Playback.recordedEnd(song,'drums','expert',90),12);assert.equal(Playback.recordedEnd(song,'drums','easy',90),12);assert.equal(Playback.recordedEnd(song,'guitar','expert',90),24);
 song.quality.manualEdits.drums.hard={recorded:{end:30}};assert.equal(Playback.recordedEnd(song,'drums','expert',90),12,'An exact take is not replaced by another difficulty');assert.equal(Playback.recordedEnd(song,'drums','easy',90),30);
});
test('the boundary never cuts off retained later notes, sustains or drum rolls, or exceeds the actual audio',()=>{
 const song={
  charts:{drums:{expert:[{...note(13),rollDuration:3}]},guitar:{expert:[note(17,3)]}},
  quality:{manualEdits:{drums:{expert:{recorded:{end:12}}},guitar:{expert:{recorded:{end:12}}}}}
 };
 assert.equal(Playback.recordedEnd(song,'drums','expert',90),16);assert.equal(Playback.recordedEnd(song,'guitar','expert',90),20);assert.equal(Playback.recordedEnd(song,'guitar','expert',19),19);
});
test('older recorded charts with missing or invalid take times end just after their final charted note',()=>{
 const song={charts:{drums:{expert:[note(7)]}},quality:{recordingProject:true,manualEdits:{drums:{expert:{recorded:{input:'pads',end:Infinity}}}}}};
 assert.equal(Playback.recordedEnd(song,'drums','expert',90),7.5);song.quality.manualEdits.drums.expert.recorded.end=-1;assert.equal(Playback.recordedEnd(song,'drums','expert',90),7.5);song.quality.manualEdits.drums.expert.recorded.end='12';assert.equal(Playback.recordedEnd(song,'drums','expert',90),7.5);delete song.quality.manualEdits;assert.equal(Playback.recordedEnd(song,'drums','expert',90),7.5);
});
test('ordinary imported or generated charts and empty recording projects keep their full song length',()=>{
 const song={charts:{drums:{expert:[note(7)]}},quality:{manualEdits:{drums:{expert:{notes:1}}}}};assert.equal(Playback.recordedEnd(song,'drums','expert',90),90);assert.equal(Playback.recordedEnd(null,'guitar','expert',70),70);song.quality.recordingProject=true;song.charts.drums.expert=[];assert.equal(Playback.recordedEnd(song,'drums','expert',90),90);
});
for(const part of ['drums','guitar','bass','vocals'])for(const rate of [.5,1])test(`${part} recorder stops at audio completion at ${rate} speed when the browser end callback is absent`,async()=>{
 const app=setup({part,duration:5}),n=app.nodes;app.editor.open();await app.chooseRecord();n.editorRate.value=String(rate);n.editorRecordCountIn.value='4';n.editorJumpTime.value='2';await n.editorJump.emit('click');await n.editorRecordStart.emit('click');const source=app.sources.at(-1);source.onended=null;assert.equal(app.editor.recording,true);app.advance(source.when+.1-app.output.currentTime);await app.key('keydown','KeyD');app.advance((5-source.offset)/rate-.11);assert.equal(app.editor.recording,true);app.advance(.02);
 assert.equal(app.editor.recording,false);assert.equal(app.editor.inputContext,null);assert.equal(n.editorRecordStop.disabled,true);assert.equal(n.editorAddToSetlist.disabled,false);assert.match(n.editorRecordState.textContent,/Song complete/);assert.equal(source.stopped,true);assert.equal(app.previews.length,0,'Reaching the end must not immediately start the song again');assert.equal(app.saved.length,0,'The finished take remains an unsaved review');app.advance(2);await app.key('keyup','KeyD');await n.editorSave.emit('click');assert.equal(app.saved[0].recorded.end,5);assert.equal(app.saved[0].recorded.start,2);assert.equal(app.saved[0].notes.length,1);assert.ok(app.saved[0].notes.every(n=>n.time+n.duration<=5));
});
