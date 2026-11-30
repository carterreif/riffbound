const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const Sounds=require('../public/song-drum-sounds.js'),Original=require('../public/drum-sounds.js'),D=require('../public/chart-difficulties.js'),Library=require('../public/song-library.js');
const {setup:editorSetup}=require('./helpers/editor-recording.cjs'),{storage}=require('./helpers/song-storage.cjs');
const id='7'.repeat(64),voices=['snare','hihat','tom','cymbal','floor','kick'];
function recording(){
 const rate=22050,pcm=new Float32Array(rate*16),notes=voices.map((voice,lane)=>({time:1+lane*2,lane,duration:0}));
 for(const note of notes){const source=Original.sample(voices[note.lane],rate);for(let i=0;i<source.length;i++)pcm[Math.round(note.time*rate)+i]+=source[i]*.65;}
 return {notes,pcm,buffer:{numberOfChannels:1,sampleRate:rate,length:pcm.length,duration:16,getChannelData:()=>pcm}};
}
const decode=clip=>{const bytes=Buffer.from(clip.pcm,'base64');return Float32Array.from({length:clip.frames},(_,i)=>bytes.readInt16LE(i*2)/32767);};
const makeSong=bank=>({id,title:'My drum recording',instrument:'drums',musicEnd:16,bpm:120,beat:.5,charts:{drums:D.build(recording().notes,'drums',.5)},quality:{drumLayout:'five',songDrumSounds:bank},audioBlob:new Blob(['original audio bytes'],{type:'audio/wav'})});
test('copies six short samples at played attacks without changing the song or chart',()=>{
 const {buffer,notes,pcm}=recording(),before=Buffer.from(pcm.buffer).toString('base64'),chart=JSON.stringify(notes),bank=Sounds.capture(buffer,notes,{recordingId:id});
 assert.deepEqual(Object.keys(bank.voices),voices);assert.ok(JSON.stringify(bank).length<200000);assert.equal(bank.enabled,true);
 for(const [voice,clip] of Object.entries(bank.voices)){const data=decode(clip),note=notes.find(n=>voices[n.lane]===voice);assert.ok(Math.abs(clip.at-note.time)<.1);assert.ok(data.every(v=>Number.isFinite(v)&&Math.abs(v)<=.81));assert.ok(data.some(v=>Math.abs(v)>.03));assert.equal(data.at(-1),0);}
 assert.equal(new Set(Object.values(bank.voices).map(c=>c.pcm)).size,6);assert.equal(JSON.stringify(notes),chart);assert.equal(Buffer.from(pcm.buffer).toString('base64'),before);
});
test('four-lane green copies floor tom, keeps kick independent, and silence does not fabricate samples',()=>{
 const {buffer}=recording(),bank=Sounds.capture(buffer,[{time:9,lane:3},{time:11,lane:5}],{recordingId:id,four:true});assert.deepEqual(Object.keys(bank.voices),['floor','kick']);assert.equal(Sounds.voiceForLane(4,true),null);
 const empty={...buffer,getChannelData:()=>new Float32Array(buffer.length)};assert.deepEqual(Sounds.capture(empty,[{time:1,lane:0}],{recordingId:id}).voices,{});assert.deepEqual(Sounds.capture(buffer,[],{recordingId:id}).voices,{});
});
test('saved sound banks, volume and original audio survive storage reopen and riffpack round trips',async()=>{
 const {buffer,notes}=recording(),bank=Sounds.capture(buffer,notes,{recordingId:id,volume:.4}),song=makeSong(bank),db=storage();await db.library.save(song);const restored=await db.fresh().get(id);
 assert.deepEqual(JSON.parse(JSON.stringify(restored.quality.songDrumSounds)),bank);assert.equal(await restored.audioBlob.text(),await song.audioBlob.text());
 const backup=await Library.unpack(Library.pack(song));assert.deepEqual(backup.quality.songDrumSounds,bank);assert.equal(await backup.audioBlob.text(),await song.audioBlob.text());assert.deepEqual(backup.charts,Library.validate(song).charts);
});
test('rejects another recording and malformed, oversized or invalid sample metadata',()=>{
 const {buffer,notes}=recording(),bank=Sounds.capture(buffer,notes,{recordingId:id});assert.throws(()=>Sounds.read(bank,'8'.repeat(64)),/invalid/);
 for(const patch of [{frames:1},{frames:22050*60},{pcm:'!!'},{rate:1},{at:Infinity}])assert.throws(()=>Library.validate(makeSong({...bank,voices:{snare:{...bank.voices.snare,...patch}}})),/sample/);
 assert.throws(()=>Sounds.read({...bank,volume:10},id),/invalid/);assert.throws(()=>Sounds.read({...bank,voices:{guitar:bank.voices.snare}},id),/sample/);
});
test('bounded independent playback stops tails and never falls back to a different color',()=>{
 const {buffer,notes}=recording(),bank=Sounds.capture(buffer,notes,{recordingId:id}),nodes=[],gains=[],context={state:'running',currentTime:3,createGain(){const node={gain:{value:0},connect(){},disconnect(){}};gains.push(node);return node;},createBuffer(c,n,rate){const data=new Float32Array(n);return {duration:n/rate,getChannelData:()=>data};},createBufferSource(){const node={connect(){},disconnect(){this.disconnected=true;},start(at){this.at=at;},stop(){this.stopped=true;}};nodes.push(node);return node;}};
 const player=Sounds.create({context,output:{}});player.set(bank,id);for(let i=0;i<40;i++)assert.equal(player.play(i%6),true);assert.equal(nodes.filter(n=>!n.stopped).length,16);assert.ok(nodes.every(n=>n.at===3));player.stop();assert.ok(nodes.every(n=>n.stopped&&n.disconnected));
 player.set({...bank,voices:{floor:bank.voices.floor}},id);assert.equal(player.play(3,true),true);assert.equal(player.play(3,false),false);assert.equal(player.play(4,true),false);player.set({...bank,enabled:false},id);assert.equal(player.play(0),false);assert.equal(gains[0].gain.value,0);context.state='suspended';assert.equal(player.play(0),false);player.dispose();
});
for(const mobile of [false,true])test(`${mobile?'mobile touch':'keyboard'} recording copies samples after Stop, previews them and saves the option`,async()=>{
 const {buffer}=recording(),initial=makeSong(Sounds.empty(id)),r=editorSetup({initialSong:initial,audioBuffer:buffer,browserOverrides:{RiffSongDrumSounds:Sounds,matchMedia:()=>({matches:mobile})}}),n=r.nodes;r.editor.open({mode:'record'});n.editorAutoPreviewTake.checked=false;n.editorRecordCountIn.value='0';assert.equal(n.editorCopyDrumSounds.checked,true);assert.equal(n.editorDrumSoundsPanel.hidden,false);await n.editorRecordStart.emit('click');
 r.advance(1.08);if(mobile){const pad=n.editorRecordPads.children[0];await pad.emit('pointerdown',{pointerId:2});await pad.emit('pointerup',{pointerId:2});}else{await r.key('keydown','KeyD');await r.key('keyup','KeyD');}r.advance(.5);await n.editorRecordStop.emit('click');assert.match(n.editorDrumSoundsStatus.textContent,/Copied snare/);assert.equal(n.editorAddToSetlist.disabled,false);
 const count=r.sources.length;await n.editorPreviewTake.emit('click');const music=r.sources.at(-1);assert.equal(music.buffer,buffer);r.advance(.1);assert.equal(r.sources.length,count+1);r.advance(.9);assert.equal(r.sources.length,count+2);const sound=r.sources.at(-1);assert.ok(sound.buffer.duration<.3);assert.ok(Math.abs(sound.when-music.when-1)<.001,'sample and backing track share the exact audio-clock beat');await n.editorListen.emit('click');assert.equal(sound.stopped,true);assert.equal(music.stopped,true);
 await n.editorSave.emit('click');assert.equal(r.saved.length,1);assert.ok(r.song.quality.songDrumSounds.voices.snare);assert.deepEqual(JSON.parse(JSON.stringify(r.song.charts.drums.expert.map(n=>[n.time,n.lane]))),[[1,0]]);
 n.editorCopyDrumSounds.checked=false;await n.editorCopyDrumSounds.emit('change');await n.editorSave.emit('click');assert.equal(r.song.quality.songDrumSounds.enabled,false);assert.ok(r.song.quality.songDrumSounds.voices.snare);
});
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
test('Add a Song exposes sound copying only for manual Drums and passes it into the blank recording',async()=>{
 let mount;const app=setup({browserOverrides:{RiffSongDrumSounds:Sounds,RiffChartEditor:{mount:options=>{mount=options;return {open(){},suspend(){}};}}}}),n=app.nodes;await n.addSongButton.click();assert.equal(n.addCopyDrumSounds.checked,false);assert.equal(n.addDrumSoundsGroup.hidden,true);n.addSongPart.value='drums';n.addChartMethod.value='record';await n.addChartMethod.emit('change');assert.equal(n.addDrumSoundsGroup.hidden,false);n.addCopyDrumSounds.checked=true;n.addSongFile.files=[{name:'drums.wav',type:'audio/wav',size:4,arrayBuffer:async()=>Uint8Array.from([1,2,3,4]).buffer}];await n.addSongFile.emit('change');await n.confirmAddSong.click();assert.equal(mount.getContext().song.quality.songDrumSounds.enabled,true);assert.deepEqual(app.requests,[]);assert.equal(app.savedSongs.size,0);
});
async function gameRig({enabled=true,part='drums',audio=false}={}){
 const {buffer,notes}=recording(),bank={...Sounds.capture(buffer,notes,{recordingId:id}),enabled},song=makeSong(bank);if(part!=='drums'){song.instrument=part;song.charts[part]=D.build([{time:1,lane:0,duration:0}],part,.5);}
 let input;class Input{constructor(options){Object.assign(this,options,{enabled:audio,ready:true,stream:{},level:0,context:{state:'running'}});input=this;}stop(){}}
 const app=setup({savedSongs:new Map([[id,song]]),browserOverrides:{RiffDrumSounds:Original,RiffSongDrumSounds:Sounds,...(audio?{RiffAudioDrumInput:{Core:require('../public/audio-drum-input.js').Core,Input},RiffAudioDrumSetup(){}}:{})}});await until(()=>app.nodes.setlistEntries.children.length===2);await app.nodes.setlistEntries.children[1].click();await app.radios.difficulty.find(n=>n.value==='expert').emit('change');await app.nodes.playButton.click();await until(()=>app.nodes.playText.textContent==='RESTART TRACK');const music=app.sources.find(n=>n.duration===16);return {app,music,input};
}
test('Play Track triggers copied samples throughout the song, retains scoring, and pauses tails',async()=>{
 const {app,music}=await gameRig(),before=JSON.stringify(app.savedSongs.get(id));app.tick(music.when+1);await app.key('keydown','KeyD');await app.key('keydown','KeyD');await app.key('keyup','KeyD');app.tick(music.when+1.1);assert.equal(app.nodes.score.textContent,'000,100');assert.equal(app.sources.length,2);const sample=app.sources[1];assert.ok(sample.buffer.duration<.3);assert.equal(music.playbackRate.value,1);assert.equal(JSON.stringify(app.savedSongs.get(id)),before);await app.nodes.pauseButton.click();assert.equal(sample.stopped,true);assert.equal(music.stopped,undefined);
});
test('disabled samples, other instruments, mute and real audio kits never add copied strikes',async()=>{
 for(const options of [{enabled:false},{part:'guitar'},{audio:true},{}]){const {app,music}=await gameRig(options);app.tick(music.when+1);if(!Object.keys(options).length){app.nodes.volume.value='0';await app.nodes.volume.emit('input');}await app.key('keydown','KeyD');await app.key('keyup','KeyD');assert.equal(app.sources.length,1);}
});
test('Add a Song → actual recording → Add to setlist → Play Track retains copied sounds and the exact uploaded audio',async()=>{
 let mount;const audio=recording(),app=setup({audioSamples:audio.pcm,browserOverrides:{RiffSongDrumSounds:Sounds,RiffChartEditor:{mount:options=>{mount=options;return {open(){app.nodes.chartEditorDialog.open=true;},suspend(){}};}}}}),n=app.nodes;
 await n.addSongButton.click();n.addSongPart.value='drums';n.addChartMethod.value='record';await n.addChartMethod.emit('change');n.addCopyDrumSounds.checked=true;n.addSongFile.files=[{name:'our band.wav',type:'audio/wav',size:4,arrayBuffer:async()=>Uint8Array.from([12,2,3,4]).buffer}];await n.addSongFile.emit('change');await n.confirmAddSong.click();const owner=mount.getContext().song;
 const take=editorSetup({initialSong:owner,audioBuffer:audio.buffer,browserOverrides:{RiffSongDrumSounds:Sounds},applySaved:result=>mount.apply({...result,owner:mount.getContext().song}),onAddedToSetlist:()=>{n.chartEditorDialog.close();mount.onAddedToSetlist();}}),e=take.nodes;take.editor.open({mode:'record'});e.editorRecordCountIn.value='0';e.editorAutoPreviewTake.checked=false;await e.editorRecordStart.emit('click');take.advance(1.08);await take.key('keydown','KeyD');await take.key('keyup','KeyD');take.advance(.4);await e.editorRecordStop.emit('click');await e.editorAddToSetlist.emit('click');
 assert.equal(take.saved.length,1);assert.equal(app.savedSongs.size,1);const saved=[...app.savedSongs.values()][0];assert.equal(saved.quality.songDrumSounds.enabled,true);assert.ok(saved.quality.songDrumSounds.voices.snare);assert.deepEqual([...new Uint8Array(await saved.audioBlob.arrayBuffer())],[12,2,3,4]);assert.equal(n.chartEditorDialog.open,false);
 await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const music=app.sources.findLast(node=>node.buffer?.duration===16);app.tick(music.when+1);await app.key('keydown','KeyD');await app.key('keyup','KeyD');app.tick(music.when+1.1);assert.equal(n.score.textContent,'000,100');assert.ok(app.sources.at(-1).buffer.duration<.3);assert.deepEqual(app.requests,[]);
});
