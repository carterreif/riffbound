const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const Lyrics=require('../public/vocal-lyrics.js'),Library=require('../public/song-library.js'),D=require('../public/chart-difficulties.js');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
const words='[00:00]An original opening line\n[00:02]Another original line';
const response=(text=words,status=200)=>({ok:status===200,json:async()=>status===200?{syncedLyrics:text,sourceUrl:'https://lrclib.net/api/get/123'}:{error:'No matching lyrics'}});
function record(id='a',quality={}){
 const notes=[{time:1,lane:0,duration:0,pitch:60},{time:3,lane:1,duration:.3,pitch:62}];
 return {id:id.repeat(64),title:'Original '+id,filename:'Original '+id+'.wav',instrument:'guitar',musicEnd:16,duration:16.8,bpm:120,beat:.5,waveform:[0,.5,1,.5],charts:Object.fromEntries(['guitar','drums','bass','vocals'].map(part=>[part,D.build(notes,part,.5)])),audioBlob:new Blob([new Uint8Array([1,2,3])],{type:'audio/wav'}),quality:{lookupIdentity:{title:'Original '+id,artist:'Example Band'},...quality}};
}
async function rig({records=[record()],fetcher=async()=>response(),...options}={}){
 const savedSongs=new Map(records.map(r=>[r.id,r])),calls=[];
 const app=setup({savedSongs,chartFixture:[],...options,browserOverrides:{RiffVocalLyrics:Lyrics,fetch:async(...args)=>{calls.push(args);return fetcher(...args);},...options.browserOverrides}});
 await until(()=>app.nodes.setlistEntries.children.length===records.length+1);
 const select=async id=>{const entry=app.nodes.setlistEntries.children.find(button=>button.dataset.songId===id);assert.ok(entry);await entry.click();};
 await select(records[0].id);return {app,n:app.nodes,calls,select,record:records[0]};
}
test('automatic lyrics attach for any instrument, preserve audio/charts, survive a Riffpack and reopen offline',async()=>{
 const r=await rig(),{app,n}=r;await until(()=>app.savedSongs.get(r.record.id).quality.vocalLyrics&&!n.saveCurrentButton.disabled);
 const saved=app.savedSongs.get(r.record.id),query=new URL(r.calls[0][0],'https://riffbound.example').searchParams;assert.equal(r.calls.length,1);assert.equal(query.get('title'),'Original a');assert.equal(query.get('artist'),'Example Band');assert.equal(query.get('duration'),'16');
 assert.equal(saved.quality.vocalLyrics.text,words);assert.equal(await saved.audioBlob.text(),await r.record.audioBlob.text());assert.deepEqual(saved.charts,Library.validate(r.record).charts);assert.equal(n.stageVocalLyrics.hidden,true);
 await n.readLyricsButton.click();assert.equal(n.lyricsDialog.open,true);assert.equal(n.lyricsFullText.textContent,'An original opening line\nAnother original line');assert.equal(n.lyricsReaderSource.href,'https://lrclib.net/api/get/123');assert.match(n.lyricsReaderStatus.textContent,/included/);assert.equal(app.updateSafety.canReload(),false);await n.lyricsClose.click();
 assert.equal((await Library.unpack(await Library.pack(saved))).quality.vocalLyrics.text,words);
 const fresh=await rig({records:[saved],fetcher:()=>{throw Error('must use saved words');}});await fresh.n.readLyricsButton.click();assert.equal(fresh.calls.length,0);assert.equal(fresh.n.lyricsFullText.textContent,n.lyricsFullText.textContent);
});
test('a new audio upload with title and artist receives lyrics after its first setlist save',async()=>{
 const calls=[],app=setup({chartFixture:[{time:1,lane:0,duration:0}],browserOverrides:{RiffVocalLyrics:Lyrics,fetch:async url=>{calls.push(url);return response();}}});
 app.nodes.addLookupTitle.value='Original recording';app.nodes.addLookupArtist.value='Example Band';await app.upload('my-band.wav');
 await until(()=>[...app.savedSongs.values()][0]?.quality?.vocalLyrics&&!app.nodes.saveCurrentButton.disabled);
 const saved=[...app.savedSongs.values()][0];assert.equal(calls.length,1);assert.equal(saved.quality.vocalLyrics.text,words);assert.equal(saved.charts.guitar.expert[0].time,1);assert.equal(saved.audioBlob.size,4);assert.equal(app.nodes.playButton.disabled,false);
});
test('attached lyrics follow the Vocal song clock and Read all pauses to show the full song',async()=>{
 const r=await rig(),{app,n}=r;await until(()=>app.savedSongs.get(r.record.id).quality.vocalLyrics&&!n.saveCurrentButton.disabled);
 await app.radios.instrument.find(input=>input.value==='vocals').emit('change');await until(()=>!n.saveCurrentButton.disabled);await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');app.tick(app.sources.at(-1).when+2.1);
 assert.equal(n.stageVocalLyrics.hidden,false);assert.equal(n.stageVocalLyricsCurrent.textContent,'Another original line');await n.stageReadLyrics.click();assert.equal(n.lyricsDialog.open,true);assert.equal(n.pauseText.textContent,'Resume');assert.match(n.lyricsFullText.textContent,/opening line\nAnother/);
});
test('manual corrections and a disabled lyric guide are kept without another request',async()=>{
 const original=record('a',{vocalLyrics:Lyrics.fromText('My corrected words',{enabled:false})}),r=await rig({records:[original]});await r.n.readLyricsButton.click();
 assert.equal(r.calls.length,0);assert.equal(r.n.lyricsFullText.textContent,'My corrected words');assert.equal(r.n.lyricsShowHighway.checked,false);assert.equal(r.app.savedSongs.get(original.id).quality.vocalLyrics.enabled,false);
});
test('failed lookup tries once, leaves Play available and allows plain lyrics to be saved',async()=>{
 const r=await rig({fetcher:async()=>response('',404)});await until(()=>r.n.songLyricsStatus.textContent.includes('No matching lyrics'));assert.equal(r.n.playButton.disabled,false);
 await r.app.radios.instrument.find(input=>input.value==='drums').emit('change');await until(()=>!r.n.saveCurrentButton.disabled);assert.equal(r.calls.length,1);
 await r.n.readLyricsButton.click();r.n.lyricsEditText.value='My own plain words\nThe next line';await r.n.lyricsEditText.emit('input');await r.n.lyricsSave.click();
 assert.match(r.n.lyricsEditStatus.textContent,/saved/);assert.match(r.n.lyricsTimingHint.textContent,/untimed/);assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics.source,'manual');assert.equal(r.calls.length,1);
});
test('a response for the previous song is canceled and cannot attach to the next song',async()=>{
 let finish;const r=await rig({records:[record('a'),record('b')],fetcher:url=>url.includes('Original+a')?new Promise(resolve=>finish=resolve):Promise.resolve(response('[00:00]Second song words'))});
 await r.select('b'.repeat(64));await until(()=>r.app.savedSongs.get('b'.repeat(64)).quality.vocalLyrics);finish(response('[00:00]Wrong song words'));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(r.calls[0][1].signal.aborted,true);assert.equal(r.app.savedSongs.get('a'.repeat(64)).quality.vocalLyrics,undefined);assert.equal(r.app.savedSongs.get('b'.repeat(64)).quality.vocalLyrics.plainText,'Second song words');
});
test('automatic attachment waits for an open chart editor, preserving the editor owner',async()=>{
 let finish;const r=await rig({fetcher:()=>new Promise(resolve=>finish=resolve)});r.n.chartEditorDialog.open=true;finish(response());await new Promise(resolve=>setImmediate(resolve));assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics,undefined);
 r.n.chartEditorDialog.open=false;await r.n.chartEditorDialog.emit('close');await until(()=>r.app.savedSongs.get(r.record.id).quality.vocalLyrics);assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics.text,words);
});
test('lyrics wait for an existing setlist save, so its older snapshot cannot overwrite the words',async()=>{
 let finish,release,r,writes=0;
 r=await rig({fetcher:()=>new Promise(resolve=>finish=resolve),libraryOverrides:{save:async value=>{if(++writes===1)await new Promise(resolve=>release=resolve);r.app.savedSongs.set(value.id,{...Library.metadata(value),audioBlob:value.audioBlob});}}});
 const saving=r.n.saveCurrentButton.click();await until(()=>release);finish(response());await new Promise(resolve=>setImmediate(resolve));assert.equal(writes,1);assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics,undefined);
 release();await saving;await until(()=>r.app.savedSongs.get(r.record.id).quality.vocalLyrics&&!r.n.saveCurrentButton.disabled);assert.equal(writes,2);assert.deepEqual(r.app.savedSongs.get(r.record.id).charts,Library.validate(r.record).charts);
});
test('a pending automatic result cannot overwrite words being corrected in the reader',async()=>{
 let finish;const r=await rig({fetcher:()=>new Promise(resolve=>finish=resolve)});await r.n.readLyricsButton.click();r.n.lyricsEditText.value='Corrected original words';await r.n.lyricsEditText.emit('input');finish(response());await new Promise(resolve=>setImmediate(resolve));
 assert.equal(r.n.lyricsEditText.value,'Corrected original words');assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics,undefined);await r.n.lyricsSave.click();assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics.plainText,'Corrected original words');
});
test('manual lookup stages until Save, and a failed save keeps a readable editable draft',async()=>{
 const original=record('a',{vocalLyrics:Lyrics.fromText('Existing words')}),r=await rig({records:[original],storageFailure:true});await r.n.readLyricsButton.click();await r.n.lyricsFind.click();assert.equal(r.n.lyricsEditText.value,words);assert.equal(r.app.savedSongs.get(original.id).quality.vocalLyrics.text,'Existing words');
 await r.n.lyricsSave.click();assert.match(r.n.lyricsEditStatus.textContent,/could not be saved/);assert.equal(r.n.lyricsFullText.textContent,'An original opening line\nAnother original line');assert.equal(r.n.lyricsEditText.value,words);assert.equal(r.app.savedSongs.get(original.id).quality.vocalLyrics.text,'Existing words');assert.equal(r.app.updateSafety.canReload(),false);assert.equal(r.n.playButton.disabled,false);
});
test('automatic save failure is reported and leaves the lyrics readable and song exportable',async()=>{
 const r=await rig({storageFailure:true});await until(()=>r.n.saveStatus.textContent.includes('Could not save'));assert.match(r.n.songLyricsStatus.textContent,/save this song/);assert.equal(r.n.playButton.disabled,false);assert.equal(r.n.exportCurrentButton.disabled,false);assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics,undefined);await r.n.readLyricsButton.click();assert.match(r.n.lyricsFullText.textContent,/opening line/);
});
test('songs without an artist allow pasted words, and lyrics are displayed as literal text',async()=>{
 const r=await rig({records:[record('a',{lookupIdentity:{title:'Original',artist:''}})]});assert.equal(r.calls.length,0);await r.n.readLyricsButton.click();r.n.lyricsEditText.value='<img src=x onerror=alert(1)>\nMy own line';await r.n.lyricsEditText.emit('input');await r.n.lyricsSave.click();
 assert.equal(r.n.lyricsFullText.innerHTML,'');assert.equal(r.n.lyricsFullText.textContent,'<img src=x onerror=alert(1)>\nMy own line');assert.equal(r.app.savedSongs.get(r.record.id).quality.vocalLyrics.plainText,r.n.lyricsFullText.textContent);
});
