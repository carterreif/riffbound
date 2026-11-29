const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
const Core=require('../public/audio-drum-core.js'),API=require('../public/audio-drum-input.js'),Setup=require('../public/audio-drum-setup.js'),E=require('../public/engine.js'),L=require('../public/song-library.js');
const rate=48000;
function hit(role,amp=.6,duration=.22){let seed=81;return Float32Array.from({length:Math.floor(rate*(duration+.08))},(_,i)=>{const t=i/rate-.08;if(t<0)return 0;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1,s=f=>Math.sin(2*Math.PI*f*t),attack=Math.min(1,t/.0015);let x;
 if(role==='kick')x=(s(62)+.22*s(94))*Math.exp(-t/0.045);
 if(role==='floor')x=(s(112)+.32*s(223))*Math.exp(-t/.085);
 if(role==='tom')x=(s(265)+.32*s(421))*Math.exp(-t/.065);
 if(role==='snare')x=(.25*s(184)+.65*noise)*Math.exp(-t/.035);
 if(role==='hihat')x=(s(7100)+s(9100)+s(10800))*.28*Math.exp(-t/.02);
 if(role==='cymbal')x=(s(2400)+s(3300)+s(4900)+s(5500))*.22*Math.exp(-t/.11);
 return amp*x*attack;});}
function feed(detector,pcm,start=0){const events=[];for(let i=0;i<pcm.length;i+=128)detector.push([pcm.subarray(i,i+128)],start+i/rate,d=>{if(d.type==='onset')events.push(d);});return events;}
function train(){const templates={};for(const role of Core.ROLES){const features=[.42,.6,.78].map(a=>feed(new Core.StreamDetector(rate),hit(role,a))[0]?.feature);assert.ok(features.every(Boolean),role+' onset');templates[role]=Core.template(features);assert.ok(templates[role],role+' stable template');}return templates;}
function rig({storageData=new Map(),denied=false,delayed=false}={}){let clock=0,resolveCapture,requested=[],contexts=[],stops=0,hits=[],detections=[],changed=0;
 const port={label:'EAD50 USB audio',getSettings:()=>({deviceId:'ead-audio'}),stop:()=>stops++},stream={getTracks:()=>[port],getAudioTracks:()=>[port]},nodes=[];
 const node=()=>{const n={connect(){},disconnect(){this.disconnected=true;},gain:{value:1},port:{postMessage:data=>n.last=data}};nodes.push(n);return n;};
 const navigator={mediaDevices:{getUserMedia:async c=>{requested.push(c);if(denied)throw Object.assign(Error('denied'),{name:'NotAllowedError'});if(delayed)return new Promise(r=>resolveCapture=r);return stream;},enumerateDevices:async()=>[{kind:'audioinput',deviceId:'ead-audio',label:port.label}]}};
 const input=new API.Input({navigator,storage:{getItem:k=>storageData.get(k),setItem:(k,v)=>storageData.set(k,v)},createContext:()=>{const c={currentTime:0,audioWorklet:{addModule:async name=>assert.equal(name,'audio-drum-worklet.js')},destination:{},createMediaStreamSource:node,createGain:node,resume:async()=>{},close:async()=>{c.closed=true;}};contexts.push(c);return c;},createWorklet:(c,options)=>{assert.ok(options.threshold>=.001&&options.threshold<=.2);return node();},now:()=>clock,onHit:h=>hits.push(h),onDetection:d=>detections.push(d),onChange:()=>changed++});
 return {input,port,stream,nodes,contexts,hits,detections,requested,storageData,get stops(){return stops;},get changed(){return changed;},resolve:()=>resolveCapture(stream),time:t=>{clock=t;contexts.at(-1).currentTime=t/1000;},frame:(feature,t=0)=>{clock=t;contexts.at(-1).currentTime=t/1000;input.frame({type:'onset',feature,rms:.1,time:t/1000});}};
}
test('real PCM soundcheck distinguishes all six damped drum/cymbal timbres across playing strengths',()=>{
 const templates=train();assert.deepEqual(Core.conflicts(templates),[]);
 for(const role of Core.ROLES)for(const amp of [.36,.55,.85]){const events=feed(new Core.StreamDetector(rate),hit(role,amp));assert.equal(events.length,1,role+' ringing tail must not retrigger');assert.deepEqual(Core.recognize(events[0].feature,templates).roles,[role],role+' recognized');}
 const silent=feed(new Core.StreamDetector(rate),new Float32Array(rate));assert.equal(silent.length,0);assert.deepEqual(Core.recognize(Array(48).fill(0),templates).roles,[]);
});
test('template classifier recognizes clear mixtures and rejects ambiguous/unknown spectra without reading a song',()=>{
 const templates=train(),mix=templates.kick.map((v,i)=>v*.7+templates.cymbal[i]*.7);assert.deepEqual(Core.recognize(mix,templates,{'cymbal+kick':Core.template([mix,mix,mix])}).roles.sort(),['cymbal','kick']);
 const unknown=Array(48).fill(0);unknown[47]=1;assert.deepEqual(Core.recognize(unknown,templates).roles,[]);assert.ok(Core.conflicts({...templates,cymbal:templates.hihat}).length);
 assert.deepEqual([Core.lane('cymbal',true),Core.lane('floor',true),Core.lane('cymbal'),Core.lane('floor')],[3,3,3,4]);
});
test('continuous PCM catches rapid repeated kicks and actual mixed drum attacks without tail retriggers',()=>{
 const templates=train(),pcm=new Float32Array(rate);for(let h=0;h<8;h++){const sound=hit('kick',.6),offset=Math.round((.1+h*.09)*rate);for(let i=0;i<sound.length&&i+offset<pcm.length;i++)pcm[i+offset]+=sound[i];}
 const events=feed(new Core.StreamDetector(rate),pcm);assert.equal(events.length,8);events.forEach((event,i)=>{assert.deepEqual(Core.recognize(event.feature,templates).roles,['kick']);assert.ok(Math.abs(event.time-(.18+i*.09))<.015,'timestamps retain the attack time rather than report delivery time');});
 for(const pair of [['kick','cymbal'],['snare','hihat'],['kick','snare'],['floor','cymbal']]){const a=hit(pair[0],.55),b=hit(pair[1],.55),events=feed(new Core.StreamDetector(rate),Float32Array.from(a,(x,i)=>x+b[i]));assert.equal(events.length,1);assert.deepEqual(Core.recognize(events[0].feature,templates,{[Core.ROLES.filter(r=>pair.includes(r)).join('+')]:Core.template([events[0].feature,events[0].feature,events[0].feature])}).roles.sort(),pair.slice().sort());}
});
test('audio capture is explicit, unprocessed and muted; calibrated profiles reload without automatically capturing',async()=>{
 const r=rig();assert.equal(r.requested.length,0);await r.input.start();assert.equal(r.requested.length,1);assert.equal(r.requested[0].audio.echoCancellation,false);assert.equal(r.requested[0].audio.autoGainControl,false);assert.equal(r.input.mute.gain.value,0);assert.equal(r.input.enabled,false);
 const templates=train();r.input.calibrate();let t=1000;for(const role of Core.ROLES)for(let n=0;n<3;n++){if(r.input.calibration?.waiting)r.input.nextSound();r.frame(templates[role],t);t+=700;}assert.equal(r.input.ready,true);assert.equal(r.input.calibration,null);assert.equal(r.hits.length,0);r.input.setEnabled(true);r.frame(templates.snare,t);assert.equal(r.hits.length,1);assert.deepEqual(r.hits[0].roles,['snare']);
 const fresh=rig({storageData:r.storageData});assert.equal(fresh.requested.length,0);await fresh.input.start('ead-audio');assert.equal(fresh.input.ready,true);assert.equal(fresh.input.enabled,false);assert.deepEqual(fresh.requested[0].audio.deviceId,{exact:'ead-audio'});r.input.stop();assert.equal(r.stops,1);assert.equal(r.input.context,null);assert.equal(r.input.enabled,false);
});
test('stopping pending permission cannot reopen capture; denied permissions recover with clear state',async()=>{
 const denied=rig({denied:true});await denied.input.start();assert.match(denied.input.message,/permission was blocked/);assert.equal(denied.input.connecting,false);
 const r=rig({delayed:true}),pending=r.input.start();r.input.stop();r.resolve();await pending;assert.equal(r.input.stream,null);assert.equal(r.stops,1);assert.equal(r.contexts.length,0);
});
test('uncertain/clipped sounds, incomplete soundchecks block play; similar profiles reject ambiguous hits without disabling the entire kit',async()=>{
 const r=rig();await r.input.start();r.input.setEnabled(true);assert.equal(r.input.enabled,false);r.input.templates=train();r.input.templates.cymbal=r.input.templates.hihat;r.input.setEnabled(true);assert.equal(r.input.enabled,true);r.frame(r.input.templates.hihat,1000);assert.equal(r.hits.length,0,'ambiguous pair stays ignored');r.frame(r.input.templates.snare,2000);assert.equal(r.hits.length,1,'distinct snare still works');r.hits.length=0;
 r.input.templates=train();r.input.setEnabled(true);r.input.frame({type:'onset',feature:r.input.templates.snare,clipping:true,time:0});assert.equal(r.hits.length,0);
 r.input.calibrate('snare');r.time(23000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.match(r.input.message,/timed out/);assert.equal(r.input.enabled,false);
 const ended=r.port.onended;ended();assert.equal(r.input.stream,null);assert.match(r.input.message,/disconnected/);
});
test('soundcheck/threshold persistence ignores corrupt profiles and reports storage failures',async()=>{
 const r=rig({storageData:new Map([[API.KEY,JSON.stringify({version:1,profiles:{'ead-audio':{templates:{snare:Array(48).fill('bad')},latency:999,threshold:-1}}})]])});await r.input.start();assert.equal(r.input.ready,false);assert.equal(r.input.latency,200);assert.equal(r.input.threshold,.001);
 r.input.storage.setItem=()=>{throw Error('quota');};r.input.settings(.035,60);assert.match(r.input.storageError,/could not save/);assert.equal(r.input.node.last.type,'threshold');r.input.forget();assert.deepEqual(r.input.templates,{});
});
// Production UI and game integration, using the existing deterministic DOM/audio adapter.
const adapter=require.resolve('./upload-flow.test.cjs'),code=fs.readFileSync(adapter,'utf8').split('\ntest(')[0].replace('return {updateSafety:', 'return {document,updateSafety:'),{setup,until}=new Function('require',code+'\nreturn {setup,until};')(createRequire(adapter));
for(const layout of ['four','five'])test(`audio recognition soundcheck reaches actual ${layout}-lane gameplay and respects pause/preview/focus`,async()=>{
 let input,app,controller;const capture=rig(),Controller=require('../public/controller-input.js');class Hub extends Controller.Hub{constructor(options){super(options);controller=this;}}class Input extends API.Input{constructor(options){super({...options,navigator:capture.input.navigator,createContext:capture.input.createContext,createWorklet:capture.input.createWorklet,now:()=>((app?.audio?.currentTime||0)*1000)});input=this;}}
 const notes=[0,1,2,...(layout==='five'?[3,4]:[3]),5].map(lane=>({time:1,lane,duration:0})),record=L.validate({id:'e'.repeat(64),title:'Audio kit',artist:'Test',instrument:'drums',musicEnd:16,bpm:120,beat:.5,charts:{drums:E.Difficulties.build(notes,'drums',.5)},audioBlob:new Blob([new Uint8Array([1,2,3])]),quality:{drumLayout:layout}});record.audioBlob=new Blob([new Uint8Array([1,2,3])]);
 const events={};app=setup({savedSongs:new Map([[record.id,record]]),chartFixture:[],browserOverrides:{RiffControllerInput:{...Controller,Hub},RiffAudioDrumInput:{...API,Input},RiffAudioDrumSetup:Setup,addEventListener:(type,fn)=>(events[type]??=[]).push(fn)}});await until(()=>app.nodes.setlistEntries.children.length===2);await app.nodes.setlistEntries.children[1].click();const n=app.nodes;
 await n.controllerButton.click();assert.equal(n.controllerDialog.open,true);await n.audioDrumConnect.click();n.audioDrumSongBleed.checked=true;await n.audioDrumSongBleed.emit('change');assert.equal(input.reduceSongBleed,true);assert.match(n.audioDrumStatus.textContent,/Reconnect/);n.audioDrumSongBleed.checked=false;await n.audioDrumSongBleed.emit('change');assert.equal(input.reduceSongBleed,false);assert.equal(n.audioDrumEnabled.disabled,true);const templates=train();await n.audioDrumLearn.click();let captureTime=1;for(const role of Core.ROLES)for(let i=0;i<3;i++){if(input.calibration?.waiting)await n.audioDrumNext.click();input.now=()=>captureTime*1000;input.context.currentTime=captureTime;input.frame({type:'onset',feature:templates[role],rms:.1,time:captureTime});captureTime+=.7;}input.now=()=>app.audio.currentTime*1000;assert.equal(n.audioDrumEnabled.disabled,false);const savedCymbal=input.templates.cymbal;input.templates.cymbal=input.templates.hihat;input.onChange();assert.equal(n.audioDrumEnabled.disabled,false,'similar learned colors do not lock the checkbox');n.audioDrumEnabled.checked=true;await n.audioDrumEnabled.emit('change');assert.equal(input.enabled,true);assert.match(n.audioDrumPlayStatus.textContent,/Similar sounds/);input.templates.cymbal=savedCymbal;input.onChange();n.audioDrumCombination.value='snare+hihat+kick';await n.audioDrumLearnCombination.click();for(let i=0;i<3;i++){input.now=()=>captureTime*1000;input.context.currentTime=captureTime;input.frame({type:'onset',feature:combinedFeature(['snare','hihat','kick'],.4),rms:.1,time:captureTime});captureTime+=1;}assert.ok(input.combinations['snare+hihat+kick']);input.now=()=>app.audio.currentTime*1000;controller.setEnabled(false);await n.audioDrumPlay.click();assert.equal(input.enabled,true);await n.audioDrumBoost.click();assert.equal(input.threshold,.004);assert.equal(input.enabled,true);assert.equal(n.audioDrumGate.value,'0.004');assert.equal(input.node.last.value,.004);assert.equal(n.controllerDialog.open,false);assert.ok(input.stream,'handoff keeps the USB audio connected');await n.controllerButton.click();
 const fire=role=>{input.context.currentTime=app.audio.currentTime;input.frame({type:'onset',feature:role.includes('+')?combinedFeature(role.split('+'),.4):templates[role],time:app.audio.currentTime,rms:.1});};await n.audioDrumTestCombination.click();fire('snare+hihat+kick');assert.match(n.audioDrumLastHit.textContent,/correct/);fire('snare');assert.match(n.audioDrumLastHit.textContent,/does not match/);await n.audioDrumTestKit.click();fire('floor');assert.doesNotMatch(n.audioDrumLastHit.textContent,/Testing Red|does not match/);assert.match(n.audioDrumLastHit.textContent,/Green floor tom/);input.onChange();await n.audioDrumDiagnostic.click();assert.match(n.audioDrumDiagnosticStatus.textContent,/Diagnostic downloaded/);assert.ok(app.body.children.some(a=>a.download==='Riffbound-drum-diagnostic.json'&&a.clicked));assert.equal(n.score.textContent,'000,000','setup must never score');n.controllerDialog.close();await n.previewButton.click();await until(()=>n.previewButton.textContent.includes('Stop preview'));app.tick(app.sources.at(-1).when+1);fire('snare');assert.equal(n.score.textContent,'000,000','preview does not score audio hits');await n.previewButton.click();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);await n.pauseButton.click();fire('snare');assert.equal(n.score.textContent,'000,000','pause does not score');await n.pauseResume.click();await until(()=>n.playText.textContent==='RESTART TRACK');const resumed=app.sources.at(-1).when;app.tick(resumed+1);
 controller.onAction('lane0',true,'duplicate-midi');input.onHit({roles:['snare'],at:app.audio.currentTime*1000-400,latency:0});assert.equal(n.score.textContent,'000,000','duplicate MIDI and stale audio cannot score');
 app.document.activeElement=n.highwaySpeed;for(const role of layout==='five'?['snare+hihat+kick','tom','cymbal','floor']:['snare+hihat+kick','tom','floor'])fire(role);app.tick(resumed+1.01);assert.match(n.audioDrumLiveText.textContent,/Sent to chart:/);assert.equal(n.audioDrumLive.hidden,false);app.document.activeElement=null;app.tick(resumed+18);assert.equal(n.resultAccuracy.textContent,'100%');assert.match(n.resultNotes.textContent,new RegExp(`${notes.length} of ${notes.length} notes hit`));assert.ok(app.writes.some(([key])=>key.includes('audio-drums-v1')),'acoustic score is separate');
 await n.controllerButton.click();assert.equal(n.audioDrumFullKit.disabled,false);await n.audioDrumFullKit.click();assert.equal(input.calibration.guided,true);assert.equal(input.calibration.queue.length,7);await n.audioDrumCancel.click();assert.equal(input.ready,true);input.calibrate();n.controllerDialog.close();await n.controllerDialog.emit('close');assert.equal(input.calibration,null);
 for(const fn of events.blur||[])fn();assert.equal(input.stream,null);assert.equal(input.enabled,false);
});

