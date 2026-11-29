const test=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('./helpers/editor-recording.cjs'),Lyrics=require('../public/vocal-lyrics.js');
const plain=value=>JSON.parse(JSON.stringify(value));
function recognition({delayed=false}={}){
 const instances=[];
 class Recognition{
  constructor(){this.processLocally=false;instances.push(this);}
  static async available(){return 'available';}
  start(track){this.track=track;this.onstart?.();}
  stop(){if(!delayed)this.onend?.();}
  abort(){}
 }
 return {Recognition,instances};
}
function words(rec,text){rec.onresult({resultIndex:0,results:[Object.assign([{transcript:text}],{isFinal:true})]});}
async function own(app){const n=app.nodes;app.editor.open();await app.chooseRecord();n.editorVocalInput.value='sing-lyrics';await n.editorVocalInput.emit('change');await n.editorMicConnect.emit('click');assert.equal(n.editorRecordStart.disabled,false);}
test('my own melody and words attach after Stop, preview together, save and reopen without the reference melody or words',async()=>{
 const {Recognition,instances}=recognition(),app=setup({part:'vocals',Recognition,lyrics:Lyrics.fromText('[00:01]Reference lyrics')}),n=app.nodes;
 await own(app);assert.equal(n.editorRecognizeLyrics.checked,true);assert.equal(instances[0].track,undefined);
 await n.editorRecordStart.emit('click');app.advance(.2);const rec=instances[0];assert.equal(rec.track,app.track);rec.onspeechstart();app.advance(.2);words(rec,'These are entirely my own words');app.advance(.2);await n.editorRecordStop.emit('click');
 assert.equal(app.previews.at(-1).paused,false);app.advance(.3);assert.equal(n.editorLyricsCurrent.textContent,'These are entirely my own words');assert.doesNotMatch(n.editorLyricsText.value,/Reference/);assert.equal(n.editorSave.disabled,false);
 await n.editorSave.emit('click');const take=app.saved[0];assert.equal(take.lyrics.source,'recognized');assert.equal(take.lyrics.timing,'estimated');assert.match(take.lyrics.plainText,/entirely my own/);assert.ok(take.notes.length);assert.ok(take.notes.every(note=>note.pitch===69));assert.equal(take.recorded.sungLyrics,true);assert.equal(await app.song.audioBlob.text(),'original song bytes');
 await n.editorClose.emit('click');app.editor.open();assert.match(n.editorLyricsText.value,/entirely my own/);assert.equal(n.editorSave.disabled,true);await n.editorClose.emit('click');
});
test('late final words use the stopped take clock and block Save until the final response',async()=>{
 const {Recognition,instances}=recognition({delayed:true}),app=setup({part:'vocals',Recognition}),n=app.nodes;await own(app);await n.editorRecordStart.emit('click');app.advance(1.2);const rec=instances[0];rec.onspeechstart();app.advance(.4);await n.editorRecordStop.emit('click');
 assert.equal(n.editorSave.disabled,true);assert.match(n.editorSave.textContent,/Finishing/);await n.editorSave.emit('click');assert.equal(app.saved.length,0);app.advance(.8);words(rec,'The words that finished late');assert.equal(n.editorSave.disabled,true);rec.onend();assert.equal(n.editorSave.disabled,false);await n.editorSave.emit('click');const guide=app.saved[0].lyrics;assert.equal(guide.cues.find(c=>c.text).time,1.12);assert.equal(Lyrics.at(guide,1.61).current,'');await n.editorClose.emit('click');
});
test('one Undo and Redo restore the sung pitch take and lyric guide together; corrections are saved and late words ignored',async()=>{
 const original=Lyrics.fromText('[00:01]Reference lyrics'),{Recognition,instances}=recognition(),app=setup({part:'vocals',Recognition,lyrics:original}),n=app.nodes;await own(app);n.editorAutoPreviewTake.checked=false;await n.editorRecordStart.emit('click');app.advance(.2);instances[0].onspeechstart();app.advance(.2);words(instances[0],'Words before correction');app.advance(.2);await n.editorRecordStop.emit('click');n.editorTranscript.value='[00:00.2]My corrected sung words';await n.editorTranscript.emit('input');
 await n.editorUndo.emit('click');assert.equal(n.editorLyricsText.value,original.text);await n.editorSave.emit('click');assert.deepEqual(plain(app.saved[0].notes),plain(app.original.charts.vocals.expert));assert.equal(app.saved[0].lyrics.text,original.text);
 await n.editorRedo.emit('click');words(instances[0],'Unexpected stale words');assert.match(n.editorLyricsText.value,/My corrected sung words/);await n.editorSave.emit('click');assert.match(app.saved[1].lyrics.plainText,/My corrected sung words/);assert.ok(app.saved[1].notes.every(note=>note.pitch===69));assert.equal(n.editorUndo.disabled,false);await n.editorClose.emit('click');
});
test('a second take in the current draft preserves timed words outside its range',async()=>{
 const {Recognition,instances}=recognition(),app=setup({part:'vocals',Recognition,lyrics:Lyrics.fromText('[00:00]Old opening\n[00:10]Old later line')}),n=app.nodes;await own(app);n.editorAutoPreviewTake.checked=false;
 await n.editorRecordStart.emit('click');app.advance(.2);instances[0].onspeechstart();app.advance(.2);words(instances[0],'My first take');app.advance(.2);await n.editorRecordStop.emit('click');assert.equal(n.editorRecordBase.value,'draft');
 n.editorCursor.value='4';await n.editorCursor.emit('input');await n.editorRecordStart.emit('click');app.advance(.2);instances[0].onspeechstart();app.advance(.2);words(instances[0],'My second take');app.advance(.2);await n.editorRecordStop.emit('click');await n.editorSave.emit('click');let guide=app.saved[0].lyrics;assert.equal(Lyrics.at(guide,.3).current,'My first take');assert.equal(Lyrics.at(guide,3).current,'');assert.equal(Lyrics.at(guide,4.3).current,'My second take');assert.doesNotMatch(guide.text,/Old/);
 await n.editorUndo.emit('click');await n.editorSave.emit('click');guide=app.saved[1].lyrics;assert.equal(Lyrics.at(guide,.3).current,'My first take');assert.equal(Lyrics.at(guide,4.3).current,'');await n.editorClose.emit('click');
});
test('count-in words and an empty take keep the saved reference and do not enable Save',async()=>{
 const original=Lyrics.fromText('[00:01]Reference lyrics'),{Recognition,instances}=recognition(),app=setup({part:'vocals',Recognition,lyrics:original}),n=app.nodes;await own(app);n.editorRecordCountIn.value='4';await n.editorRecordStart.emit('click');app.advance(.1);instances[0].onspeechstart();words(instances[0],'Not part of the song');await n.editorRecordStop.emit('click');assert.equal(n.editorSave.disabled,true);assert.equal(n.editorLyricsText.value,original.text);assert.equal(n.editorUndo.disabled,true);assert.equal(app.previews.length,0);await n.editorClose.emit('click');
});
test('a words-only take keeps pitch notes, survives a failed save and shows the corrected custom lyrics',async()=>{
 const {Recognition,instances}=recognition(),app=setup({part:'vocals',Recognition}),n=app.nodes;await own(app);n.editorAutoPreviewTake.checked=false;await n.editorRecordStart.emit('click');app.advance(.1);instances[0].onspeechstart();words(instances[0],'My opening words');await n.editorRecordStop.emit('click');assert.equal(n.editorSave.disabled,false);app.setFailSave(true);await n.editorSave.emit('click');assert.match(n.editorStatus.textContent,/Could not save/);assert.match(n.editorLyricsText.value,/My opening words/);assert.equal(n.editorSave.disabled,false);app.setFailSave(false);await n.editorSave.emit('click');assert.deepEqual(plain(app.saved[0].notes),plain(app.original.charts.vocals.expert));assert.match(app.saved[0].lyrics.plainText,/My opening words/);await n.editorClose.emit('click');
});
test('an unavailable word service blocks the combined option but leaves pitch-only singing available',async()=>{
 const app=setup({part:'vocals'}),n=app.nodes;app.editor.open();await app.chooseRecord();n.editorVocalInput.value='sing-lyrics';await n.editorVocalInput.emit('change');await n.editorMicConnect.emit('click');assert.match(n.editorSpeechStatus.textContent,/unavailable/);assert.equal(n.editorRecordStart.disabled,true);await n.editorRecordStart.emit('click');assert.equal(app.editor.recording,false);n.editorVocalInput.value='sing';await n.editorVocalInput.emit('change');assert.equal(n.editorRecordStart.disabled,false);await n.editorClose.emit('click');
});
test('a stopped word service cannot leave Save locked indefinitely or overwrite user corrections',async()=>{
 const {Recognition,instances}=recognition({delayed:true}),app=setup({part:'vocals',Recognition}),n=app.nodes;await own(app);n.editorAutoPreviewTake.checked=false;await n.editorRecordStart.emit('click');app.advance(.2);instances[0].onspeechstart();app.advance(.2);words(instances[0],'My first words');await n.editorRecordStop.emit('click');assert.equal(n.editorSave.disabled,true);await new Promise(resolve=>setTimeout(resolve,1900));assert.equal(n.editorSave.disabled,false);n.editorTranscript.value='[00:00.2]Final corrected words';await n.editorTranscript.emit('input');words(instances[0],'Stale words after timeout');await n.editorSave.emit('click');assert.match(app.saved[0].lyrics.plainText,/Final corrected words/);assert.doesNotMatch(app.saved[0].lyrics.plainText,/Stale/);await n.editorClose.emit('click');
});
test('lyric merging replaces blank-take words and restores existing timed lyrics outside an added take',()=>{
 const base=Lyrics.fromText('[00:00]Opening\n[00:03]Reference phrase\n[00:10]Next verse'),text='[00:04]My words';
 const blank=Lyrics.mergeTake(base,text,{start:3,end:6,duration:16});assert.equal(Lyrics.at(blank,2).current,'');assert.equal(Lyrics.at(blank,4).current,'My words');assert.equal(Lyrics.at(blank,7).current,'');assert.doesNotMatch(blank.text,/Reference|Opening|Next verse/);
 const added=Lyrics.mergeTake(base,text,{start:3,end:6,duration:16,replace:false});assert.equal(Lyrics.at(added,2).current,'Opening');assert.equal(Lyrics.at(added,3.5).current,'');assert.equal(Lyrics.at(added,4).current,'My words');assert.equal(Lyrics.at(added,7).current,'Reference phrase');assert.equal(Lyrics.at(added,11).current,'Next verse');assert.equal(added.timing,'estimated');
 const untimed=Lyrics.mergeTake(base,'My untimed words',{start:3,end:6,duration:16});assert.equal(untimed.timing,'untimed');assert.equal(untimed.cues.length,0);
});
