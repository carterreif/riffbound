const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const API=require('../public/controller-input.js'),E=require('../public/engine.js'),D=E.Difficulties,L=require('../public/song-library.js');
const adapter=require.resolve('./upload-flow.test.cjs'),code=fs.readFileSync(adapter,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',code+'\nreturn {setup,until};')(createRequire(adapter));
function appRig({layout='five',part='drums',mobile=false,notes,storage=new Map(),missingControls=[],deviceName='Physical test controller',browserOverrides={}}={}){
 let hub;const pad={index:0,id:deviceName,mapping:'standard',connected:true,buttons:Array.from({length:16},()=>({pressed:false,value:0})),axes:[0,0]},ports=new Map(),midi={inputs:ports};let pads=[pad],midiFailure=null;
 const browserEvents=new Map();
 class Hub extends API.Hub{constructor(options){super({...options,storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});hub=this;}}
 const record=L.validate({id:'d'.repeat(64),title:'Controller soundcheck',artist:'Test',instrument:part,musicEnd:16,bpm:120,beat:.5,charts:{[part]:D.build(notes||[{time:1,lane:0,duration:0}],part,.5)},audioBlob:new Blob([new Uint8Array([1,2,3])]),quality:{drumLayout:layout}});
 record.audioBlob=new Blob([new Uint8Array([1,2,3])]);const savedSongs=new Map([[record.id,record]]);
 const app=setup({mobile,savedSongs,chartFixture:[],missingControls,browserOverrides:{RiffControllerInput:{...API,Hub},navigator:{getGamepads:()=>pads,requestMIDIAccess:async()=>{if(midiFailure)throw midiFailure;return midi;}},addEventListener:(event,fn)=>{const listeners=browserEvents.get(event)||[];listeners.push(fn);browserEvents.set(event,listeners);},...browserOverrides}});
 const button=(i,down)=>pad.buttons[i]={pressed:down,value:down?1:0};
 const open=async()=>{await until(()=>app.nodes.setlistEntries.children.length===2);await app.nodes.setlistEntries.children[1].click();assert.equal(app.nodes.trackTitle.textContent,record.title,app.nodes.statusMessage.textContent);};
 const row=a=>app.nodes.controllerMappings.children.find(n=>n.dataset.action===a);
 const learn=async(action,index,t)=>{await row(action).children[2].children[0].click();button(index,true);app.tick(t);button(index,false);app.tick(t+.02);};
 return {app,pad,hub,ports,midi,storage,record,button,row,learn,open,disconnect:()=>pads=[],midiFail:error=>midiFailure=error,emit:event=>(browserEvents.get(event)||[]).forEach(fn=>fn())};
}
for(const layout of ['four','five'])for(const mobile of [false,true])test(`${mobile?'mobile':'desktop'} ${layout}-lane controller setup learns all pads and scores the actual saved chart`,async()=>{
 const count=layout==='four'?4:5,notes=[...Array.from({length:count},(_,lane)=>({time:1,lane,duration:0})),{time:1,lane:5,duration:0},{time:1.09,lane:5,duration:0}],r=appRig({layout,mobile,notes}),{app}=r,n=app.nodes;
 await r.open();const original=JSON.stringify([...app.savedSongs.values()][0]);await n.controllerButton.click();assert.equal(n.controllerDialog.open,true);assert.equal(n.controllerContext.value,'drums-'+layout);assert.equal(r.hub.list().length,1);
 for(let i=0;i<count;i++)await r.learn('lane'+i,i,.1+i*.1);await r.learn('kick',5,.8);assert.match(n.controllerStatus.textContent,/assigned.*Saved/);assert.equal(app.updateSafety.canReload(),false);
 assert.equal(r.row('lane0').children[0].textContent,'Red '+(layout==='four'?'pad':'snare'));assert.equal(r.row('lane4')===undefined,layout==='four');
 r.button(0,true);app.tick(.9);assert.match(n.controllerLastInput.textContent,/Button 1.*Red/);assert.equal(r.row('lane0').classList.contains('controller-hit'),true);assert.equal(n.score.textContent,'000,000');r.button(0,false);app.tick(.95);
 n.controllerDialog.close();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);
 for(let i=0;i<count;i++)r.button(i,true);r.button(5,true);app.tick(start+1);r.button(5,false);app.tick(start+1.04);r.button(5,true);app.tick(start+1.09);app.tick(start+18);
 assert.match(n.resultNotes.textContent,new RegExp(`${count+2} of ${count+2} notes hit`));assert.equal(n.resultAccuracy.textContent,'100%');assert.equal(JSON.stringify([...app.savedSongs.values()][0]),original,'mapping never rewrites song charts or audio');
 const fresh=appRig({layout,storage:r.storage});await fresh.open();await fresh.app.nodes.controllerButton.click();assert.match(fresh.row('kick').children[1].textContent,/Button 6/);
});
test('MIDI setup permission, learning, preset and real scoring include repeated kick note-ons without note-offs',async()=>{
 const r=appRig({layout:'four',notes:[{time:1,lane:0,duration:0},{time:1,lane:5,duration:0},{time:1.09,lane:5,duration:0}]}),{app}=r,n=app.nodes;await r.open();await n.controllerButton.click();assert.equal(r.hub.midi,null);
 r.midiFail(Object.assign(Error('Denied'),{name:'NotAllowedError'}));await n.controllerEnableMidi.click();assert.match(n.controllerStatus.textContent,/permission was blocked/);assert.equal(n.controllerEnableMidi.disabled,false);r.midiFail(null);
 const port={id:'usb-kit',name:'USB test drums',manufacturer:'Test',state:'connected'};r.ports.set(port.id,port);await n.controllerEnableMidi.click();assert.equal(n.controllerDevice.value,'midi:usb-kit');await n.controllerPreset.click();
 await r.row('lane0').children[2].children[0].click();port.onmidimessage({data:[0x99,39,90]});assert.match(n.controllerStatus.textContent,/assigned.*Note 39/);assert.match(r.row('lane0').children[1].textContent,/Note 39/);port.onmidimessage({data:[0x99,39,80]});assert.equal(r.row('lane0').classList.contains('controller-hit'),true);assert.equal(n.score.textContent,'000,000');
 n.controllerDialog.close();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);app.tick(start+1);
 port.onmidimessage({data:[0x99,39,90]});port.onmidimessage({data:[0x99,36,90]});app.tick(start+1.09);port.onmidimessage({data:[0x99,36,90]});app.tick(start+18);assert.match(n.resultNotes.textContent,/3 of 3 notes hit/);assert.equal(n.resultAccuracy.textContent,'100%');
});
test('guitar controller holds and simultaneous strum use existing sustain scoring; blur releases inputs',async()=>{
 const r=appRig({part:'guitar',notes:[{time:1,lane:0,duration:1}]}),{app}=r,n=app.nodes;await r.open();await n.controllerButton.click();assert.equal(n.controllerContext.value,'frets');await r.learn('strum',8,.1);await r.learn('lane0',0,.2);n.controllerDialog.close();
 await app.radios.mode.find(x=>x.value==='strum').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);r.button(0,true);r.button(8,true);app.tick(start+1);r.button(8,false);app.tick(start+1.5);assert.equal(app.frets[0].classList.contains('active'),true);assert.ok(Number(n.score.textContent.replaceAll(',',''))>100);
 r.emit('blur');assert.equal(n.playText.textContent,'RESUME TRACK');assert.equal(app.frets[0].classList.contains('active'),false);r.emit('focus');await n.pauseButton.click();app.tick(start+1.6);assert.equal(app.frets[0].classList.contains('active'),false,'held inputs cannot relatch after resume until released');r.button(0,false);app.tick(start+1.7);
});
test('mapping dialog pauses a run, blocks keyboard scoring, cancels capture on close and suppresses held controls',async()=>{
 const r=appRig(),{app}=r,n=app.nodes;await r.open();await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');app.tick(app.sources.at(-1).when+.5);await n.controllerButton.click();assert.equal(n.playText.textContent,'RESUME TRACK');
 await app.key('keydown','KeyD');assert.equal(app.frets[0].classList.contains('active'),false);await r.row('lane0').children[2].children[0].click();assert.ok(r.hub.learning);n.controllerDialog.close();await n.controllerDialog.emit('close');assert.equal(r.hub.learning,null);assert.equal(n.playText.textContent,'RESUME TRACK');
});
test('mapped pause/resume is edge-triggered and controller disconnect cannot release a keyboard-owned fret',async()=>{
 const r=appRig({part:'guitar',notes:[{time:1,lane:0,duration:2}]}),{app}=r,n=app.nodes;await r.open();await n.controllerButton.click();await r.learn('pause',9,.1);await r.learn('lane0',0,.2);n.controllerDialog.close();await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);
 r.button(9,true);app.tick(start+.6);assert.equal(n.playText.textContent,'RESUME TRACK');app.tick(start+.61);assert.equal(n.playText.textContent,'RESUME TRACK');r.button(9,false);app.tick(start+.62);r.button(9,true);app.tick(start+.63);await until(()=>n.playText.textContent==='RESTART TRACK');r.button(9,false);app.tick(start+.64);
 await app.key('keydown','KeyD');r.button(0,true);app.tick(start+1);assert.equal(app.frets[0].classList.contains('active'),true);r.disconnect();app.tick(start+1.01);assert.equal(app.frets[0].classList.contains('active'),true);await app.key('keyup','KeyD');assert.equal(app.frets[0].classList.contains('active'),false);
});
test('device/layout selectors, clear and enable controls edit only the selected profile',async()=>{
 const r=appRig(),{app}=r,n=app.nodes;await r.open();await n.controllerButton.click();await n.controllerPreset.click();assert.ok(r.hub.mapping('gamepad:0','drums-five').lane4.length);
 n.controllerContext.value='drums-four';await n.controllerContext.emit('change');assert.equal(r.row('lane4'),undefined);await n.controllerPreset.click();assert.ok(r.hub.mapping('gamepad:0','drums-four').lane3.length);await r.row('lane3').children[2].children[1].click();assert.equal(r.hub.mapping('gamepad:0','drums-four').lane3,undefined);assert.ok(r.hub.mapping('gamepad:0','drums-five').lane4.length);
 await n.controllerClear.click();assert.equal(Object.keys(r.hub.mapping('gamepad:0','drums-four')).length,0);n.controllerEnabled.checked=false;await n.controllerEnabled.emit('change');assert.equal(r.hub.enabled,false);assert.equal(JSON.parse(r.storage.get(API.STORAGE_KEY)).enabled,false);
});
test('World Tour preset button scores orange cymbal and kick separately on the five-lane chart',async()=>{
 const r=appRig({notes:[{time:1,lane:3,duration:0},{time:2,lane:5,duration:0}]}),{app}=r,n=app.nodes;await r.open();await n.controllerButton.click();assert.equal(n.controllerWorldTourPreset.disabled,false);await n.controllerWorldTourPreset.click();assert.match(n.controllerStatus.textContent,/Orange RB.*Kick LB/);
 n.controllerContext.value='drums-four';await n.controllerContext.emit('change');assert.equal(n.controllerWorldTourPreset.disabled,false);n.controllerContext.value='drums-five';await n.controllerContext.emit('change');n.controllerDialog.close();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);
 r.button(5,true);app.tick(start+1);assert.equal(n.score.textContent,'000,100');r.button(5,false);app.tick(start+1.1);r.button(4,true);app.tick(start+2);app.tick(start+18);assert.match(n.resultNotes.textContent,/2 of 2 notes hit/);assert.equal(n.resultAccuracy.textContent,'100%');
});
test('cached version 101 HTML without the new preset button still opens setup and learns inputs',async()=>{
 const r=appRig({missingControls:['controllerWorldTourPreset']});await r.open();await r.app.nodes.controllerButton.click();await r.learn('kick',4,.1);assert.match(r.row('kick').children[1].textContent,/Button 5/);
});
for(const part of ['guitar','bass','vocals'])test(`built-in standard controller mapping plays ${part} without opening setup or assigning controls`,async()=>{
 const notes=[0,1,2,3,4].map(lane=>({time:1,lane,duration:0})),r=appRig({part,notes}),{app}=r,n=app.nodes;await r.open();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);assert.equal(n.controllerDialog.open,false);
 for(const button of [0,1,3,2,4])r.button(button,true);app.tick(start+1);app.tick(start+18);assert.match(n.resultNotes.textContent,/5 of 5 notes hit/);assert.equal(n.resultAccuracy.textContent,'100%');assert.equal(r.storage.size,0,'built-in mappings need no saved custom data');
});
for(const layout of ['four','five'])test(`recognized Guitar Hero drums play ${layout}-lane chart with automatic built-ins`,async()=>{
 const count=layout==='four'?4:5,notes=[...Array.from({length:count},(_,lane)=>({time:1,lane,duration:0})),{time:1,lane:5,duration:0}],r=appRig({layout,deviceName:'Guitar Hero Wireless Drum Kit',notes}),{app}=r,n=app.nodes;await r.open();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);for(const button of layout==='four'?[1,3,2,0,4]:[1,3,2,5,0,4])r.button(button,true);app.tick(start+1);app.tick(start+18);assert.match(n.resultNotes.textContent,new RegExp(`${count+1} of ${count+1} notes hit`));assert.equal(n.resultAccuracy.textContent,'100%');
});
test('generic Xbox kit needs only one instrument choice; switching layouts loads built-ins and restore preserves other custom layouts',async()=>{
 const r=appRig({deviceName:'Xbox 360 Controller'}),n=r.app.nodes;await r.open();await n.controllerButton.click();assert.match(n.controllerMappingMode.textContent,/Built-in Standard gamepad setup is active/);n.controllerProfile.value='gh-drums';await n.controllerProfile.emit('change');assert.match(n.controllerMappingMode.textContent,/Guitar Hero Xbox 360 drums setup is active/);assert.match(r.row('kick').children[1].textContent,/Button 5/);
 await r.learn('kick',7,.1);assert.match(n.controllerMappingMode.textContent,/saved custom/);assert.equal(n.controllerRestoreBuiltins.disabled,false);n.controllerContext.value='drums-four';await n.controllerContext.emit('change');assert.match(r.row('kick').children[1].textContent,/Button 5/);assert.equal(n.controllerRestoreBuiltins.disabled,true);n.controllerContext.value='drums-five';await n.controllerContext.emit('change');await n.controllerRestoreBuiltins.click();assert.equal(n.controllerRestoreBuiltins.disabled,true);assert.doesNotMatch(r.row('kick').children[1].textContent,/Button 8/);
 const fresh=appRig({storage:r.storage,deviceName:'Xbox 360 Controller'});await fresh.open();await fresh.app.nodes.controllerButton.click();assert.equal(fresh.app.nodes.controllerProfile.value,'gh-drums');
});
test('cached page without built-in setup controls still runs default input and existing mapping UI',async()=>{
 const r=appRig({missingControls:['controllerProfile','controllerMappingMode','controllerRestoreBuiltins']});await r.open();await r.app.nodes.controllerButton.click();assert.match(r.row('kick').children[1].textContent,/Button 6/);await r.learn('kick',7,.1);assert.match(r.row('kick').children[1].textContent,/Button 8/);
});


