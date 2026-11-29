const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../public/community-charts.js'),F=require('./helpers/community-fixture.cjs'),{container}=require('./helpers/reference-container.cjs');
const identity={title:F.row.name,artist:F.row.artist},row={...F.row,notesData:{noteCounts:[],hasVocals:false}},audio=Buffer.from([1,8,9,10]),blob=()=>container({'song.opus':audio,'notes.mid':Buffer.from('invalid-notes-do-not-read')});
test('title/artist discovery can find full-song audio even without playable chart parts, without fetching note bytes',async()=>{
 const bytes=blob(),net=F.network({rows:[row],container:bytes}),r=await C.findAudio({...identity,fetcher:net.fetcher});assert.ok(r.audioContainer);assert.equal(r.duration,16);assert.equal(r.charts,undefined);assert.equal(r.imports,undefined);
 const files=[];for await(const file of C.songAudio(r.audioContainer,{fetcher:net.fetcher}))files.push(file);
 assert.deepEqual(files.map(f=>f.name),['song.opus']);assert.deepEqual(Buffer.from(files[0].data),audio);
 const header=C.sngHeader(bytes),notes=header.files.find(f=>f.name==='notes.mid');
 for(const request of net.requests.filter(r=>r.options.headers?.Range)){const [start,end]=request.options.headers.Range.match(/\d+/g).map(Number);assert.ok(end<notes.offset||start>=notes.offset+notes.length,'No note payload may be requested');}
});
test('audio discovery does not require even the presence of a chart entry',async()=>{
 const net=F.network({rows:[row],container:container({'song.opus':audio})});assert.ok((await C.findAudio({...identity,fetcher:net.fetcher})).audioContainer);
});
test('another artist, live version, or overlong song cannot donate audio to the requested song',async()=>{
 for(const changes of [{artist:'Other Artist'},{name:identity.title+' (Live)'},{song_length:901000}]){
  const net=F.network({rows:[{...row,...changes}],container:blob()}),r=await C.findAudio({...identity,fetcher:net.fetcher});assert.equal(r.audioContainer,undefined);assert.ok(net.requests.every(r=>r.url.includes('/search')));
 }
});
test('package metadata must match the exact title and artist before any audio is accepted',async()=>{
 const net=F.network({rows:[row],container:container({'song.opus':audio},{name:identity.title,artist:'Other Artist'})}),r=await C.findAudio({...identity,fetcher:net.fetcher});assert.equal(r.audioContainer,undefined);assert.match(r.attempts[0].reason,/another title or artist/);
});
test('an incomplete audio package tries another exact match without importing charts',async()=>{
 const next={...row,md5:'b'.repeat(32)},net=F.network({rows:[row,next],containers:{[row.md5]:container({'notes.mid':Buffer.from([1])}),[next.md5]:blob()}}),r=await C.findAudio({...identity,fetcher:net.fetcher});assert.equal(r.reference.md5,next.md5);assert.deepEqual(r.attempts.map(x=>x.status),['unavailable','audio']);assert.equal(r.charts,undefined);
});
test('an access-blocked package stops rather than trying alternate downloads',async()=>{
 const next={...row,md5:'b'.repeat(32)},net=F.network({rows:[row,next],containers:{[row.md5]:403,[next.md5]:blob()}}),r=await C.findAudio({...identity,fetcher:net.fetcher});assert.equal(r.audioContainer,undefined);assert.equal(net.requests.filter(r=>r.url.endsWith('.sng')).length,1);
});
test('already canceled audio discovery performs no network requests',async()=>{
 const abort=new AbortController();abort.abort();await assert.rejects(C.findAudio({...identity,signal:abort.signal,fetcher:()=>assert.fail('Canceled before search')}),/Canceled/);
});
