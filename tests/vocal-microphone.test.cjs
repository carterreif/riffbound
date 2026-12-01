const test=require('node:test'),assert=require('node:assert/strict'),P=require('../public/chart-performance.js'),E=require('../public/engine.js');
const voice=midi=>({midi,confidence:.95,rms:.1});
test('microphone singing requires a stable matching pitch and timing, holds correct sustains and never scores wrong notes',()=>{
 const original=[{lane:0,time:1,duration:.4,pitch:60},{lane:1,time:2,duration:0,pitch:64}],s=new E.Session('expert','tap','vocals',{notes:original}),singer=new P.Singer();assert.equal(singer.update(s,voice(60),.9).hit,false);assert.equal(singer.update(s,voice(60),.96).hit,true);assert.equal(s.hits,1);assert.equal(singer.update(s,voice(60),1.15).lane,0);assert.equal(singer.update(s,null,1.3).lane,null);singer.update(s,voice(67),1.92);assert.equal(singer.update(s,voice(67),1.99).hit,false);assert.equal(s.hits,1);singer.update(s,voice(64),2);assert.equal(singer.update(s,voice(64),2.05).hit,true);assert.equal(s.hits,2);assert.ok(original.every(n=>n.hit===undefined),'Voice playback never rewrites source notes');
});
test('singing accepts octave equivalents and repeated same-pitch notes, rejects silence, weak confidence, missing pitch and other instruments',()=>{
 const s=new E.Session('expert','tap','vocals',{notes:[{lane:0,time:1,duration:0,pitch:60},{lane:0,time:1.2,duration:0,pitch:60}]}),singer=new P.Singer();singer.update(s,voice(72),.9);assert.equal(singer.update(s,voice(72),.96).hit,true);assert.equal(singer.update(s,voice(72),1.2).hit,true);assert.equal(s.hits,2);const absent=new E.Session('expert','tap','vocals',{notes:[{lane:0,time:1,duration:0}]});singer.reset();singer.update(absent,voice(60),.9);assert.equal(singer.update(absent,voice(60),1).hit,false);assert.equal(singer.update(absent,{midi:60,confidence:.2},1).hit,false);const drums=new E.Session('expert','tap','drums',{notes:[{lane:0,time:1,duration:0}]});singer.update(drums,voice(60),1);assert.equal(drums.hits,0);
});
test('an early matching sung sustain stays held before its exact onset instead of dropping the singer',()=>{
 const session=new E.Session('expert','tap','vocals',{notes:[{lane:0,time:1,duration:.5,pitch:60}]}),singer=new P.Singer();
 singer.update(session,voice(48),.8);assert.equal(singer.update(session,voice(48),.91).hit,true);
 for(const time of [.94,.98,1.02,1.2]){const result=singer.update(session,voice(48),time);assert.equal(result.lane,0);session.update(time,new Set([result.lane]));}
 assert.equal(session.hits,1);assert.equal(session.notes[0].held,true);assert.equal(singer.update(session,voice(50),1.25).lane,null);
});
function captureRig({devices=[{kind:'audioinput',deviceId:'internal',label:'Built-in microphone'},{kind:'audioinput',deviceId:'usb-gh',label:'Guitar Hero USB microphone'}],interrupted=false,signal=i=>.1*Math.sin(i)}={}){
 const requests=[],tracks=[],statuses=[],frames=new Map(),levels=[],pitches=[];let serial=0,disconnects=0;const node=()=>({connect(){},disconnect(){}}),context={state:'running',sampleRate:48000,destination:{},resume:async()=>{},close:async()=>{context.state='closed';},createGain:()=>({...node(),gain:{value:1}}),createMediaStreamSource:node,createAnalyser:()=>({...node(),fftSize:2048,getFloatTimeDomainData:array=>{for(let i=0;i<array.length;i++)array[i]=signal(i);}})};
 const navigator={mediaDevices:{getUserMedia:async options=>{requests.push(options);const id=options.audio.deviceId?.exact||'internal',device=devices.find(d=>d.deviceId===id),track={label:device?.label||'Default mic',readyState:'live',getSettings:()=>({deviceId:id,...(device?.groupId?{groupId:device.groupId}:{})}),stop(){this.readyState='ended';}};tracks.push(track);return {getAudioTracks:()=>[track],getTracks:()=>[track]};},enumerateDevices:async()=>devices}};
 const prior={requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame};global.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};global.cancelAnimationFrame=id=>frames.delete(id);
 const mic=new P.Microphone({navigator,createContext:()=>context,onStatus:message=>statuses.push(message),onLevel:value=>levels.push(value),onPitch:(pitch,at,measurement)=>pitches.push({pitch,at,measurement}),onDisconnect:()=>disconnects++});
 return {mic,requests,tracks,statuses,context,levels,pitches,advance(at){const pending=[...frames.entries()];for(const [id,fn]of pending){frames.delete(id);fn(at);}},get disconnects(){return disconnects;},cleanup(){mic.stop();global.requestAnimationFrame=prior.requestAnimationFrame;global.cancelAnimationFrame=prior.cancelAnimationFrame;}};
}
test('Guitar Hero preset selects the exposed USB input after permission and keeps the microphone monitor muted',async()=>{
 const r=captureRig();try{assert.equal(await r.mic.connect('',{profile:'gh-usb'}),true);assert.equal(r.requests.length,2);assert.equal(r.requests[1].audio.deviceId.exact,'usb-gh');assert.equal(r.tracks[0].readyState,'ended');assert.equal(r.mic.deviceId,'usb-gh');assert.equal(r.mic.mute.gain.value,0);assert.match(r.statuses.at(-1),/Guitar Hero/);}finally{r.cleanup();}
});
test('missing USB mic is reported honestly and its list remains available for a manual audio-input selection',async()=>{
 const r=captureRig({devices:[{kind:'audioinput',deviceId:'internal',label:'Built-in mic'}]});try{assert.equal(await r.mic.connect('',{profile:'gh-usb'}),false);assert.equal(r.mic.ready,false);assert.match(r.statuses.at(-1),/No Guitar Hero/);assert.equal(r.mic.devices.length,1);assert.equal(r.tracks[0].readyState,'ended');}finally{r.cleanup();}
});
test('phone speaker capture requests echo/noise reduction, chooses built-in audio and cleans up after an interruption',async()=>{
 const r=captureRig();try{assert.equal(await r.mic.connect('',{profile:'phone',playback:'speakers'}),true);assert.equal(r.requests[0].audio.echoCancellation,true);assert.equal(r.requests[0].audio.noiseSuppression,true);assert.equal(r.requests[0].audio.autoGainControl,false);assert.equal(r.mic.deviceId,'internal');assert.equal(r.mic.mute.gain.value,0);r.context.state='interrupted';r.context.onstatechange();assert.equal(r.mic.ready,false);assert.equal(r.disconnects,1);assert.equal(r.tracks[0].readyState,'ended');assert.match(r.statuses.at(-1),/interrupted/);assert.equal(r.levels.at(-1),0);}finally{r.cleanup();}
});
const sungTone=(i,amplitude=.006,midi=55)=>{const phase=2*Math.PI*440*2**((midi-69)/12)*i/48000;return amplitude*(Math.sin(phase)+.3*Math.sin(2*phase));};
test('quiet USB singing that moves the meter is detected without reopening capture; Normal remains selectable',async()=>{
 const r=captureRig({signal:i=>sungTone(i)});try{
  r.mic.setSensitivity('normal');await r.mic.connect('',{profile:'gh-usb'});r.advance(50);assert.ok(r.levels.at(-1)>0);assert.equal(r.pitches.at(-1).pitch,null);assert.match(P.pitchFeedback(null,r.pitches.at(-1).measurement),/quiet/);
  const context=r.mic.context,track=r.mic.audioTrack,requests=r.requests.length;r.mic.setSensitivity('automatic');r.advance(80);const detected=r.pitches.at(-1);assert.ok(Math.abs(detected.pitch.midi-55)<.1);assert.ok(detected.pitch.confidence>.9);assert.match(P.pitchFeedback(detected.pitch,detected.measurement),/Voice detected.*G3/);assert.ok(Math.abs(detected.at-(80-4096/48000*500))<.001);
  assert.equal(r.mic.context,context);assert.equal(r.mic.audioTrack,track);assert.equal(r.requests.length,requests);assert.equal(track.readyState,'live');assert.equal(r.mic.mute.gain.value,0);
  r.mic.setSensitivity('normal');r.advance(110);assert.equal(r.pitches.at(-1).pitch,null);r.mic.setSensitivity('soft');r.advance(140);assert.ok(r.pitches.at(-1).pitch);
 }finally{r.cleanup();}
});
test('very soft singing is optional and unpitched noise, silence and DC cannot become sung notes',async()=>{
 let mode='voice',seed=7;const r=captureRig({signal:i=>mode==='voice'?sungTone(i,.0019):mode==='silence'?0:mode==='dc'?.05:((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5)*.02});try{
  r.mic.setSensitivity('soft');await r.mic.connect('',{profile:'gh-usb'});r.advance(50);assert.equal(r.pitches.at(-1).pitch,null);r.mic.setSensitivity('very-soft');r.advance(80);assert.ok(Math.abs(r.pitches.at(-1).pitch.midi-55)<.1);
  for(const value of ['noise','silence','dc']){mode=value;r.advance(110+r.pitches.length*30);assert.equal(r.pitches.at(-1).pitch,null,value+' must not become a pitch');}
  assert.match(P.pitchFeedback(null,{rms:0}),/Listening/);assert.match(P.pitchFeedback(null,{rms:.1,threshold:.001}),/steady sung note/);
 }finally{r.cleanup();}
});
test('an explicitly selected USB input receives automatic quiet-voice detection; phone defaults keep their noise gate',async()=>{
 const usb=captureRig({signal:i=>sungTone(i)});try{await usb.mic.connect('usb-gh',{profile:'automatic'});usb.advance(50);assert.ok(usb.pitches.at(-1).pitch);}finally{usb.cleanup();}
 const phone=captureRig({signal:i=>sungTone(i)});try{await phone.mic.connect('internal',{profile:'phone'});phone.advance(50);assert.equal(phone.pitches.at(-1).pitch,null);phone.mic.setSensitivity('soft');phone.advance(80);assert.ok(phone.pitches.at(-1).pitch);}finally{phone.cleanup();}
});
test('headphones capture leaves the sung signal unprocessed while speakers retain echo reduction',()=>{
 const headphones=P.captureOptions('usb-gh',{profile:'gh-usb',playback:'headphones'}).audio,speakers=P.captureOptions('usb-gh',{playback:'speakers'}).audio;
 assert.equal(headphones.echoCancellation,false);assert.equal(headphones.noiseSuppression,false);assert.equal(headphones.autoGainControl,false);assert.equal(speakers.echoCancellation,true);assert.equal(speakers.noiseSuppression,true);
});
test('optional live voice output is independent of pitch detection, is bounded and is disposed on disconnect',async()=>{
 const r=captureRig({signal:i=>sungTone(i)});try{
  await r.mic.connect('usb-gh',{profile:'gh-usb',playback:'headphones'});const context=r.mic.context,track=r.mic.audioTrack,requests=r.requests.length;
  assert.equal(r.mic.monitor.gain.value,0);assert.equal(r.mic.setMonitor(.65),.65);assert.equal(r.mic.monitor.gain.value,.65);assert.equal(r.mic.mute.gain.value,0);r.advance(50);assert.ok(r.pitches.at(-1).pitch);assert.equal(r.mic.context,context);assert.equal(r.mic.audioTrack,track);assert.equal(r.requests.length,requests);
  assert.equal(r.mic.setMonitor(8),1);assert.equal(r.mic.setMonitor(NaN),0);assert.equal(r.mic.setMonitor(-1),0);r.mic.stop();assert.equal(r.mic.monitor,null);assert.equal(r.mic.setMonitor(.6),0);assert.equal(track.readyState,'ended');
 }finally{r.cleanup();}
});
test('speaker mode cannot enable a live voice output even through a stale monitoring request',async()=>{
 const r=captureRig();try{await r.mic.connect('internal',{profile:'phone',playback:'speakers'});assert.equal(r.mic.setMonitor(.6),0);assert.equal(r.mic.monitor.gain.value,0);assert.equal(r.mic.mute.gain.value,0);}finally{r.cleanup();}
});
test('native speech routing verifies the default USB input and rejects different, missing or stale input identities',async()=>{
 const cases=[
  {defaultName:'Default - Rock Band USB mic',selectedName:'Rock Band USB mic',defaultGroup:'rb',group:'rb',matches:true},
  {defaultName:'Default - Built-in microphone',selectedName:'Rock Band USB mic',defaultGroup:'internal',group:'rb',matches:false},
  {defaultName:'Default - Rock Band USB mic',selectedName:'Rock Band USB mic',defaultGroup:'other',group:'rb',matches:false},
  {defaultName:'Default - Rock Band USB mic',selectedName:'Rock Band USB mic',matches:true},
  {defaultName:'Default - Another USB microphone',selectedName:'Rock Band USB mic',matches:false},
  {selectedName:'Rock Band USB mic',matches:false}
 ];
 for(const item of cases){const devices=[{kind:'audioinput',deviceId:'usb-gh',label:item.selectedName,groupId:item.group||''},...(item.defaultName?[{kind:'audioinput',deviceId:'default',label:item.defaultName,groupId:item.defaultGroup||''}]:[])],r=captureRig({devices});try{assert.equal(r.mic.systemDefaultMatches,false);await r.mic.connect('usb-gh',{profile:'gh-usb',playback:'speakers'});assert.equal(r.mic.systemDefaultMatches,item.matches,item.defaultName);r.mic.stop();assert.equal(r.mic.systemDefaultMatches,false);}finally{r.cleanup();}}
});