test('the built-in Start mapping opens the pause menu, suppresses pads and resumes with a fresh button press',async()=>{
 const r=appRig({deviceName:'Xbox 360 Controller'}),{app}=r,n=app.nodes;await r.open();await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources[0].when;app.tick(start+.5);r.button(9,true);app.tick(start+.6);assert.equal(n.pauseDialog.open,true);assert.equal(n.pauseResume.textContent,'Resume song');app.tick(start+.61);assert.equal(n.pauseDialog.open,true);
 r.button(9,false);app.tick(start+.62);r.button(1,true);app.tick(start+1);assert.equal(app.frets[0].classList.contains('active'),false);assert.equal(n.score.textContent,'000,000');r.button(1,false);app.tick(start+1.01);r.button(9,true);app.tick(start+1.02);await until(()=>n.playText.textContent==='RESTART TRACK');assert.equal(n.pauseDialog.open,false);assert.equal(app.sources.length,1);
});

for(const layout of ['four','five'])test(`EAD switch saves the MIDI setup and scores every independent ${layout}-lane pad through real gameplay`,async()=>{
 const count=layout==='four'?4:5,notes=[...Array.from({length:count},(_,lane)=>({time:1,lane,duration:0})),{time:1,lane:5,duration:0}],r=appRig({layout,notes}),{app}=r,n=app.nodes;
 await r.open();await n.controllerButton.click();assert.equal(n.controllerEadEnabled.disabled,true);assert.match(n.controllerEadStatus.textContent,/Enable MIDI/);
 const port={id:'ead',name:'EAD50 Port 1',manufacturer:'Yamaha',state:'connected'};r.ports.set(port.id,port);await n.controllerEnableMidi.click();assert.equal(n.controllerEadEnabled.disabled,false);assert.equal(n.controllerEadEnabled.checked,true);
 n.controllerEadEnabled.checked=true;await n.controllerEadEnabled.emit('change');assert.equal(n.controllerProfile.value,'ead50-drums');assert.equal(n.controllerEadModel.value,'ead50-drums');assert.match(n.controllerEadStatus.textContent,/built-in drum mappings loaded/);assert.match(n.controllerMappingMode.textContent,/All drum colors and kick are mapped/);
 const id='midi:ead';r.hub.assign(id,'drums-'+layout,'lane0',['n:9:39']);const custom=JSON.stringify(r.hub.mapping(id,'drums-'+layout));n.controllerEadEnabled.checked=false;await n.controllerEadEnabled.emit('change');assert.equal(r.hub.profileInfo(id).profile,'midi-drums');assert.equal(JSON.stringify(r.hub.mapping(id,'drums-'+layout)),custom);
 n.controllerEadEnabled.checked=true;await n.controllerEadEnabled.emit('change');assert.match(n.controllerEadStatus.textContent,/saved custom/);assert.equal(JSON.parse(r.storage.get(API.STORAGE_KEY)).deviceProfiles['midi:Yamaha:EAD50 Port 1:ead'],'ead50-drums');
 n.controllerContext.value='frets';await n.controllerContext.emit('change');assert.equal(n.controllerEadEnabled.disabled,true);assert.equal(r.row('lane0').children[1].textContent,'Unassigned');n.controllerContext.value='drums-'+layout;await n.controllerContext.emit('change');assert.equal(n.controllerEadEnabled.checked,true);
 port.onmidimessage({data:[0x99,39,90]});assert.equal(n.score.textContent,'000,000');assert.match(n.controllerLastInput.textContent,/Red/);n.controllerDialog.close();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);app.tick(start+1);
 for(const note of layout==='four'?[39,42,48,41,36]:[39,42,48,49,41,36])port.onmidimessage({data:[0x99,note,90]});app.tick(start+18);assert.match(n.resultNotes.textContent,new RegExp(`${count+1} of ${count+1} notes hit`));assert.equal(n.resultAccuracy.textContent,'100%');
});
test('EAD controls are optional in cached older HTML and permission failures leave setup recoverable',async()=>{
 const r=appRig({missingControls:['controllerEadEnabled','controllerEadStatus','controllerEadModel','controllerEadGuide']});await r.open();await r.app.nodes.controllerButton.click();r.midiFail(Object.assign(Error('Denied'),{name:'NotAllowedError'}));await r.app.nodes.controllerEnableMidi.click();assert.match(r.app.nodes.controllerStatus.textContent,/permission was blocked/);assert.equal(r.app.nodes.controllerEnableMidi.disabled,false);
});

