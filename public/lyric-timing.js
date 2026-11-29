/* Time lyric lines against the original audio without changing any note chart. */
(function(root){
'use strict';
function mount({document=root.document,Lyrics=root.RiffVocalLyrics,createAudioContext=()=>new (root.AudioContext||root.webkitAudioContext)(),audioClock=root.RiffAudioClock,performance=root.performance,requestFrame=root.requestAnimationFrame?.bind(root),cancelFrame=root.cancelAnimationFrame?.bind(root),getSong,getVolume=()=>.7,isBlocked=()=>false,onDraft=()=>{},onDirty=()=>{}}){
 const $=id=>document.getElementById(id),panel=$('lyricsTimingDetails');
 if(!panel||!Lyrics?.retime||!$('lyricSyncPlay'))return null;
 let owner=null,guide=null,lines=[],times=[],cursor=0,history=[],dirty=false,playing=false,starting=false,context=null,gain=null,source=null,frame=0,generation=0,position=0,startAt=0,seek=0,rate=1;
 const song=()=>getSong?.(),end=()=>Math.min(song()?.musicEnd||900,song()?.buffer?.duration??900),valid=()=>!!owner&&song()?.id===owner&&$('lyricsDialog')?.open;
 const round=value=>Math.round(value*1000)/1000;
 const heard=()=>context&&(audioClock?.audibleTime(context,performance?.now())??context.currentTime)>=startAt;
 const time=()=>playing&&context?Math.max(seek,Math.min(end(),seek+((audioClock?.audibleTime(context,performance?.now())??context.currentTime)-startAt)*rate)):position;
 const format=value=>{const ticks=Math.round(value*100);return Math.floor(ticks/6000)+':'+(ticks%6000/100).toFixed(2).padStart(5,'0');};
 const firstVocal=()=>{const value=(song()?.charts?.vocals?.expert||[]).reduce((first,n)=>Number.isFinite(n.time)&&n.time>=0&&n.time<end()?Math.min(first,n.time):first,Infinity);return Number.isFinite(value)?value:null;};
 const message=text=>{$('lyricSyncStatus').textContent=text;};
 function fields(){
   const blocked=!valid()||isBlocked(),hasLines=lines.length>0;
   $('lyricSyncPlay').disabled=blocked||!hasLines||!song()?.buffer||playing||starting;
   $('lyricSyncPause').disabled=!playing&&!starting;
   $('lyricSyncMark').disabled=blocked||!playing||cursor>=lines.length||!heard();
   $('lyricSyncApply').disabled=blocked||!dirty||!times.length||times.some(value=>!Number.isFinite(value));
   $('lyricSyncUndo').disabled=blocked||!history.length;
   for(const id of ['lyricSyncFirst','lyricSyncAlign'])$(id).disabled=blocked||!hasLines||starting;
   $('lyricSyncVocal').disabled=blocked||!hasLines||firstVocal()===null||starting;
   for(const id of ['lyricSyncSeek','lyricSyncRate'])$(id).disabled=blocked||!song()?.buffer||starting;
   $('lyricSyncPosition').textContent='Position '+format(time())+' / '+format(end());
   if($('lyricSyncSinging')){const cues=lines.flatMap((text,i)=>Number.isFinite(times[i])?[{text,time:times[i]}]:[]).sort((a,b)=>a.time-b.time);$('lyricSyncSinging').textContent=Lyrics.at({cues},time()).current||'♪';}
   $('lyricSyncLine').textContent=hasLines?(cursor<lines.length?lines[cursor]||'♪ Instrumental break':'All lines timed'):'Find or paste the words first.';
   $('lyricSyncNext').textContent=cursor+1<lines.length?'Then: '+(lines[cursor+1]||'♪ Instrumental break'):'';
   $('lyricSyncMark').textContent=cursor<lines.length?'Mark line '+(cursor+1)+' of '+lines.length+' now':'All lines timed';
 }
 function pause(){
   position=time();generation++;starting=false;playing=false;cancelFrame?.(frame);frame=0;
   if(source){source.onended=null;try{source.stop();}catch{}source.disconnect();source=null;}
   $('lyricSyncSeek').value=String(round(position));fields();
 }
 function close(){pause();const old=context;context=null;gain=null;try{old?.close?.()?.catch?.(()=>{});}catch{}owner=null;history=[];dirty=false;}
 function load(value){
   close();owner=song()?.id||null;guide=Lyrics.read(value,end());lines=Lyrics.timingLines(guide);times=guide.cues.length?guide.cues.map(cue=>cue.time):lines.map(()=>null);cursor=0;position=Math.max(0,(guide.cues.find(cue=>cue.text)?.time??firstVocal()??0)-2);
   $('lyricSyncFirst').value=String(guide.cues.find(cue=>cue.text)?.time??firstVocal()??0);$('lyricSyncFirst').max=String(end());$('lyricSyncSeek').max=String(end());$('lyricSyncSeek').value=String(position);$('lyricSyncRate').value='1';
   message(!lines.length?'Find or paste lyrics to begin.':guide.cues.length?'Timed lyrics are ready. Set the first sung line to shift them together, or tap lines while listening to correct their timing.':'Play audio and mark each line as the singer begins it. Use these times, then Save lyrics with song.');fields();
 }
 async function play(){
   if(!valid()||isBlocked()||playing||starting||!lines.length||!song()?.buffer)return;
   const from=Number($('lyricSyncSeek').value),speed=Number($('lyricSyncRate').value);
   if(!Number.isFinite(from)||from<0||from>=end()){message('Choose a preview position before the song ends.');return;}
   if(![.5,.75,1].includes(speed))return;
   const version=++generation;starting=true;fields();
   try{
     if(!context){context=createAudioContext();gain=context.createGain();gain.connect(context.destination);}
     await context.resume();if(version!==generation||!valid()||isBlocked())return;
     gain.gain.value=getVolume();seek=from;position=from;rate=speed;startAt=context.currentTime+.08;
     const node=context.createBufferSource();node.buffer=song().buffer;node.playbackRate.value=rate;node.connect(gain);source=node;
     node.onended=()=>{if(version!==generation||source!==node)return;position=end();playing=false;node.disconnect();source=null;cancelFrame?.(frame);$('lyricSyncSeek').value=String(round(position));fields();message('Song ended. Use these times when every lyric line is timed, then Save lyrics with song.');};
     node.start(startAt,seek,end()-seek);starting=false;playing=true;message('Listening · tap Mark line as each line begins. The notes and original audio stay unchanged.');
     const tick=()=>{if(version!==generation||!playing)return;if(!valid()){close();return;}if(context.state!=='running'){pause();message('Audio paused. Tap Play audio to continue.');return;}if(time()+1e-7>=end()){position=end();pause();message('Song ended. Review the lyric times and save them with the song.');return;}fields();frame=requestFrame?.(tick);};tick();
   }catch(error){if(version===generation){pause();message('Audio preview could not start: '+error.message);}}
   finally{if(version===generation){starting=false;fields();}}
 }
 function remember(){history.push({times:times.slice(),cursor});if(history.length>2000)history.shift();dirty=true;onDirty();}
 function mark(value=time()){
   if(!valid()||isBlocked()||cursor>=lines.length)return false;
   value=round(value);if(!Number.isFinite(value)||value<0||value>end()||cursor>0&&value<=times[cursor-1]){message('Start this line after the previous line. Seek forward or Undo last time.');return false;}
   remember();times[cursor]=value;cursor++;fields();message(cursor===lines.length?'Every line is timed. Use these times, then Save lyrics with song.':cursor+' of '+lines.length+' lines timed. Tap when the next line begins.');return true;
 }
 function commit(){
   if(!dirty)return false;if(!valid()||isBlocked())throw Error('Wait for the song to finish saving.');
   const result=Lyrics.retime(guide,times,end());pause();guide=result;dirty=false;history=[];cursor=0;onDraft(result);fields();message('Lyric times are in your draft. Save lyrics with song to keep them.');return true;
 }
 function align(useVocal=false){
   if(!valid()||isBlocked()||!lines.length)return;
   try{
     const value=useVocal?firstVocal():Number($('lyricSyncFirst').value);if(value===null||!Number.isFinite(value)||value<0||value>end())throw Error('Choose the first sung line inside the song.');
     if(!guide.cues.length){pause();$('lyricSyncFirst').value=String(value);cursor=0;times=lines.map(()=>null);history=[];mark(value);return;}
     const result=Lyrics.alignFirst(guide,value,end());pause();guide=result;lines=Lyrics.timingLines(result);times=result.cues.map(cue=>cue.time);cursor=0;history=[];dirty=false;$('lyricSyncFirst').value=String(value);position=Math.max(0,value-2);$('lyricSyncSeek').value=String(position);onDirty();onDraft(result);fields();message('First sung line aligned. Preview the words, then Save lyrics with song.');
   }catch(error){message(error.message);}
 }
 $('lyricSyncPlay').addEventListener('click',play);$('lyricSyncPause').addEventListener('click',pause);
 $('lyricSyncMark').addEventListener('click',()=>{if(playing&&heard())mark();});
 $('lyricSyncApply').addEventListener('click',()=>{try{commit();}catch(error){message(error.message);}});
 $('lyricSyncUndo').addEventListener('click',()=>{if(isBlocked()||!history.length)return;const previous=history.pop();times=previous.times;cursor=previous.cursor;dirty=history.length>0;onDirty();fields();message('Last lyric time undone.');});
 $('lyricSyncAlign').addEventListener('click',()=>align());$('lyricSyncVocal').addEventListener('click',()=>align(true));
 $('lyricSyncSeek').addEventListener('change',()=>{const target=Number($('lyricSyncSeek').value),resume=playing;if(!Number.isFinite(target)||target<0||target>=end()){message('Choose a preview position inside the song.');return;}pause();position=target;$('lyricSyncSeek').value=String(target);fields();if(resume)return play();});
 $('lyricSyncRate').addEventListener('change',()=>{const resume=playing;pause();if(resume)return play();});
 document.addEventListener?.('visibilitychange',()=>{if(document.hidden&&(playing||starting)){pause();message('Preview paused while Riffbound is in the background. Your lyric times are kept.');}});
 root.addEventListener?.('blur',()=>{if(playing||starting){pause();message('Preview paused. Your lyric times are kept.');}});
 return {load,close,pause,commit,refresh:fields,get pending(){return dirty;},get playing(){return playing;}};
}
const api={mount};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffLyricTiming=api;
})(typeof window!=='undefined'?window:globalThis);
