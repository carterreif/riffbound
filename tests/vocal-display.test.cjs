const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const Lyrics=require('../public/vocal-lyrics.js'),D=require('../public/chart-difficulties.js');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
const text='[00:00]Our opening words\n[00:02]Our second phrase\n[00:04]\n[00:06]Our opening words\n[00:08]The final phrase';
async function rig({lyrics=text,enabled=true,display='highway',...options}={}){
 const notes=[{time:1,lane:0,duration:0,pitch:60},{time:3,lane:1,duration:.3,pitch:62}],song={id:'a'.repeat(64),title:'Original song',filename:'Original.wav',instrument:'vocals',musicEnd:16,duration:16.8,bpm:120,beat:.5,waveform:[0,.5,1,.5],charts:Object.fromEntries(['guitar','drums','bass','vocals'].map(part=>[part,D.build(notes,part,.5)])),audioBlob:new Blob([new Uint8Array([1,2,3])],{type:'audio/wav'}),quality:{...(lyrics===null?{}:{vocalLyrics:Lyrics.fromText(lyrics,{end:16,enabled})})}};
 const app=setup({savedSongs:new Map([[song.id,song]]),chartFixture:[],preferences:{vocalDisplay:display},...options,browserOverrides:{RiffVocalLyrics:Lyrics,...options.browserOverrides}});
 await until(()=>app.nodes.setlistEntries.children.length===2);await app.nodes.setlistEntries.children[1].click();
 const n=app.nodes,choose=async value=>{n.vocalDisplay.value=value;await n.vocalDisplay.emit('change');},play=async()=>{await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');return app.sources.at(-1).when;};
 return {app,n,song,choose,play};
}
test('Highway remains the default, and both lyric displays remove only the Vocal highway',async()=>{
 const {app,n,choose}=await rig();assert.equal(n.vocalDisplay.value,'highway');assert.equal(n.highway['aria-hidden'],'false');assert.equal(n.stageVocalLyricsCurrent.textContent,'Our opening words');
 await choose('lyrics');assert.equal(app.body.classList.contains('vocal-lyrics-view'),true);assert.equal(n.highway['aria-hidden'],'true');assert.equal(n.stageLyricsScroll.hidden,true);assert.equal(n.stageVocalLyricsCurrent.hidden,true);assert.equal(n.stageLyricsPhrase.hidden,false);assert.deepEqual(n.stageLyricsPhrase.children.map(row=>row.textContent),['Our opening words','Our second phrase']);
 await choose('scrolling');assert.equal(n.stageLyricsScroll.hidden,false);assert.equal(n.stageLyricsScroll.children.length,5);assert.equal(n.stageVocalLyricsCurrent.hidden,true);assert.equal(n.stageLyricsScroll.children[0]['aria-current'],'true');
 await app.radios.instrument.find(input=>input.value==='drums').emit('change');assert.equal(app.body.classList.contains('vocal-lyrics-view'),false);assert.equal(n.highway['aria-hidden'],'false');assert.equal(n.stageVocalLyrics.hidden,true);assert.equal(n.vocalMicSettings.hidden,true);
 await app.radios.instrument.find(input=>input.value==='vocals').emit('change');assert.equal(n.vocalDisplay.value,'scrolling');assert.equal(app.body.classList.contains('vocal-lyrics-view'),true);
});
test('the chosen display survives preferences reload and invalid values fall back to Highway',async()=>{
 const r=await rig();await r.choose('lyrics');const preference=JSON.parse(r.app.writes.filter(([key])=>key==='riffbound-preferences-v1').at(-1)[1]);assert.equal(preference.vocalDisplay,'lyrics');
 const fresh=await rig({preferences:preference});assert.equal(fresh.n.vocalDisplay.value,'lyrics');assert.equal(fresh.n.highway['aria-hidden'],'true');const invalid=await rig({display:'bogus'});assert.equal(invalid.n.vocalDisplay.value,'highway');
});
test('timed scrolling highlights repeated phrases by cue and centers inside its own viewport',async()=>{
 const r=await rig({display:'scrolling'}),scroller=r.n.stageLyricsScroll,scrolls=[];scroller.clientHeight=240;scroller.scrollTo=value=>{scrolls.push(value);scroller.scrollTop=value.top;};
 scroller.children.forEach((row,index)=>{row.offsetTop=120+index*60;row.offsetHeight=40;});const start=await r.play();r.app.tick(start+2.1);
 assert.equal(scroller.children[0]['aria-current'],'false');assert.equal(scroller.children[1]['aria-current'],'true');assert.equal(scrolls.at(-1).top,80);assert.equal(scrolls.at(-1).behavior,'smooth');assert.equal(scroller.style['--lyrics-edge'],'120px');
 r.app.tick(start+4.1);assert.equal(scroller.children[2]['aria-current'],'true');assert.equal(scroller.children[2].textContent,'♪');r.app.tick(start+6.1);assert.equal(scroller.children[3]['aria-current'],'true');assert.equal(scroller.children[0]['aria-current'],'false');assert.equal(scrolls.at(-1).top,200);
});
test('display changes during play keep the audio source, clock and score intact',async()=>{
 const r=await rig(),before=JSON.stringify(r.app.savedSongs.get(r.song.id)),start=await r.play();r.app.tick(start+2.1);const source=r.app.sources.at(-1),score=r.n.score.textContent,elapsed=r.n.elapsed.textContent;
 await r.choose('scrolling');assert.equal(r.app.sources.at(-1),source);assert.equal(source.stopped,undefined);assert.equal(r.n.elapsed.textContent,elapsed);assert.equal(r.n.score.textContent,score);assert.equal(r.n.stageLyricsScroll.children[1]['aria-current'],'true');
 await r.choose('lyrics');assert.equal(r.n.stageVocalLyricsCurrent.textContent,'Our second phrase');await r.choose('highway');assert.equal(r.n.highway['aria-hidden'],'false');assert.equal(r.app.sources.at(-1),source);assert.equal(JSON.stringify(r.app.savedSongs.get(r.song.id)),before);
});
test('scrolling freezes on Pause, follows Resume and seeks correctly in preview',async()=>{
 const r=await rig({display:'scrolling'}),start=await r.play();r.app.tick(start+2.1);await r.n.pauseButton.click();r.app.tick(start+4.5);assert.equal(r.n.stageLyricsScroll.children[1]['aria-current'],'true');
 await r.n.pauseResume.click();await until(()=>r.n.pauseText.textContent==='Pause');r.app.tick(start+6.1);assert.equal(r.n.stageLyricsScroll.children[3]['aria-current'],'true');
 const fresh=await rig({display:'scrolling'});fresh.n.previewPosition.value='6.5';await fresh.n.previewButton.click();await until(()=>fresh.app.sources.length);fresh.app.tick(fresh.app.sources.at(-1).when+.1);assert.equal(fresh.n.stageLyricsScroll.children[3]['aria-current'],'true');
});
test('slowed and repeating practice follows the section song clock rather than wall time',async()=>{
 const r=await rig({display:'scrolling'});await r.n.practiceButton.click();r.n.loopStart.value='0';r.n.loopEnd.value='4';r.n.practiceRate.value='0.5';r.n.practiceRepeat.checked=true;await r.n.practiceLaunch.click();await until(()=>r.app.sources.length);
 const start=r.app.sources.at(-1).when;r.app.tick(start+5);assert.equal(r.n.stageLyricsScroll.children[1]['aria-current'],'true');r.app.tick(start+8.4);assert.equal(r.n.stageLyricsScroll.children[0]['aria-current'],'true');assert.equal(r.n.stageLyricsScroll.children[1]['aria-current'],'false');
});
test('plain lyrics stay untimed and can be scrolled manually without fabricated highlighting',async()=>{
 const r=await rig({display:'scrolling',lyrics:'Our first plain line\nOur next plain line'}),scrolls=[];r.n.stageLyricsScroll.scrollTo=value=>scrolls.push(value);const start=await r.play();r.app.tick(start+9);
 assert.match(r.n.stageVocalLyricsLabel.textContent,/untimed/);assert.equal(r.n.stageLyricsScroll.children.length,2);assert.ok(r.n.stageLyricsScroll.children.every(row=>row['aria-current']==='false'));assert.equal(scrolls.length,0);await r.choose('lyrics');assert.equal(r.n.stageVocalLyricsCurrent.textContent,'Our first plain line\nOur next plain line');
});
test('missing words give an add-lyrics action, while an explicit lyric display can show a guide disabled for the highway',async()=>{
 const missing=await rig({display:'lyrics',lyrics:null});assert.equal(missing.n.stageVocalLyrics.hidden,false);assert.match(missing.n.stageVocalLyricsCurrent.textContent,/No lyrics attached/);assert.equal(missing.n.stageReadLyrics.textContent,'Find / add lyrics');assert.equal(missing.n.playButton.disabled,false);await missing.n.stageReadLyrics.click();assert.equal(missing.n.lyricsDialog.open,true);
 const disabled=await rig({enabled:false});assert.equal(disabled.n.stageVocalLyrics.hidden,true);await disabled.choose('lyrics');assert.equal(disabled.n.stageVocalLyrics.hidden,false);assert.equal(disabled.n.stageVocalLyricsCurrent.textContent,'Our opening words');assert.equal(disabled.app.savedSongs.get(disabled.song.id).quality.vocalLyrics.enabled,false);
});
test('hiding and showing lyrics keeps the scroll mode and reduced motion avoids animated scrolling',async()=>{
 const r=await rig({display:'scrolling',browserOverrides:{matchMedia:query=>({matches:query.includes('prefers-reduced-motion')})}}),scrolls=[];r.n.stageLyricsScroll.scrollTo=value=>scrolls.push(value);const start=await r.play();r.app.tick(start+2.1);assert.equal(scrolls.at(-1).behavior,'auto');
 await r.n.stageVocalLyricsToggle.click();assert.equal(r.n.stageLyricsScroll.hidden,true);await r.n.stageVocalLyricsToggle.click();assert.equal(r.n.stageLyricsScroll.hidden,false);assert.equal(r.n.vocalDisplay.value,'scrolling');assert.equal(r.n.stageLyricsScroll.children[1]['aria-current'],'true');
});
test('an older cached page falls back to the highway without breaking Vocals',async()=>{
 const r=await rig({display:'lyrics',missingControls:['vocalDisplay','vocalDisplayHint','stageLyricsScroll']});assert.equal(r.n.highway['aria-hidden'],'false');assert.equal(r.n.playButton.disabled,false);assert.equal(r.n.stageVocalLyricsCurrent.textContent,'Our opening words');
});
test('short lyrics stay on one page while only the phrase being sung changes highlight',async()=>{
 const r=await rig({display:'lyrics',lyrics:'[00:02]An opening thought\n[00:03.5]Its short reply\n[00:05]A final word\n[00:07]A longer line to follow\n[00:12]'}),n=r.n,before=JSON.stringify(r.app.savedSongs.get(r.song.id)),start=await r.play(),source=r.app.sources.at(-1);
 r.app.tick(start+1);assert.equal(n.stageLyricsPhrase.hidden,true);assert.equal(n.stageVocalLyricsCurrent.textContent,'♪');
 r.app.tick(start+2.1);assert.equal(n.stageLyricsPhrase.hidden,false);assert.equal(n.stageVocalLyricsCurrent.hidden,true);const rows=n.stageLyricsPhrase.children;
 assert.deepEqual(rows.map(row=>row.textContent),['An opening thought','Its short reply','A final word']);assert.equal(rows[0]['aria-current'],'true');assert.equal(rows[1]['aria-current'],'false');assert.equal(n.stageVocalLyricsNext.textContent,'A longer line to follow');
 r.app.tick(start+3.6);assert.equal(n.stageLyricsPhrase.children,rows);assert.equal(rows[0]['aria-current'],'false');assert.equal(rows[0].classList.contains('sung'),true);assert.equal(rows[1]['aria-current'],'true');
 r.app.tick(start+5.1);assert.equal(n.stageLyricsPhrase.children,rows);assert.equal(rows[2]['aria-current'],'true');assert.equal(r.app.sources.at(-1),source);assert.equal(source.playbackRate.value,1);assert.equal(JSON.stringify(r.app.savedSongs.get(r.song.id)),before);
 r.app.tick(start+7.1);assert.equal(n.stageLyricsPhrase.hidden,true);assert.equal(n.stageVocalLyricsCurrent.hidden,false);assert.equal(n.stageVocalLyricsCurrent.textContent,'A longer line to follow');
 r.app.tick(start+12.1);assert.equal(n.stageLyricsPhrase.hidden,true);assert.equal(n.stageVocalLyricsCurrent.textContent,'♪');
});
test('readable lyric pages freeze on Pause and follow the song after Resume or a preview seek',async()=>{
 const lyrics='[00:02]Our first line\n[00:03.5]Our second line\n[00:05]Our third line\n[00:07]A longer fourth line\n[00:12]',r=await rig({display:'lyrics',lyrics}),start=await r.play();
 r.app.tick(start+3.6);const rows=r.n.stageLyricsPhrase.children;assert.equal(rows[1]['aria-current'],'true');await r.n.pauseButton.click();r.app.tick(start+4.5);assert.equal(rows[1]['aria-current'],'true');assert.equal(r.n.stageLyricsPhrase.hidden,false);
 await r.n.pauseResume.click();r.app.tick(start+5.2);assert.equal(rows[2]['aria-current'],'true');
 const preview=await rig({display:'lyrics',lyrics});preview.n.previewPosition.value='5.2';await preview.n.previewButton.click();await until(()=>preview.app.sources.length);preview.app.tick(preview.app.sources.at(-1).when+.1);assert.equal(preview.n.stageLyricsPhrase.hidden,false);assert.equal(preview.n.stageLyricsPhrase.children[2]['aria-current'],'true');
});
test('readable pages use slowed practice time and reset their highlight when the section repeats',async()=>{
 const r=await rig({display:'lyrics',lyrics:'[00:00]First short phrase\n[00:01.5]Next short phrase\n[00:03]Last short phrase\n[00:05]Another longer line\n[00:12]'});await r.n.practiceButton.click();r.n.loopStart.value='0';r.n.loopEnd.value='5';r.n.practiceRate.value='.5';r.n.practiceRepeat.checked=true;await r.n.practiceLaunch.click();await until(()=>r.app.sources.length);const start=r.app.sources.at(-1).when;
 r.app.tick(start+3.2);assert.equal(r.n.stageLyricsPhrase.children[1]['aria-current'],'true');r.app.tick(start+6.2);assert.equal(r.n.stageLyricsPhrase.children[2]['aria-current'],'true');r.app.tick(start+10.2);assert.equal(r.n.stageLyricsPhrase.children[0]['aria-current'],'true');assert.ok(r.n.stageLyricsPhrase.children.every(row=>!row.classList.contains('sung')));
});
test('older lyric-only pages without the phrase container keep their individual-line display',async()=>{
 const r=await rig({display:'lyrics',missingControls:['stageLyricsPhrase']}),start=await r.play();r.app.tick(start+2.1);assert.equal(r.n.stageVocalLyricsCurrent.hidden,false);assert.equal(r.n.stageVocalLyricsCurrent.textContent,'Our second phrase');
});