for(const model of [10,20,50])for(const layout of ['four','five'])test(`EAD${model} named input plays the full ${layout}-lane chart without pad-by-pad setup`,async()=>{
 const count=layout==='four'?4:5,notes=[...Array.from({length:count},(_,lane)=>({time:1,lane,duration:0})),{time:1,lane:5,duration:0}],r=appRig({layout,notes}),{app}=r,n=app.nodes;await r.open();const port={id:'ead',name:`EAD${model} Port 1`,manufacturer:'Yamaha',state:'connected'};r.ports.set(port.id,port);
 await n.controllerButton.click();await n.controllerEnableMidi.click();assert.equal(n.controllerEadEnabled.checked,true);assert.equal(n.controllerEadModel.value,`ead${model}-drums`);assert.match(n.controllerMappingMode.textContent,/All drum colors and kick are mapped/);assert.match(n.controllerEadGuide.href,new RegExp(`ead${model}/downloads`));assert.equal(r.storage.size,0,'automatic setup writes no custom overrides');
 n.controllerDialog.close();await app.radios.difficulty.find(x=>x.value==='expert').emit('change');await n.playButton.click();await until(()=>n.playText.textContent==='RESTART TRACK');const start=app.sources.at(-1).when;app.tick(start+.5);app.tick(start+1);for(const note of layout==='four'?[38,42,48,41,36]:[38,42,48,49,41,36])port.onmidimessage({data:[0x99,note,100]});app.tick(start+18);assert.equal(n.resultAccuracy.textContent,'100%');assert.match(n.resultNotes.textContent,new RegExp(`${count+1} of ${count+1} notes hit`));
});
test('generic MIDI adapter selects EAD model once, loads all notes, and complete preset keeps model-specific map on reload',async()=>{
 const r=appRig(),n=r.app.nodes;await r.open();const port={id:'adapter',name:'USB MIDI',manufacturer:'Test',state:'connected'};r.ports.set(port.id,port);await n.controllerButton.click();await n.controllerEnableMidi.click();assert.equal(n.controllerEadEnabled.checked,false);
 n.controllerEadModel.value='ead10-drums';await n.controllerEadModel.emit('change');assert.equal(n.controllerEadEnabled.checked,true);assert.equal(n.controllerProfile.value,'ead10-drums');assert.match(r.row('lane0').children[1].textContent,/Note 37/);assert.match(r.row('lane3').children[1].textContent,/Note 53/);r.hub.clear('midi:adapter','drums-five','lane3');await n.controllerPreset.click();assert.match(r.row('lane3').children[1].textContent,/Note 53/);assert.equal(r.hub.profileInfo('midi:adapter').effectiveProfile,'ead10-drums');
 const fresh=appRig({storage:r.storage});fresh.ports.set(port.id,{...port});await fresh.open();await fresh.app.nodes.controllerButton.click();await fresh.app.nodes.controllerEnableMidi.click();assert.equal(fresh.app.nodes.controllerEadModel.value,'ead10-drums');assert.equal(fresh.app.nodes.controllerEadEnabled.checked,true);
});