test('production AudioWorklet emits timestamped attacks and no monitored audio; every module is available offline',()=>{
 let Processor;const messages=[],sandbox={sampleRate:rate,currentTime:0,RiffAudioDrumCore:Core,AudioWorkletProcessor:class{constructor(){this.port={postMessage:d=>messages.push(d)};}},registerProcessor:(name,type)=>{assert.equal(name,'riff-drum-capture');Processor=type;}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../public/audio-drum-worklet.js'),'utf8').replace(/^import[^\n]+\n/,''),sandbox);const p=new Processor({processorOptions:{threshold:.012}}),pcm=hit('kick');const profiles=train();p.port.onmessage({data:{type:'profile',templates:profiles,ringing:{}}});assert.ok(p.detector.templates.cymbal);p.port.onmessage({data:{type:'profile',templates:{},ringing:{}}});assert.deepEqual(Object.keys(p.detector.templates),[]);for(let i=0;i<pcm.length;i+=128){sandbox.currentTime=i/rate;const out=new Float32Array(128);assert.equal(p.process([[pcm.subarray(i,i+128)]],[[out]]),true);assert.ok(out.every(x=>x===0));}
 const attacks=messages.filter(m=>m.type==='onset');assert.equal(attacks.length,1);assert.deepEqual(Core.recognize(attacks[0].feature,train()).roles,['kick']);assert.ok(attacks[0].time>.06&&attacks[0].time<.1);
 const assets={self:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../public/offline-assets.js'),'utf8'),assets);for(const file of ['audio-drum-bootstrap.js','audio-drum-core.js','audio-drum-input.js','audio-drum-worklet.js','audio-drum-setup.js'])assert.ok(assets.self.RiffOfflineAssets.files.includes(file));
});
test('worklet setup failure stops media tracks and leaves the audio input reconnectable',async()=>{
 const r=rig();r.input.createWorklet=()=>{throw Error('Worklet unavailable');};await r.input.start();assert.equal(r.input.stream,null);assert.equal(r.input.connecting,false);assert.ok(r.stops>=1);assert.equal(r.contexts[0].closed,true);assert.match(r.input.message,/Worklet unavailable/);
});


test('audio browser scripts initialize on window and the production Connect button requests permission exactly once',async()=>{
 const browserCode=code.replace('vm.createContext(sandbox);if(window.RiffControllerInput)',"vm.createContext(sandbox);window.document=document;for(const f of ['audio-drum-bootstrap.js','audio-drum-core.js','audio-drum-input.js','audio-drum-recorder.js','audio-drum-setup.js'])vm.runInContext(fs.readFileSync(require.resolve('../public/'+f),'utf8'),sandbox);if(window.RiffControllerInput)");
 const actualSetup=new Function('require',browserCode+'\nreturn setup;')(createRequire(adapter));let requests=0,deny;const browserEvents={};
 const app=actualSetup({chartFixture:[],browserOverrides:{RiffControllerInput:require('../public/controller-input.js'),addEventListener:(type,fn)=>(browserEvents[type]??=[]).push(fn),navigator:{getGamepads:()=>[],mediaDevices:{getUserMedia:()=>{requests++;return new Promise((resolve,reject)=>deny=reject);}}}}});
 await app.nodes.controllerButton.click();assert.equal(app.nodes.audioDrumConnect.dataset.audioReady,'true','classic-script globals must initialize the handler, not silently skip setup');const pending=app.nodes.audioDrumConnect.click();assert.equal(requests,1);assert.match(app.nodes.audioDrumStatus.textContent,/Requesting microphone access/);for(const fn of browserEvents.blur||[])fn();assert.equal(app.nodes.audioDrumConnect.disabled,true,'browser permission UI focus changes must not cancel a pending request');deny(Object.assign(Error('No device'),{name:'NotFoundError'}));await pending;assert.equal(requests,1);assert.match(app.nodes.audioDrumStatus.textContent,/No microphone or audio input was found/);assert.equal(app.nodes.audioDrumConnect.disabled,false);
 const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');assert.ok(html.indexOf('id="audioDrumConnect"')<html.indexOf('id="audioDrumStatus"'));assert.ok(html.indexOf('id="audioDrumStatus"')<html.indexOf('id="audioDrumLevel"'),'startup status is beside Connect, above the input controls');
});
function bootRig({secure=true,blocked=false}={}){
 const nodes=Object.fromEntries(['audioDrumConnect','audioDrumStatus'].map(id=>[id,{dataset:{},disabled:false,textContent:'',listeners:{},addEventListener:(type,fn)=>nodes[id].listeners[type]=fn}]));const listeners={},window={isSecureContext:secure,document:{getElementById:id=>nodes[id],permissionsPolicy:{allowsFeature:()=>!blocked}},addEventListener:(type,fn)=>listeners[type]=fn};vm.runInNewContext(fs.readFileSync(require.resolve('../public/audio-drum-bootstrap.js'),'utf8'),{window});return {nodes,window,listeners,click:()=>nodes.audioDrumConnect.listeners.click()};
}
test('Connect gives visible feedback for stale scripts, blocked views, insecure tabs and unexpected startup errors',async()=>{
 const r=bootRig();await r.click();assert.match(r.nodes.audioDrumStatus.textContent,/did not finish loading/);r.window.RiffAudioDrumBoot.bind(()=>{throw Error('startup failed');});await r.click();assert.match(r.nodes.audioDrumStatus.textContent,/startup failed/);assert.equal(r.nodes.audioDrumConnect.disabled,false);
 r.listeners.error({target:{tagName:'SCRIPT',src:'https://test/audio-drum-input.js'}});assert.match(r.nodes.audioDrumStatus.textContent,/file could not load/);
 for(const [options,expected] of [[{secure:false},/secure browser tab/],[{blocked:true},/blocks microphone access/]]){const b=bootRig(options);let calls=0;b.window.RiffAudioDrumBoot.bind(()=>calls++);await b.click();assert.equal(calls,0);assert.match(b.nodes.audioDrumStatus.textContent,expected);}
});
test('Connect identifies missing/busy audio inputs separately from microphone permission failures',async()=>{
 for(const [name,expected] of [['NotFoundError',/No microphone or audio input was found/],['NotReadableError',/Windows could not open/],['SecurityError',/permission was blocked/],['OverconstrainedError',/System default audio input/]]){const r=rig();r.input.navigator.mediaDevices.getUserMedia=async()=>{throw Object.assign(Error('Device issue'),{name});};await r.input.start();assert.match(r.input.message,expected);assert.equal(r.input.connecting,false);assert.equal(r.input.stream,null);}
});

test('soundcheck waits between drums so a ringing previous sound cannot train the next role',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.calibrate();
 for(const t of [1000,2000,3000])r.frame(templates.snare,t);
 assert.equal(r.input.calibration.waiting,true);assert.deepEqual(Object.keys(r.input.templates),['snare']);
 for(const t of [4000,5000,30000])r.frame(templates.snare,t);
 assert.equal(r.input.calibration.waiting,true,'waiting for the player does not time out');assert.equal(r.input.templates.hihat,undefined);assert.equal(r.input.calibration.samples.length,0);
 r.input.nextSound();for(const t of [31000,32000,33000])r.frame(templates.hihat,t);
 assert.deepEqual(r.input.templates.hihat,templates.hihat);assert.equal(r.input.calibration.queue[0],'tom');
});
test('inconsistent relearning clears the stale learned label and retries the same drum without overwriting another',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('kick');
 assert.equal(r.input.templates.kick,undefined);assert.equal(r.input.ready,false);
 for(const [role,t] of [['kick',1000],['cymbal',2000],['snare',3000]])r.frame(templates[role],t);
 assert.match(r.input.message,/Kick: those hits sounded too different/);assert.equal(r.input.calibration.queue[0],'kick');assert.equal(r.input.templates.kick,undefined);assert.deepEqual(r.input.templates.snare,templates.snare);
 for(const t of [4000,5000,6000])r.frame(templates.kick,t);
 assert.equal(r.input.calibration,null);assert.equal(r.input.ready,true);
});

