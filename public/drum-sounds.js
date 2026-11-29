/* Original one-shot kit sounds for the pre-song drum warm-up. */
(function(root){
'use strict';
const lengths={snare:.25,hihat:.12,tom:.36,cymbal:1.25,floor:.5,kick:.42};
function voiceForLane(lane,four=false){return (four?['snare','hihat','tom','floor',null,'kick']:['snare','hihat','tom','cymbal','floor','kick'])[lane]||null;}
function sample(voice,rate){
  if(!lengths[voice]||!Number.isFinite(rate)||rate<8000||rate>192000)throw Error('Unsupported drum sound.');
  const duration=lengths[voice],data=new Float32Array(Math.ceil(duration*rate));let seed=731+Object.keys(lengths).indexOf(voice)*9173,low=0,peak=0;
  for(let i=0;i<data.length;i++){
    const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1;low+=.22*(noise-low);let value;
    if(voice==='kick')value=Math.sin(2*Math.PI*(48*t+5.8*(1-Math.exp(-t*34))))*Math.exp(-t*15)+noise*.06*Math.exp(-t*100);
    else if(voice==='snare')value=(noise-low)*Math.exp(-t*20)*.8+Math.sin(2*Math.PI*180*t)*Math.exp(-t*27)*.4;
    else if(voice==='hihat')value=(noise-low)*Math.exp(-t*48)+Math.sin(2*Math.PI*7400*t)*Math.exp(-t*65)*.12;
    else if(voice==='cymbal')value=((noise-low)*.65+Math.sin(2*Math.PI*2813*t)*.18+Math.sin(2*Math.PI*4357*t)*.16)*Math.exp(-t*5);
    else{const floor=voice==='floor',frequency=floor?68:112;value=(Math.sin(2*Math.PI*(frequency*t+1.5*(1-Math.exp(-t*22))))+noise*.045)*Math.exp(-t*(floor?10:15));}
    value*=Math.min(1,t*1500)*Math.min(1,(duration-t)*200);data[i]=value;peak=Math.max(peak,Math.abs(value));
  }
  if(peak)for(let i=0;i<data.length;i++)data[i]*=.85/peak;
  return data;
}
function create({context,output}){
  const cache=new Map(),active=new Set(),bus=context.createGain();bus.gain.value=.28;bus.connect(output);
  const bufferFor=voice=>{if(!cache.has(voice)){const data=sample(voice,context.sampleRate),buffer=context.createBuffer(1,data.length,context.sampleRate);buffer.getChannelData(0).set(data);cache.set(voice,buffer);}return cache.get(voice);};
  const release=node=>{active.delete(node);try{node.disconnect();}catch{}};
  function stop(){for(const node of active){node.onended=null;try{node.stop();}catch{}release(node);}active.clear();}
  return {
    prepare(){for(const voice of Object.keys(lengths))bufferFor(voice);},
    play(lane,four=false){
      const voice=voiceForLane(lane,four);if(!voice||context.state!=='running')return false;
      if(active.size>=16){const oldest=active.values().next().value;oldest.onended=null;try{oldest.stop();}catch{}release(oldest);}
      const node=context.createBufferSource();node.buffer=bufferFor(voice);node.connect(bus);active.add(node);node.onended=()=>release(node);node.start(context.currentTime);return true;
    },
    stop,dispose(){stop();bus.disconnect();cache.clear();}
  };
}
const api={create,sample,voiceForLane};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffDrumSounds=api;
})(typeof window!=='undefined'?window:globalThis);