for(const layout of ['four','five'])test(`Guitar Hero preset reload keeps every ${layout}-lane pad and kick correctly mapped`,async()=>{
 const r=appRig({layout,deviceName:'Guitar Hero Wireless Drum Kit'}),n=r.app.nodes;await r.open();await n.controllerButton.click();
 assert.match(n.controllerPreset.textContent,/complete Guitar Hero/);
 await n.controllerPreset.click();
 const map=r.hub.mapping('gamepad:0','drums-'+layout);
 for(const [action,button] of [['lane0',1],['lane1',3],['lane2',2],['lane3',5],['kick',4],[layout==='five'?'lane4':'lane3',0]])assert.ok(map[action].some(b=>b.length===1&&b[0]==='b:'+button),action+' '+button);
 assert.deepEqual(map.kick,[['b:4']]);
 assert.equal(map.lane3.some(b=>b.includes('b:4')),false,'pedal never becomes orange');
});

test('instrument model dropdowns load and remember kit/guitar choices with the matching layout',async()=>{
 const r=appRig(),n=r.app.nodes;await r.open();await n.controllerButton.click();
 n.controllerDrumModel.value='ghwor-drums';await n.controllerDrumModel.emit('change');assert.equal(r.hub.profileInfo('gamepad:0').profile,'ghwor-drums');assert.deepEqual(r.hub.mapping('gamepad:0','drums-five').kick,[['b:4']]);assert.match(n.controllerPreset.textContent,/complete Guitar Hero/);
 n.controllerGuitarModel.value='ghwt-guitar';await n.controllerGuitarModel.emit('change');assert.equal(n.controllerContext.value,'frets');assert.ok(r.hub.mapping('gamepad:0','frets').strum.length);
 const reload=appRig({storage:r.storage});await reload.open();await reload.app.nodes.controllerButton.click();assert.equal(reload.app.nodes.controllerGuitarModel.value,'ghwt-guitar');
});

