const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const Sounds=require('../public/drum-sounds.js'),D=require('../public/chart-difficulties.js'),A=require('../public/audio-drum-input.js');
const adapter=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(adapter));
test('all six original kit voices are distinct, finite, bounded one-shots with decaying tails',()=>{
 const voices=['snare','hihat','tom','cymbal','floor','kick'],data=voices.map(voice=>Sounds.sample(voice,22050)),energy=samples=>samples.reduce((sum,value)=>sum+value*value,0)/samples.length;
 for(const pcm of data){assert.ok(pcm.length>=22050*.09&&pcm.length<=22050*1.3);assert.ok(pcm.every(value=>Number.isFinite(value)&&Math.abs(value)<=.851));assert.ok(energy(pcm)>.00001);assert.ok(energy(pcm.subarray(Math.floor(pcm.length*.9)))<energy(pcm.subarray(0,Math.floor(pcm.length*.2))));}
 assert.equal(new Set(data.map(pcm=>Buffer.from(pcm.buffer).toString('base64'))).size,6);assert.deepEqual(Array.from({length:6},(_,lane)=>Sounds.voiceForLane(lane)),voices);assert.equal(Sounds.voiceForLane(3,true),'floor');assert.equal(Sounds.voiceForLane(4,true),null);assert.equal(Sounds.voiceForLane(5,true),'kick');
});
test('rapid and simultaneous hits have bounded polyphony, and stopping releases every voice',()=>{
 const nodes=[],context={state:'running',sampleRate:22050,currentTime:1,createGain:()=>({gain:{value:1},connect(){},disconnect(){}}),createBuffer:(c,n,sr)=>{const pcm=new Float32Array(n);return {duration:n/sr,getChannelData:()=>pcm};},createBufferSource(){const node={connect(){},disconnect(){this.disconnected=true;},start(when){this.when=when;},stop(){this.stopped=true;}};nodes.push(node);return node;}},kit=Sounds.create({context,output:{}});
 kit.prepare();for(let i=0;i<40;i++)kit.play(i%6);assert.equal(nodes.filter(node=>!node.stopped).length,16);assert.ok(nodes.every(node=>node.when===1));kit.stop();assert.ok(nodes.every(node=>node.stopped&&node.disconnected));context.state='suspended';assert.equal(kit.play(0),false);assert.equal(kit.play(4,true),false);kit.dispose();
});
async function rig({part='drums',layout='five',preferences={},browserOverrides={},notes=[{time:4,lane:0,duration:0}],...options}={}){
 const song={id:'9'.repeat(64),title:'Warm-up test',instrument:part,musicEnd:16,bpm:120,beat:.5,charts:{[part]:D.build(notes,part,.5)},quality:{drumLayout:layout},audioBlob:new Blob([Uint8Array.from([1,2,3])],{type:'audio/wav'})};
 const app=setup({savedSongs:new Map([[song.id,song]]),preferences,...options,browserOverrides:{RiffDrumSounds:Sounds,...browserOverrides}});await until(()=>app.nodes.setlistEntries.children.length===2);await app.nodes.setlistEntries.children[1].click();await app.radios.difficulty.find(input=>input.value==='expert').emit('change');
 const n=app.nodes,play=async()=>{await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');return app.sources.findLast(node=>node.duration===16);},hit=async code=>{await app.key('keydown',code);await app.key('keyup',code);};return {app,n,song,play,hit};
}
test('keyboard pads and kick sound during count-in and the intro without scoring or changing song timing',async()=>{
 const r=await rig(),before=JSON.stringify(r.app.savedSongs.get(r.song.id)),music=await r.play(),start=music.when;r.app.tick(start-1);
 for(const code of ['KeyD','KeyF','KeyJ','KeyK','KeyL','Space'])await r.hit(code);
 assert.deepEqual(r.app.sources.slice(1).map(node=>Math.round(node.buffer.duration*100)/100),[.25,.12,.36,1.25,.5,.42]);r.app.tick(start+1);await r.hit('KeyD');r.app.tick(start+1.1);assert.equal(r.n.score.textContent,'000,000');assert.equal(String(r.n.streak.textContent),'0');assert.notEqual(r.n.judgment.textContent,'OFF BEAT');assert.equal(music.offset,0);assert.equal(music.playbackRate.value,1);assert.equal(JSON.stringify(r.app.savedSongs.get(r.song.id)),before);
 const tails=r.app.sources.slice(1),count=r.app.sources.length;r.app.tick(start+4);assert.ok(tails.every(node=>node.stopped));await r.hit('KeyD');r.app.tick(start+4.1);assert.equal(r.n.score.textContent,'000,100');assert.equal(r.app.sources.length,count);assert.equal(music.stopped,undefined);
});
test('touch and four-lane green map to the floor tom while orange stays absent',async()=>{
 const r=await rig({layout:'four',mobile:true}),music=await r.play();r.app.tick(music.when-1);await r.app.frets[3].emit('pointerdown',{pointerId:1});await r.app.frets[3].emit('pointerup',{pointerId:1});assert.equal(r.app.sources.at(-1).buffer.duration,.5);
 const count=r.app.sources.length;await r.hit('KeyL');assert.equal(r.app.sources.length,count);await r.n.kickButton.emit('pointerdown',{pointerId:2});await r.n.kickButton.emit('pointerup',{pointerId:2});assert.equal(r.app.sources.at(-1).buffer.duration,.42);assert.equal(r.n.score.textContent,'000,000');
});
test('the first valid early hit still scores at the calibrated hit window instead of becoming a warm-up sound',async()=>{
 for(const timingOffset of [0,250,-250]){const r=await rig({preferences:{timingOffset},notes:[{time:0,lane:0,duration:0}]}),music=await r.play();r.app.tick(music.when-.05+timingOffset/1000);await r.hit('KeyD');r.app.tick(music.when+.04+timingOffset/1000);assert.equal(r.n.score.textContent,'000,100');assert.equal(r.app.sources.length,1);}
});
test('the saved toggle and mute control sound, repeated keydown does not make extra strikes, and Pause silences tails',async()=>{
 const r=await rig({preferences:{preSongDrumSounds:false}}),music=await r.play();r.app.tick(music.when-1);await r.hit('KeyD');assert.equal(r.app.sources.length,1);assert.equal(r.n.preSongDrumSounds.checked,false);
 r.n.preSongDrumSounds.checked=true;await r.n.preSongDrumSounds.emit('change');assert.equal(JSON.parse(r.app.writes.filter(([key])=>key==='riffbound-preferences-v1').at(-1)[1]).preSongDrumSounds,true);
 await r.app.key('keydown','KeyK');await r.app.key('keydown','KeyK');assert.equal(r.app.sources.length,2);await r.app.key('keyup','KeyK');const cymbal=r.app.sources[1];await r.n.pauseButton.click();assert.equal(cymbal.stopped,true);await r.hit('KeyD');assert.equal(r.app.sources.length,2);assert.equal(music.stopped,undefined);
 await r.n.pauseResume.click();r.n.volume.value='0';await r.n.volume.emit('input');await r.hit('KeyD');assert.equal(r.app.sources.length,2);r.n.volume.value='70';await r.n.volume.emit('input');await r.hit('KeyD');assert.equal(r.app.sources.length,3);
});
test('preview, other instruments and chart-editor input never start the warm-up sampler',async()=>{
 const preview=await rig();await preview.n.previewButton.click();await until(()=>preview.app.sources.length===1);preview.app.tick(preview.app.sources[0].when+1);await preview.hit('KeyD');assert.equal(preview.app.sources.length,1);
 for(const part of ['guitar','bass']){const r=await rig({part}),music=await r.play();r.app.tick(music.when-1);await r.hit('KeyD');assert.equal(r.app.sources.length,1);}
 const editor=await rig(),music=await editor.play();editor.app.tick(music.when-1);editor.n.chartEditorDialog.open=true;await editor.hit('KeyD');assert.equal(editor.app.sources.length,1);
});
test('audio-recognized real kit hits flash through the warm-up without scoring or feeding synthesized audio back',async()=>{
 let input;class Input{constructor(options){Object.assign(this,options,{enabled:true,ready:true,stream:{},level:0,context:{state:'running'}});input=this;}stop(){}}
 const r=await rig({browserOverrides:{RiffAudioDrumInput:{Core:A.Core,Input},RiffAudioDrumSetup(){}}}),music=await r.play();r.app.tick(music.when+1);input.onHit({roles:['snare','floor','kick'],at:r.app.audio.currentTime*1000,latency:0});r.app.tick(music.when+1.1);assert.match(r.n.audioDrumLiveText.textContent,/Drum warm-up/);assert.equal(r.n.score.textContent,'000,000');assert.equal(r.app.sources.length,1);
 r.app.tick(music.when+4);input.onHit({roles:['snare'],at:r.app.audio.currentTime*1000,latency:0});r.app.tick(music.when+4.1);assert.equal(r.n.score.textContent,'000,100');assert.equal(r.app.sources.length,1);
});

const controllerAdapter=require.resolve('./controller-gameplay.test.cjs'),controllerPrefix=fs.readFileSync(controllerAdapter,'utf8').split('\nfor(const layout')[0],{appRig}=new Function('require',controllerPrefix+'\nreturn {appRig};')(createRequire(controllerAdapter));
test('mapped gamepad pads and MIDI notes play the kit before the first scored note',async()=>{
 const r=appRig({notes:[{time:4,lane:0,duration:0}],browserOverrides:{RiffDrumSounds:Sounds}});await r.open();const n=r.app.nodes;await n.controllerButton.click();await r.learn('lane0',0,.1);await r.learn('kick',5,.2);n.controllerDialog.close();await n.playButton.click();await until(()=>r.app.sources.length===1);const music=r.app.sources[0];r.app.tick(music.when-1.1);r.button(0,true);r.button(5,true);r.app.tick(music.when-1);assert.equal(r.app.sources.length,3);assert.equal(n.score.textContent,'000,000');
 r.button(0,false);r.button(5,false);r.app.tick(music.when-.9);await n.pauseButton.click();await n.pauseQuit.click();await n.controllerButton.click();const port={id:'warmup-kit',name:'USB drums',manufacturer:'Test',state:'connected'};r.ports.set(port.id,port);await n.controllerEnableMidi.click();await n.controllerPreset.click();n.controllerDialog.close();await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const next=r.app.sources.findLast(node=>node.duration===16);r.app.tick(next.when-1);const count=r.app.sources.length;port.onmidimessage({data:[0x99,38,100]});port.onmidimessage({data:[0x99,36,100]});assert.equal(r.app.sources.length,count+2);assert.equal(n.score.textContent,'000,000');
});
