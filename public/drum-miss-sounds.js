/* Original short clunk for optional drum miss/overhit feedback. */
(function(root){
'use strict';
const DURATION=.16,REPEAT_GAP=.12;
function sample(rate){
  if(!Number.isFinite(rate)||rate<8000||rate>192000)throw Error('Unsupported sound rate.');
  const data=new Float32Array(Math.ceil(DURATION*rate));let seed=991,low=0,peak=0;
  for(let i=0;i<data.length;i++){
    const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1;low+=.35*(noise-low);
    const tone=Math.sin(2*Math.PI*(155*t+1.1*(1-Math.exp(-t*55))))*.55+Math.sin(2*Math.PI*487*t)*.25+Math.sin(2*Math.PI*913*t)*.12;
    const value=(tone*Math.exp(-t*31)+(noise-low)*.45*Math.exp(-t*60))*Math.min(1,t*1200,(DURATION-t)*300);data[i]=value;peak=Math.max(peak,Math.abs(value));
  }
  if(peak)for(let i=0;i<data.length;i++)data[i]*=.65/peak;
  return data;
}
function create({context,output}){
  const bus=context.createGain();bus.connect(output);let buffer=null,active=null,lastAt=-Infinity;
  function release(){if(!active)return;const node=active;active=null;node.onended=null;try{node.stop();}catch{}try{node.disconnect();}catch{}}
  function stop(){release();lastAt=-Infinity;}
  function play(volume=.4){
    if(context.state!=='running'||!Number.isFinite(volume)||volume<=0||context.currentTime-lastAt<REPEAT_GAP)return false;
    if(!buffer){const pcm=sample(context.sampleRate);buffer=context.createBuffer(1,pcm.length,context.sampleRate);buffer.getChannelData(0).set(pcm);}
    release();lastAt=context.currentTime;bus.gain.value=Math.min(1,volume)*.3;
    const node=context.createBufferSource();node.buffer=buffer;node.connect(bus);active=node;node.onended=()=>{if(active===node)active=null;try{node.disconnect();}catch{}};node.start(context.currentTime);return true;
  }
  return {play,stop,dispose(){stop();buffer=null;bus.disconnect();}};
}
const api={sample,create,DURATION,REPEAT_GAP};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffDrumMissSounds=api;
})(typeof window!=='undefined'?window:globalThis);