test('nonstandard console adapters get guided controls, saved per device, without guessed presets',async()=>{
 const r=appRig({deviceName:'PS3 guitar adapter'});r.pad.mapping='';await r.open();const n=r.app.nodes;await n.controllerButton.click();
 n.controllerGuitarModel.value='ps3-guitar';await n.controllerGuitarModel.emit('change');assert.deepEqual(r.hub.mapping('gamepad:0','frets'),{});assert.equal(n.controllerPreset.disabled,true);assert.match(n.controllerStatus.textContent,/nonstandard/);
 await n.controllerGuidedSetup.click();const actions=API.actions('frets');let t=.1;
 for(let i=0;i<actions.length;i++){assert.equal(r.hub.learning.action,actions[i]);r.button(i,true);r.app.tick(t);r.app.tick(t+.1);r.button(i,false);r.app.tick(t+.2);t+=.4;}
 assert.equal(r.hub.learning,null);assert.match(n.controllerStatus.textContent,/All controls assigned/);
 for(const action of actions)assert.ok(r.hub.mapping('gamepad:0','frets')[action]?.length,action);
 const reload=appRig({storage:r.storage,deviceName:'PS3 guitar adapter'});reload.pad.mapping='';await reload.open();await reload.app.nodes.controllerButton.click();assert.deepEqual(reload.hub.mapping('gamepad:0','frets'),r.hub.mapping('gamepad:0','frets'));
});