function combinedFeature(roles,amp=.5){const sounds=roles.map(role=>hit(role,amp)),pcm=Float32Array.from(sounds[0],(_,i)=>sounds.reduce((s,x)=>s+x[i],0));const events=feed(new Core.StreamDetector(rate),pcm);assert.equal(events.length,1);return events[0].feature;}
test('learned real PCM triple attacks emit exactly snare, hi-hat and kick, retain single colors and survive reconnect',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();const key='snare+hihat+kick';r.input.calibrateCombination(key);assert.match(r.input.message,/strike these together 3/);let t=1000;
 for(const amp of [.3,.4,.5]){r.frame(combinedFeature(key.split('+'),amp),t);t+=1000;}
 assert.equal(r.input.calibration,null,r.input.message);assert.ok(r.input.combinations[key]);assert.equal(r.input.enabled,false);r.input.setEnabled(true);
 for(const amp of [.27,.38,.52]){r.frame(combinedFeature(key.split('+'),amp),t);t+=1000;assert.deepEqual(r.hits.at(-1).roles.slice().sort(),key.split('+').sort());}
 for(const role of Core.ROLES){r.frame(r.input.templates[role],t);t+=1000;assert.deepEqual(r.hits.at(-1).roles,[role],'single '+role+' must not gain colors');}
 const fresh=rig({storageData:r.storageData});await fresh.input.start('ead-audio');assert.ok(fresh.input.combinations[key]);fresh.input.setEnabled(true);fresh.frame(combinedFeature(key.split('+'),.4),1000);assert.deepEqual(fresh.hits[0].roles.slice().sort(),key.split('+').sort());
 fresh.input.calibrate('snare');assert.equal(fresh.input.combinations[key],undefined,'changing a component invalidates its old combinations');
});
test('a combination recorded as one drum is rejected, and unknown or ambiguous sounds never force the selected colors',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();r.input.calibrateCombination('snare+hihat+kick');for(const t of [1000,2000,3000])r.frame(r.input.templates.snare,t);
 assert.equal(r.input.combinations['snare+hihat+kick'],undefined);assert.match(r.input.message,/sounds too similar to Red snare/);assert.ok(r.input.calibration);assert.equal(r.hits.length,0);
 const templates=train(),feature=combinedFeature(['snare','hihat','kick']);const combos={'snare+hihat+kick':feature,'snare+cymbal+kick':feature};assert.deepEqual(Core.recognize(feature,templates,combos).roles,['snare','kick'],'only shared snare/kick survive; uncertain Yellow/Orange stay out');
 const unknown=Array(48).fill(0);unknown[47]=1;assert.deepEqual(Core.recognize(unknown,templates,{'snare+hihat+kick':feature}).roles,[]);
});


