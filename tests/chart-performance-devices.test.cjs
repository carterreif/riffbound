const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../public/chart-performance.js'),'utf8');
function rig({pending=false,denied=false}={}){
  const frames=new Map(),statuses=[],pitches=[],requested=[],contexts=[],tracks=[];let serial=0,release,disconnects=0;
  const createTrack=()=>{const track={stopped:0,stop(){this.stopped++;}};tracks.push(track);return track;};
  const stream=()=>{const track=createTrack();return {getTracks:()=>[track],getAudioTracks:()=>[track]};};
  class Context{
    constructor(){this.currentTime=10;this.state='running';this.sampleRate=48000;this.destination={};this.sources=[];this.oscillators=[];this.gains=[];this.closed=0;contexts.push(this);}
    resume(){return Promise.resolve();}close(){this.state='closed';this.closed++;return Promise.resolve();}
    createBufferSource(){const node={playbackRate:{value:1},connect(){},disconnect(){node.disconnected=true;},start(when,offset){node.when=when;node.offset=offset;},stop(){node.stopped=true;}};this.sources.push(node);return node;}
    createOscillator(){const node={frequency:{value:0},connect(){},disconnect(){},start(at){node.at=at;},stop(){node.stopped=true;}};this.oscillators.push(node);return node;}
    createGain(){const node={gain:{value:1,setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};this.gains.push(node);return node;}
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createAnalyser(){return {fftSize:2048,connect(){},disconnect(){},getFloatTimeDomainData(samples){for(let i=0;i<samples.length;i++)samples[i]=.2*Math.sin(2*Math.PI*220*i/48000);}};}
  }
  const navigator={mediaDevices:{getUserMedia:async constraints=>{requested.push(constraints);if(denied)throw Error('Permission denied');if(pending)await new Promise(resolve=>release=resolve);return stream();},enumerateDevices:async()=>[{kind:'audioinput',deviceId:'mic1',label:'Vocal mic'},{kind:'audiooutput',deviceId:'out1'}]}};
  const window={navigator,AudioContext:Context,requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial;},cancelAnimationFrame:id=>frames.delete(id)};
  const sandbox={window,Float32Array};vm.createContext(sandbox);vm.runInContext(source,sandbox);const P=window.RiffChartPerformance,microphone=new P.Microphone({onStatus:message=>statuses.push(message),onPitch:(pitch,at)=>pitches.push({pitch,at}),onDisconnect:()=>disconnects++});
  return {P,microphone,Context,contexts,requested,statuses,pitches,tracks,frames,release:()=>release?.(),get disconnects(){return disconnects;},tick(at){const callbacks=[...frames.entries()];for(const [id,fn] of callbacks){frames.delete(id);fn(at);}}};
}
test('song transport schedules count-in and recording on one audio clock and preserves speed/seek position',async()=>{
  const r=rig(),context=new r.Context(),t=new r.P.Transport({context,buffer:{duration:30}});await t.start({offset:5,rate:.5,beats:4,beat:.5});assert.equal(context.sources[0].when,14.08);assert.equal(t.position,5);assert.equal(t.audible,false);assert.equal(t.beatsRemaining,4);assert.equal(context.oscillators.length,4);context.currentTime=14.58;assert.equal(t.position,5.25);assert.equal(t.audible,true);t.stop();assert.equal(t.position,5.25);assert.equal(context.sources[0].stopped,true);assert.ok(context.oscillators.every(n=>n.stopped));
});
test('stopping while an audio resume is pending prevents late playback and completion fires only for the current source',async()=>{
  const r=rig(),context=new r.Context();let resume,ended=0;context.resume=()=>new Promise(resolve=>resume=resolve);const t=new r.P.Transport({context,buffer:{duration:20},onEnded:()=>ended++}),task=t.start();t.stop();resume();assert.equal(await task,false);assert.equal(context.sources.length,0);context.resume=()=>Promise.resolve();await t.start({beats:0});context.sources[0].onended();assert.equal(ended,1);assert.equal(t.position,20);t.stop();assert.equal(ended,1);
});
test('microphone is opt-in, uses a silent monitor, detects pitch locally, enumerates inputs and releases all resources',async()=>{
  const r=rig();assert.equal(r.requested.length,0);assert.equal(await r.microphone.connect('mic1'),true);assert.equal(r.requested.length,1);assert.equal(r.requested[0].audio.deviceId.exact,'mic1');assert.equal(r.microphone.devices.length,1);assert.equal(r.contexts[0].gains[0].gain.value,0);r.tick(1000);assert.ok(Math.abs(r.pitches[0].pitch.midi-57)<.1);assert.ok(r.pitches[0].at<1000);r.microphone.stop();assert.equal(r.microphone.ready,false);assert.equal(r.tracks[0].stopped,1);assert.equal(r.contexts[0].state,'closed');assert.equal(r.frames.size,0);
});
test('canceling a permission request disposes a late stream and never starts sampling',async()=>{
  const r=rig({pending:true}),task=r.microphone.connect();r.microphone.stop();r.release();assert.equal(await task,false);assert.equal(r.tracks[0].stopped,1);assert.equal(r.frames.size,0);assert.equal(r.microphone.ready,false);
});
test('microphone denial and physical disconnection leave a clear status and no running capture',async()=>{
  const blocked=rig({denied:true});assert.equal(await blocked.microphone.connect(),false);assert.match(blocked.statuses.at(-1),/Permission denied/);assert.equal(blocked.contexts[0].state,'closed');const r=rig();await r.microphone.connect();r.tracks[0].onended();assert.equal(r.disconnects,1);assert.equal(r.microphone.ready,false);assert.equal(r.frames.size,0);assert.match(r.statuses.at(-1),/disconnected/);
});
