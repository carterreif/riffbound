/* Small, local drum samplers copied from a player's song and played notes.
 * Band filtering reduces bleed; a mixed song is not an isolated drum stem.
 */
(function(root){
'use strict';
const RATE=22050,voices=['snare','hihat','tom','cymbal','floor','kick'];
const BuiltIn=typeof module!=='undefined'&&module.exports?require('./drum-sounds.js'):root.RiffDrumSounds;
const MAX_CUSTOM_SECONDS=5,MAX_CUSTOM_BYTES=8*1024*1024;
const lengths={snare:.26,hihat:.18,tom:.42,cymbal:1.2,floor:.55,kick:.38};
const bands={snare:[120,6000],hihat:[4000,10000],tom:[100,850],cymbal:[1500,10000],floor:[40,330],kick:[25,190]};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function voiceForLane(lane,four=false){return (four?['snare','hihat','tom','floor',null,'kick']:voices)[lane]||null;}
function encode(pcm){
 const bytes=new Uint8Array(pcm.length*2),view=new DataView(bytes.buffer);
 for(let i=0;i<pcm.length;i++)view.setInt16(i*2,Math.round(clamp(pcm[i],-1,1)*32767),true);
 let binary='';for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096));return root.btoa(binary);
}
function decode(clip){
 const binary=root.atob(clip.pcm),data=new Float32Array(binary.length/2);
 for(let i=0;i<data.length;i++){const value=binary.charCodeAt(i*2)|(binary.charCodeAt(i*2+1)<<8);data[i]=(value>32767?value-65536:value)/32767;}return data;
}
function read(value,recordingId){
 if(value==null)return null;
 if(value.version!==1||typeof value.recordingId!=='string'||!/^[a-f0-9]{64}$/.test(value.recordingId)||recordingId&&value.recordingId!==recordingId||typeof value.enabled!=='boolean'||!Number.isFinite(value.volume)||value.volume<0||value.volume>1||!value.voices||typeof value.voices!=='object'||Array.isArray(value.voices)||Object.keys(value.voices).length>6)throw Error('The saved song drum sounds are invalid.');
 const clips={};
 for(const [voice,clip] of Object.entries(value.voices)){
   if(!voices.includes(voice)||clip?.rate!==RATE||clip.uploaded!==undefined&&clip.uploaded!==true||clip.uploaded&&(typeof clip.name!=='string'||!clip.name.trim()||clip.name.length>160)||!Number.isInteger(clip.frames)||clip.frames<RATE*.025||clip.frames>Math.ceil(RATE*(clip.uploaded?MAX_CUSTOM_SECONDS:lengths[voice]))||typeof clip.pcm!=='string'||clip.pcm.length!==Math.ceil(clip.frames*2/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(clip.pcm)||!Number.isFinite(clip.at)||clip.at<0||clip.at>900)throw Error('A saved song drum sample is invalid.');
   let binary;try{binary=root.atob(clip.pcm);}catch{throw Error('A saved song drum sample is incomplete.');}if(binary.length!==clip.frames*2)throw Error('A saved song drum sample is incomplete.');
   clips[voice]={rate:RATE,frames:clip.frames,pcm:clip.pcm,at:clip.at,...(clip.uploaded?{uploaded:true,name:clip.name}:{})};
 }
 return {version:1,recordingId:value.recordingId,enabled:value.enabled,volume:value.volume,voices:clips};
}
function empty(recordingId,{enabled=true,volume=.65}={}){return read({version:1,recordingId,enabled,volume,voices:{}});}
function uploaded(buffer,name='My drum sound'){
 if(!Number.isFinite(buffer?.duration)||buffer.duration<.025||buffer.duration>MAX_CUSTOM_SECONDS||!Number.isFinite(buffer.sampleRate)||buffer.sampleRate<8000||buffer.sampleRate>192000||!Number.isInteger(buffer.numberOfChannels)||buffer.numberOfChannels<1||typeof buffer.getChannelData!=='function')throw Error('Choose one drum hit between 0.025 and 5 seconds long.');
 const channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i)),pcm=new Float32Array(Math.ceil(buffer.duration*RATE));let peak=0;
 for(let i=0;i<pcm.length;i++){const at=i/RATE*buffer.sampleRate,a=Math.floor(at),fraction=at-a;let value=0;for(const channel of channels)value+=((channel[a]||0)*(1-fraction)+(channel[a+1]||0)*fraction)/channels.length;if(!Number.isFinite(value))throw Error('This drum sound contains unreadable audio.');pcm[i]=value;peak=Math.max(peak,Math.abs(value));}
 if(peak<.0005)throw Error('This file is silent. Choose an audible drum hit.');
 const threshold=Math.max(.0001,peak*.003);let from=0,to=pcm.length;while(from<to&&Math.abs(pcm[from])<threshold)from++;while(to>from&&Math.abs(pcm[to-1])<threshold)to--;
 from=Math.min(Math.max(0,from-44),Math.max(0,pcm.length-Math.ceil(RATE*.025)));to=Math.min(pcm.length,Math.max(from+Math.ceil(RATE*.025),to+330));const data=pcm.slice(from,to),gain=Math.min(4,.85/peak);
 for(let i=0;i<data.length;i++)data[i]*=gain*Math.min(1,i/(RATE*.001),(data.length-1-i)/(RATE*.008));
 return {rate:RATE,frames:data.length,pcm:encode(data),at:0,uploaded:true,name:String(name||'My drum sound').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,160)||'My drum sound'};
}
function select(quality,recordingId,reusable=null){
 const kit=reusable?.enabled?read(reusable):null;
 if(kit?.enabled)return {bank:{...kit,recordingId:recordingId||kit.recordingId},fallback:true};
 const copied=read(quality?.songDrumSounds,recordingId),custom=read(quality?.customDrumSounds,recordingId);
 if(custom?.enabled)return {bank:{...custom,voices:{...(copied?.enabled?copied.voices:{}),...custom.voices}},fallback:true};
 return {bank:copied?.enabled?copied:null,fallback:false};
}
function extract(buffer,voice,time,{until=Infinity}={}){
 if(!voices.includes(voice)||!Number.isFinite(time)||time<0||!Number.isFinite(buffer?.sampleRate)||buffer.sampleRate<8000||buffer.sampleRate>192000||!Number.isFinite(buffer.duration)||typeof buffer.getChannelData!=='function')return null;
 const rate=buffer.sampleRate,channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i));if(!channels.length)return null;
 const from=Math.max(0,time-.09),duration=Math.min(lengths[voice]+.18,buffer.duration-from),count=Math.floor(duration*RATE);if(count<RATE*.04)return null;
 const pcm=new Float32Array(count),[lo,hi]=bands[voice],lowAlpha=1-Math.exp(-2*Math.PI*lo/RATE),highAlpha=1-Math.exp(-2*Math.PI*hi/RATE);let low=0,high=0;
 for(let i=0;i<count;i++){
   const at=(from+i/RATE)*rate,a=Math.floor(at),fraction=at-a;let value=0;
   for(const channel of channels)value+=((channel[a]||0)*(1-fraction)+(channel[a+1]||0)*fraction)/channels.length;
   low+=lowAlpha*(value-low);high+=highAlpha*(value-high);pcm[i]=high-low;
 }
 // Use the nearest rising attack, rather than the peak of a ringing tail.
 const step=66,frames=Math.floor(count/step),energy=new Float32Array(frames);let best=-1,bestScore=0;
 for(let f=0;f<frames;f++){let sum=0;for(let i=f*step;i<(f+1)*step;i++)sum+=pcm[i]*pcm[i];energy[f]=Math.sqrt(sum/step);}
 for(let f=1;f<frames;f++){
   const at=from+f*step/RATE;if(Math.abs(at-time)>.1)continue;
   const rise=Math.max(0,energy[f]-energy[f-1]),score=rise/(1+Math.abs(at-time)*9);
   if(score>bestScore){bestScore=score;best=f;}
 }
 if(best<0||bestScore<.0003)return null;
 const begin=Math.max(0,best*step-44),at=from+begin/RATE,maxLength=Math.min(lengths[voice],buffer.duration-at,Math.max(.035,until-at));
 const data=pcm.slice(begin,Math.min(pcm.length,begin+Math.ceil(maxLength*RATE)));if(data.length<RATE*.025)return null;
 let peak=0,power=0;for(const value of data){peak=Math.max(peak,Math.abs(value));power+=value*value;}
 if(peak<.002||Math.sqrt(power/data.length)<.0003)return null;
 const gain=Math.min(3,.8/peak);for(let i=0;i<data.length;i++)data[i]*=gain*Math.min(1,i/(RATE*.002),(data.length-1-i)/(RATE*.015));
 return {rate:RATE,frames:data.length,pcm:encode(data),at:Math.round(at*10000)/10000,score:bestScore};
}
function capture(buffer,notes,{recordingId,four=false,volume=.65,previous=null}={}){
 const bank=empty(recordingId,{volume}),prior=previous?read(previous,recordingId):null;bank.voices={...prior?.voices};
 const sorted=notes.filter(n=>Number.isFinite(n.time)&&n.time>=0&&n.time<buffer?.duration&&voiceForLane(n.lane,four)).map(n=>({time:n.time,voice:voiceForLane(n.lane,four)})).sort((a,b)=>a.time-b.time);
 for(const voice of voices){
   const candidates=sorted.flatMap((n,i)=>{if(n.voice!==voice)return [];const paired=sorted.slice(Math.max(0,i-5),i+6).some(other=>other!==n&&other.voice!==voice&&Math.abs(other.time-n.time)<.04);let next=i+1;while(next<sorted.length&&sorted[next].time-n.time<.04)next++;const gap=(sorted[next]?.time??buffer.duration)-n.time;return [{...n,gap,paired}];}).sort((a,b)=>Number(a.paired)-Number(b.paired)||b.gap-a.gap).slice(0,10);
   let best=null;for(const candidate of candidates){const clip=extract(buffer,voice,candidate.time,{until:candidate.time+candidate.gap-.008});if(clip&&(!best||clip.score>best.score)){best=clip;if(!candidate.paired&&candidate.gap>=lengths[voice])break;}}
   if(best){const {score,...clip}=best;bank.voices[voice]=clip;}
 }
 return read(bank,recordingId);
}
function create({context,output}){
 const active=new Set(),buffers=new Map(),bus=context.createGain();let bank=null,fallback=false;bus.gain.value=0;bus.connect(output);
 const release=node=>{active.delete(node);try{node.disconnect();}catch{}};
 function stop(){for(const node of active){node.onended=null;try{node.stop();}catch{}release(node);}}
 function set(value,recordingId,{keepActive=false,fallback:useFallback=false}={}){
   const next=read(value,recordingId);
   if(!keepActive||!next?.enabled||bank?.recordingId!==next.recordingId){stop();buffers.clear();}
   else for(const voice of buffers.keys())if(bank.voices[voice]?.pcm!==next.voices[voice]?.pcm)buffers.delete(voice);
   bank=next;fallback=useFallback;bus.gain.value=bank?.enabled?bank.volume*.55:0;
 }
 function prepare(){for(const voice of voices){const clip=bank?.voices[voice];if(!buffers.has(voice)&&(clip||fallback&&BuiltIn)){const pcm=clip?decode(clip):BuiltIn.sample(voice,RATE),buffer=context.createBuffer(1,pcm.length,RATE);buffer.getChannelData(0).set(pcm);buffers.set(voice,buffer);}}}
 function play(lane,four=false,{when=context.currentTime}={}){
   const voice=voiceForLane(lane,four),clip=bank?.voices[voice];if(!voice||!bank?.enabled||!bank.volume||!clip&&!(fallback&&BuiltIn)||context.state!=='running')return false;
   if(!buffers.has(voice))prepare();
   if(active.size>=16){const oldest=active.values().next().value;oldest.onended=null;try{oldest.stop();}catch{}release(oldest);}
   const node=context.createBufferSource();node.buffer=buffers.get(voice);node.connect(bus);active.add(node);node.onended=()=>release(node);node.start(Math.max(context.currentTime,when));return true;
 }
 return {set,prepare,play,stop,dispose(){stop();buffers.clear();bus.disconnect();bank=null;}};
}
const api={read,empty,capture,extract,uploaded,select,create,voiceForLane,MAX_CUSTOM_BYTES};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffSongDrumSounds=api;
})(typeof window!=='undefined'?window:globalThis);
