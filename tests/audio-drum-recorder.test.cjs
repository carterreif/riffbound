const test=require('node:test'),assert=require('node:assert/strict'),{Recorder}=require('../public/audio-drum-recorder.js');
function rig({supported=true,empty=false,fail=false}={}){
 let latest,timer,cleared=0,tracksStopped=0,urls=[],revoked=[];
 class Capture{static isTypeSupported(type){return type.includes('webm')}constructor(stream,options){if(fail)throw Error('busy');assert.equal(stream,input);this.mimeType=options.mimeType;this.state='inactive';latest=this;}start(){this.state='recording';}stop(){this.state='inactive';if(!empty)this.ondataavailable({data:new Blob(['kit audio'],{type:this.mimeType})});this.onstop();}}
 const input={getAudioTracks:()=>[{stop:()=>tracksStopped++}]};const recorder=new Recorder({MediaRecorder:supported?Capture:null,url:{createObjectURL:blob=>{assert.ok(blob.size);const url='blob:kit-'+urls.length;urls.push(url);return url},revokeObjectURL:url=>revoked.push(url)},setTimer:(fn,ms)=>{assert.equal(ms,45000);timer=fn;return 1},clearTimer:()=>cleared++});
 return {recorder,input,urls,revoked,get latest(){return latest},get stopped(){return tracksStopped},get cleared(){return cleared},timeout:()=>timer()};
}
test('recording is explicit, bounded, uses the connected audio stream and leaves capture connected',()=>{
 const r=rig();assert.equal(r.recorder.busy,false);assert.equal(r.latest,undefined);r.recorder.start(r.input);assert.equal(r.recorder.busy,true);assert.equal(r.latest.state,'recording');r.timeout();assert.equal(r.recorder.busy,false);assert.equal(r.recorder.blob.size,9);assert.equal(r.recorder.filename,'Riffbound-kit-test.webm');assert.equal(r.recorder.sampleUrl,'blob:kit-0');assert.equal(r.stopped,0);assert.match(r.recorder.message,/Listen below/);r.recorder.start(r.input);assert.deepEqual(r.revoked,['blob:kit-0']);r.recorder.stop();assert.equal(r.recorder.sampleUrl,'blob:kit-1');r.recorder.dispose();assert.deepEqual(r.revoked,['blob:kit-0','blob:kit-1']);assert.equal(r.stopped,0);
});
test('unsupported recording, missing input, empty capture and construction errors report recoverable states',()=>{
 const unsupported=rig({supported:false});unsupported.recorder.start(unsupported.input);assert.match(unsupported.recorder.message,/cannot record/);const missing=rig();missing.recorder.start(null);assert.match(missing.recorder.message,/Connect your EAD/);
 for(const options of [{empty:true},{fail:true}]){const r=rig(options);r.recorder.start(r.input);r.recorder.stop();assert.equal(r.recorder.busy,false);assert.equal(r.recorder.blob,null);assert.equal(r.recorder.sampleUrl,'');assert.match(r.recorder.message,/No audio|Could not record/);}
});
test('runtime failures and page exit discard pending recording without reopening or stopping the input',()=>{
 const r=rig();r.recorder.start(r.input);r.latest.onerror();assert.equal(r.recorder.busy,false);assert.equal(r.recorder.blob,null);r.recorder.start(r.input);r.recorder.dispose();assert.equal(r.recorder.blob,null);assert.equal(r.recorder.sampleUrl,'');assert.equal(r.stopped,0);assert.ok(r.cleared>0);
});

test('browser timers retain the Window receiver during idle connection refresh, recording and cleanup',()=>{
 const vm=require('node:vm'),fs=require('node:fs'),sandbox={Blob,URL:{createObjectURL:()=> 'blob:kit',revokeObjectURL(){}},calls:[]};vm.createContext(sandbox);
 vm.runInContext(`window=globalThis;setTimeout=function(fn,ms){if(this!==globalThis)throw new TypeError('Illegal invocation');calls.push(['set',ms]);return 1;};clearTimeout=function(id){if(this!==globalThis)throw new TypeError('Illegal invocation');calls.push(['clear',id]);};MediaRecorder=class {static isTypeSupported(){return true;}constructor(){this.state='inactive';this.mimeType='audio/webm';}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['kit'])});this.onstop();}};`,sandbox);
 vm.runInContext(fs.readFileSync(require.resolve('../public/audio-drum-recorder.js'),'utf8'),sandbox);
 const r=new sandbox.RiffKitRecorder.Recorder();assert.doesNotThrow(()=>r.stop(),'connecting audio refreshes an idle recorder');r.start({getAudioTracks:()=>[{}]});assert.equal(r.busy,true,r.message);assert.doesNotThrow(()=>r.stop());assert.equal(r.sampleUrl,'blob:kit');assert.doesNotThrow(()=>r.dispose());assert.ok(sandbox.calls.some(c=>c[0]==='set'&&c[1]===45000));
});
