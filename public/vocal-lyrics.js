/* Lyric guides and explicitly enabled browser speech recognition. */
(function(root){
'use strict';
const MAX_TEXT=24000,MAX_CUES=2000,round=n=>Math.round(n*1000)/1000;
function fromText(value,{end=900,source='manual',sourceUrl='',estimated=false,enabled=true}={}){
  if(typeof value!=='string'||value.length>MAX_TEXT)throw Error('Use lyrics up to 24,000 characters.');
  const text=value.replace(/\r/g,'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').trim(),cues=[];
  const offset=Number(text.match(/\[offset:\s*(-?\d+)\]/i)?.[1]||0)/1000;
  for(const line of text.split('\n')){
    const tags=[...line.matchAll(/\[(\d{1,3}):([0-5]\d(?:\.\d{1,3})?)\]/g)],words=line.replace(/\[[^\]]*\]/g,'').trim().slice(0,500);
    for(const tag of tags){const time=Number(tag[1])*60+Number(tag[2])+offset;if(time>=0&&time<=end)cues.push({time:round(time),text:words});}
  }
  if(cues.length>MAX_CUES)throw Error('Use no more than 2,000 timed lyric lines.');
  cues.sort((a,b)=>a.time-b.time);
  let url='';try{const parsed=new URL(sourceUrl);if(parsed.protocol==='https:'&&parsed.hostname==='lrclib.net'&&!parsed.port&&!parsed.username&&!parsed.password&&!parsed.search&&!parsed.hash&&/^\/(?:api\/get\/\d+)?$/.test(parsed.pathname))url=parsed.href;}catch{}
  return {version:1,text,plainText:cues.length?cues.map(c=>c.text).join('\n'):text.replace(/^\[[a-z]+:[^\]]*\]\s*$/gim,'').trim(),cues,timing:cues.length?(estimated?'estimated':'synced'):'untimed',source:['manual','lrclib','recognized','chart'].includes(source)?source:'manual',sourceUrl:url,enabled:enabled!==false};
}
function read(value,end=900){try{return value?.version===1?fromText(value.text,{end,source:value.source,sourceUrl:value.sourceUrl,estimated:value.timing==='estimated',enabled:value.enabled}):fromText('',{end});}catch{return fromText('',{end});}}
function indexAt(data,time){
  if(!data?.cues?.length)return -1;
  let low=0,high=data.cues.length;while(low<high){const mid=(low+high)>>1;if(data.cues[mid].time<=time)low=mid+1;else high=mid;}
  return low-1;
}
function at(data,time){
  if(!data?.cues?.length)return {current:data?.plainText||'',next:'',timing:'untimed'};
  const index=indexAt(data,time);return {current:data.cues[index]?.text||'',next:data.cues[index+1]?.text||'',timing:data.timing};
}
// Keep a few short lines on one readable page. These are display groups only:
// each line retains its original onset, and an explicit vocal break ends a page.
function displayPhrases(data,end=900){
  const cues=data?.cues||[],phrases=[];
  const stop=index=>cues[index+1]?.time??end;
  for(let i=0;i<cues.length;i++){
    const first=i;let characters=cues[i].text.length;
    if(cues[i].text&&stop(i)-cues[i].time<2.5){
      while(i-first<2&&stop(i)-cues[first].time<4){
        const next=cues[i+1];
        if(!next?.text||characters+1+next.text.length>160||stop(i+1)-cues[first].time>7)break;
        characters+=1+next.text.length;i++;
      }
    }
    phrases.push({time:cues[first].time,first,last:i,lines:cues.slice(first,i+1).map((cue,n)=>({...cue,index:first+n}))});
  }
  return phrases;
}
async function lookup({title='',artist='',duration,fetcher=root.fetch?.bind(root),signal}={}){
  title=String(title).trim();artist=String(artist).trim();
  if(!title||!artist||title.length>200||artist.length>200||!Number.isFinite(duration)||duration<1||duration>900)throw Error('Enter the song title and artist to find lyrics, or paste your own words.');
  if(!fetcher)throw Error('Lyrics lookup is unavailable. You can paste lyrics instead.');
  const query=new URLSearchParams({title,artist,duration:String(duration)}),response=await fetcher('/api/song-lyrics?'+query,{signal,headers:{Accept:'application/json'}});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Could not find lyrics. Try again or paste your own words.');
  if(data.instrumental)return {instrumental:true,guide:fromText('',{end:duration})};
  const text=typeof data.syncedLyrics==='string'&&data.syncedLyrics.trim()?data.syncedLyrics:typeof data.plainLyrics==='string'?data.plainLyrics:'';
  const guide=fromText(text,{end:duration,source:'lrclib',sourceUrl:data.sourceUrl});
  if(!guide.plainText.trim())throw Error('No lyrics were found for this recording. You can paste your own words.');
  return {instrumental:false,guide};
}
// A catalog's LRC timestamps can belong to another intro/edit. Only use native
// word times after the package audio or separated waveform checks match.
async function matchRecording({guide,title,artist,buffer,recordingId,packageMd5='',Community,Recording,decode,fetcher=root.fetch?.bind(root),signal}={}){
  if(!Community?.lookup||!Community.referenceFeatures||!Recording?.fromBuffer||!Recording.review||!decode||!buffer)throw Error('Recording timing checks are unavailable.');
  const duration=buffer.duration;let target;
  const result=await Community.lookup({title,artist,duration,parts:['vocals'],enabled:true,requireAudioMatch:true,fetcher,signal,timeoutMs:45000,
    alignAudio:async({downloaded,fetcher,signal,budget})=>{
      const md5=downloaded.container?.sourceMd5||downloaded.container?.url?.match(/\/([a-f0-9]{32})\.sng$/)?.[1];
      if(/^[a-f0-9]{32}$/.test(packageMd5)&&md5===packageMd5)return {vocals:{status:'aligned',shiftSeconds:0,referenceInstrument:'vocals',referenceScope:'matching-package',referenceFiles:[]}};
      target??=Recording.fromBuffer(buffer);let review;
      for await(const reference of Community.referenceFeatures(downloaded,{parts:['vocals'],fetcher,signal,budget,decode:async bytes=>Recording.fromBuffer(await decode(bytes)),allowFullRecording:true})){
        const checked=await Recording.review(target,Recording.combine(reference.features),{signal});
        review={...checked,referenceInstrument:'vocals',referenceScope:reference.scope,referenceFiles:reference.files};
        if(review.status==='aligned')break;
      }
      // An isolated voice may be too quiet in a full-band upload. Verify the
      // complete package mix when its bounded remaining download budget allows.
      if(review?.status!=='aligned'&&Community.songAudio){
        const files=(downloaded.container?.header?.files||[]).filter(file=>/^(song|guitar|rhythm|bass|drums(?:_[1-4])?|vocals(?:_[12])?|keys)\.(opus|ogg|mp3|wav|flac|m4a)$/i.test(file.name));
        if(files.length&&files.reduce((n,file)=>n+file.length,0)<=budget.remaining){
          const features=[];
          for await(const file of Community.songAudio(downloaded.container,{fetcher,signal})){budget.remaining-=file.data.length;if(budget.remaining<0)throw Error('Recording comparison exceeded its download budget.');features.push(Recording.fromBuffer(await decode(file.data)));}
          const checked=await Recording.review(target,Recording.combine(features),{signal});
          review={...checked,referenceInstrument:'vocals',referenceScope:'full-recording',referenceFiles:files.map(file=>file.name)};
        }
      }
      return {vocals:review};
    }});
  if(signal?.aborted)throw Error('Canceled');
  const review=result.recordingReviews?.vocals,reference=result.vocalLyricTiming;
  if(review?.status!=='aligned'||!reference)return {matched:false,message:'Could not verify this recording’s lyric timing. Your words and timing are kept. Use Lyrics later or Sync lyrics to singing to correct the start.'};
  const aligned=alignToChart(guide,reference,duration);
  if(!aligned)return {matched:false,message:'The source words do not match this lyric guide closely enough. Your words and timing are kept.'};
  return {matched:true,guide:aligned,reference,receipt:{version:1,policy:'recording-lyric-alignment-v1',recordingId,sourceMd5:reference.sourceMd5,shiftSeconds:review.shiftSeconds,scope:review.referenceScope,matchedWindows:review.matchedWindows||0}};
}
function stamp(time){const ticks=Math.round(Math.max(0,time)*100),minutes=Math.floor(ticks/6000),seconds=(ticks%6000/100).toFixed(2).padStart(5,'0');return '['+String(minutes).padStart(2,'0')+':'+seconds+']';}
const transcriptText=cues=>cues.map(c=>stamp(c.time)+c.text).join('\n');
function timedText(cues){return cues.map(cue=>{const ticks=Math.round(cue.time*1000),minutes=Math.floor(ticks/60000),seconds=(ticks%60000/1000).toFixed(3).padStart(6,'0');return '['+String(minutes).padStart(2,'0')+':'+seconds+']'+cue.text;}).join('\n');}
// Authored syllables share the note chart's tempo map and audio offset. Phrase
// markers group words; the first actual syllable starts the displayed line.
function fromChart({syllables=[],boundaries=[],end=900}={}){
  if(!Number.isFinite(end)||end<=0||end>900||!Array.isArray(syllables)||!Array.isArray(boundaries)||syllables.length>12000||boundaries.length>8000)return null;
  const seen=new Map(),words=[];
  for(const event of syllables){
    if(typeof event?.text!=='string'||event.text.length>1000)return null;
    const raw=event.text.trim();if(!raw||/^\[[^\]]*\]$/.test(raw))continue;
    if(!Number.isFinite(event.time)||event.time<0||event.time>end)return null;
    const split=raw.includes('/'),join=/[-=][#^*%$\/]*$/.test(raw),literal=/=[#^*%$\/]*$/.test(raw);
    const text=raw.replace(/\[[^\]]*\]/g,'').replace(/<\/?(?:b|i|u|s|color|size|font|style)(?:=[^>]*)?>/gi,'').replace(/[<>]/g,'').replace(/\+|[#^*%$\/]/g,'').replace(/[-=]$/,'').replace(/=/g,'-').replace(/[_§]/g,' ').replace(/[\x00-\x1f]+/g,' ').trim()+(literal?'-':'');
    if(!text)continue;
    const time=round(event.time),previous=seen.get(time);if(previous!==undefined){if(previous!==raw)return null;continue;}seen.set(time,raw);
    words.push({time,text,join,split,end:Number.isFinite(event.end)&&event.end>=time?Math.min(end,event.end):null});
  }
  if(!words.length)return null;
  const markers=boundaries.filter(event=>Number.isFinite(event?.time)&&event.time>=0&&event.time<=end).map(event=>({time:round(event.time),kind:'break'}));
  const events=[...markers,...words.map(word=>({...word,kind:'word'}))].sort((a,b)=>a.time-b.time||(a.kind==='break'?-1:1));
  const cues=[],wordCues=[];let line=null,prior=null;
  const flush=at=>{if(!line)return;cues.push({time:line.time,text:line.text});const stop=Number.isFinite(at)?at:line.end;if(Number.isFinite(stop)&&stop>line.time&&stop<=end)cues.push({time:round(stop),text:''});wordCues.push(...line.words);line=null;prior=null;};
  for(const event of events){
    if(event.kind==='break'){flush(event.time);continue;}
    if(line&&(line.text.length+event.text.length>450||!markers.length&&event.time-prior.time>2))flush(line.end);
    if(!line)line={time:event.time,text:event.text,end:event.end,words:[{time:event.time,text:event.text,end:event.end}]};else{line.text+=(prior.join?'':' ')+event.text;line.end=event.end;if(prior.join){line.words.at(-1).text+=event.text;line.words.at(-1).end=event.end;}else line.words.push({time:event.time,text:event.text,end:event.end});}
    prior=event;if(event.split)flush(event.end);
  }
  flush();cues.sort((a,b)=>a.time-b.time||Number(!!a.text)-Number(!!b.text));
  // A phrase end at the next phrase's onset must not hide that next line.
  const unique=new Map();for(const cue of cues)unique.set(cue.time,cue);
  const text=timedText([...unique.values()]);if(text.length>MAX_TEXT||unique.size>MAX_CUES)return null;
  const guide=fromText(text,{end,source:'chart'});return guide.plainText.trim()?{...guide,wordCues}:null;
}
const wordTokens=text=>String(text||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’'`]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).filter(Boolean);
// Two independent word fingerprints are an index, not an authentication check.
// Public references are additionally scoped to the matching song/audio SHA.
function wordKey(text){let a=2166136261,b=3339675911;for(const char of text){const c=char.codePointAt(0);a=Math.imul(a^c,16777619)>>>0;b=Math.imul(b^c,2246822519)>>>0;}return a.toString(16).padStart(8,'0')+b.toString(16).padStart(8,'0')+'-'+text.length;}
function timingReference(guide,{duration=900,sourceMd5='',chartSha256=''}={}){
  const words=(guide?.wordCues||[]).flatMap(word=>wordTokens(word.text).map(token=>({key:wordKey(token),time:round(word.time),...(Number.isFinite(word.end)?{end:round(word.end)}:{})})));
  if(!words.length||words.length>12000)return null;
  return {version:1,duration,sourceMd5,chartSha256,words};
}
function alignToChart(value,reference,end=900){
  const guide=read(value,end),source=reference?.words;
  if(reference?.version!==1||!Array.isArray(source)||source.length<10||source.length>12000||!Number.isFinite(reference.duration)||Math.abs(reference.duration-end)>.2||!guide.plainText.trim())return null;
  if(source.some((word,i)=>typeof word.key!=='string'||!Number.isFinite(word.time)||word.time<0||word.time>end||i&&word.time<source[i-1].time||word.end!==undefined&&(!Number.isFinite(word.end)||word.end<word.time||word.end>end)))return null;
  const lines=(guide.cues.length?guide.cues:guide.plainText.split('\n').map(text=>({text}))).filter(cue=>cue.text.trim()).map(cue=>({...cue,keys:wordTokens(cue.text).map(wordKey)})).filter(cue=>cue.keys.length),keys=lines.flatMap(cue=>cue.keys),columns=source.length+1;
  // Bound the alignment matrix on long recordings. A weak or ambiguous text
  // match keeps the existing guide rather than assigning another version's times.
  if(keys.length<10||(keys.length+1)*columns>2000000)return null;
  const matrix=new Uint16Array((keys.length+1)*columns);
  for(let i=keys.length-1;i>=0;i--)for(let j=source.length-1;j>=0;j--)matrix[i*columns+j]=keys[i]===source[j].key?matrix[(i+1)*columns+j+1]+1:Math.max(matrix[(i+1)*columns+j],matrix[i*columns+j+1]);
  const matched=matrix[0];if(matched/keys.length<.75||matched/source.length<.8)return null;
  const pairs=new Map();let i=0,j=0;
  while(i<keys.length&&j<source.length){if(keys[i]===source[j].key){pairs.set(i++,j++);}else if(matrix[(i+1)*columns+j]>=matrix[i*columns+j+1])i++;else j++;}
  let cursor=0,estimated=false;
  for(const line of lines){
    const found=line.keys.map((key,index)=>pairs.get(cursor+index)).filter(index=>index!==undefined);cursor+=line.keys.length;
    if(found.length>=Math.max(1,Math.ceil(line.keys.length*.5))){line.aligned=source[found[0]].time;line.end=source[found.at(-1)].end;if(found.length!==line.keys.length)estimated=true;}
  }
  const anchors=lines.filter(line=>Number.isFinite(line.aligned));if(anchors.length<2)return null;
  for(const line of lines)if(!Number.isFinite(line.aligned)){
    if(!Number.isFinite(line.time))return null;
    const before=anchors.findLast(anchor=>anchor.time<line.time),after=anchors.find(anchor=>anchor.time>line.time);
    if(before&&after)line.aligned=before.aligned+(line.time-before.time)*(after.aligned-before.aligned)/(after.time-before.time);
    else {const near=before||after;if(!near||!Number.isFinite(near.time))return null;line.aligned=line.time+near.aligned-near.time;}
    estimated=true;
  }
  const timed=[];for(let n=0;n<lines.length;n++){const line=lines[n],time=round(line.aligned);if(time<0||time>end||n&&time<=round(lines[n-1].aligned))return null;timed.push({time,text:line.text});if(Number.isFinite(line.end)&&line.end>time&&line.end<(lines[n+1]?.aligned??end))timed.push({time:line.end,text:''});}
  const text=timedText(timed);if(text.length>MAX_TEXT||timed.length>MAX_CUES)return null;
  return fromText(text,{end,source:'chart',sourceUrl:guide.sourceUrl,enabled:guide.enabled,estimated});
}
function timingLines(data){return data?.cues?.length?data.cues.map(cue=>cue.text):(data?.plainText||'').split('\n').map(line=>line.trim()).filter(Boolean);}
function retime(data,times,end=900){
  const guide=read(data,end),lines=timingLines(guide),limit=Math.floor(end*1000)/1000;
  if(!lines.length)throw Error('Find or paste the lyrics first.');
  if(!Array.isArray(times)||times.length!==lines.length||times.some((time,i)=>!Number.isFinite(time)||time<0||time>limit||i>0&&time<=times[i-1]))throw Error('Time every lyric line in order, inside the song.');
  return fromText(timedText(lines.map((text,i)=>({text,time:times[i]}))),{end,source:guide.source,sourceUrl:guide.sourceUrl,enabled:guide.enabled});
}
function alignFirst(data,time,end=900){
  const guide=read(data,end),first=guide.cues.find(cue=>cue.text),limit=Math.floor(end*1000)/1000;
  if(!first)throw Error('Time the lyric lines first, or set the first line and tap the remaining lines.');
  if(!Number.isFinite(time)||time<0||time>limit)throw Error('Choose a first vocal time inside the song.');
  const delta=time-first.time,cues=guide.cues.map(cue=>({...cue,time:round(cue.time+delta)}));
  if(cues.some(cue=>cue.text&&(cue.time<0||cue.time>limit)))throw Error('That shift would move lyric lines outside this song. Adjust individual lines instead.');
  return fromText(timedText(cues.filter(cue=>cue.time>=0&&cue.time<=limit)),{end,source:guide.source,sourceUrl:guide.sourceUrl,enabled:guide.enabled,estimated:guide.timing==='estimated'});
}
function mergeTake(base,text,{start=0,end=900,duration=900,replace=true,enabled=true}={}){
  const incoming=fromText(text,{end:duration,source:'recognized',estimated:true,enabled});
  if(!incoming.plainText.trim()||!incoming.cues.length)return incoming;
  start=Math.max(0,Math.min(duration,start));end=Math.max(start,Math.min(duration,end));
  const cues=replace?[]:(base?.cues||[]).filter(cue=>cue.time<start||cue.time>end);
  if(!incoming.cues.some(cue=>cue.time===start))cues.push({time:start,text:''});
  cues.push(...incoming.cues);
  if(!incoming.cues.some(cue=>cue.time===end))cues.push({time:end,text:replace?'':at(base,end).current});
  cues.sort((a,b)=>a.time-b.time);
  return fromText(transcriptText(cues),{end:duration,source:'recognized',estimated:true,enabled});
}
class SpeechCapture{
  constructor({Recognition=root.SpeechRecognition||root.webkitSpeechRecognition,onStatus=()=>{},onText=()=>{},onComplete=()=>{},schedule=root.setTimeout?.bind(root),cancel=root.clearTimeout?.bind(root)}={}){Object.assign(this,{Recognition,onStatus,onText,onComplete,schedule,cancel});this.ready=false;this.preparing=false;this.active=false;this.generation=0;this.cues=[];}
  async prepare({mode='local',language='en-US'}={}){
    this.dispose();const generation=this.generation;this.preparing=true;this.onStatus('Preparing lyric recognition…');
    try{
      if(!this.Recognition)throw Error('Word recognition is unavailable in this browser. You can still sing pitches and paste lyrics.');
      const recognition=new this.Recognition();
      if(mode==='local'){
        if(!('processLocally' in recognition)||!this.Recognition.available)throw Error('On-device words are unavailable here. Choose Browser speech service or use pasted lyrics.');
        recognition.processLocally=true;
        const availability=await this.Recognition.available({langs:[language],processLocally:true});if(generation!==this.generation)return false;
        if(availability==='downloadable'||availability==='downloading'){
          this.onStatus('Downloading the browser’s on-device language pack…');
          if(!this.Recognition.install||!await this.Recognition.install({langs:[language],processLocally:true}))throw Error('The language pack could not be prepared.');
        }else if(availability!=='available')throw Error('This language is unavailable on this device. Choose another language or Browser speech service.');
      }
      if(generation!==this.generation)return false;
      recognition.lang=language;recognition.continuous=true;recognition.interimResults=true;recognition.maxAlternatives=3;this.recognition=recognition;this.mode=mode;this.ready=true;this.onStatus('Words ready · listening begins with playback or recording.');return true;
    }catch(error){if(generation===this.generation)this.onStatus(error.message);return false;}finally{if(generation===this.generation)this.preparing=false;}
  }
  start(track,position,from=0,{microphone=false,requireTrack=false,inputLabel=''}={}){
    if(!this.ready||!track)return false;
    this.abort();const generation=++this.generation,recognition=this.recognition;this.active=true;this.listening=false;this.cues=[];this.position=position;this.stoppedAt=null;this.speechAt=null;this.speechEnd=null;let seen=new Set(),restarts=0,characters=0,outside=false,failed=false;
    const time=()=>{const value=this.stoppedAt??position();return Number.isFinite(value)?Math.max(0,value):null;};
    recognition.onstart=()=>{if(generation!==this.generation)return;this.listening=true;seen=new Set();this.speechAt=null;this.speechEnd=null;outside=false;this.onStatus('Listening for sung words · '+(inputLabel||(microphone?'phone / system microphone':'selected microphone'))+'.');};
    recognition.onspeechstart=()=>{if(generation===this.generation&&this.active){this.speechAt=time();outside=this.speechAt===null;}};
    recognition.onspeechend=()=>{if(generation===this.generation)this.speechEnd=time();};
    recognition.onresult=event=>{
      if(generation!==this.generation)return;let interim='';
      for(let i=event.resultIndex||0;i<event.results.length;i++){
        const result=event.results[i],words=String(result?.[0]?.transcript||'').trim().slice(0,500);
        if(!result.isFinal){if(!outside&&time()!==null)interim+=words+' ';continue;}if(seen.has(i))continue;seen.add(i);const end=time();
        if(words&&end!==null&&!outside&&this.cues.length<MAX_CUES&&characters+words.length+16<=MAX_TEXT){const start=this.speechAt??(this.speechEnd??end)-Math.min(5,words.split(/\s+/).length*.4);this.cues.push({time:round(Math.max(from,Math.min(start,end))),text:words});characters+=words.length+16;restarts=0;}
        this.speechAt=null;this.speechEnd=null;outside=false;
      }
      this.onText(transcriptText(this.cues),interim.trim());
    };
    recognition.onerror=event=>{if(generation!==this.generation)return;this.listening=false;if(event.error==='no-speech'&&this.active){this.onStatus('No words heard yet · sing or speak closer to your microphone.');return;}failed=true;this.active=false;this.onStatus('Word recognition stopped: '+String(event.error||'unavailable')+'. Pitch notes are kept; you can paste or correct the lyrics.');this.onComplete();};
    // Mobile engines may expose speech recognition without start(audioTrack).
    // Phone mode uses their default microphone; other inputs keep track capture
    // unless the engine explicitly rejects that overload. A selected USB input
    // must not silently become the computer's unrelated default microphone.
    // Permission errors never retry or change recognition provider.
    const begin=()=>{if(generation!==this.generation||!this.active)return;try{
      if(track.readyState==='ended')throw Error('The microphone disconnected. Reconnect it to recognize words');
      if(microphone)recognition.start();else try{recognition.start(track);}catch(error){if(!['TypeError','NotSupportedError'].includes(error.name))throw error;if(requireTrack)throw Error('This browser cannot recognize words from the selected USB track. Use a browser with audio-track speech support, or set the USB mic as your system / browser default and choose System microphone for words in Controllers / drums');microphone=true;recognition.start();}
    }catch(error){failed=true;this.active=false;this.listening=false;this.onStatus('Word recognition could not start: '+error.message+'. Pitch singing can continue.');this.onComplete();}};
    // Intros and rests can contain many silent recognition sessions. Keep
    // listening, at a bounded rate, until the owner stops or the input ends.
    recognition.onend=()=>{if(generation!==this.generation||failed)return;this.listening=false;if(this.active&&track.readyState!=='ended'&&this.schedule){this.cancel?.(this.timer);const delay=Math.min(2000,250*2**Math.min(restarts++,3));this.timer=this.schedule(begin,delay);}else{this.active=false;this.onStatus('Word capture stopped.');this.onComplete();}};
    this.onStatus('Starting word recognition…');this.onText('','');begin();return this.active;
  }
  stop(time){if(!this.active)return;this.stoppedAt=Number.isFinite(time)?time:null;this.active=false;this.listening=false;this.cancel?.(this.timer);try{this.recognition?.stop();}catch{}}
  abort(){this.active=false;this.listening=false;this.cancel?.(this.timer);this.generation++;try{this.recognition?.abort();}catch{}}
  dispose(){this.abort();this.recognition=null;this.ready=false;this.preparing=false;}
}
const api={fromText,read,fromChart,timingReference,alignToChart,at,indexAt,displayPhrases,lookup,matchRecording,transcriptText,timingLines,retime,alignFirst,mergeTake,SpeechCapture,MAX_TEXT};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffVocalLyrics=api;
})(typeof window!=='undefined'?window:globalThis);
