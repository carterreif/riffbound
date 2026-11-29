/* Explicit, local-only diagnostic recording of the already-connected kit input. */
(function(root,factory){const API=factory();if(typeof module==='object'&&module.exports)module.exports=API;else root.RiffKitRecorder=API;})(typeof window==='object'?window:globalThis,()=>{
 'use strict';
 // Browser timer methods must be called on Window, not on a Recorder instance.
 class Recorder{
  constructor({MediaRecorder=globalThis.MediaRecorder,url=globalThis.URL,setTimer=(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimer=id=>globalThis.clearTimeout(id),onChange=()=>{}}={}){Object.assign(this,{MediaRecorder,url,setTimer,clearTimer,onChange});this.busy=false;this.sampleUrl='';this.blob=null;this.message='Recording is off. A kit test records only when you press Record; nothing is uploaded automatically.';this.generation=0;}
  get supported(){return typeof this.MediaRecorder==='function';}
  notify(){this.onChange(this);}
  clearSample(){if(this.sampleUrl)this.url.revokeObjectURL(this.sampleUrl);this.sampleUrl='';this.blob=null;}
  start(stream,{durationMs=45000}={}){
   const duration=Math.max(1000,Math.min(90000,Number(durationMs)||45000));
   if(this.busy)return;
   if(!this.supported){this.message='This browser cannot record the kit input. Use desktop Chrome or Edge.';this.notify();return;}
   if(!stream?.getAudioTracks?.().length){this.message='Connect your EAD audio input before recording.';this.notify();return;}
   const generation=++this.generation;let capture;
   try{
    const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(type=>this.MediaRecorder.isTypeSupported?.(type));
    capture=new this.MediaRecorder(stream,mime?{mimeType:mime}:{});this.capture=capture;const chunks=[];let bytes=0;this.busy=true;this.clearSample();
    capture.ondataavailable=e=>{if(generation!==this.generation)return;if(e.data?.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>10*1024*1024)this.stop();}};
    capture.onerror=()=>{if(generation!==this.generation)return;this.message='Recording failed. Check the selected EAD input and retry.';this.clearTimer(this.timer);this.busy=false;++this.generation;try{if(capture.state!=='inactive')capture.stop();}catch{}this.notify();};
    capture.onstop=()=>{if(generation!==this.generation)return;this.clearTimer(this.timer);this.busy=false;this.capture=null;this.blob=new Blob(chunks,{type:capture.mimeType||chunks[0]?.type||'audio/webm'});if(this.blob.size){this.sampleUrl=this.url.createObjectURL(this.blob);this.message='Kit test ready. Listen below to check the drums are audible, then download and attach the audio here for diagnosis.';}else{this.blob=null;this.message='No audio was recorded. Check the selected EAD input, then retry.';}this.notify();};
    capture.start(1000);this.timer=this.setTimer(()=>this.stop(),duration);this.message=duration>45000?'Recording EAD input during gameplay (up to 90 seconds). Stay in Riffbound. Stop recording when your test is complete.':'Recording EAD input (up to 45 seconds). Play snare, hi-hat, tom, cymbal, floor tom and kick separately; finish with a fast roll. No song playing.';this.notify();
   }catch{this.clearTimer(this.timer);this.busy=false;++this.generation;try{if(capture?.state==='recording')capture.stop();}catch{}this.capture=null;this.message='Could not record this audio input. Reconnect the EAD and try again.';this.notify();}
  }
  stop(){this.clearTimer(this.timer);if(!this.busy)return;try{if(this.capture?.state!=='inactive')this.capture.stop();}catch{this.busy=false;this.message='Recording stopped unexpectedly. Please try again.';this.notify();}}
  get filename(){return 'Riffbound-kit-test.'+(this.blob?.type.includes('mp4')?'m4a':this.blob?.type.includes('ogg')?'ogg':'webm');}
  dispose(){++this.generation;this.clearTimer(this.timer);try{if(this.capture?.state==='recording')this.capture.stop();}catch{}this.busy=false;this.clearSample();}
 }
 return {Recorder};
});
