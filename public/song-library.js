/* Device-local songs and portable backups. Audio never leaves this browser. */
(function(root){
  'use strict';
  const Difficulties=typeof module!=='undefined'&&module.exports?require('./chart-difficulties.js'):root.RiffDifficulties;
  const Sections=typeof module!=='undefined'&&module.exports?require('./song-sections.js'):root.RiffSongSections;
  const BackgroundSource=typeof module!=='undefined'&&module.exports?require('./background-source.js'):root.RiffBackgroundSource;
  const VocalLyrics=typeof module!=='undefined'&&module.exports?require('./vocal-lyrics.js'):root.RiffVocalLyrics;
  const SongDrumSounds=typeof module!=='undefined'&&module.exports?require('./song-drum-sounds.js'):root.RiffSongDrumSounds;
  const MAX_AUDIO=80*1024*1024,MAX_META=8*1024*1024,MAX_VIDEO=2*1024*1024*1024,MAGIC=new TextEncoder().encode('RIFFPACK1\n'),VIDEO_MAGIC=new TextEncoder().encode('RIFFPACK2\n');
  const RECORD_BYTES=32*1024,FORMAT='riffbound-chunks-v1';
  let opening=null,connection=null,writes=Promise.resolve();
  function audioStatus(blob){
    const bytes=Number(blob?.size)||0;
    if(bytes<=0||typeof blob?.arrayBuffer!=='function')return {ok:false,code:'AUDIO_MISSING',bytes:0,message:'The original audio is missing from this open song. Choose Reconnect original audio and select the same WAV or MP3 to keep this chart.'};
    if(bytes>MAX_AUDIO)return {ok:false,code:'AUDIO_TOO_LARGE',bytes,message:`The audio is ${(bytes/1024/1024).toFixed(1)} MB; the limit is 80 MB. Upload a smaller audio file as a new song.`};
    return {ok:true,code:'AUDIO_READY',bytes,message:`Audio attached · ${(bytes/1024/1024).toFixed(1)} MB`};
  }
  function requireAudio(blob){const status=audioStatus(blob);if(!status.ok){const error=Error(status.message);error.code=status.code;throw error;}return blob;}
  function copyIdentity(value,chartOnly=false){
    if(value==null)return null;
    const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
    if(value.version!==1||!validId(value.sourceId)||!(chartOnly&&value.audioId===null||validId(value.audioId))||!['guitar','drums','bass','vocals'].includes(value.part)||!Difficulties.LEVELS.includes(value.level)||!Number.isSafeInteger(value.createdAt)||value.createdAt<0)throw Error('The separate chart identity is invalid.');
    return {version:1,sourceId:value.sourceId,audioId:value.audioId,part:value.part,level:value.level,createdAt:value.createdAt};
  }
  const audioIdentity=song=>copyIdentity(song.quality?.chartCopy,song.chartOnly)?.audioId||song.id;
  async function separateChart(song,{part=song.instrument,level='expert',title}={}){
    const safe=validate(song);if(!['guitar','drums','bass','vocals'].includes(part)||!Difficulties.LEVELS.includes(level)||!safe.charts[part]?.[level])throw Error('Choose a playable chart to save separately.');
    title=String(title??`${safe.title} — My ${part[0].toUpperCase()+part.slice(1)} chart`).replace(/[\u0000-\u001f\u007f]/g,' ').trim();if(!title||title.length>500)throw Error('Give the separate chart a name up to 500 characters.');
    const id=Array.from(root.crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
    if(id===safe.id||id===safe.quality?.chartCopy?.sourceId)throw Error('Could not create a separate chart ID. Try again; the original is unchanged.');
    let audioId=null;if(!safe.chartOnly){const bytes=await requireAudio(song.audioBlob).arrayBuffer();audioId=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
    const quality=JSON.parse(JSON.stringify(safe.quality||{}));quality.chartCopy={version:1,sourceId:quality.chartCopy?.sourceId||safe.id,audioId,part,level,createdAt:Date.now()};
    // Sample banks belong to the new entry, while their PCM and pad colors stay
    // unchanged. Every chart/difficulty is independently owned by the copy.
    for(const key of ['songDrumSounds','customDrumSounds'])if(quality[key])quality[key].recordingId=id;
    if(quality.lyricRecordingMatch?.recordingId===safe.id)quality.lyricRecordingMatch.recordingId=id;
    for(const review of Object.values(quality.audioReviews||{}))if(review?.recordingId===safe.id)review.recordingId=id;
    return {...validate({...safe,id,title,instrument:part,quality}),audioBlob:song.audioBlob,buffer:song.buffer,analysisSamples:song.analysisSamples};
  }
  async function reconnectAudio(song,file){
    requireAudio(file);
    // Check the actual bytes, not the filename or approximate song length.
    const bytes=await file.arrayBuffer(),audioBlob=requireAudio(new Blob([bytes],{type:file.type||song.mime||'audio/wav'}));
    const hash=await root.crypto.subtle.digest('SHA-256',bytes),id=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    if(!song.chartOnly&&id!==audioIdentity(song))throw Error('This file does not match the song used for this chart. Select the original audio file. Your chart has not been changed.');
    const chartCopy=copyIdentity(song.quality?.chartCopy,song.chartOnly);
    return {...song,id:chartCopy?song.id:id,chartOnly:false,audioBlob,filename:file.name||song.filename,...(chartCopy?{quality:{...song.quality,chartCopy:{...chartCopy,audioId:id}}}:{})};
  }
  function metadata(song){
    return {id:song.id,title:song.title,filename:song.filename||song.title,mime:song.audioBlob?.type||song.mime||'',...(song.chartOnly===true?{chartOnly:true}:{}),instrument:song.instrument||'guitar',musicEnd:song.musicEnd,duration:song.musicEnd+.8,bpm:song.bpm,beat:song.beat,offset:song.offset||0,charts:song.charts,waveform:song.waveform,quality:song.quality||null,practiceSections:Sections?Sections.ranges(song.practiceSections,song.musicEnd):(Array.isArray(song.practiceSections)?song.practiceSections.slice(0,128):[]),chartVersion:song.chartVersion||1,byteLength:song.audioBlob?.size||song.byteLength||0,updatedAt:Date.now()};
  }
  function validate(data){
    if(!data||typeof data.id!=='string'||!/^[a-f0-9]{64}$/.test(data.id)||typeof data.title!=='string'||data.title.length>500)throw Error('This is not a valid Riffbound song backup.');
    if(data.quality?.chartCopy!=null)data={...data,quality:{...data.quality,chartCopy:copyIdentity(data.quality.chartCopy,data.chartOnly)}};
    if(!Number.isFinite(data.musicEnd)||data.musicEnd<5||data.musicEnd>Difficulties.MAX_DURATION||!Number.isFinite(data.beat)||data.beat<=0||data.beat>4||!Number.isFinite(data.bpm)||data.bpm<15||data.bpm>1000)throw Error('The song timing in this backup is invalid.');
    if(!['guitar','drums','bass','vocals'].includes(data.instrument)||!data.charts?.[data.instrument])throw Error('The backup has no playable chart.');
    const charts={},imports={};
    for(const instrument of ['guitar','drums','bass','vocals']){
      const imported=data.quality?.imports?.[instrument];
      if(imported&&typeof imported.id==='string'&&/^[a-f0-9]{64}$/.test(imported.id)&&typeof imported.filename==='string'&&Array.isArray(imported.levels)&&Array.isArray(imported.derived))imports[instrument]={id:imported.id,filename:imported.filename.slice(0,500),layout:['five','pro','four'].includes(imported.layout)?imported.layout:'five',levels:imported.levels.filter(l=>Difficulties.LEVELS.includes(l)),derived:imported.derived.filter(l=>Difficulties.LEVELS.includes(l)),...(imported.derivedFrom&&typeof imported.derivedFrom==='object'?{derivedFrom:Object.fromEntries(Object.entries(imported.derivedFrom).filter(([level,source])=>Difficulties.LEVELS.includes(level)&&Difficulties.LEVELS.includes(source)))}:{})};
    }
    data={...data,quality:data.quality?{...data.quality,imports,...(data.quality.chartAdjustments?{chartAdjustments:Object.fromEntries(Object.entries(data.quality.chartAdjustments||{}).filter(([part,value])=>['guitar','bass','drums','vocals'].includes(part)&&Number.isFinite(value)&&Math.abs(value)<=2000))}:{})}:null};
    if(data.quality?.vocalLyrics&&VocalLyrics)data.quality={...data.quality,vocalLyrics:VocalLyrics.read(data.quality.vocalLyrics,data.musicEnd)};
    if(data.quality?.songDrumSounds){if(!SongDrumSounds)throw Error('Update Riffbound to load this song’s copied drum sounds.');data.quality={...data.quality,songDrumSounds:SongDrumSounds.read(data.quality.songDrumSounds,data.id)};}
    if(data.quality?.customDrumSounds){if(!SongDrumSounds)throw Error('Update Riffbound to load this song’s uploaded drum sounds.');const custom=SongDrumSounds.read(data.quality.customDrumSounds,data.id);if(Object.values(custom.voices).some(clip=>!clip.uploaded))throw Error('An uploaded drum sound is invalid.');data.quality={...data.quality,customDrumSounds:custom};}
    for(const instrument of ['guitar','drums','bass','vocals'])if(data.charts[instrument]){
      charts[instrument]={};
      const levels=data.charts[instrument];
      const canonical=Array.isArray(levels.medium)&&Array.isArray(levels.hard);
      if(!Array.isArray(levels.easy)||!Array.isArray(levels.expert)||(!Array.isArray(levels.normal)&&(!Array.isArray(levels.medium)||!Array.isArray(levels.hard))))throw Error('The backup chart is invalid or incomplete.');
      for(const level of ['easy','medium','hard','expert','normal'].filter(level=>level in levels)){
        const notes=data.charts[instrument][level];if(!Array.isArray(notes)||notes.length>25000)throw Error('The backup chart is invalid or too large.');
        charts[instrument][level]=notes.map((n,id)=>{
          if(!Number.isInteger(n.lane)||n.lane<0||n.lane>(instrument==='drums'?5:canonical&&level!=='normal'&&!data.quality?.imports?.[instrument]?.levels?.includes(level)?Difficulties.frets(instrument,level)-1:4)||!Number.isFinite(n.time)||n.time<0||n.time>data.musicEnd||!Number.isFinite(n.duration)||n.duration<0||n.time+n.duration>data.musicEnd+1)throw Error('The backup contains an invalid note.');
          if(n.ghost!==undefined&&typeof n.ghost!=='boolean'||n.velocity!==undefined&&(!Number.isFinite(n.velocity)||n.velocity<=0||n.velocity>1))throw Error('The backup contains invalid note dynamics.');
          if(n.rollDuration!==undefined&&(instrument!=='drums'||!Number.isFinite(n.rollDuration)||n.rollDuration<=0||n.time+n.rollDuration>data.musicEnd+.01))throw Error('The backup contains an invalid drum roll.');
          if(n.voiceMapped!==undefined&&(instrument!=='drums'||n.voiceMapped!==true||!Difficulties.DRUM_VOICES.includes(n.drumVoice)))throw Error('The backup contains an invalid drum color policy.');
          if(n.drumVoice!==undefined&&(instrument!=='drums'||!Difficulties.DRUM_VOICES.includes(n.drumVoice)))throw Error('The backup contains an invalid drum voice.');
          return {id,lane:n.lane,time:n.time,duration:instrument==='drums'?0:n.duration,...(n.drumVoice!==undefined?{drumVoice:n.drumVoice}:{}),...(n.voiceMapped?{voiceMapped:true}:{}),...(n.rollDuration!==undefined?{rollDuration:n.rollDuration}:{}),...(instrument!=='drums'&&Number.isFinite(n.pitch)?{pitch:n.pitch}:{}),...(n.velocity!==undefined?{velocity:n.velocity}:{}),...(n.ghost!==undefined?{ghost:n.ghost}:{})};
        }).sort((a,b)=>a.time-b.time||a.lane-b.lane);
      }
      charts[instrument]=Difficulties.upgrade(charts[instrument],instrument,data.beat);
    }
    if(charts.drums){const layout=Difficulties.drumLayout(data.quality);data.quality={...data.quality,drumLayout:layout};if(layout==='four')charts.drums=Difficulties.fourDrumLevels(charts.drums);}
    return {...metadata({...data,audioBlob:null}),charts,waveform:Array.isArray(data.waveform)?data.waveform.slice(0,1200).map(v=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):0):[],offset:Number.isFinite(data.offset)?data.offset:0};
  }
  function forgetConnection(d){
    // A late close from an old handle must not invalidate its replacement.
    if(connection===d)connection=null;
    try{d.close();}catch{}
  }
  const closingError=error=>error?.name==='InvalidStateError'||/connection (?:is |was )?(?:closing|closed|lost)|database (?:is )?(?:closing|closed)/i.test(error?.message||'');
  const quotaError=error=>error?.name==='QuotaExceededError'||/quota|full disk|disk full|no space|not enough space/i.test(error?.message||'');
  const ioError=error=>/Failed to write blobs|IOError|I\/O error/i.test(error?.message||'');
  function connectionFailure(cause){
    const error=Error('Browser song storage is still disconnecting. Export a backup, close other Riffbound tabs, then try Save current song again.');
    error.code='STORAGE_CONNECTION_CLOSED';error.cause=cause;return error;
  }
  function db(){
    if(connection)return Promise.resolve(connection);
    if(opening)return opening;
    let abandoned=false;
    const pending=new Promise((resolve,reject)=>{
      if(!root.indexedDB){reject(Error('Song storage is unavailable. You can still play and export a backup.'));return;}
      const request=root.indexedDB.open('riffbound-songs',1);
      request.onupgradeneeded=()=>{if(abandoned){request.transaction.abort();return;}const d=request.result;d.createObjectStore('songs',{keyPath:'id'});d.createObjectStore('audio');};
      request.onsuccess=()=>{
        const d=request.result;
        if(abandoned){d.close();return;}
        connection=d;d.onversionchange=()=>forgetConnection(d);d.onclose=()=>forgetConnection(d);resolve(d);
      };
      request.onerror=()=>reject(request.error||Error('Could not open song storage.'));
      request.onblocked=()=>{abandoned=true;reject(Error('Close other Riffbound tabs, then try again.'));};
    });
    opening=pending;
    const clearOpening=()=>{if(opening===pending)opening=null;};pending.then(clearOpening,clearOpening);
    return pending;
  }
  async function transaction(mode,action){
    for(let attempt=0;attempt<2;attempt++){
      const d=await db();let tx,actionError=null;
      try{tx=d.transaction(['songs','audio'],mode,{durability:mode==='readwrite'?'strict':'default'});}
      catch(error){
        if(!closingError(error)||quotaError(error))throw error;
        forgetConnection(d);if(attempt===0)continue;throw connectionFailure(error);
      }
      try{
        return await new Promise((resolve,reject)=>{
          let result,requestError=null;
          tx.oncomplete=()=>resolve(result);
          // Request errors can precede rollback. Retry only after onabort so a
          // second write cannot run while the first write is still unwinding.
          tx.onerror=event=>{requestError=event?.target?.error||tx.error||requestError;};
          tx.onabort=()=>{
            const error=actionError||tx.error||requestError;
            if(error){reject(error);return;}
            const aborted=Error('Song storage interrupted the transaction.');aborted.name='AbortError';reject(aborted);
          };
          const fail=error=>{actionError=error;try{tx.abort();}catch{reject(error);}};
          try{action(tx,value=>{result=value;},fail);}catch(error){fail(error);}
        });
      }catch(error){
        if(actionError||quotaError(error)||ioError(error)||!(closingError(error)||['AbortError','UnknownError'].includes(error?.name)))throw error;
        forgetConnection(d);if(attempt===0)continue;throw connectionFailure(error);
      }
    }
  }
  function write(action,prepare=()=>null){
    // Preserve invocation order across reconnects: an older retry must not
    // overwrite a newer chart or recreate a song the player just removed.
    const next=writes.then(async()=>{const prepared=await prepare();return transaction('readwrite',(tx,done,fail)=>action(tx,done,fail,prepared));});writes=next.catch(()=>{});return next;
  }
  const chunkKey=(id,kind,index)=>`${id}:${kind}:${index}`;
  function checkManifest(value){
    if(value?.format!==FORMAT)return false;
    for(const [kind,limit] of [['audio',MAX_AUDIO],['meta',MAX_META]]){
      const bytes=value[kind+'Bytes'],count=value[kind+'Chunks'];
      if(!Number.isSafeInteger(bytes)||bytes<(kind==='audio'&&value.chartOnly===true?0:1)||bytes>limit||count!==Math.ceil(bytes/RECORD_BYTES))throw Error('This saved song is incomplete. Import its .riffpack backup to restore it.');
    }
    return true;
  }
  function readChunks(store,id,kind,manifest,done,fail){
    const count=manifest[kind+'Chunks'],size=manifest[kind+'Bytes'],parts=new Array(count);let remaining=count;
    if(!count){done([]);return;}
    for(let i=0;i<count;i++){
      const request=store.get(chunkKey(id,kind,i));
      request.onsuccess=()=>{try{
        const value=request.result,expected=Math.min(RECORD_BYTES,size-i*RECORD_BYTES);
        if(Object.prototype.toString.call(value)!=='[object ArrayBuffer]'||value.byteLength!==expected)throw Error('This saved song is incomplete. Import its .riffpack backup to restore it.');
        parts[i]=value;if(--remaining===0)done(parts);
      }catch(error){fail(error);}};
    }
  }
  function readRecord(tx,id,withAudio,done,fail){
    const store=tx.objectStore('audio'),a=tx.objectStore('songs').get(id),b=store.get(id);let remaining=2;
    const finish=()=>{if(--remaining)return;try{
      const summary=a.result,stored=b.result;
      if(!summary){done(null,stored);return;}
      if(!checkManifest(stored)){done({...summary,...(withAudio?{audioBlob:stored}:null)},stored);return;}
      readChunks(store,id,'meta',stored,parts=>{
        const bytes=new Uint8Array(stored.metaBytes);let offset=0;for(const part of parts){bytes.set(new Uint8Array(part),offset);offset+=part.byteLength;}
        const meta=JSON.parse(new TextDecoder().decode(bytes));if(meta.id!==id)throw Error('The saved chart does not match this song. Import its backup.');
        if(!withAudio){done(meta,stored);return;}
        readChunks(store,id,'audio',stored,audio=>done({...meta,audioBlob:stored.chartOnly?null:new Blob(audio,{type:stored.mime||meta.mime||''})},stored),fail);
      },fail);
    }catch(error){fail(error);}};
    a.onsuccess=finish;b.onsuccess=finish;
  }
  function deleteChunks(store,id,manifest){
    if(!checkManifest(manifest))return;
    for(const kind of ['audio','meta'])for(let i=0;i<manifest[kind+'Chunks'];i++)store.delete(chunkKey(id,kind,i));
  }
  function putChunks(store,id,kind,bytes){
    // Small raw values avoid Blob persistence and oversized serialized records.
    for(let start=0,index=0;start<bytes.byteLength;start+=RECORD_BYTES,index++)store.put(bytes.slice(start,start+RECORD_BYTES),chunkKey(id,kind,index));
  }
  const list=()=>transaction('readonly',(tx,done)=>{const r=tx.objectStore('songs').getAll();r.onsuccess=()=>done(r.result.sort((a,b)=>b.updatedAt-a.updatedAt));});
  const get=id=>transaction('readonly',(tx,done,fail)=>readRecord(tx,id,true,record=>done(record?.audioBlob||record?.chartOnly===true?record:null),fail));
  const save=async(song,{createOnly=false}={})=>{
    const chartOnly=song.chartOnly===true&&audioStatus(song.audioBlob).code==='AUDIO_MISSING',blob=chartOnly?new Blob([]):requireAudio(song.audioBlob),current=validate(metadata({...song,chartOnly}));
    return write((tx,done,fail,audio)=>readRecord(tx,current.id,false,(previous,stored)=>{
      if(createOnly&&(previous||stored))throw Error('A chart with this ID already exists. Try Save as separate chart again.');
      const meta={...current,charts:{...previous?.charts,...current.charts}},json=new TextEncoder().encode(JSON.stringify(meta));
      if(json.byteLength>MAX_META)throw Error('This chart is too large to save.');
      const manifest={format:FORMAT,...(chartOnly?{chartOnly:true}:{}),audioBytes:audio.byteLength,audioChunks:Math.ceil(audio.byteLength/RECORD_BYTES),metaBytes:json.byteLength,metaChunks:Math.ceil(json.byteLength/RECORD_BYTES),mime:blob.type||current.mime||''};
      const store=tx.objectStore('audio');deleteChunks(store,current.id,stored);
      putChunks(store,current.id,'audio',audio);putChunks(store,current.id,'meta',json.buffer);store.put(manifest,current.id);
      // Setlist rows stay small; the full chart and waveform live in chunks.
      const summary={id:meta.id,title:meta.title,artist:meta.quality?.lookupIdentity?.artist||meta.quality?.chartArtist||meta.quality?.publicDemo?.artist||Object.values(meta.quality?.communityReferences||{}).find(r=>r?.artist)?.artist||'',...(chartOnly?{chartOnly:true}:{}),...(meta.quality?.chartCopy?{quality:{chartCopy:meta.quality.chartCopy}}:{}),instrument:meta.instrument,musicEnd:meta.musicEnd,byteLength:audio.byteLength,updatedAt:meta.updatedAt,charts:Object.fromEntries(Object.keys(meta.charts).map(part=>[part,{}]))};
      tx.objectStore('songs').put(summary);
    },fail),async()=>{
      const bytes=await blob.arrayBuffer();if(bytes.byteLength!==blob.size)throw Error('Could not read the attached audio. Reconnect the original audio and try saving again.');return bytes;
    });
  };
  const remove=id=>write((tx,done,fail)=>{const store=tx.objectStore('audio'),request=store.get(id);request.onsuccess=()=>{try{deleteChunks(store,id,request.result);store.delete(id);tx.objectStore('songs').delete(id);}catch(error){fail(error);}};});
  function videoMetadata(value){
    if(!value||typeof value.name!=='string'||!value.name.trim()||value.name.length>500||typeof value.mime!=='string'||value.mime.length>120||!/^[-\w.+]+\/[-\w.+]+$/.test(value.mime)||!['stage','neon','warehouse','sunset','arena','dark','video'].includes(value.mode)||!Number.isFinite(value.offset)||Math.abs(value.offset)>900||!Number.isFinite(value.dim)||value.dim<0||value.dim>80||!Number.isSafeInteger(value.bytes))throw Error('The video or its background timing is invalid. Videos in backups must be no larger than 2 GB.');
    const position={x:Number.isFinite(value.x)?Math.max(-75,Math.min(75,value.x)):0,y:Number.isFinite(value.y)?Math.max(-75,Math.min(75,value.y)):0};
    if(value?.url){
      if(!BackgroundSource)throw Error('Update Riffbound to restore a video-link backup.');
      const url=BackgroundSource.videoUrl(value.url);
      if(value.bytes!==0)throw Error('A video-link backup has invalid media lengths.');
      return {name:value.name,mime:value.mime,mode:value.mode,offset:value.offset,dim:value.dim,bytes:0,url,...position};
    }
    if(!Number.isSafeInteger(value.bytes)||value.bytes<=0||value.bytes>MAX_VIDEO)throw Error('The video or its background timing is invalid. Videos in backups must be no larger than 2 GB.');
    return {name:value.name,mime:value.mime,mode:value.mode,offset:value.offset,dim:value.dim,bytes:value.bytes,...position};
  }
  function pack(song,{background=null}={}){
    if(!song.chartOnly||song.audioBlob)requireAudio(song.audioBlob);
    const data=validate(metadata(song));let manifest=data,magic=MAGIC,video=null;
    if(background){
      video=background.file;if(background.url&&video||!background.url&&(!video||typeof video.slice!=='function'||typeof video.arrayBuffer!=='function'))throw Error('Choose a video before saving a chart + video backup.');
      const info=videoMetadata({name:background.name||video?.name||(background.url?'Linked video':'background-video.mp4'),mime:background.url?'text/uri-list':video.type||'application/octet-stream',mode:background.mode||'video',offset:background.offset??0,dim:background.dim??35,x:background.x??0,y:background.y??0,bytes:background.url?0:video.size,...(background.url?{url:background.url}:{})});
      data.byteLength=song.audioBlob?.size||0;manifest={song:data,audioBytes:data.byteLength,background:info};magic=VIDEO_MAGIC;
    }
    const json=new TextEncoder().encode(JSON.stringify(manifest));
    if(json.length>MAX_META)throw Error('This chart is too large to export.');
    const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,json.length);
    return new Blob([magic,length,json,...(song.audioBlob?[song.audioBlob]:[]),...(video?[video]:[])],{type:'application/octet-stream'});
  }
  async function unpack(blob){
    if(blob.size>MAX_AUDIO+MAX_META+MAX_VIDEO+14||blob.size<15)throw Error('Choose a valid .riffpack backup.');
    const header=new Uint8Array(await blob.slice(0,14).arrayBuffer());
    const hasVideo=VIDEO_MAGIC.every((v,i)=>header[i]===v);
    if(!hasVideo&&!MAGIC.every((v,i)=>header[i]===v))throw Error('Choose a Riffbound .riffpack backup.');
    const length=new DataView(header.buffer).getUint32(10);if(length>MAX_META||length+14>blob.size)throw Error('This backup is incomplete.');
    let data,manifest;try{manifest=JSON.parse(await blob.slice(14,14+length).text());data=validate(hasVideo?manifest.song:manifest);}catch(error){throw Error('Could not read this backup: '+error.message);}
    if(hasVideo){
      const info=videoMetadata(manifest.background),audioBytes=manifest.audioBytes;
      if(!Number.isSafeInteger(audioBytes)||audioBytes<0||audioBytes>MAX_AUDIO||audioBytes!==data.byteLength||(data.chartOnly?audioBytes!==0:audioBytes===0)||14+length+audioBytes+info.bytes!==blob.size)throw Error('This chart + video backup is incomplete or has invalid media lengths.');
      const start=14+length;
      return {...data,audioBlob:audioBytes?blob.slice(start,start+audioBytes,data.mime):null,background:{name:info.name,mode:info.mode,offset:info.offset,dim:info.dim,x:info.x,y:info.y,...(info.url?{url:info.url,file:null}:{file:blob.slice(start+audioBytes,blob.size,info.mime)})}};
    }
    if(blob.size>MAX_AUDIO+MAX_META+14)throw Error('This backup audio is too large.');
    if(length+14===blob.size){if(data.chartOnly)return {...data,audioBlob:null};throw Error('This backup is incomplete.');}
    const audioBlob=blob.slice(14+length,blob.size,data.mime);if(audioBlob.size>MAX_AUDIO)throw Error('This backup audio is too large.');
    return {...data,audioBlob};
  }
  const api={list,get,save,remove,pack,unpack,validate,metadata,audioStatus,reconnectAudio,audioIdentity,separateChart};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffLibrary=api;
})(typeof window!=='undefined'?window:globalThis);