test('Very sensitive detects a soft kick below the former Quiet kit threshold without inventing colors',async()=>{
 const pcm=hit('kick',.006),quiet=feed(new Core.StreamDetector(rate,{threshold:.004}),pcm),boost=feed(new Core.StreamDetector(rate,{threshold:.001}),pcm);
 assert.equal(quiet.length,0);assert.equal(boost.length,1);assert.deepEqual(Core.recognize(boost[0].feature,train()).roles,['kick']);
 assert.equal(feed(new Core.StreamDetector(rate,{threshold:.001}),new Float32Array(rate)).length,0);
 const r=rig();await r.input.start();r.input.templates=train();r.input.setEnabled(true);r.input.settings(.001,35);assert.equal(r.input.enabled,true);
 const fresh=rig({storageData:r.storageData});await fresh.input.start('ead-audio');assert.equal(fresh.input.threshold,.001);assert.equal(fresh.input.latency,35);assert.equal(fresh.input.ready,true);
});

test('rapid rolls across all six voices retain every attack without counting their ringing tails',()=>{
 const templates=train();
 for(const role of Core.ROLES)for(const gap of [.05,.06,.075]){
  const pcm=new Float32Array(rate*2);for(let n=0;n<10;n++){const sound=hit(role,.3),offset=Math.round((.1+n*gap)*rate);for(let i=0;i<sound.length;i++)pcm[offset+i]+=sound[i];}
  const events=feed(new Core.StreamDetector(rate,{threshold:.001}),pcm);assert.equal(events.length,10,role+' '+gap+' sec roll');
  let recognized=0;for(let n=0;n<events.length;n++){assert.ok(Math.abs(events[n].time-(.18+n*gap))<.03,role+' retains attack timing');const result=Core.recognize(events[n].feature,templates);if(result.roles.length){recognized++;assert.deepEqual(result.roles,[role],role+' preserves its color');}}assert.ok(recognized>=9,role+' recognizes at least 9 of 10; ambiguous ringing remains ignored');
 }
});
test('fast snare, hi-hat and cymbal rolls remain distinct at 40ms and a loud hit does not lock out a later soft hit',()=>{
 for(const role of ['snare','hihat','cymbal']){const pcm=new Float32Array(rate*2);for(let n=0;n<10;n++){const sound=hit(role,.3),offset=Math.round((.1+n*.04)*rate);for(let i=0;i<sound.length;i++)pcm[offset+i]+=sound[i];}assert.equal(feed(new Core.StreamDetector(rate,{threshold:.001}),pcm).length,10,role);}
 const pcm=new Float32Array(rate*2);for(const [time,amp] of [[.1,.6],[1,.006]]){const sound=hit('kick',amp),offset=Math.round(time*rate);for(let i=0;i<sound.length;i++)pcm[offset+i]+=sound[i];}assert.equal(feed(new Core.StreamDetector(rate,{threshold:.001}),pcm).length,2);
});


test('a changed single strike cannot be turned into two unlearned pad colors for any of the six voices',()=>{
 const vector=(...entries)=>{const a=Array(48).fill(0);for(const [i,v] of entries)a[i]=v;return a;};
 for(const role of Core.ROLES){
  const others=Core.ROLES.filter(r=>r!==role),templates={[role]:vector([0,.8],[2,Math.sqrt(.18)],[3,Math.sqrt(.18)])};
  others.forEach((r,i)=>templates[r]=vector([i+2,1]));
  const changed=vector([0,.3],[2,Math.sqrt(.455)],[3,Math.sqrt(.455)]);
  assert.deepEqual(Core.recognize(changed,templates).roles,[role],role+' is not overridden by a guessed pair');
 }
 const templates=train();for(const key of Core.COMBINATIONS.filter(k=>k.split('+').length===2)){
  const feature=combinedFeature(key.split('+'),.4);
  assert.ok(Core.recognize(feature,templates).roles.length<=1,'untrained pair never adds two colors');
  assert.deepEqual(Core.recognize(feature,templates,{[key]:Core.template([feature,feature,feature])}).roles.slice().sort(),key.split('+').sort(),'explicitly learned '+key+' still works');
 }
});

test('kit test UI records the connected input, offers an audio download and stops on panel close',async()=>{
 const capture=rig();let media;
 class Media{static isTypeSupported(){return true}constructor(stream){assert.equal(stream,capture.stream);this.state='inactive';this.mimeType='audio/webm';media=this;}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['kit'])});this.onstop();}}
 class Input extends API.Input{constructor(options){super({...options,navigator:capture.input.navigator,createContext:capture.input.createContext,createWorklet:capture.input.createWorklet});}}
 const prior=global.MediaRecorder;global.MediaRecorder=Media;
 try{
  const app=setup({chartFixture:[],browserOverrides:{RiffAudioDrumInput:{...API,Input},RiffAudioDrumSetup:Setup}}),n=app.nodes;
  await n.controllerButton.click();assert.equal(n.audioDrumRecord.disabled,true);await n.audioDrumConnect.click();assert.equal(n.audioDrumRecord.disabled,false);await n.audioDrumRecord.click();assert.equal(media.state,'recording');assert.equal(n.audioDrumRecordStop.disabled,false);await n.audioDrumRecordStop.click();assert.equal(n.audioDrumRecordingDownload.hidden,false);assert.match(n.audioDrumRecordingDownload.href,/^blob:/);assert.equal(n.audioDrumRecordingDownload.download,'Riffbound-kit-test.webm');assert.equal(capture.stops,0);
  await n.audioDrumRecord.click();n.controllerDialog.close();await n.controllerDialog.emit('close');assert.equal(media.state,'inactive');assert.equal(n.audioDrumRecordingDownload.hidden,false);assert.equal(capture.stops,0);
 }finally{if(prior===undefined)delete global.MediaRecorder;else global.MediaRecorder=prior;}
});


test('soundcheck ringing half a second after a strike cannot become the next training sample',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.calibrate('snare');r.frame(templates.snare,1000);r.frame(templates.floor,1500);assert.equal(r.input.calibration.samples.length,1);r.frame(templates.snare,2000);r.frame(templates.cymbal,2500);assert.equal(r.input.calibration.samples.length,2);r.frame(templates.snare,3000);assert.equal(r.input.calibration,null);assert.ok(r.input.templates.snare.every((v,i)=>Math.abs(v-templates.snare[i])<1e-12));
});
test('adaptive attack background releases for soft strikes after a loud drum without changing their colors',()=>{
 const pcm=new Float32Array(rate*2);for(const [time,role,amp] of [[.1,'snare',.6],[.6,'hihat',.01],[1,'kick',.006]]){const sound=hit(role,amp),offset=Math.round(time*rate);for(let i=0;i<sound.length;i++)pcm[offset+i]+=sound[i];}
 const events=feed(new Core.StreamDetector(rate,{threshold:.001}),pcm),templates=train();assert.equal(events.length,3);assert.deepEqual(events.map(e=>Core.recognize(e.feature,templates).roles),[['snare'],['hihat'],['kick']]);
});

