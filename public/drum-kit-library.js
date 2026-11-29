/* One local, reusable six-voice kit. The source recording never leaves the device. */
(function(root){
'use strict';
const Sounds=typeof module!=='undefined'&&module.exports?require('./song-drum-sounds.js'):root.RiffSongDrumSounds;
const VOICES=['snare','hihat','tom','cymbal','floor','kick'],ID='0'.repeat(64),MAX_BYTES=20*1024*1024,MAX_META=3*1024*1024,CHUNK=32768;
const LABELS=['Red · Snare','Yellow · Hi-hat','Blue · Tom','Orange · Cymbal','Green · Floor tom','Purple · Kick'];
const COLORS=['#ff5269','#ffe45e','#54baff','#ffac48','#68e477','#bd88ff'];
const SOURCE_KEY='riffbound-drum-sound-source-v1';
function validate(value){
 if(value?.format!=='riffbound-drum-kit-v1'||typeof value.name!=='string'||!value.name.trim()||value.name.length>80||typeof value.enabled!=='boolean')throw Error('Choose a valid Riffbound drum kit backup.');
 const bank=Sounds.read(value.bank,ID);if(!bank||!Object.keys(bank.voices).length||Object.values(bank.voices).some(clip=>!clip.uploaded))throw Error('Assign at least one drum sound before saving the kit.');
 return {format:value.format,name:value.name.trim(),enabled:value.enabled,bank:{...bank,enabled:true}};
}
function active(value){if(!value?.enabled)return null;return {...value.bank,enabled:true,name:value.name};}
function detectHits(buffer){
 if(!Number.isFinite(buffer?.duration)||buffer.duration<.025||buffer.duration>60||!Number.isFinite(buffer.sampleRate)||!buffer.numberOfChannels)throw Error('Choose a drum recording up to 60 seconds long.');
 const channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i)),step=Math.max(1,Math.floor(buffer.sampleRate/11025)),frame=66,dt=step*frame/buffer.sampleRate,count=Math.floor(buffer.length/(step*frame)),energy=new Float32Array(count),flux=new Float32Array(count);let maximum=0;
 for(let f=0;f<count;f++){let sum=0;for(let i=0;i<frame;i++){let v=0;for(const channel of channels)v+=(channel[(f*frame+i)*step]||0)/channels.length;sum+=v*v;}energy[f]=Math.sqrt(sum/frame);const prior=(energy[f-1]||0)+(energy[f-2]||0)+(energy[f-3]||0);flux[f]=Math.max(0,energy[f]-prior/3);maximum=Math.max(maximum,flux[f]);}
 const hits=[];
 for(let f=0;f<count;f++){const prior=((energy[f-1]||0)+(energy[f-2]||0)+(energy[f-3]||0))/3;if(flux[f]<Math.max(.00015,maximum*.006)||energy[f]<prior*1.6+.0001)continue;const time=Math.max(0,f*dt-.003),last=hits.at(-1);if(last&&time-last<.16)continue;hits.push(time);if(hits.length===128)break;}
 return hits;
}
function segment(buffer,from,to,name){
 if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>buffer?.duration+.001||to-from<.025||to-from>5)throw Error('Choose a sample range between 0.025 and 5 seconds within the recording.');
 const rate=buffer.sampleRate,a=Math.floor(from*rate),b=Math.min(buffer.length,Math.ceil(to*rate),a+Math.floor(5*rate)),channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i).slice(a,b));
 return {...Sounds.uploaded({sampleRate:rate,numberOfChannels:channels.length,length:b-a,duration:(b-a)/rate,getChannelData:i=>channels[i]},name),at:from};
}
function splitHint(hits){
 return hits.length===6?'Six possible hits found. Check that they follow Red Snare → Yellow Hi-hat → Blue Tom → Orange Cymbal → Green Floor tom → Kick before splitting.':hits.length+' possible hits found. Automatic splitting needs exactly six separate hits in the shown color order. Repeated hits, ringing and room noise can add detections. Choose the correct hit or sample range for each color below; the first six will not be assigned automatically.';
}
function orderedKit(buffer,hits,name='Drum recording'){
 if(hits.length<6)throw Error('Six separate hits are needed for color-order splitting. Select and assign sample ranges instead.');
 if(hits.length!==6)throw Error(splitHint(hits));
 const bank=Sounds.empty(ID);
 VOICES.forEach((voice,i)=>{const from=hits[i],to=Math.min(buffer.duration,from+5,(hits[i+1]??buffer.duration)-.01);bank.voices[voice]=segment(buffer,from,to,name+' · '+LABELS[i]);});return bank;
}
function createStore(indexedDB){
 let connection=null,opening=null,writes=Promise.resolve();
 function db(){if(connection)return Promise.resolve(connection);if(opening)return opening;opening=new Promise((resolve,reject)=>{if(!indexedDB){reject(Error('Drum kit storage is unavailable in this browser.'));return;}const request=indexedDB.open('riffbound-reusable-drum-kit',1);request.onupgradeneeded=()=>request.result.createObjectStore('data');request.onsuccess=()=>{const opened=request.result;connection=opened;const forget=()=>{if(connection===opened){connection=null;opening=null;}};opened.onclose=forget;opened.onversionchange=()=>{forget();opened.close();};resolve(opened);};request.onerror=()=>reject(request.error||Error('Could not open drum kit storage.'));request.onblocked=()=>reject(Error('Close other Riffbound tabs, then save the kit again.'));});opening.catch(()=>{opening=null;});return opening;}
 async function transaction(mode,action){const database=await db();return new Promise((resolve,reject)=>{let result=()=>null;let tx;try{tx=database.transaction(['data'],mode);}catch(error){if(error?.name==='InvalidStateError'||/clos(?:ing|ed)/i.test(error?.message||'')){connection=null;opening=null;}reject(error);return;}tx.oncomplete=()=>{try{resolve(result());}catch(e){reject(e);}};tx.onerror=()=>{};tx.onabort=()=>reject(tx.error||Error('The drum kit could not be saved.'));try{action(tx.objectStore('data'),read=>{result=read;});}catch(error){try{tx.abort();}catch{}reject(error);}});}
 async function get(){return transaction('readonly',(store,done)=>{const request=store.get('meta');request.onsuccess=()=>{const meta=request.result;if(!meta){done(()=>null);return;}if(meta.format!=='riffbound-kit-chunks-v1'||!Number.isInteger(meta.bytes)||meta.bytes<1||meta.bytes>MAX_META||meta.count!==Math.ceil(meta.bytes/CHUNK)){done(()=>{throw Error('This saved drum kit is incomplete. Import its backup.');});return;}const parts=new Array(meta.count);for(let i=0;i<meta.count;i++){const read=store.get('part:'+i);read.onsuccess=()=>{parts[i]=read.result;};}done(()=>{const bytes=new Uint8Array(meta.bytes);let at=0;for(const part of parts){if(!part||Object.prototype.toString.call(part)!=='[object ArrayBuffer]')throw Error('This drum kit is missing audio data. Import its backup.');const data=new Uint8Array(part);if(at+data.length>bytes.length)throw Error('This drum kit has invalid audio lengths.');bytes.set(data,at);at+=data.length;}if(at!==bytes.length)throw Error('This drum kit is incomplete.');return validate(JSON.parse(new TextDecoder().decode(bytes)));});};});}
 function save(value){const record=validate(value),bytes=new TextEncoder().encode(JSON.stringify(record));if(bytes.length>MAX_META)return Promise.reject(Error('This drum kit is too large. Choose shorter samples.'));const job=writes.then(()=>transaction('readwrite',(store,done)=>{const old=store.get('meta');old.onsuccess=()=>{const previous=old.result,count=Math.ceil(bytes.length/CHUNK);if(previous?.format==='riffbound-kit-chunks-v1'&&Number.isInteger(previous.count)&&previous.count>=0&&previous.count<=Math.ceil(MAX_META/CHUNK))for(let i=0;i<previous.count;i++)store.delete('part:'+i);for(let i=0;i<count;i++)store.put(bytes.slice(i*CHUNK,(i+1)*CHUNK).buffer,'part:'+i);store.put({format:'riffbound-kit-chunks-v1',bytes:bytes.length,count},'meta');done(()=>record);};}));writes=job.catch(()=>{});return job;}
 return {get,save};
}
function pack(record){return new Blob([JSON.stringify(validate(record))],{type:'application/json'});}
async function unpack(file){if(!file||file.size<1||file.size>MAX_META)throw Error('Choose a drum kit backup up to 3 MB.');let value;try{value=JSON.parse(await file.text());}catch{throw Error('This is not a readable .riffkit backup.');}return validate(value);}
function mount({document,getAudioContext,onChange=()=>{},store=createStore(root.indexedDB),sharedKit=null,preferences=null}){
 const $=id=>document.getElementById(id);if(!$('reusableDrumKit')||!Sounds)return null;
 let source=null,hits=[],filename='',draft=Sounds.empty(ID),saved=null,dirty=false,busy=true,replacing=false,player=null,previewGeneration=0,url=null;
 const shared=sharedKit?validate(sharedKit):null;let selectedSource=null;
 if(shared)try{const value=preferences?.getItem(SOURCE_KEY);if(['shared','personal','song'].includes(value))selectedSource=value;}catch{}
 const status=text=>{$('drumKitStatus').textContent=text;};
 function stop(){previewGeneration++;player?.stop();}
 function chooseSource(value,{remember=true}={}){
   selectedSource=value;
   if(shared&&remember)try{preferences?.setItem(SOURCE_KEY,value);}catch{}
   onChange(shared?(value==='shared'?active(shared):value==='personal'?active(saved):null):active(saved));
 }
 function sourceFields(){
   if($('drumSoundKitPanel'))$('drumSoundKitPanel').hidden=!shared;
   if(!$('drumSoundKitSource'))return;
   $('drumSoundKitSource').disabled=busy||!shared;$('drumSoundKitSource').value=selectedSource||'shared';
   if($('drumSoundKitPersonal')){$('drumSoundKitPersonal').disabled=!saved;$('drumSoundKitPersonal').textContent=saved?'My saved kit · '+saved.name:'My saved kit · save one below first';}
   if($('drumSoundKitStatus'))$('drumSoundKitStatus').textContent=selectedSource==='personal'?'Your saved kit supplies the drum sounds for Play Track, previews and recording.':selectedSource==='song'?'Uses this song’s own saved drum sounds and the original pre-song sounds.':'Riffbound acoustic kit is ready for everyone, including mobile. Select Drums and Play Track to hear its separate pad and kick sounds. No audio upload is needed.';
 }
 function selectedPad(){const voice=$('drumKitPad').value,index=VOICES.indexOf(voice);if(index<0)throw Error('Choose a drum color before assigning audio.');return {voice,label:LABELS[index],color:COLORS[index]};}
 function targetFields(){
   if(!$('drumKitTarget'))return;
   try{const pad=selectedPad();$('drumKitTarget').textContent='Selected drum: '+pad.label+'. This sample will play only for this drum color.';$('drumKitTarget').style.setProperty('--drum-color',pad.color);$('drumKitAssign').textContent='Assign sample to '+pad.label;$('drumKitPreviewRange').textContent='Preview '+pad.label+' sample';}catch(error){$('drumKitTarget').textContent=error.message;}
 }
 function fields(){
   targetFields();
   sourceFields();
   const count=Object.keys(draft.voices).length,has=count>0;
   if($('drumKitUploadMode'))$('drumKitUploadMode').disabled=busy;
   if($('drumKitReplace')){$('drumKitReplace').hidden=!saved;$('drumKitReplace').disabled=busy;}
   if($('drumKitSaved'))$('drumKitSaved').textContent=saved?'Saved kit: '+saved.name+' · '+Object.keys(saved.bank.voices).length+' sounds · '+(saved.enabled&&(!shared||selectedSource==='personal')?'enabled for every song':'saved, currently off'):'No kit saved yet.';
   if($('drumKitSource'))$('drumKitSource').textContent=source?'New recording: '+filename+' · '+source.duration.toFixed(2)+' s · '+hits.length+' possible hits':'No new recording selected. '+(saved?'Your saved samples are loaded below.':'Upload a recording to take samples.');
   if($('drumKitDraftStatus'))$('drumKitDraftStatus').textContent=(replacing?'Replacement draft':'Sample draft')+' · '+count+' of 6 colors assigned.'+(replacing?' Your saved kit stays active until the replacement saves.':'')+(source&&!has?' Split only a six-hit recording, or assign a sample to each color before saving.':'');
   if($('drumKitSplitStatus'))$('drumKitSplitStatus').textContent=source?splitHint(hits):'Automatic splitting is available for exactly six separate hits in the shown color order. Other recordings use the sample range controls below.';
   $('drumKitSave').textContent=replacing?'Replace saved kit & use on every song':'Save kit & use on every song';
   $('drumKitReset').textContent=replacing?'Cancel replacement · keep saved kit':'Reset draft to saved kit';
   for(const id of ['drumKitRecording','drumKitName','drumKitVolume','drumKitBackupFile'])$(id).disabled=busy;
   for(const id of ['drumKitPad','drumKitHit','drumKitStart','drumKitEnd','drumKitPreviewRange','drumKitAssign'])$(id).disabled=busy||!source;
   $('drumKitSplit').disabled=busy||!source||hits.length!==6;$('drumKitSave').disabled=busy||!has;$('drumKitExport').disabled=busy||!has;$('drumKitEnabled').disabled=busy||!saved;$('drumKitReset').disabled=busy;
   $('drumKitEnabled').checked=!!saved?.enabled&&(!shared||selectedSource==='personal');
   for(const voice of VOICES){const clip=draft.voices[voice];$('drumKitVoice_'+voice).textContent=clip?clip.name+' · '+(clip.frames/clip.rate).toFixed(2)+' s':'No sample assigned';$('drumKitPreview_'+voice).disabled=busy||!clip;$('drumKitRemove_'+voice).disabled=busy||!clip;}
 }
 function rangeFor(index){const from=hits[index]??0,to=Math.min(source.duration,from+5,(hits[index+1]??source.duration)-.01);$('drumKitStart').value=from.toFixed(3);$('drumKitEnd').value=Math.max(from+.025,to).toFixed(3);draw();}
 function draw(){const canvas=$('drumKitWaveform'),ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);ctx.fillStyle='#0a1118';ctx.fillRect(0,0,w,h);if(!source){canvas.setAttribute('aria-label','Upload a drum recording to choose sample ranges.');return;}const pcm=source.getChannelData(0);ctx.strokeStyle='#b4cae2';ctx.beginPath();for(let x=0;x<w;x++){const a=Math.floor(x/w*pcm.length),b=Math.floor((x+1)/w*pcm.length),step=Math.max(1,Math.floor((b-a)/24));let peak=0;for(let i=a;i<b;i+=step)peak=Math.max(peak,Math.abs(pcm[i]||0));ctx.moveTo(x,h/2-peak*h*.45);ctx.lineTo(x,h/2+peak*h*.45);}ctx.stroke();ctx.fillStyle='#e8ff6533';const from=Number($('drumKitStart').value),to=Number($('drumKitEnd').value);ctx.fillRect(from/source.duration*w,0,(to-from)/source.duration*w,h);canvas.setAttribute('aria-label','Drum recording '+source.duration.toFixed(2)+' seconds. Selected '+from.toFixed(3)+' to '+to.toFixed(3)+' seconds. Use sample start and end fields to adjust.');}
 const record=()=>validate({format:'riffbound-drum-kit-v1',name:$('drumKitName').value.trim()||'My reusable drum kit',enabled:true,bank:{...draft,volume:Number($('drumKitVolume').value)/100}});
 function clearSource(){source=null;hits=[];filename='';$('drumKitHit').replaceChildren();$('drumKitStart').value='0';$('drumKitEnd').value='1';}
 function stage(value){stop();clearSource();draft=value.bank;replacing=!!saved;$('drumKitName').value=value.name;$('drumKitVolume').value=String(Math.round(value.bank.volume*100));dirty=true;fields();draw();}
 async function audition(voice,clip){stop();const generation=previewGeneration;try{const output=getAudioContext();await output.context.resume();if(generation!==previewGeneration||!$('controllerDialog').open||document.hidden)return;if(!player)player=Sounds.create({context:output.context,output:output.destination||output.context.destination});player.set({...Sounds.empty(ID),volume:Number($('drumKitVolume').value)/100,voices:{[voice]:clip}},ID);player.prepare();if(player.play(VOICES.indexOf(voice)))status('Previewing '+LABELS[VOICES.indexOf(voice)]+' · '+clip.name+'. No chart note is added.');else if(Number($('drumKitVolume').value)===0)status('Reusable kit volume is zero. Raise it to hear the preview.');}catch(error){status('Preview could not start: '+error.message);}}
 if($('drumKitReplace'))$('drumKitReplace').onclick=()=>{if(busy||!saved)return;stop();if($('drumKitUploadMode'))$('drumKitUploadMode').value='replace';$('drumKitRecording').click();};
 $('drumKitRecording').onchange=async()=>{const input=$('drumKitRecording'),file=input.files?.[0];if(!file||busy)return;if(!Number.isFinite(file.size)||file.size<1||file.size>MAX_BYTES){status('Choose a drum recording up to 20 MB. Your saved kit is kept.');input.value='';return;}const replace=$('drumKitUploadMode')?.value!=='update';stop();busy=true;fields();status('Opening the full drum recording…');try{const bytes=await file.arrayBuffer();if(bytes.byteLength!==file.size)throw Error('The selected audio file could not be read completely.');const buffer=await getAudioContext().context.decodeAudioData(bytes);const found=detectHits(buffer);source=buffer;hits=found;dirty=true;filename=(file.name||'Drum recording').slice(0,120);if(replace){draft={...Sounds.empty(ID),volume:Number($('drumKitVolume').value)/100};replacing=!!saved;}$('drumKitHit').replaceChildren(...hits.map((time,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent='Hit '+(i+1)+' · '+time.toFixed(3)+' s';return o;}));rangeFor(0);status('New recording ready · '+buffer.duration.toFixed(2)+' seconds · '+hits.length+' possible hits. '+(replace?'Assign new samples before saving this kit.':'Assign the colors you want to update; other samples are kept.')+' Use color-order splitting only if you recorded the shown order, or assign ranges yourself. Your saved kit is kept until Save.');}catch(error){status(error.message+' Your previous recording, draft and saved kit are kept.');}finally{input.value='';busy=false;fields();}};
 $('drumKitReset').onclick=()=>{if(busy)return;stop();draft=saved?.bank||Sounds.empty(ID);clearSource();replacing=false;$('drumKitName').value=saved?.name||'My reusable drum kit';$('drumKitVolume').value=String(Math.round((saved?.bank.volume??.65)*100));dirty=false;fields();draw();status('Draft reset. Your saved kit and songs are kept.');};
 $('drumKitHit').onchange=()=>{if(source&&!busy)rangeFor(Number($('drumKitHit').value));};for(const id of ['drumKitStart','drumKitEnd'])$(id).oninput=draw;
 $('drumKitPad').onchange=()=>{if(busy)return;stop();targetFields();};
 $('drumKitWaveform').addEventListener('pointerdown',event=>{if(!source||busy)return;const rect=$('drumKitWaveform').getBoundingClientRect(),time=Math.max(0,Math.min(source.duration-.025,(event.clientX-rect.left)/rect.width*source.duration));let index=-1,distance=Infinity;hits.forEach((hit,i)=>{if(Math.abs(hit-time)<distance){distance=Math.abs(hit-time);index=i;}});if(index>=0){$('drumKitHit').value=String(index);rangeFor(index);}});
 function chosenClip(){return segment(source,Number($('drumKitStart').value),Number($('drumKitEnd').value),filename+' · '+selectedPad().label);}
 $('drumKitPreviewRange').onclick=()=>{if(busy||!source)return;try{audition($('drumKitPad').value,chosenClip());}catch(error){status(error.message);}};
 $('drumKitAssign').onclick=()=>{if(busy||!source)return;try{stop();const voice=$('drumKitPad').value;draft={...draft,voices:{...draft.voices,[voice]:chosenClip()}};dirty=true;fields();status(LABELS[VOICES.indexOf(voice)]+' assigned. Preview it, then Save kit & use on every song.');}catch(error){status(error.message);}};
 $('drumKitSplit').onclick=()=>{if(busy||!source)return;try{stop();draft=orderedKit(source,hits,filename);dirty=true;fields();status('Six colors assigned in the shown order. Preview each sample, correct any range, then Save kit & use on every song.');}catch(error){status(error.message);}};
 for(const voice of VOICES){$('drumKitPreview_'+voice).onclick=()=>{if(!busy&&draft.voices[voice])audition(voice,draft.voices[voice]);};$('drumKitRemove_'+voice).onclick=()=>{if(busy||!draft.voices[voice])return;stop();const clips={...draft.voices};delete clips[voice];draft={...draft,voices:clips};dirty=true;fields();status('Sample removed from the draft. Save the kit to keep this change.');};}
 for(const id of ['drumKitName','drumKitVolume'])$(id).oninput=()=>{stop();dirty=true;};
 $('drumKitSave').onclick=async()=>{if(busy)return;stop();busy=true;fields();try{const replacement=replacing,next=await store.save(record());saved=next;draft=next.bank;replacing=false;$('drumKitName').value=next.name;dirty=false;chooseSource('personal');status((replacement?'Replaced saved kit with ':'Saved ')+next.name+' · This kit now plays for Drums on every song and in the recorder. Older song samples are kept and are used when this kit is off.');}catch(error){status('Could not save the kit: '+error.message+' Your draft and previous active kit are kept.');}finally{busy=false;fields();}};
 $('drumKitEnabled').onchange=async()=>{if(busy||!saved)return;const enabled=$('drumKitEnabled').checked;stop();busy=true;fields();try{saved=await store.save({...saved,enabled});chooseSource(enabled?'personal':'song');status(enabled?'Reusable kit on for every song.':'Reusable kit off. Its samples are saved for later.');}catch(error){status('Could not change kit use: '+error.message);}finally{busy=false;fields();}};
 if($('drumSoundKitSource'))$('drumSoundKitSource').onchange=async()=>{
   if(busy||!shared)return;const next=$('drumSoundKitSource').value;if(!['shared','personal','song'].includes(next)||next==='personal'&&!saved){fields();return;}
   stop();busy=true;fields();try{if(next==='personal'&&!saved.enabled)saved=await store.save({...saved,enabled:true});chooseSource(next);status(next==='shared'?'Riffbound acoustic kit selected for Drums on every song.':next==='personal'?'Your saved drum kit selected for every song.':'Song drum sounds selected. Your reusable kit is kept.');}catch(error){status('Could not change drum sounds: '+error.message+' Your previous selection is kept.');}finally{busy=false;fields();}
 };
 $('drumKitExport').onclick=()=>{if(busy)return;try{if(url)root.URL.revokeObjectURL(url);url=root.URL.createObjectURL(pack(record()));const link=$('drumKitDownload');link.href=url;link.download=(record().name.replace(/[^a-z0-9_-]+/gi,'-')||'My-drum-kit')+'.riffkit';link.hidden=false;link.click?.();status('Kit backup ready. If the download did not start, use the Download drum kit backup link.');}catch(error){status(error.message);}};
 $('drumKitBackupFile').onchange=async()=>{const input=$('drumKitBackupFile'),file=input.files?.[0];if(!file||busy)return;stop();busy=true;fields();try{stage(await unpack(file));status('Drum kit backup opened in your draft. Preview it, then Save kit & use on every song.');}catch(error){status(error.message+' Your current kit is kept.');}finally{busy=false;input.value='';fields();}};
 $('controllerDialog').addEventListener('close',stop);document.addEventListener?.('visibilitychange',()=>{if(document.hidden)stop();});root.addEventListener?.('blur',stop);
 const ready=store.get().then(value=>{saved=value;if(value){draft=value.bank;$('drumKitName').value=value.name;$('drumKitVolume').value=String(Math.round(value.bank.volume*100));if(!shared)onChange(active(value));status(value.enabled?'Saved reusable kit loaded · '+value.name+' · enabled for every song.':'Saved kit loaded · enable it to use it for every song.');}else status('Upload one kit recording, assign its colors, then save it for all songs.');if(shared){let choice=selectedSource||(value?(value.enabled?'personal':'song'):'shared');if(choice==='personal')choice=!value?'shared':value.enabled?'personal':'song';chooseSource(choice,{remember:false});status(choice==='shared'?'Riffbound acoustic kit ready · select Drums and Play Track.':choice==='personal'?'Your saved kit is selected for Drums on every song.':'Song drum sounds selected. Your saved kit is kept.');}}).catch(error=>{if(shared)chooseSource(selectedSource==='song'?'song':'shared',{remember:false});status(error.message+' You can still prepare and export a kit.');}).finally(()=>{busy=false;fields();draw();});
 fields();return {ready,get dirty(){return dirty;},get busy(){return busy;},stop};
}
const api={ID,VOICES,LABELS,COLORS,SOURCE_KEY,validate,active,detectHits,segment,splitHint,orderedKit,createStore,pack,unpack,mount};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffDrumKitLibrary=api;
})(typeof window!=='undefined'?window:globalThis);