test('Stage Tour dongle preparation selects drum/guitar layouts without claiming an unverified preset',async()=>{
 const r=appRig({deviceName:'Stage Tour PC wireless input'}),n=r.app.nodes;await r.open();await n.controllerButton.click();
 n.controllerDrumModel.value='stage-tour-drums';await n.controllerDrumModel.emit('change');assert.equal(n.controllerContext.value,'drums-four');assert.deepEqual(r.hub.mapping('gamepad:0','drums-four'),{});assert.equal(n.controllerPreset.disabled,true);assert.match(n.controllerStatus.textContent,/not yet verified/);
 await n.controllerGuidedSetup.click();assert.equal(r.hub.learning.action,'lane0');await n.controllerCancelLearn.click();assert.equal(r.hub.learning,null);
 n.controllerGuitarModel.value='stage-tour-guitar';await n.controllerGuitarModel.emit('change');assert.equal(n.controllerContext.value,'frets');assert.deepEqual(r.hub.mapping('gamepad:0','frets'),{});assert.match(n.controllerStatus.textContent,/Bass/);
 await r.learn('lane0',0,.2);assert.deepEqual(r.hub.mapping('gamepad:0','frets').lane0,[['b:0']]);
 const reload=appRig({storage:r.storage,deviceName:'Stage Tour PC wireless input'});await reload.open();await reload.app.nodes.controllerButton.click();assert.equal(reload.hub.profileInfo('gamepad:0').profile,'stage-tour-guitar');assert.deepEqual(reload.hub.mapping('gamepad:0','frets').lane0,[['b:0']]);
});