test('learned ring-outs suppress wrong-color tails but allow fresh single hits and simultaneous attacks immediately',()=>{
 const templates=train(),tail=Core.unit(templates.floor.map((v,i)=>v*.85+templates.snare[i]*.5));
 assert.deepEqual(Core.recognize(tail,templates).roles,['floor'],'untrained decay would emit a wrong green hit');
 const ringing={snare:[tail]};assert.equal(Core.recognize(tail,templates,{},ringing).reason,'ringing');assert.deepEqual(Core.recognize(tail,templates,{},ringing).roles,[]);
 for(const role of Core.ROLES)assert.deepEqual(Core.recognize(templates[role],templates,{},ringing).roles,[role],'fresh '+role+' stays playable');
 const combo=combinedFeature(['snare','hihat','kick']);assert.deepEqual(Core.recognize(combo,templates,{'snare+hihat+kick':combo},ringing).roles,['snare','hihat','kick']);
});
test('soundcheck learns decay separately from strikes, saves it per device and ignores it during play',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();const original={...r.input.templates},tail=Core.unit(original.floor.map((v,i)=>v*.85+original.snare[i]*.5));r.input.calibrate('snare');
 for(const t of [1000,2000]){r.frame(original.snare,t);r.frame(tail,t+250);}r.frame(original.snare,3000);
 assert.equal(r.input.calibration,null);assert.equal(r.input.ringing.snare.length,1,'same decay is not saved repeatedly');assert.ok(Core.similarity(r.input.templates.snare,original.snare)>.99999,'ringing never trains the attack template');
 r.input.setEnabled(true);r.frame(tail,3200);assert.equal(r.hits.length,0);assert.equal(r.detections.at(-1).reason,'ringing');r.frame(original.floor,3300);assert.deepEqual(r.hits.at(-1).roles,['floor'],'no blanket waiting period after ringing');
 const fresh=rig({storageData:r.storageData});await fresh.input.start('ead-audio');assert.equal(fresh.input.ringing.snare.length,1);fresh.input.setEnabled(true);fresh.frame(tail,1000);assert.equal(fresh.hits.length,0);fresh.input.calibrate('snare');assert.equal(fresh.input.ringing.snare,undefined,'relearning replaces the old decay profile');fresh.input.forget();assert.deepEqual(fresh.input.ringing,{});
});

 test('manual relearn waits a minute and requires readiness between individual cymbal strikes',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('cymbal',true);
 r.time(1500);r.input.frame({type:'meter',rms:0});assert.ok(r.input.calibration);assert.match(r.input.message,/60 seconds/);
 r.frame(templates.cymbal,2000);assert.equal(r.input.calibration.waitingStrike,true);
 for(const t of [2700,3500,23000,65000])r.frame(templates.cymbal,t);
 assert.equal(r.input.calibration.samples.length,1);assert.equal(r.input.templates.cymbal,undefined);
 r.input.nextSound();r.frame(templates.cymbal,67000);assert.equal(r.input.calibration.samples.length,2);
 r.frame(templates.cymbal,68000);assert.equal(r.input.calibration.samples.length,2);
 r.time(71000);r.input.nextSound();r.frame(templates.cymbal,71000);assert.equal(r.input.calibration.finishing,true);r.time(74000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.ok(r.input.templates.cymbal);assert.deepEqual(r.input.templates.tom,templates.tom);
 r.input.calibrate('cymbal',true);r.time(135000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.match(r.input.message,/timed out/);
 });

 test('calibrated soft-hit assistance detects quieter yellow blue green orange without boosting snare',()=>{
 const templates=train();for(const [role,amp] of [['hihat',.016],['tom',.006],['floor',.006],['cymbal',.012]]){
 const pcm=hit(role,amp),plain=feed(new Core.StreamDetector(rate,{threshold:.004}),pcm),assisted=feed(new Core.StreamDetector(rate,{threshold:.004,templates}),pcm);
 assert.equal(plain.length,0,role+' was below the shared gate');assert.equal(assisted.length,1,role+' soft strike detected');assert.deepEqual(Core.recognize(assisted[0].feature,templates).roles,[role]);
 }
 for(const role of ['snare'])for(const amp of [.002,.006,.02,.6]){const pcm=hit(role,amp);assert.deepEqual(feed(new Core.StreamDetector(rate,{threshold:.004,templates}),pcm),feed(new Core.StreamDetector(rate,{threshold:.004}),pcm),role+' unchanged');}
 const unknown={};for(const role of Core.ROLES){unknown[role]=Array(48).fill(0);unknown[role][42+Core.ROLES.indexOf(role)]=1;}
 assert.equal(feed(new Core.StreamDetector(rate,{threshold:.004,templates:unknown}),hit('tom',.006)).length,0,'unknown soft sound is not promoted');
 for(const role of Core.ROLES){const events=feed(new Core.StreamDetector(rate,{threshold:.001,templates}),hit(role,.6,1));assert.equal(events.length,1,role+' long decay does not add hits');}
 });
 test('worklet receives learned profiles initially and after relearning or forgetting',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();r.input.save();assert.equal(r.input.node.last.type,'profile');assert.ok(r.input.node.last.templates.cymbal);r.input.calibrate('cymbal',true);assert.equal(r.input.node.last.templates.cymbal,undefined);assert.ok(r.input.node.last.templates.snare);r.input.forget();assert.deepEqual(r.input.node.last.templates,{});
 });

 test('quieter colored strikes after a loud snare retain their own colors without extra decays',()=>{
 const templates=train();for(const role of ['hihat','tom','floor','cymbal'])for(const delay of [.1,.2,.3]){
 const pcm=new Float32Array(rate*2);for(const [r,amp,at] of [['snare',.6,.1],[role,.06,.1+delay]]){const sound=hit(r,amp,1),offset=Math.round(at*rate);for(let i=0;i<sound.length;i++)pcm[offset+i]+=sound[i];}
 const events=feed(new Core.StreamDetector(rate,{threshold:.004,templates}),pcm);assert.equal(events.length,2,role);assert.deepEqual(events.map(e=>Core.recognize(e.feature,templates).roles),[['snare'],[role]]);
 }
 });

 test('local diagnostic preserves uncertain features and match scores, is bounded and survives pausing capture',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();r.input.setEnabled(true);const unknown=Array(48).fill(0);unknown[47]=1;
 r.frame(r.input.templates.tom,1000);r.frame(unknown,2000);let report=r.input.diagnostic();assert.equal(report.format,'riffbound-drum-diagnostic');assert.deepEqual(report.hits.map(h=>h.reason),['recognized','weak-match']);assert.deepEqual(report.hits[0].roles,['tom']);assert.equal(report.hits[0].scores[0].sound,'tom');assert.equal(report.hits[0].enabled,true);assert.deepEqual(report.hits[1].feature,unknown);assert.equal(report.hits[1].timeMs,1000);assert.equal(report.deviceKey,undefined);assert.equal(report.profiles,undefined);
 report.templates.tom[0]=999;report.hits[0].feature[0]=999;assert.notEqual(r.input.templates.tom[0],999);assert.notEqual(r.input.diagnosticHits[0].feature[0],999);
 for(let i=0;i<300;i++)r.frame(unknown,3000+i);assert.equal(r.input.diagnosticHits.length,256);r.input.stop();assert.equal(r.input.diagnostic().hits.length,256,'opening panel after song must retain data');assert.ok(JSON.stringify(r.input.diagnostic()).length<500000);
 await r.input.start();assert.equal(r.input.diagnosticHits.length,0);r.input.templates=train();r.frame(unknown,10000);r.input.calibrate('tom',true);assert.equal(r.input.diagnosticHits.length,0,'old profile hits cannot be exported with a newly learned profile');
 });
 test('diagnostic distinguishes close competing learned colors from weak matches',async()=>{
 const r=rig();await r.input.start();const vector=(a,b)=>Array.from({length:48},(_,i)=>i===0?a:i===1?b:0);r.input.templates={tom:vector(1,0),floor:vector(1,.2)};r.frame(vector(1,0),1000);const h=r.input.diagnostic().hits[0];assert.deepEqual(h.roles,[]);assert.equal(h.reason,'ambiguous-match');assert.ok(h.scores[0].score-h.scores[1].score<.035);
 });

 test('song bleed option requests echo cancellation, confirms browser mode and keeps raw soundcheck intact',async()=>{
 const r=rig();await r.input.start();const raw=train();r.input.templates=raw;r.input.save();r.input.setSongBleed(true);assert.equal(r.requested.length,1,'toggling does not capture automatically');assert.equal(r.input.enabled,false);
 r.port.getSettings=()=>({deviceId:'ead-audio',echoCancellation:true});r.port.getCapabilities=()=>({echoCancellation:[true,false,'all']});let applied;r.port.applyConstraints=async c=>{applied=c;r.port.getSettings=()=>({deviceId:'ead-audio',echoCancellation:'all'});};
 await r.input.start('ead-audio');assert.equal(r.requested.at(-1).audio.echoCancellation,true);assert.deepEqual(applied,{echoCancellation:{exact:'all'}});assert.equal(r.requested.at(-1).audio.noiseSuppression,false);assert.equal(r.requested.at(-1).audio.autoGainControl,false);assert.equal(r.input.actualDeviceId,'ead-audio');assert.equal(r.input.deviceKey,'ead-audio::song-bleed');assert.equal(r.input.ready,false);assert.match(r.input.echoStatus,/enabled/);assert.deepEqual(r.input.profiles['ead-audio'].templates,raw);
 r.input.templates=train();r.input.save();r.frame(r.input.templates.hihat,1000);assert.equal(r.input.diagnostic().echoCancellation,'all');assert.equal(r.input.diagnostic().activeSongBleed,true);
 const fresh=rig({storageData:r.storageData});assert.equal(fresh.input.reduceSongBleed,true);assert.equal(fresh.requested.length,0);fresh.port.getSettings=()=>({deviceId:'ead-audio',echoCancellation:true});await fresh.input.start();assert.equal(fresh.input.ready,true);assert.equal(fresh.input.enabled,false);
 r.input.setSongBleed(false);r.port.getSettings=()=>({deviceId:'ead-audio',echoCancellation:false});await r.input.start();assert.equal(r.requested.at(-1).audio.echoCancellation,false);assert.equal(r.input.deviceKey,'ead-audio');assert.deepEqual(r.input.templates,raw);
 });
 test('unsupported and unconfirmed echo cancellation never claim song bleed is removed',async()=>{
 for(const mode of [false,undefined]){const r=rig();r.input.setSongBleed(true);r.port.getSettings=()=>({deviceId:'ead-audio',...(mode===undefined?{}:{echoCancellation:mode})});await r.input.start();assert.ok(r.input.stream);assert.match(r.input.echoStatus,mode===false?/did not enable/:/has not confirmed/);assert.doesNotMatch(r.input.echoStatus,/is enabled/);}
 const r=rig();r.input.setSongBleed(true);r.port.getSettings=()=>({deviceId:'ead-audio',echoCancellation:true});r.port.getCapabilities=()=>({echoCancellation:['all']});r.port.applyConstraints=async()=>{throw Error('unsupported mode');};await r.input.start();assert.ok(r.input.stream);assert.match(r.input.echoStatus,/enabled/);assert.match(r.input.echoStatus,/does not guarantee/);
 });

