const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const adapter=require.resolve('./upload-flow.test.cjs'),code=fs.readFileSync(adapter,'utf8').split('\ntest(')[0];
const {setup,until}=new Function('require',code+'\nreturn {setup,until};')(createRequire(adapter));
const notes=[{time:1,lane:0,duration:0},{time:2,lane:1,duration:0}];
test('Add song shows Guitar play style only for Guitar and explains strumming',async()=>{
 const app=setup({chartFixture:notes}),n=app.nodes;
 await n.addSongButton.click();n.addSongPart.value='guitar';await n.addSongPart.emit('change');assert.equal(n.addGuitarPlayStyle.hidden,false);
 n.addGuitarMode.value='strum';await n.addGuitarMode.emit('change');assert.match(n.addGuitarModeHint.textContent,/Enter to strum/);
 for(const part of ['drums','bass','vocals','whole','original']){n.addSongPart.value=part;await n.addSongPart.emit('change');assert.equal(n.addGuitarPlayStyle.hidden,true);}
});
for(const selected of ['tap','strum'])test('Add song persists and restores '+selected+' Guitar style',async()=>{
 const app=setup({chartFixture:notes,preferences:{communityLookup:false}}),n=app.nodes;
 await app.upload('My song.wav');await until(()=>!n.saveCurrentButton.disabled);
 await n.addSongButton.click();n.addSongFile.files=[];n.addSongPart.value='guitar';n.addGuitarMode.value=selected;
 await n.confirmAddSong.click();await until(()=>!n.saveCurrentButton.disabled);
 const record=[...app.savedSongs.values()][0];assert.equal(record.quality.guitarPlayStyle,selected);assert.equal(app.radios.mode.find(x=>x.checked).value,selected);
 const fresh=setup({chartFixture:notes,savedSongs:app.savedSongs});await until(()=>fresh.nodes.setlistEntries.children.length===2);
 await fresh.nodes.setlistEntries.children.at(-1).click();assert.equal(fresh.radios.mode.find(x=>x.checked).value,selected);
});
test('new audio upload receives the selected style without altering the previous song',async()=>{
 const app=setup({chartFixture:notes,preferences:{communityLookup:false}}),n=app.nodes;
 await app.upload('First.wav');await until(()=>!n.saveCurrentButton.disabled);
 const original=[...app.savedSongs.values()][0];
 await n.addSongButton.click();n.addSongPart.value='guitar';n.addGuitarMode.value='strum';
 n.addSongFile.files=[{name:'Second.wav',size:128,type:'audio/wav',arrayBuffer:async()=>new Uint8Array([88,22,33]).buffer}];
 await n.confirmAddSong.click();await until(()=>!n.saveCurrentButton.disabled);
 const next=[...app.savedSongs.values()].find(s=>s.filename==='Second.wav');assert.ok(next);assert.equal(next.quality.guitarPlayStyle,'strum');
 assert.equal(app.savedSongs.get(original.id).quality.guitarPlayStyle,undefined);
 await app.radios.mode[0].emit('change');await until(()=>!n.saveCurrentButton.disabled);assert.equal(app.savedSongs.get(next.id).quality.guitarPlayStyle,'tap');
});
