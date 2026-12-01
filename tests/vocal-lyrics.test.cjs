const test=require('node:test'),assert=require('node:assert/strict'),L=require('../public/vocal-lyrics.js'),Library=require('../public/song-library.js'),D=require('../public/chart-difficulties.js');
test('timed lyrics follow the song clock, support repeated tags and offsets, and clear at empty lines',()=>{
 const data=L.fromText('[ar:Demo]\n[offset:100]\n[00:01.00][00:03.50]First line\n[00:02.00]\n[00:04.25]Second line',{end:10});
 assert.equal(data.timing,'synced');assert.deepEqual(data.cues.map(c=>c.time),[1.1,2.1,3.6,4.35]);assert.equal(L.at(data,0).current,'');assert.equal(L.at(data,1.2).current,'First line');assert.equal(L.at(data,2.2).current,'');assert.equal(L.at(data,3.7).next,'Second line');assert.equal(L.at(data,4.4).current,'Second line');
});
test('plain words remain explicitly untimed and malformed or oversized backup data is bounded',()=>{
 const text='<img src=x onerror=alert(1)>\nOriginal line',data=L.fromText(text);assert.equal(data.plainText,text);assert.equal(L.at(data,100).timing,'untimed');assert.equal(L.at(data,100).current,text);assert.throws(()=>L.fromText('x'.repeat(24001)),/24,000/);assert.equal(L.read({version:1,text:'x'.repeat(24001)}).text,'');assert.equal(L.fromText('[00:10]Late',{end:5}).cues.length,0);assert.equal(L.fromText('words',{sourceUrl:'https://evil.test'}).sourceUrl,'');
});
test('estimated word times round safely across minute boundaries',()=>{const text=L.transcriptText([{time:59.999,text:'Original line'}]);assert.equal(text,'[01:00.00]Original line');assert.equal(L.fromText(text).cues[0].time,60);});
test('display phrases retain every onset and stop at breaks, long lines and readable page limits',()=>{
 const guide=L.fromText('[00:01]First\n[00:02]Second\n[00:03]Third\n[00:04]Fourth\n[00:05]\n[00:06]A separate phrase\n[00:07]'+ 'Long words '.repeat(18)+'\n[00:08]Final phrase',{end:16}),before=JSON.stringify(guide),pages=L.displayPhrases(guide,16);
 assert.deepEqual(pages[0].lines.map(row=>row.text),['First','Second','Third']);assert.equal(pages[1].lines[0].text,'Fourth');assert.equal(pages[2].lines[0].text,'');assert.equal(pages[3].lines.length,1);assert.ok(pages.every(page=>page.lines.length<=3));assert.deepEqual(pages.flatMap(page=>page.lines.map(({index,...cue})=>cue)),guide.cues);assert.equal(JSON.stringify(guide),before);assert.deepEqual(L.displayPhrases(L.fromText('Untimed words'),16),[]);
});
test('song lyric lookup prefers timed text, falls back to plain words and preserves cancellation',async()=>{
 const signal=new AbortController().signal;let options;
 const result=await L.lookup({title:'Original',artist:'Example',duration:16,signal,fetcher:async(url,init)=>{options=init;return {ok:true,json:async()=>({syncedLyrics:'  ',plainLyrics:'Original plain words',sourceUrl:'https://lrclib.net/api/get/1'})};}});
 assert.equal(options.signal,signal);assert.equal(result.guide.timing,'untimed');assert.equal(result.guide.plainText,'Original plain words');
 const instrumental=await L.lookup({title:'Original',artist:'Example',duration:16,fetcher:async()=>({ok:true,json:async()=>({instrumental:true})})});assert.equal(instrumental.instrumental,true);
 await assert.rejects(L.lookup({title:'Original',artist:'Example',duration:16,fetcher:async()=>({ok:true,json:async()=>({})})}),/No lyrics/);
});
test('lyrics and their display option round-trip through Riffpack while audio and other parts are preserved',async()=>{
 const notes=[{lane:0,time:1,duration:.4,pitch:60}],audioBlob=new Blob(['unchanged audio bytes']),song={id:'f'.repeat(64),title:'Original',instrument:'vocals',musicEnd:15,beat:.5,bpm:120,charts:{vocals:D.build(notes,'vocals',.5),drums:D.build([{lane:0,time:2,duration:0}],'drums',.5)},quality:{vocalLyrics:L.fromText('[00:01]Original words',{enabled:false,estimated:true,source:'recognized'})},audioBlob};
 const backup=await Library.pack(song),restored=await Library.unpack(backup);assert.equal(await restored.audioBlob.text(),await audioBlob.text());assert.equal(restored.quality.vocalLyrics.enabled,false);assert.equal(restored.quality.vocalLyrics.timing,'estimated');assert.equal(L.at(restored.quality.vocalLyrics,1).current,'Original words');assert.deepEqual(restored.charts.drums,Library.validate(song).charts.drums);
});
function rig(){
 const instances=[],statuses=[],texts=[],scheduled=[],delays=[],cancelled=[];let time=10;
 class Recognition{
  constructor(){this.processLocally=false;this.starts=[];this.stops=0;this.aborts=0;instances.push(this);}
  static async available(){return 'available';}static async install(){return true;}
  start(track){this.starts.push(track);this.onstart?.();}stop(){this.stops++;}abort(){this.aborts++;}
 }
 const speech=new L.SpeechCapture({Recognition,onStatus:text=>statuses.push(text),onText:(text,interim)=>texts.push({text,interim}),schedule:(fn,delay)=>{scheduled.push(fn);delays.push(delay);return scheduled.length;},cancel:id=>cancelled.push(id)}),track={readyState:'live'};
 return {Recognition,speech,track,instances,statuses,texts,scheduled,delays,cancelled,position:()=>time,setTime:value=>time=value,result(words,{final=true,index=0}={}){const result=[{transcript:words}];result.isFinal=final;const results=[];results[index]=result;instances.at(-1).onresult({resultIndex:index,results});}};
}
test('word recognition is off until explicitly prepared, requires on-device support in local mode and uses the connected track',async()=>{
 const r=rig();assert.equal(r.instances.length,0);assert.equal(await r.speech.prepare(),true);const rec=r.instances[0];assert.equal(rec.processLocally,true);assert.equal(rec.starts.length,0);assert.equal(r.speech.start(r.track,r.position,10),true);assert.equal(rec.starts[0],r.track);rec.onspeechstart();r.setTime(12);r.result('Original words');assert.equal(r.texts.at(-1).text,'[00:10.00]Original words');r.result('Original words');assert.equal(r.speech.cues.length,1,'repeated final results are not duplicated');r.speech.dispose();assert.equal(r.speech.ready,false);assert.equal(r.speech.active,false);
});
test('final words arriving after Stop use the frozen take clock, and late results after disposal are ignored',async()=>{
 const r=rig();await r.speech.prepare();r.speech.start(r.track,r.position,10);const rec=r.instances[0];rec.onspeechstart();r.setTime(12);r.speech.stop(12);r.setTime(1);r.result('Last words');assert.equal(r.texts.at(-1).text,'[00:10.00]Last words');assert.equal(rec.stops,1);const callback=rec.onresult;r.speech.dispose();callback({resultIndex:0,results:[Object.assign([{transcript:'stale'}],{isFinal:true})]});assert.equal(r.texts.at(-1).text,'[00:10.00]Last words');
});
test('count-in words are ignored and silent intros keep listening with bounded restart backoff until stopped',async()=>{
 const r=rig();await r.speech.prepare();r.setTime(null);r.speech.start(r.track,r.position,10);const rec=r.instances[0];rec.onspeechstart();r.setTime(11);r.result('count in');assert.equal(r.speech.cues.length,0);rec.onspeechstart();r.result('temporary',{final:false});assert.equal(r.speech.cues.length,0);assert.equal(r.texts.at(-1).interim,'temporary');for(let i=0;i<8;i++){rec.onerror({error:'no-speech'});rec.onend();r.scheduled.at(-1)();}assert.equal(rec.starts.length,9);assert.equal(r.speech.active,true);assert.deepEqual(r.delays,[250,500,1000,2000,2000,2000,2000,2000]);rec.onspeechstart();r.result('Words after a long intro');assert.equal(r.speech.cues.length,1);rec.onend();const pending=r.scheduled.at(-1),starts=rec.starts.length;r.speech.stop(12);assert.ok(r.cancelled.includes(r.scheduled.length));pending();assert.equal(rec.starts.length,starts);assert.equal(r.speech.active,false);
});
test('a selected USB track never silently falls back to an unrelated system mic; system input is explicit',async()=>{
 const r=rig();await r.speech.prepare({mode:'browser'});const rec=r.instances[0];rec.start=function(...args){this.starts.push(args);if(args.length)throw TypeError('No audio-track support');this.onstart?.();};assert.equal(r.speech.start(r.track,r.position,0,{requireTrack:true}),false);assert.equal(rec.starts.length,1);assert.match(r.statuses.at(-1),/selected USB track/);assert.equal(r.scheduled.length,0);assert.equal(r.speech.start(r.track,r.position,0,{requireTrack:true,microphone:true}),true);assert.equal(rec.starts.at(-1).length,0);r.speech.dispose();
});
test('unsupported local recognition never silently switches to a remote service and cancellation prevents late preparation',async()=>{
 const r=rig();r.Recognition.available=undefined;assert.equal(await r.speech.prepare(),false);assert.equal(r.speech.ready,false);assert.match(r.statuses.at(-1),/On-device/);assert.equal(await r.speech.prepare({mode:'browser'}),true);assert.equal(r.instances.at(-1).processLocally,false);
 let resolve;r.Recognition.available=()=>new Promise(done=>resolve=done);const pending=r.speech.prepare();r.speech.dispose();resolve('available');assert.equal(await pending,false);assert.equal(r.speech.ready,false);
});
test('permission and service errors preserve pitch independence and prevent automatic restart',async()=>{
 const r=rig();await r.speech.prepare({mode:'browser'});r.speech.start(r.track,r.position);r.instances[0].onerror({error:'not-allowed'});r.instances[0].onend();assert.equal(r.scheduled.length,0);assert.equal(r.speech.active,false);assert.match(r.statuses.join(' '),/Pitch notes are kept/);
});
test('starting a speech session does not claim listening until the browser confirms start',async()=>{
 const r=rig();await r.speech.prepare();const rec=r.instances[0];rec.start=function(track){this.starts.push(track);};r.speech.start(r.track,r.position);assert.equal(r.speech.active,true);assert.equal(r.speech.listening,false);assert.match(r.statuses.at(-1),/Starting/);rec.onstart();assert.equal(r.speech.listening,true);rec.onerror({error:'no-speech'});assert.equal(r.speech.listening,false);assert.match(r.statuses.at(-1),/No words heard/);r.speech.abort();assert.equal(r.speech.listening,false);assert.equal(r.speech.active,false);
});