test('measured strike variations rescue only clear yellow blue green kick matches and preserve the snare',()=>{
 const v=(...pairs)=>{const a=Array(48).fill(0);for(const [i,n] of pairs)a[i]=n;return Core.unit(a);};
 for(const role of ['hihat','tom','floor','kick']){
  const samples=[v([0,1]),v([0,.6],[1,.8]),v([0,.6],[2,.8])],templates={};for(const [i,r] of Core.ROLES.entries())templates[r]=v([10+i,1]);templates[role]=Core.template(samples);templates.snare=v([0,.89],[3,Math.sqrt(1-.89**2)]);
  assert.ok(templates[role]);assert.deepEqual(Core.recognize(samples[0],templates).roles,[]);
  const learned={[role]:samples};const result=Core.recognize(samples[0],templates,{}, {},learned);assert.deepEqual(result.roles,[role]);assert.equal(result.matchedVariant,true);
  assert.deepEqual(Core.recognize(templates.snare,templates,{}, {},learned),Core.recognize(templates.snare,templates),'snare stays unchanged');
  assert.deepEqual(Core.recognize(v([47,1]),templates,{}, {},learned).roles,[],'unknown stays ignored');
  const competing={...templates,cymbal:samples[0]};assert.deepEqual(Core.recognize(samples[0],competing,{}, {},learned).roles,role==='hihat'?[]:['cymbal'],'equal hi-hat/cymbal examples stay uncertain; other clear competing colors remain unchanged');
  const tail=v([0,.92],[4,Math.sqrt(1-.92**2)]);assert.equal(Core.recognize(tail,templates,{}, {snare:[tail]},learned).reason,'ringing','learned decays remain rejected');
 }
});
test('relearning stores three validated strikes, reloads them, and clears only the selected role',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();const snare=r.input.templates.snare;r.input.calibrate('tom',true);for(const t of [1000,2000,3000]){if(r.input.calibration?.waitingStrike)r.input.nextSound();r.frame(train().tom,t);}assert.equal(r.input.variants.tom.length,3);assert.deepEqual(r.input.templates.snare,snare);assert.equal(r.input.node.last.variants.tom.length,3);
 const fresh=rig({storageData:r.storageData});await fresh.input.start();assert.equal(fresh.input.variants.tom.length,3);assert.equal(fresh.input.diagnostic().variants.tom.length,3);fresh.input.calibrate('tom',true);assert.equal(fresh.input.variants.tom,undefined);fresh.input.forget();assert.deepEqual(fresh.input.variants,{});
});
test('learned kick gets soft onset assistance with no extra tail hits',()=>{
 const templates=train();let rescued=false;for(const amp of [.002,.003,.004,.006,.008,.01,.012]){const pcm=hit('kick',amp),plain=feed(new Core.StreamDetector(rate,{threshold:.004}),pcm),assisted=feed(new Core.StreamDetector(rate,{threshold:.004,templates}),pcm);if(!plain.length&&assisted.length===1){assert.deepEqual(Core.recognize(assisted[0].feature,templates).roles,['kick']);rescued=true;}}
 assert.equal(rescued,true);assert.equal(feed(new Core.StreamDetector(rate,{threshold:.001,templates}),hit('kick',.6,1)).length,1);
});

 test('snare strike examples rescue a measured snare variation without overriding confident toms or ambiguous hits',()=>{
 const v=(...pairs)=>{const a=Array(48).fill(0);for(const [i,n] of pairs)a[i]=n;return Core.unit(a);};
 const samples=[v([0,1]),v([0,.6],[1,.8]),v([0,.6],[2,.8])],templates={};for(const [i,r] of Core.ROLES.entries())templates[r]=v([10+i,1]);templates.snare=Core.template(samples);templates.tom=v([0,.89],[3,Math.sqrt(1-.89**2)]);
 assert.deepEqual(Core.recognize(samples[0],templates).roles,[]);const variants={snare:samples};assert.deepEqual(Core.recognize(samples[0],templates,{}, {},variants).roles,['snare']);
 assert.deepEqual(Core.recognize(templates.tom,templates,{}, {},variants),Core.recognize(templates.tom,templates),'clear toms keep their classification');
 const unclear={...templates,floor:v([0,.98],[4,Math.sqrt(1-.98**2)])};assert.deepEqual(Core.recognize(samples[0],unclear,{}, {},variants).roles,[],'a near-identical saved snare example vetoes the false floor tom');
 assert.deepEqual(Core.recognize(v([47,1]),templates,{}, {},variants).roles,[]);const tail=v([0,.92],[4,Math.sqrt(1-.92**2)]);assert.equal(Core.recognize(tail,templates,{}, {snare:[tail]},variants).reason,'ringing');
 });

 test('measured strike rescue needs a clear advantage over learned ringing while confident single hits stay unchanged',()=>{
 const v=(...pairs)=>{const a=Array(48).fill(0);for(const [i,n] of pairs)a[i]=n;return Core.unit(a);};
 for(const role of ['hihat','tom','floor']){
 const samples=[v([0,1]),v([0,.6],[1,.8]),v([0,.6],[2,.8])],templates={};for(const [i,r] of Core.ROLES.entries())templates[r]=v([10+i,1]);templates[role]=Core.template(samples);templates.snare=v([0,.89],[3,Math.sqrt(1-.89**2)]);const variants={[role]:samples};
 const onset=v([0,.92],[4,Math.sqrt(1-.92**2)]),tail=v([0,.91],[4,.28],[5,.30]);
 const match=Core.recognize(onset,templates,{}, {},variants);assert.deepEqual(match.roles,[role]);assert.equal(match.matchedVariant,true);assert.ok(Core.similarity(onset,tail)>.90);assert.equal(Core.recognize(onset,templates,{}, {[role]:[tail]},variants).reason,'ringing');
 assert.deepEqual(Core.recognize(samples[0],templates,{}, {[role]:[v([47,1])]},variants).roles,[role],'unrelated noise does not suppress the strike');
 }
 });
 test('controlled boost rejects sub-gate PCM noise in the affected voices while normal strikes remain responsive',()=>{
 const templates=train();for(const role of ['hihat','tom','floor']){const events=feed(new Core.StreamDetector(rate,{threshold:.004,templates}),hit(role,.0008));assert.equal(events.length,0,role+' tiny noise is rejected');const strikes=feed(new Core.StreamDetector(rate,{threshold:.004,templates}),hit(role,.3));assert.equal(strikes.length,1);assert.deepEqual(Core.recognize(strikes[0].feature,templates).roles,[role]);}
 });

 test('cymbal relearning captures late decay after each strike including the last and preserves fresh tom hits',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('cymbal',true);
 const tail=Core.unit(templates.tom.map((v,i)=>v*.85+templates.cymbal[i]*.45));assert.deepEqual(Core.recognize(tail,templates).roles,['tom'],'late decay can resemble a tom before it is learned');
 for(const t of [1000,5000,9000]){
  r.time(t);if(r.input.calibration?.waitingStrike)r.input.nextSound();r.frame(templates.cymbal,t);r.frame(tail,t+1875);assert.ok(r.input.calibration);assert.ok(r.input.ringing.cymbal.length);assert.equal(r.input.calibration.samples.length,(t-1000)/4000+1,'ringing never adds an attack sample');
  if(t===1000){r.input.nextSound();assert.equal(r.input.calibration.waitingStrike,true,'cannot arm next strike during the three-second decay');}
 }
 assert.equal(r.input.calibration.finishing,true);r.time(12000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.equal(r.input.ready,true);r.input.setEnabled(true);r.frame(tail,13000);assert.equal(r.hits.length,0,'late cymbal decay sends no false tom');r.frame(templates.tom,13100);assert.deepEqual(r.hits.at(-1).roles,['tom'],'a fresh tom is not blocked by a blanket cymbal cooldown');r.frame(templates.snare,13200);assert.deepEqual(r.hits.at(-1).roles,['snare']);
 const fresh=rig({storageData:r.storageData});await fresh.input.start();fresh.input.setEnabled(true);fresh.frame(tail,1000);assert.equal(fresh.hits.length,0,'late decay filter survives reconnect');
 });

 test('floor relearning captures late decay after each strike including the last and preserves fresh tom hits',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('floor',true);
 const tail=Core.unit(templates.tom.map((v,i)=>v*.85+templates.floor[i]*.45));assert.deepEqual(Core.recognize(tail,templates).roles,['tom'],'late decay can resemble a tom before it is learned');
 for(const t of [1000,5000,9000]){
  r.time(t);if(r.input.calibration?.waitingStrike)r.input.nextSound();r.frame(templates.floor,t);r.frame(tail,t+1277);assert.ok(r.input.calibration);assert.ok(r.input.ringing.floor.length);assert.equal(r.input.calibration.samples.length,(t-1000)/4000+1,'ringing never adds an attack sample');
  if(t===1000){r.input.nextSound();assert.equal(r.input.calibration.waitingStrike,true,'cannot arm next strike during the three-second decay');}
 }
 assert.equal(r.input.calibration.finishing,true);r.time(12000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.equal(r.input.ready,true);r.input.setEnabled(true);r.frame(tail,13000);assert.equal(r.hits.length,0,'late floor decay sends no false tom');r.frame(templates.tom,13100);assert.deepEqual(r.hits.at(-1).roles,['tom'],'a fresh tom is not blocked by a blanket floor cooldown');r.frame(templates.snare,13200);assert.deepEqual(r.hits.at(-1).roles,['snare']);
 const fresh=rig({storageData:r.storageData});await fresh.input.start();fresh.input.setEnabled(true);fresh.frame(tail,1000);assert.equal(fresh.hits.length,0,'late decay filter survives reconnect');
 });

 test('a sustained rising attack emits once, then rearms for a fresh attack',()=>{
 for(const rise of [.04,.08,.15])for(const frequency of [1000,2400,7100]){
  const sound=Float32Array.from({length:rate},(_,i)=>{const t=i/rate-.1;if(t<0)return 0;const envelope=t<rise?t/rise:Math.exp(-(t-rise)/.1);return .2*envelope*(Math.sin(2*Math.PI*frequency*t)+.3*Math.sin(2*Math.PI*frequency*1.3*t));});
  const detector=new Core.StreamDetector(rate,{threshold:.004});assert.equal(feed(detector,sound).length,1,'one continuously rising attack must not retrigger');assert.equal(feed(detector,hit('hihat',.2),1).length,1,'a fresh strike rearms after the spectral valley');
 }
 });

 test('hi-hat relearning captures late decay after each strike including the last and preserves fresh tom hits',async()=>{
 for(const other of ['tom','floor','kick']){
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('hihat',true);
 const tail=Core.unit(templates[other].map((v,i)=>v*.85+templates.hihat[i]*.45));assert.deepEqual(Core.recognize(tail,templates).roles,[other],'late decay can resemble a tom before it is learned');
 for(const t of [1000,7000,13000]){
  r.time(t);if(r.input.calibration?.waitingStrike)r.input.nextSound();r.frame(templates.hihat,t);r.frame(tail,t+3615);assert.ok(r.input.calibration);assert.ok(r.input.ringing.hihat.length);assert.equal(r.input.calibration.samples.length,(t-1000)/6000+1,'ringing never adds an attack sample');
  if(t===1000){r.input.nextSound();assert.equal(r.input.calibration.waitingStrike,true,'cannot arm next strike during the three-second decay');}
 }
 assert.equal(r.input.calibration.finishing,true);r.time(18000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.equal(r.input.ready,true);r.input.setEnabled(true);r.frame(tail,19000);assert.equal(r.hits.length,0,'late hi-hat decay sends no false tom');r.frame(templates[other],19100);assert.deepEqual(r.hits.at(-1).roles,[other],'a fresh tom is not blocked by a blanket hi-hat cooldown');r.frame(templates.snare,19200);assert.deepEqual(r.hits.at(-1).roles,['snare']);
 const fresh=rig({storageData:r.storageData});await fresh.input.start();fresh.input.setEnabled(true);fresh.frame(tail,1000);assert.equal(fresh.hits.length,0,'late decay filter survives reconnect');
 }
 });

 test('near-exact learned hi-hat tails beat a kick-like match but preserve clear fresh strikes',()=>{
 const templates=train(),tail=Core.unit(templates.kick.map((v,i)=>v+templates.hihat[i]*.23));
 const before=Core.recognize(tail,templates);assert.deepEqual(before.roles,['kick']);assert.ok(before.confidence>.97);
 const ringing={hihat:[tail]};assert.equal(Core.recognize(tail,templates,{},ringing).reason,'ringing');
 for(const role of Core.ROLES)assert.deepEqual(Core.recognize(templates[role],templates,{},ringing).roles,[role],role+' fresh attack preserved');
 });

test('gameplay troubleshooting recording survives panel close, stops from highway and keeps the EAD connected',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();const app=setup(),n=app.nodes;let capture,timer,playCalls=0;
 class Capture{static isTypeSupported(){return true;}constructor(stream){assert.equal(stream,r.input.stream);this.state='inactive';this.mimeType='audio/webm';capture=this;}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['ead audio'])});this.onstop();}}
 const Base=require('../public/audio-drum-recorder.js').Recorder;class Recorder extends Base{constructor(options){super({...options,url:{createObjectURL:()=> 'blob:ead-recording',revokeObjectURL(){}},setTimer:(fn,ms)=>{timer={fn,ms};return 1;},clearTimer(){}});}}
 const sandbox={module:{exports:{}},require:name=>name.includes('core')?Core:{Recorder},MediaRecorder:Capture,addEventListener(){}};vm.runInNewContext(fs.readFileSync(require.resolve('../public/audio-drum-setup.js'),'utf8'),sandbox);
 sandbox.module.exports({document:app.document,input:r.input,onPlay:()=>{playCalls++;n.controllerDialog.close();}});n.controllerDialog.showModal();await n.audioDrumRecordGame.click();await n.controllerDialog.emit('close');
 assert.equal(playCalls,1);assert.equal(r.input.enabled,true);assert.equal(capture.state,'recording');assert.equal(timer.ms,90000);assert.equal(n.audioDrumRecordLive.hidden,false);assert.ok(r.input.stream);assert.equal(r.stops,0);
 await n.audioDrumRecordLiveStop.click();assert.equal(capture.state,'inactive');assert.equal(n.audioDrumRecordLive.hidden,true);assert.equal(n.audioDrumRecordingDownload.href,'blob:ead-recording');assert.ok(r.input.stream);assert.equal(r.input.enabled,true);assert.equal(r.stops,0);
 n.controllerDialog.showModal();await n.audioDrumRecordGame.click();assert.equal(capture.state,'recording');r.input.stop();assert.equal(capture.state,'inactive','disconnect ends recording');assert.equal(n.audioDrumRecordLive.hidden,true);
 await r.input.start();await n.audioDrumRecord.click();assert.equal(timer.ms,45000);await n.controllerDialog.emit('close');assert.equal(capture.state,'inactive','ordinary kit test still stops when panel closes');
});

 test('hi-hat and cymbal strike examples can veto a confident but ambiguous mean match',()=>{
 const vector=degrees=>{const v=Array(48).fill(0),a=degrees*Math.PI/180;v[35]=Math.cos(a);v[40]=Math.sin(a);return v;};
 const hats=[vector(5),vector(5),vector(55)],templates={hihat:Core.template(hats),cymbal:vector(60)},variants={hihat:hats,cymbal:[vector(60),vector(60),vector(60)]};
 assert.deepEqual(Core.recognize(vector(60),templates).roles,['cymbal'],'the mean-only match previously chose Orange');
 assert.deepEqual(Core.recognize(vector(60),templates,{}, {},variants).roles,[],'a near-equal saved Yellow attack vetoes Orange');
 assert.deepEqual(Core.recognize(templates.hihat,templates,{}, {},variants).roles,['hihat'],'distinct Yellow remains playable');
 assert.deepEqual(Core.recognize(vector(90),templates,{}, {},variants).roles,['cymbal'],'distinct Orange remains playable');
 assert.deepEqual(Core.recognize(vector(60),{snare:templates.hihat,cymbal:templates.cymbal},{}, {},{snare:hats}).roles,[],'near-equal snare examples also veto a false Orange');
 });

