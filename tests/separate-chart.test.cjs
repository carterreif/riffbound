const test=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {storage}=require('./helpers/song-storage.cjs'),D=require('../public/chart-difficulties.js'),P=require('../public/part-charts.js'),Sounds=require('../public/song-drum-sounds.js');
const plain=value=>JSON.parse(JSON.stringify(value)),parts=['guitar','drums','bass','vocals'];
function original(){const audioBlob=new Blob(['Original unchanged song audio'],{type:'audio/wav'}),id=createHash('sha256').update('Original unchanged song audio').digest('hex');return {id,title:'Normal song',instrument:'drums',musicEnd:16,bpm:120,beat:.5,waveform:[.1,.5,.2],audioBlob,charts:Object.fromEntries(parts.map(part=>[part,D.build([{lane:0,time:2,duration:0,...(part==='vocals'?{pitch:60}:{})}],part,.5)])),quality:{drumLayout:'five',lookupIdentity:{title:'Normal song',artist:'Our band'},songDrumSounds:Sounds.empty(id)}};}
for(const part of parts)test(`separate ${part} chart persists without writing over any original notes or audio`,async()=>{
 const s=storage(),L=s.library,song=original();await L.save(song);const before=plain(await L.get(song.id)),storedBefore=structuredClone(s.stores.get('audio'));
 const edited={...song,charts:{...song.charts,[part]:{...song.charts[part],easy:[{lane:1,time:4,duration:0,...(part==='vocals'?{pitch:63}:{})}]}}};
 const copy=await L.separateChart(edited,{part,level:'easy',title:'My performed '+part});await L.save(copy,{createOnly:true});const loaded=await s.fresh().get(copy.id);
 assert.notEqual(copy.id,song.id);assert.equal(copy.quality.chartCopy.sourceId,song.id);assert.equal(copy.quality.chartCopy.audioId,song.id);assert.equal(copy.quality.songDrumSounds.recordingId,copy.id);assert.equal(loaded.title,'My performed '+part);assert.equal(loaded.charts[part].easy[0].time,4);
 assert.deepEqual(plain(await L.get(song.id)),before);for(const [key,value] of storedBefore)assert.deepEqual(s.stores.get('audio').get(key),value,'the original stored bytes are never rewritten');
 for(const other of parts.filter(p=>p!==part))assert.deepEqual(plain(loaded.charts[other]),plain(L.validate(song).charts[other]));for(const level of ['medium','hard','expert'])assert.deepEqual(plain(loaded.charts[part][level]),plain(L.validate(song).charts[part][level]));assert.equal(await loaded.audioBlob.text(),await song.audioBlob.text());
 const rows=await s.fresh().list();assert.equal(rows.length,2);assert.ok(rows.find(r=>r.id===copy.id).quality.chartCopy);assert.equal(P.setlist([],rows,copy.id).length,2);
 const restored=await L.unpack(L.pack(loaded));assert.equal(restored.id,copy.id);assert.deepEqual(plain(restored.charts),plain(loaded.charts));assert.equal(await restored.audioBlob.text(),await song.audioBlob.text());
});
test('separate charts with the same song name and artist stay alongside the original; normal duplicate merging remains',async()=>{
 const s=storage(),L=s.library,song=original(),copy=await L.separateChart(song,{part:'drums',level:'expert',title:song.title});await L.save(song);await L.save(copy,{createOnly:true});const rows=await L.list();assert.equal(P.setlist([song],rows,copy.id).length,2);assert.equal(P.setlist([song],[{...song,title:'NORMAL SONG'}],song.id).length,1);
});
test('copy-only writes reject an existing ID and storage failure keeps the original intact',async()=>{
 const s=storage(),L=s.library,song=original();await L.save(song);const before=plain(await L.get(song.id));await assert.rejects(L.save({...song,title:'Must never replace'},{createOnly:true}),/already exists/);assert.deepEqual(plain(await L.get(song.id)),before);
 const copy=await L.separateChart(song,{part:'drums',level:'easy'});s.fail();await assert.rejects(L.save(copy,{createOnly:true}),/Quota/);assert.equal((await L.list()).length,1);assert.deepEqual(plain(await L.get(song.id)),before);
});
test('a copy of a copy keeps its own ID, root source and audio fingerprint through reconnect and backup',async()=>{
 const L=storage().library,song=original(),one=await L.separateChart(song,{part:'drums',level:'easy'}),two=await L.separateChart(one,{part:'bass',level:'hard'});assert.notEqual(one.id,two.id);assert.equal(two.quality.chartCopy.sourceId,song.id);
 const restored=await L.unpack(L.pack(two)),reconnected=await L.reconnectAudio(restored,song.audioBlob);assert.equal(reconnected.id,two.id);assert.equal(L.audioIdentity(reconnected),song.id);await assert.rejects(L.reconnectAudio(restored,new Blob(['wrong recording'])),/does not match/);
});
test('malformed copy identities cannot bypass backup audio checks',()=>{
 const L=storage().library,song=original();for(const chartCopy of [{version:1},{version:1,sourceId:song.id,audioId:'wrong',part:'drums',level:'easy',createdAt:0},{version:1,sourceId:song.id,audioId:song.id,part:'guitar',level:'impossible',createdAt:1}])assert.throws(()=>L.validate({...song,quality:{...song.quality,chartCopy}}),/separate chart/);
});
test('custom and copied drum samples keep exact PCM and colors on the new chart entry',async()=>{
 const L=storage().library,song=original(),rate=22050,data=Float32Array.from({length:rate*.08},(_,i)=>Math.sin(i*.1)*.5),clip=Sounds.uploaded({duration:data.length/rate,sampleRate:rate,numberOfChannels:1,getChannelData:()=>data},'My floor tom');song.quality.customDrumSounds={...Sounds.empty(song.id),voices:{floor:clip}};const copied={...clip};delete copied.uploaded;delete copied.name;song.quality.songDrumSounds={...Sounds.empty(song.id),voices:{snare:copied}};
 const before=plain(song.quality),copy=await L.separateChart(song,{part:'drums',level:'easy'}),restored=await L.unpack(L.pack(copy));for(const key of ['customDrumSounds','songDrumSounds']){assert.equal(restored.quality[key].recordingId,copy.id);assert.deepEqual(plain(restored.quality[key].voices),plain(song.quality[key].voices));}assert.deepEqual(plain(song.quality),before);
});
test('chart-only separate entries keep their ID when matching audio is attached later',async()=>{
 const L=storage().library,song=original(),copy=await L.separateChart({...song,chartOnly:true,audioBlob:null},{part:'drums',level:'easy'});assert.equal(copy.quality.chartCopy.audioId,null);const attached=await L.reconnectAudio(copy,song.audioBlob);assert.equal(attached.id,copy.id);assert.equal(attached.chartOnly,false);assert.equal(attached.quality.chartCopy.audioId,song.id);assert.doesNotThrow(()=>L.validate(attached));
});
