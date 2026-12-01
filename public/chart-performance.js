/* Play-to-chart drafts and local, monophonic microphone pitch capture. */
(function(root){
'use strict';
const voices=['snare','hihat','tom','cymbal','floor','kick'];
const clone=notes=>notes.map(note=>({...note}));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const round=value=>Math.round(value*1000)/1000;
const audioClock=root.RiffAudioClock||(typeof module!=='undefined'&&module.exports?require('./audio-clock.js'):null);
function createTake({part,lanes,end,base=[],style='tap',offsetMs=0,snap=0,pitchBase=48,rate=1}){
  const notes=clone(base),original=notes.length,pressed=new Map(),sustains=new Map(),occupied=new Set(base.map(n=>n.lane+':'+Math.round(n.time*1000)));
  const threshold=.12*rate;let candidate=null,sung=null,lastVoice=-Infinity,finished=false;
  const position=time=>round(clamp(snap?Math.round((time-offsetMs/1000*rate)/snap)*snap:time-offsetMs/1000*rate,0,end));
  function close(lane,time){const item=sustains.get(lane);if(!item)return;const duration=clamp(position(time)-notes[item.index].time,0,end-notes[item.index].time);notes[item.index].duration=duration>=threshold?round(duration):0;sustains.delete(lane);}
  function add(lane,time,pitch){
    if(!lanes.includes(lane)||!Number.isFinite(time)||time<0||time>=end||notes.length>=25000)return null;
    time=position(time);const key=lane+':'+Math.round(time*1000);if(time>=end||occupied.has(key))return null;occupied.add(key);
    const note={lane,time,duration:0};
    if(part==='drums'){note.drumVoice=lanes.length===5&&lane===3?'floor':voices[lane];note.voiceMapped=true;}
    if(Number.isFinite(pitch))note.pitch=pitch;
    notes.push(note);return notes.length-1;
  }
  function begin(lane,time,pitch){if(sustains.has(lane)&&occupied.has(lane+':'+Math.round(position(time)*1000)))return false;close(lane,time);const index=add(lane,time,pitch);if(index!==null&&part!=='drums')sustains.set(lane,{index});return index!==null;}
  function input(action,down,owner,time){
    if(finished||!Number.isFinite(time))return false;
    if(!down){const prior=pressed.get(owner);pressed.delete(owner);if(Number.isInteger(prior)&&![...pressed.values()].includes(prior))close(prior,time);return false;}
    if(pressed.has(owner)||time<0||time>=end)return false;
    if(action==='strum'){
      pressed.set(owner,'strum');if(!['guitar','bass'].includes(part)||style!=='strum')return false;
      let added=false;for(const lane of new Set([...pressed.values()].filter(Number.isInteger)))added=begin(lane,time)||added;return added;
    }
    const lane=action==='kick'?5:/^lane[0-4]$/.test(action)?Number(action.slice(4)):null;
    if(!lanes.includes(lane)||lane===5&&part!=='drums')return false;
    const already=[...pressed.values()].includes(lane);pressed.set(owner,lane);
    if(part==='drums')return add(lane,time)!==null;
    if(style==='strum'&&['guitar','bass'].includes(part)||already)return false;
    return begin(lane,time,part==='vocals'?pitchBase+lane*3:undefined);
  }
  function endVoice(time){if(sung){close(sung.lane,time);sung=null;}candidate=null;}
  function voice(result,time){
    if(finished||part!=='vocals'||!Number.isFinite(time)||time<0||time>=end)return false;
    if(!result||!Number.isFinite(result.midi)||result.confidence<.8){if(time-lastVoice>.1*rate)endVoice(lastVoice);return false;}
    const pitch=sung&&Math.abs(result.midi-sung.pitch)<.65?sung.pitch:Math.round(result.midi);
    if(pitch<36||pitch>96)return false;
    lastVoice=time;
    if(sung?.pitch===pitch){candidate=null;return false;}
    if(candidate?.pitch!==pitch)candidate={pitch,start:time};
    if(time-candidate.start<.065*rate)return false;
    const start=candidate.start,lane=clamp(Math.round((pitch-pitchBase)/3),0,4);
    endVoice(start);const added=begin(lane,start,pitch);sung=added?{lane,pitch}:null;return added;
  }
  function snapshot(time,{from=-Infinity,to=Infinity}={}){const held=new Set([...sustains.values()].map(item=>item.index));return notes.flatMap((note,index)=>{if(note.time<from||note.time>to)return [];const result={...note};if(held.has(index)){const duration=clamp(position(time)-result.time,0,end-result.time);result.duration=duration>=threshold?round(duration):0;}return [result];});}
  return {
    get count(){return notes.length-original;},input,voice,snapshot,
    finish(time){if(!finished){if(sung)endVoice(Math.min(time,lastVoice));for(const lane of [...sustains.keys()])close(lane,time);pressed.clear();finished=true;}return clone(notes).sort((a,b)=>a.time-b.time||a.lane-b.lane);}
  };
}

// YIN's normalized difference, on a downsampled short window. No network or
// speech model is used; low-level, noisy and unpitched frames produce no note.
function detectPitch(samples,sampleRate,{minHz=65,maxHz=1100,minRms=.012}={}){
  if(!samples?.length||!Number.isFinite(sampleRate)||sampleRate<8000)return null;
  const step=Math.max(1,Math.floor(sampleRate/12000)),rate=sampleRate/step,size=Math.floor(samples.length/step),data=new Float32Array(size);
  let mean=0;for(let i=0;i<size;i++){const value=samples[i*step];if(!Number.isFinite(value))return null;data[i]=value;mean+=value;}mean/=size;
  let energy=0;for(let i=0;i<size;i++){data[i]-=mean;energy+=data[i]*data[i];}const rms=Math.sqrt(energy/size);if(rms<minRms)return null;
  const max=Math.min(Math.floor(rate/minHz),Math.floor(size/2)),min=Math.max(2,Math.floor(rate/maxHz)),window=size-max;
  if(max<=min||window<64)return null;
  const diff=new Float32Array(max+1);let sum=0,lag=0;
  for(let tau=1;tau<=max;tau++){let value=0;for(let i=0;i<window;i++){const delta=data[i]-data[i+tau];value+=delta*delta;}sum+=value;diff[tau]=sum?value*tau/sum:1;}
  for(let tau=min;tau<max;tau++)if(diff[tau]<.16&&diff[tau]<=diff[tau-1]){while(tau<max&&diff[tau+1]<diff[tau])tau++;lag=tau;break;}
  if(!lag||diff[lag]>.2)return null;
  const left=diff[lag-1],middle=diff[lag],right=diff[Math.min(max,lag+1)],denominator=left-2*middle+right;
  const refined=lag+(denominator?clamp((left-right)/(2*denominator),-.5,.5):0),frequency=rate/refined,midi=69+12*Math.log2(frequency/440);
  return Number.isFinite(midi)&&frequency>=minHz&&frequency<=maxHz?{midi,frequency,confidence:1-middle,rms}:null;
}
const pitchName=midi=>{const value=Math.round(midi);return ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][((value%12)+12)%12]+(Math.floor(value/12)-1);};
const usbMic=name=>/guitar\s*hero|rock\s*band|logitech.*(?:mic|usb)|usb.*(?:mic|audio|pnp)|(?:mic|audio).*usb/i.test(name||'');
function captureOptions(deviceId='',{profile='automatic',playback='headphones'}={}){const speaker=playback==='speakers';return {audio:{...(deviceId?{deviceId:{exact:deviceId}}:{}),channelCount:1,echoCancellation:speaker,noiseSuppression:speaker,autoGainControl:false},video:false};}
function pitchFeedback(pitch,{rms=0,threshold=0}={}){
  if(pitch)return 'Voice detected · '+pitchName(pitch.midi)+' · '+Math.round(pitch.confidence*100)+'%';
  if(rms>.0001&&threshold&&rms<threshold)return 'Voice is quiet · increase Singing sensitivity or move closer to the microphone.';
  if(rms>.0001)return 'Audio heard · hold one steady sung note, such as “ah”.';
  return 'Listening for singing…';
}

// Singing checks the chart's actual pitch and timing before tapping a note.
// It never substitutes the requested target pitch for the detected voice.
class Singer{
  constructor(){this.reset();}
  reset(){this.candidate=null;this.last=null;}
  update(session,pitch,time,{rate=1,octaves=true}={}){
    if(!Number.isFinite(time)||session?.instrument!=='vocals')return {lane:null,hit:false};
    if(!pitch||!Number.isFinite(pitch.midi)||pitch.confidence<.8){if(this.last&&time-this.last.time<=.08*rate)return {lane:this.last.lane,hit:false};this.reset();return {lane:null,hit:false};}
    if(!this.candidate||Math.abs(this.candidate.pitch-pitch.midi)>.7)this.candidate={pitch:pitch.midi,time};
    if(time-this.candidate.time<.045*rate)return {lane:null,hit:false};
    const match=n=>{if(!Number.isFinite(n.pitch))return false;let delta=Math.abs(n.pitch-pitch.midi);if(octaves)delta=Math.abs((delta+6)%12-6);return delta<=.8;};
    const held=session.notes.find(n=>n.hit&&n.held&&n.duration>0&&n.time-session.window<=time&&n.time+n.duration>=time&&match(n));
    const note=session.notes.find(n=>!n.hit&&!n.missed&&Math.abs(n.time-time)<=session.window&&match(n)&&session.findTap(n.lane,time)===n);
    const hit=!!note&&session.tap(note.lane,time),lane=hit?note.lane:held?.lane??null;this.last=lane===null?null:{lane,time};return {lane,hit};
  }
}

class Microphone{
  constructor({navigator=root.navigator,createContext=()=>new (root.AudioContext||root.webkitAudioContext)({latencyHint:'interactive'}),onPitch=()=>{},onStatus=()=>{},onLevel=()=>{},onDisconnect=()=>{}}={}){Object.assign(this,{navigator,createContext,onPitch,onStatus,onLevel,onDisconnect});this.generation=0;this.stream=null;this.context=null;this.frame=0;this.connecting=false;this.devices=[];this.profile='automatic';this.playback='headphones';this.deviceId='';this.sensitivity='automatic';}
  get ready(){return !!this.stream&&this.context?.state==='running';}
  get audioTrack(){return this.stream?.getAudioTracks()[0]||null;}
  get usb(){return this.profile==='gh-usb'||usbMic(this.audioTrack?.label);}
  get recognitionTrack(){return this.wordOutput?.stream.getAudioTracks()[0]||this.audioTrack;}
  get systemDefaultMatches(){
    if(!this.ready)return false;
    const settings=this.audioTrack?.getSettings?.()||{},input=this.devices.find(device=>device.id===settings.deviceId);
    if(settings.deviceId==='default')return true;
    const group=settings.groupId||input?.groupId,defaultGroup=this.defaultInput?.groupId;
    if(group&&defaultGroup)return group===defaultGroup;
    const name=value=>String(value||'').replace(/^default\s*[-–:]\s*/i,'').trim().toLocaleLowerCase();
    return !!this.defaultInput?.name&&!!this.audioTrack?.label&&name(this.defaultInput.name)===name(this.audioTrack.label);
  }
  setMonitor(level=0){
    const gain=this.monitor?.gain,value=this.ready&&this.playback==='headphones'&&Number.isFinite(level)?clamp(level,0,1):0;
    if(gain){if(gain.setTargetAtTime)gain.setTargetAtTime(value,this.context.currentTime,.015);else gain.value=value;}
    return value;
  }
  setSensitivity(value){this.sensitivity=['automatic','normal','soft','very-soft'].includes(value)?value:'automatic';return this.sensitivity;}
  get pitchThreshold(){if(this.sensitivity==='soft')return .002;if(this.sensitivity==='very-soft')return .001;if(this.sensitivity==='normal')return this.profile==='automatic'?.012:.008;return this.usb ? .001 : this.profile==='phone' ? .008 : .006;}
  prepareWordTrack(){
    const context=this.context;if(!this.usb||!context.createMediaStreamDestination||!context.createBiquadFilter||!context.createDynamicsCompressor)return;
    // Give quiet USB speech its own filtered, levelled input. This branch never
    // contains the backing song and never feeds the speakers or pitch scorer.
    this.wordNodes=[];
    try{
      const high=context.createBiquadFilter(),low=context.createBiquadFilter(),gain=context.createGain(),compressor=context.createDynamicsCompressor();
      this.wordNodes.push(high,low,gain,compressor);high.type='highpass';high.frequency.value=55;low.type='lowpass';low.frequency.value=5000;gain.gain.value=4;
      compressor.threshold.value=-18;compressor.knee.value=12;compressor.ratio.value=4;compressor.attack.value=.003;compressor.release.value=.12;
      this.wordOutput=context.createMediaStreamDestination();this.source.connect(high);high.connect(low);low.connect(gain);gain.connect(compressor);compressor.connect(this.wordOutput);
    }catch{this.stopWordTrack();}
  }
  stopWordTrack(){
    this.wordOutput?.stream.getTracks().forEach(track=>track.stop());
    for(const node of [...(this.wordNodes||[]),this.wordOutput])try{node?.disconnect();}catch{}
    this.wordNodes=[];this.wordOutput=null;
  }
  async connect(deviceId='',{profile='automatic',playback='headphones'}={}){
    this.stop();const generation=++this.generation;this.profile=['automatic','gh-usb','phone'].includes(profile)?profile:'automatic';this.playback=playback==='speakers'?'speakers':'headphones';this.connecting=true;this.onStatus('Allow microphone access, then sing one clear note.');let stream,context;
    try{
      if(!this.navigator?.mediaDevices?.getUserMedia)throw Error('Microphone capture is unavailable. Open Riffbound over HTTPS, allow microphone access in your browser, or use pitch pads.');
      context=this.createContext();this.context=context;const resumed=context.resume().then(()=>null,error=>error);
      const options={profile:this.profile,playback:this.playback};stream=await this.navigator.mediaDevices.getUserMedia(captureOptions(deviceId,options));
      const resumeError=await resumed;if(resumeError)throw resumeError;
      if(generation!==this.generation){stream.getTracks().forEach(track=>track.stop());await context.close().catch(()=>{});return false;}
      try{this.devices=(await this.navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='audioinput').map(device=>({id:device.deviceId,name:device.label||'Microphone',groupId:device.groupId||''}));this.defaultInput=this.devices.find(device=>device.id==='default')||null;}catch{}
      if(generation!==this.generation){stream.getTracks().forEach(track=>track.stop());await context.close().catch(()=>{});return false;}
      if(!deviceId&&this.profile!=='automatic'){
        const target=this.devices.find(device=>this.profile==='gh-usb'?usbMic(device.name):/built.?in|internal|iphone|ipad|phone|microphone array/i.test(device.name)&&!usbMic(device.name));
        if(this.profile==='gh-usb'&&!target&&!usbMic(stream.getAudioTracks()[0]?.label))throw Error('No Guitar Hero / USB microphone was identified. Plug it in, then select its audio input and Connect. Wireless models need a compatible receiver.');
        if(target&&target.id!==stream.getAudioTracks()[0]?.getSettings?.().deviceId&&target.name!==stream.getAudioTracks()[0]?.label){stream.getTracks().forEach(track=>track.stop());stream=await this.navigator.mediaDevices.getUserMedia(captureOptions(target.id,options));}
      }
      if(generation!==this.generation){stream.getTracks().forEach(track=>track.stop());await context.close().catch(()=>{});return false;}
      const track=stream.getAudioTracks()[0];if(!track)throw Error('This input has no microphone audio track.');
      if(context.state!=='running')await context.resume();
      if(generation!==this.generation){stream.getTracks().forEach(track=>track.stop());await context.close().catch(()=>{});return false;}
      if(context.state!=='running')throw Error('Microphone audio is paused by the device. Tap Connect microphone again when it is available.');
      this.deviceId=track.getSettings?.().deviceId||deviceId||this.devices.find(device=>device.name===track.label)?.id||'';
      this.stream=stream;this.source=context.createMediaStreamSource(stream);this.analyser=context.createAnalyser();this.analyser.fftSize=this.usb?4096:2048;this.mute=context.createGain();this.mute.gain.value=0;
      this.source.connect(this.analyser);this.analyser.connect(this.mute);this.mute.connect(context.destination);
      // The optional voice output is separate from pitch analysis. It starts
      // silent on every connection and is never enabled by the recorder.
      this.monitor=context.createGain();this.monitor.gain.value=0;this.source.connect(this.monitor);this.monitor.connect(context.destination);
      this.prepareWordTrack();
      const latency=Number(track.getSettings?.().latency),inputDelay=Number.isFinite(latency)?clamp(latency,0,.2)*1000:0;
      const samples=new Float32Array(this.analyser.fftSize);let last=-Infinity;
      const tick=at=>{if(generation!==this.generation)return;if(context.state==='running'&&at-last>=25){last=at;this.analyser.getFloatTimeDomainData(samples);let energy=0;for(const sample of samples)energy+=sample*sample;const rms=Math.sqrt(energy/samples.length),threshold=this.pitchThreshold;this.onLevel(Math.min(1,rms*8));this.onPitch(detectPitch(samples,context.sampleRate,{minRms:threshold}),at-samples.length/context.sampleRate*500-inputDelay,{rms,threshold});}this.frame=root.requestAnimationFrame(tick);};
      track.onended=()=>{if(generation===this.generation){this.stop('Microphone disconnected. Reconnect it or use Pitch keys.');this.onDisconnect();}};
      context.onstatechange=()=>{if(generation===this.generation&&['interrupted','suspended','closed'].includes(context.state)){this.stop('Microphone interrupted. Tap Connect microphone again when ready.');this.onDisconnect();}};
      this.connecting=false;this.onStatus('Microphone ready · '+(track.label||'Selected audio input')+(this.playback==='speakers'?' · Speaker echo reduction requested. Keep music volume modest.':' · Headphone playback.'));this.frame=root.requestAnimationFrame(tick);
      return generation===this.generation;
    }catch(error){if(stream&&stream!==this.stream)stream.getTracks().forEach(track=>track.stop());if(context&&context!==this.context)await context.close().catch(()=>{});if(generation===this.generation)this.stop('Microphone could not connect: '+error.message);return false;}
  }
  stop(message='Microphone off.'){
    this.generation++;this.connecting=false;this.monitorLevel=undefined;root.cancelAnimationFrame?.(this.frame);this.frame=0;
    this.defaultInput=null;
    this.stopWordTrack();
    this.stream?.getTracks().forEach(track=>{track.onended=null;track.stop();});this.stream=null;
    for(const name of ['source','analyser','mute','monitor']){try{this[name]?.disconnect();}catch{}this[name]=null;}
    const context=this.context;this.context=null;if(context){context.onstatechange=null;context.close().catch(()=>{});}this.onLevel(0);this.onStatus(message);
  }
}

// Capture follows the song reaching the speakers, just like gameplay. The
// render clock can lead audible playback by a noticeable amount on phones.
class Transport{
  constructor({context,destination,buffer,onEnded=()=>{},now=()=>root.performance?.now?.(),setTimer=(fn,ms)=>root.setTimeout(fn,ms),clearTimer=id=>root.clearTimeout(id)}){Object.assign(this,{context,destination:destination||context.destination,buffer,onEnded,now,setTimer,clearTimer});this.generation=0;this.source=null;this.clicks=[];this.offset=0;this.rate=1;this.startAt=Infinity;this.endTimer=null;}
  get outputTime(){return audioClock?audioClock.audibleTime(this.context,this.now()):this.context.currentTime;}
  get audible(){return !!this.source&&this.context.state==='running'&&this.outputTime>=this.startAt;}
  get position(){return this.source?clamp(this.offset+(this.outputTime-this.startAt)*this.rate,this.offset,this.buffer.duration):this.offset;}
  get beatsRemaining(){return this.source?Math.min(this.beats,Math.max(0,Math.ceil((this.startAt-this.outputTime)*this.rate/this.beat))):0;}
  async start({offset=0,rate=1,beats=4,beat=.5}={}){
    this.stop();const generation=this.generation;this.offset=offset;this.rate=rate;this.beat=beat;this.beats=beats;
    await this.context.resume();if(generation!==this.generation)return false;
    this.startAt=this.context.currentTime+.08+beats*beat/rate;const source=this.context.createBufferSource();source.buffer=this.buffer;source.playbackRate.value=rate;source.connect(this.destination);this.source=source;
    source.onended=()=>{
      if(generation!==this.generation||this.source!==source)return;
      const complete=()=>{if(generation!==this.generation||this.source!==source)return;if(this.endTimer!==null)this.clearTimer(this.endTimer);this.endTimer=null;this.offset=this.buffer.duration;this.source=null;source.disconnect();this.onEnded();};
      // onended reports render completion. Keep accepting the final hits until
      // that audio has reached the output; Stop cancels this pending callback.
      const tail=clamp(this.context.currentTime-this.outputTime,0,.5);
      if(tail>0)this.endTimer=this.setTimer(complete,Math.ceil(tail*1000));else complete();
    };
    source.start(this.startAt,offset);
    for(let i=0;i<beats;i++){const oscillator=this.context.createOscillator(),gain=this.context.createGain(),at=this.startAt-(beats-i)*beat/rate;oscillator.frequency.value=i===beats-1?880:660;gain.gain.setValueAtTime(.07,at);gain.gain.exponentialRampToValueAtTime(.001,at+.045);oscillator.connect(gain);gain.connect(this.destination);oscillator.start(at);oscillator.stop(at+.05);oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};this.clicks.push(oscillator);}
    return true;
  }
  stop(){if(this.source)this.offset=this.position;this.generation++;if(this.endTimer!==null)this.clearTimer(this.endTimer);this.endTimer=null;if(this.source){this.source.onended=null;try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}for(const click of this.clicks)try{click.stop();}catch{}this.clicks=[];}
}
const api={createTake,detectPitch,pitchName,pitchFeedback,captureOptions,usbMic,Singer,Microphone,Transport};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffChartPerformance=api;
})(typeof window!=='undefined'?window:globalThis);