test('guided full-kit soundcheck saves measured overlaps without erasing individual sounds',async()=>{
 const r=rig();await r.input.start();r.input.templates=train();const singles=structuredClone(r.input.templates);r.input.calibrateFullKit();assert.equal(r.input.calibration.queue.length,7);assert.equal(r.input.enabled,false);assert.match(r.input.message,/together once/);let t=1000;
 while(r.input.calibration){
  const c=r.input.calibration,key=c.queue[0];if(c.waiting){r.time(t);r.input.nextSound();}
  const feature=combinedFeature(key.split('+'),.4);
  for(let i=0;i<3;i++){r.time(t);if(c.waitingStrike)r.input.nextSound();r.frame(feature,t);t+=1500;}
  assert.ok(r.input.combinations[key],key+' must be learned');assert.deepEqual(r.input.templates,singles);
 }
 assert.equal(Object.keys(r.input.combinations).length,7);assert.match(r.input.message,/Full-kit combinations saved/);r.input.setEnabled(true);
 for(const key of Object.keys(r.input.combinations)){r.frame(combinedFeature(key.split('+'),.4),t);t+=1500;assert.deepEqual(r.hits.at(-1).roles.slice().sort(),key.split('+').sort(),key);}
 const fresh=rig({storageData:r.storageData});await fresh.input.start();assert.equal(Object.keys(fresh.input.combinations).length,7);for(const role of Core.ROLES)assert.ok(Core.similarity(fresh.input.templates[role],singles[role])>.999999999);
});

 test('only near-exact measured combinations use the narrow overlap margin',()=>{
 const v=a=>{const x=Array(48).fill(0);x[0]=Math.cos(a);x[1]=Math.sin(a);return x;};const templates={snare:v(0),hihat:v(1.4)},combos={'snare+hihat':v(.2)};
 assert.deepEqual(Core.recognize(v(.2),templates,combos).roles,['snare','hihat'],'near-exact measured overlap beats a similar single');
 assert.deepEqual(Core.recognize(v(.1),templates,combos).roles,['snare'],'only the agreed snare survives a partial match');
 assert.deepEqual(Core.recognize(v(0),templates,combos).roles,['snare'],'a close single is never promoted to a combination');
 });

 test('partial whole-kit matches keep only shared pads and preserve independent-color ambiguity',()=>{
 const v=(...indices)=>{const a=Array(48).fill(0);for(const i of indices)a[i]=1;return Core.unit(a);};
 const feature=v(0),templates={snare:v(3),hihat:v(4),kick:v(5),floor:v(6)};
 const combos={'snare+hihat':feature,'snare+kick':feature};const result=Core.recognize(feature,templates,combos);
 assert.deepEqual(result.roles,['snare']);assert.equal(result.partialMatch,true);
 assert.deepEqual(Core.recognize(feature,templates,{...combos,'hihat+kick':feature}).roles,[],'disjoint rivals cannot invent consensus');
 assert.deepEqual(Core.recognize(feature,{...templates,floor:feature},combos).roles,[],'a competing floor tom cancels the shared snare');
 const weak=v(0,1);assert.deepEqual(Core.recognize(weak,templates,combos).roles,[],'weak similarities do not qualify');
 assert.deepEqual(Core.recognize(feature,templates,{}).roles,[],'no measured combinations means no synthetic overlaps');
 });

