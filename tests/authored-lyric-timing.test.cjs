const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const Lyrics=require('../public/vocal-lyrics.js'),M=require('../public/midi-chart.js'),X=require('../public/chart-exchange.js'),C=require('../public/community-charts.js'),D=require('../public/chart-difficulties.js'),P=require('../public/public-demos.js'),L=require('../public/song-library.js'),F=require('./helpers/community-fixture.cjs');
const words='one two three four five six seven eight nine ten eleven twelve'.split(' ');
const sourceGuide=()=>Lyrics.fromChart({end:16,syllables:words.map((text,i)=>({text,time:2+i*.5,end:2.3+i*.5})),boundaries:[{time:1},{time:5},{time:8}]});
const reference=()=>Lyrics.timingReference(sourceGuide(),{duration:16,sourceMd5:'a'.repeat(32),chartSha256:'c'.repeat(64)});
const guide=()=>Lyrics.fromText('[00:00]'+words.slice(0,6).join(' ')+'\n[00:03]'+words.slice(6).join(' '),{end:16,source:'lrclib',sourceUrl:'https://lrclib.net/api/get/123'});
function chartMidi(){return F.midi([{name:'TEMPO',events:[{tick:0,data:F.meta(81,[7,161,32])},{tick:1920,data:F.meta(81,[15,66,64])}]},{name:'PART GUITAR',notes:[{tick:960,code:96,length:120}]},{name:'PART VOCALS',notes:[{tick:900,code:105,length:1020},{tick:900,code:106,length:1020},{tick:2400,code:105,length:960},...words.map((text,i)=>({tick:960+i*120,code:60+i%5,length:100}))],events:[{tick:0,data:F.meta(1,'[play]')},{tick:960,data:F.meta(5,'My')},{tick:1080,data:F.meta(1,'or-')},{tick:1200,data:F.meta(5,'igi-')},{tick:1320,data:F.meta(5,'nal')},{tick:2400,data:F.meta(5,'words')},{tick:2400,data:F.meta(1,'words')},{tick:2640,data:F.meta(5,'continue')}]}]);}
test('MIDI lyric starts and ends follow authored tempo changes, delay and actual syllables, independently of the selected instrument',()=>{
 const a=M.parse(chartMidi(),{part:'vocals',shiftMs:250}),b=M.parse(chartMidi(),{part:'guitar',shiftMs:250}),g=a.vocalLyrics;
 assert.equal(g.source,'chart');assert.deepEqual(g.cues,[{time:1.25,text:'My original'},{time:2.25,text:''},{time:3.25,text:'words continue'},{time:5.25,text:''}]);assert.deepEqual(b.vocalLyrics,g);assert.equal(a.charts.vocals.expert[0].time,1.25);assert.equal(g.wordCues[1].text,'original');assert.equal(g.wordCues[1].time,1.375);assert.equal(b.charts.guitar.expert.length,1);assert.ok(!b.charts.vocals);
 const all=M.parseAll(chartMidi(),{shiftMs:250});assert.deepEqual(all.vocalLyrics,g);assert.ok(all.charts.guitar&&all.charts.vocals);
});
test('chart global lyric events retain their own phrase times and do not fabricate a Vocal note chart',()=>{
 const text='[Song]\n{\n Resolution = 480\n Offset = 0.2\n}\n[SyncTrack]\n{\n 0 = B 120000\n 1920 = B 60000\n}\n[Events]\n{\n 0 = E "phrase_start"\n 480 = E "lyric First"\n 960 = E "lyric words"\n 1440 = E "phrase_end"\n 1920 = E "phrase_start"\n 2400 = E "lyric Another"\n 2880 = E "lyric phrase"\n 3360 = E "phrase_end"\n}\n[ExpertSingle]\n{\n 480 = N 0 240\n}';
 const p=X.parse(text,{shiftMs:50});assert.deepEqual(p.vocalLyrics.cues,[{time:.75,text:'First words'},{time:1.75,text:''},{time:3.25,text:'Another phrase'},{time:5.25,text:''}]);assert.equal(p.charts.guitar.expert[0].time,.75);assert.ok(!p.charts.vocals);
});
test('ambiguous lyrics, oversized input and control metadata cannot invent sung timing or alter note charts',()=>{
 assert.equal(Lyrics.fromChart({syllables:[{time:1,text:'one'},{time:1,text:'different'}]}),null);assert.equal(Lyrics.fromChart({syllables:[{time:NaN,text:'one'}]}),null);assert.equal(Lyrics.fromChart({syllables:[{time:1,text:'[play]'}]}),null);
 assert.equal(Lyrics.fromChart({syllables:[{time:-2,text:'[play]'},{time:2,text:'hello'}]}).cues[0].time,2);
 const data=F.midi([{name:'PART VOCALS',notes:[{tick:960,code:60,length:120}],events:[{tick:960,data:F.meta(5,'one')},{tick:960,data:F.meta(5,'different')}]}]);assert.equal(M.parse(data,{part:'vocals'}).vocalLyrics,undefined);assert.equal(M.parse(data,{part:'vocals'}).charts.vocals.expert.length,1);
});
test('public timing references contain fingerprints and actual word times while fetched lyric text stays runtime data',()=>{
 const r=reference(),before=JSON.stringify(r),g=guide(),aligned=Lyrics.alignToChart(g,r,16);
 assert.ok(r.words.every(word=>typeof word.key==='string'&&!('text'in word)));assert.ok(!JSON.stringify(r).includes('one two'));assert.equal(aligned.source,'chart');assert.equal(aligned.timing,'synced');assert.deepEqual(aligned.cues.filter(c=>c.text).map(c=>c.time),[2,5]);assert.equal(aligned.sourceUrl,g.sourceUrl);assert.equal(JSON.stringify(r),before);assert.equal(g.cues[0].time,0);
});
test('word variants and unmatched lines are explicitly estimated and weak or different recordings cannot be re-timed',()=>{
 const r=reference(),changed=Lyrics.fromText('[00:00]one two three four five six\n[00:02]ah\n[00:03]seven eight nine ten eleven twelve',{end:16,source:'lrclib'}),aligned=Lyrics.alignToChart(changed,r,16);assert.equal(aligned.timing,'estimated');assert.deepEqual(aligned.cues.filter(c=>c.text).map(c=>c.time),[2,4,5]);
 assert.equal(Lyrics.alignToChart(guide(),r,17),null);assert.equal(Lyrics.alignToChart(Lyrics.fromText('This is a different recording with entirely different words and timings'),r,16),null);assert.equal(Lyrics.alignToChart(guide(),{...r,words:[...r.words].reverse()},16),null);assert.equal(Lyrics.alignToChart(guide(),{...r,words:r.words.map(word=>({...word,end:NaN}))},16),null);
 const huge={...r,words:Array.from({length:12000},()=>({...r.words[0]}))};assert.equal(Lyrics.alignToChart(Lyrics.fromText(Array(200).fill('one').join(' ')),huge,16),null);
});
test('a saved public demo upgrades matching external lyric times while manual words, timing edits and other recordings are preserved',()=>{
 const id='b'.repeat(64),entry={id,title:'Original',musicEnd:16,charts:{vocals:{}},vocalLyricTiming:reference()},api=P.create([entry]),song={id,musicEnd:16,quality:{vocalLyrics:guide()}};
 const fixed=api.upgradeLyrics(song);assert.equal(fixed.quality.vocalLyrics.cues[0].time,2);assert.equal(song.quality.vocalLyrics.cues[0].time,0);assert.equal(api.upgradeLyrics(fixed),fixed);
 for(const quality of [{vocalLyrics:Lyrics.fromText('[00:01]My edited words')},{vocalLyrics:guide(),lyricTimingEdited:true},{vocalLyrics:Lyrics.fromText('[00:01]My sung words',{source:'recognized'})}]){const record={...song,quality};assert.deepEqual(api.upgradeLyrics(record).quality.vocalLyrics,quality.vocalLyrics);}
 assert.equal(api.upgradeLyrics({...song,id:'d'.repeat(64)}).quality.vocalLyrics.cues[0].time,0);assert.equal(api.upgradeLyrics({...song,musicEnd:17}).quality.vocalLyrics.cues[0].time,0);
});
test('all six Vocal demos carry matching source receipts and bounded timing references without bundled lyric text',()=>{
 const catalog=require('../public/demo-catalog.js').filter(entry=>entry.charts.vocals);assert.equal(catalog.length,6);
 for(const entry of catalog){const record=JSON.parse(fs.readFileSync(require.resolve('../public/'+entry.metadata),'utf8')),r=entry.vocalLyricTiming;assert.deepEqual(record.quality.vocalLyricTiming,r);assert.equal(r.sourceMd5,record.quality.packageAudio.sourceMd5);assert.equal(r.sourceMd5,record.quality.communityReferences.vocals.md5);assert.match(r.chartSha256,/^[a-f0-9]{64}$/);assert.equal(r.duration,record.musicEnd);assert.ok(r.words.length>100);assert.ok(r.words.every((word,i)=>!('text'in word)&&word.time>=0&&word.time<=record.musicEnd&&(!i||word.time>=r.words[i-1].time)&&(!word.end||word.end>=word.time&&word.end<=record.musicEnd)));assert.equal(record.quality.vocalLyrics,undefined);}
});
test('community Vocal lyrics receive only their own verified recording shift along with the Vocal notes',async()=>{
 const midi=F.midi([{name:'PART VOCALS',notes:words.map((text,i)=>({tick:3840+i*240,code:60+i%5,length:200})),events:words.map((text,i)=>({tick:3840+i*240,data:F.meta(5,text)}))}]),net=F.network({container:F.sng(midi)});
 const result=await C.lookup({filename:'Fixture Artist - Fixture Song.wav',duration:16,parts:['vocals'],enabled:true,fetcher:net.fetcher,requireAudioMatch:true,alignAudio:async()=>({vocals:{status:'aligned',referenceInstrument:'vocals',shiftSeconds:-2,referenceFiles:['vocals.opus']}})});
 assert.ok(result.charts.vocals);assert.equal(result.charts.vocals.expert[0].time,2);assert.equal(result.vocalLyrics.cues[0].time,2);assert.equal(result.vocalLyrics.source,'chart');
});
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
test('manual MIDI imports carry authored lyrics through play, setlist save and backup without requesting external words',async()=>{
 const app=setup({chartFixture:[],browserOverrides:{RiffVocalLyrics:Lyrics,fetch:()=>{throw Error('Authored words must not trigger lookup');}}}),n=app.nodes;await app.upload('Original.wav');await until(()=>!n.saveCurrentButton.disabled&&app.savedSongs.size===1);const original=[...app.savedSongs.values()][0],audio=await original.audioBlob.text();
 await n.chartFilesButton.click();const bytes=chartMidi();n.authoredChartFile.files=[{name:'notes.mid',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}];n.chartAudioMode.value='current';n.chartShift.value='250';await n.reviewChartButton.click();assert.equal(n.loadChartButton.disabled,false);await n.loadChartButton.click();await until(()=>!n.saveCurrentButton.disabled);const saved=[...app.savedSongs.values()][0];assert.equal(saved.quality.vocalLyrics.source,'chart');assert.equal(saved.quality.vocalLyrics.cues[0].time,1.25);assert.equal(await saved.audioBlob.text(),audio);assert.equal((await L.unpack(L.pack(saved))).quality.vocalLyrics.cues[0].time,1.25);
 await app.radios.instrument.find(input=>input.value==='vocals').emit('change');await n.playButton.click();await until(()=>app.sources.length);app.tick(app.sources.at(-1).when+1.35);assert.equal(n.stageVocalLyricsCurrent.textContent,'My original');
});