test('distinct changed hi-hat recovers below general confidence without weakening other colors or tails',()=>{
 const basis=i=>Array.from({length:48},(_,j)=>+(i===j));
 const templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,basis(i)]));
 const variants=Object.fromEntries(Core.ROLES.map(r=>[r,[templates[r],templates[r],templates[r]]]));
 const changed=Core.unit(Array.from({length:48},(_,i)=>i===1?.76:i===20?Math.sqrt(1-.76**2):0));
 assert.deepEqual(Core.recognize(changed,templates,{}, {},variants).roles,['hihat']);
 assert.deepEqual(Core.recognize(changed,templates).roles,[],'needs measured examples');
 assert.deepEqual(Core.recognize(changed,templates,{}, {hihat:[changed]},variants).roles,[],'known ringing stays ignored');
 const rivals={...templates,cymbal:changed};assert.notDeepEqual(Core.recognize(changed,rivals,{}, {},variants).roles,['hihat'],'close cymbal does not become yellow');
 const combination={'snare+hihat':changed};assert.notDeepEqual(Core.recognize(changed,templates,combination,{},variants).roles,['hihat'],'measured overlaps remain rivals');
 const changedTom=changed.map((v,i)=>i===1?0:i===2?.76:v);assert.deepEqual(Core.recognize(changedTom,templates,{}, {},variants).roles,[],'no general confidence reduction');
});

test('measured tom and hi-hat variants recover clear attacks while close rivals and tails stay blocked',()=>{
 const axis=i=>Array.from({length:48},(_,j)=>+(i===j));
 for(const role of ['hihat','tom','floor']){
  const templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,axis(i)]));
  const feature=axis(20),score=role==='hihat'?.84:.94,gap=role==='hihat'?.09:.03;
  const example=(s,index)=>Array.from({length:48},(_,i)=>i===20?s:i===index?Math.sqrt(1-s*s):0);
  const variants=Object.fromEntries(Core.ROLES.map(r=>[r,[templates[r],templates[r],templates[r]]]));
  variants[role]=[example(score,21),example(score,22),example(score,23)];
  const rival=role==='tom'?'floor':'tom';templates[rival]=example(score-gap,24);templates.kick=example(score-gap,26);
  assert.deepEqual(Core.recognize(feature,templates,{}, {},variants).roles,[role],role+' measured attack');
  templates[rival]=example(score-.01,24);templates.kick=example(score-.01,26);
  assert.deepEqual(Core.recognize(feature,templates,{}, {},variants).roles,[],role+' close rival');
  templates[rival]=axis(25);templates.kick=axis(26);
  assert.deepEqual(Core.recognize(feature,templates,{}, {[role]:[feature]},variants).roles,[],role+' known decay');
 }
});

test('Orange and kick measured attacks recover with separation; Orange decay never fires a low drum',()=>{
 const axis=i=>Array.from({length:48},(_,j)=>+(i===j));
 const example=(s,index)=>Array.from({length:48},(_,i)=>i===20?s:i===index?Math.sqrt(1-s*s):0);
 for(const role of ['cymbal','kick']){
  const feature=axis(20),templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,axis(i)])),score=role==='cymbal'?.88:.94,gap=role==='cymbal'?.09:.04;
  const variants=Object.fromEntries(Core.ROLES.map(r=>[r,[templates[r],templates[r],templates[r]]]));
  variants[role]=[example(score,21),example(score,22),example(score,23)];
  templates.tom=example(score-gap,24);templates.floor=example(score-gap,25);
  assert.deepEqual(Core.recognize(feature,templates,{}, {},variants).roles,[role]);
  const ring=Core.recognize(feature,templates,{}, {cymbal:[feature]},variants);
  assert.deepEqual(ring.roles,[]);assert.equal(ring.ringingRole,'cymbal');
  templates.tom=example(score-.01,24);templates.floor=example(score-.01,25);
  assert.deepEqual(Core.recognize(feature,templates,{}, {},variants).roles,[],'close low-drum rivals stay uncertain');
 }
 const templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,axis(i)]));
 const decay=example(.975,21);templates.kick=example(.95,22);
 const result=Core.recognize(axis(20),templates,{}, {cymbal:[decay]});assert.deepEqual(result.roles,[]);assert.equal(result.ringingRole,'cymbal');
 assert.deepEqual(Core.recognize(axis(5),{...templates,kick:axis(5)}, {},{cymbal:[decay]}).roles,['kick'],'fresh distinct kick still wins');
});

test('snare examples veto extra Orange and uncertain tom colors without blocking distinct drums',()=>{
 const axis=i=>Array.from({length:48},(_,j)=>+(i===j));
 const near=(s,i)=>Array.from({length:48},(_,j)=>j===20?s:j===i?Math.sqrt(1-s*s):0);
 const feature=axis(20),templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,axis(i)])),variants={snare:[near(.94,21),near(.94,22),near(.94,23)]};
 const combo={'snare+cymbal':near(.96,24)};
 assert.deepEqual(Core.recognize(feature,templates,combo,{},variants).roles,['snare'],'keep the clear snare without inventing Orange');
 for(const role of ['tom','floor']){
  const rival={...templates,[role]:near(.96,25)};
  assert.deepEqual(Core.recognize(feature,rival,{}, {},variants).roles,[],'near snare example vetoes '+role);
  assert.deepEqual(Core.recognize(axis(Core.ROLES.indexOf(role)),templates,{}, {},variants).roles,[role],'distinct '+role+' remains playable');
 }
});

test('changed snare vetoes floor and crash with moderate leads, while distinct hits remain playable',()=>{
 const axis=i=>Array.from({length:48},(_,j)=>+(i===j)),near=(s,i)=>Array.from({length:48},(_,j)=>j===20?s:j===i?Math.sqrt(1-s*s):0);
 for(const [role,own,snare] of [['floor',.898,.823],['tom',.898,.823],['cymbal',.889,.868]]){
  const templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,axis(i)]));templates[role]=near(own,21);templates.snare=near(snare,22);
  assert.deepEqual(Core.recognize(axis(20),templates).roles,[],role+' must decisively beat snare');
  assert.deepEqual(Core.recognize(templates[role],templates).roles,[role],'distinct learned '+role+' is preserved');
 }
});

test('a measured snare/crash overlap can preserve only Red when the saved snare clearly beats independent pads',()=>{
 const axis=i=>Array.from({length:48},(_,j)=>+(i===j)),near=(s,i)=>Array.from({length:48},(_,j)=>j===20?s:j===i?Math.sqrt(1-s*s):0);
 const templates=Object.fromEntries(Core.ROLES.map((r,i)=>[r,axis(i)])),variants={snare:[near(.88,21),near(.88,22),near(.88,23)]};templates.cymbal=near(.85,24);
 assert.deepEqual(Core.recognize(axis(20),templates,{'snare+cymbal':near(.92,25)}, {},variants).roles,['snare']);
 templates.cymbal=near(.87,24);assert.deepEqual(Core.recognize(axis(20),templates,{'snare+cymbal':near(.92,25)}, {},variants).roles,[],'a close independent cymbal remains uncertain');
});

 test('snare relearning captures late decay after each strike including the last and preserves fresh tom hits',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('snare',true);
 const tail=Core.unit(templates.tom.map((v,i)=>v*.85+templates.snare[i]*.45));assert.deepEqual(Core.recognize(tail,templates).roles,['tom'],'late decay can resemble a tom before it is learned');
 for(const t of [1000,5000,9000]){
  r.time(t);if(r.input.calibration?.waitingStrike)r.input.nextSound();r.frame(templates.snare,t);r.frame(tail,t+2239);assert.ok(r.input.calibration);assert.ok(r.input.ringing.snare.length);assert.equal(r.input.calibration.samples.length,(t-1000)/4000+1,'ringing never adds an attack sample');
  if(t===1000){r.input.nextSound();assert.equal(r.input.calibration.waitingStrike,true,'cannot arm next strike during the three-second decay');}
 }
 assert.equal(r.input.calibration.finishing,true);r.time(12000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);assert.equal(r.input.ready,true);r.input.setEnabled(true);r.frame(tail,13000);assert.equal(r.hits.length,0,'late snare decay sends no false tom');r.frame(templates.tom,13100);assert.deepEqual(r.hits.at(-1).roles,['tom'],'a fresh tom is not blocked by a blanket snare cooldown');r.frame(templates.snare,13200);assert.deepEqual(r.hits.at(-1).roles,['snare']);
 const fresh=rig({storageData:r.storageData});await fresh.input.start();fresh.input.setEnabled(true);fresh.frame(tail,1000);assert.equal(fresh.hits.length,0,'late decay filter survives reconnect');
 });

test('manual snare relearn saves crash-like and late kick-like decay while real kick and crash still score',async()=>{
 const r=rig();await r.input.start();const templates=train();r.input.templates={...templates};r.input.calibrate('snare',true);
 const crashTail=Core.unit(templates.cymbal.map((v,i)=>v*.9+templates.snare[i]*.3)),kickTail=Core.unit(templates.kick.map((v,i)=>v*.9+templates.snare[i]*.3));
 for(const t of [1000,5000,9000]){r.time(t);if(r.input.calibration.waitingStrike)r.input.nextSound();r.frame(templates.snare,t);r.frame(crashTail,t+416);r.frame(kickTail,t+2239);}
 r.time(12000);r.input.frame({type:'meter',rms:0});assert.equal(r.input.calibration,null);r.input.setEnabled(true);
 for(const feature of [crashTail,kickTail])r.frame(feature,13000);assert.equal(r.hits.length,0);
 for(const [i,role] of ['snare','cymbal','kick'].entries()){r.frame(templates[role],13100+i*100);assert.deepEqual(r.hits.at(-1).roles,[role]);}
});
