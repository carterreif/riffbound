/* Optional, non-destructive manual chart editing. No audio analysis is run. */
(function(root){
'use strict';
const copy=ns=>ns.map(n=>({...n})),voices=['snare','hihat','tom','cymbal','floor','kick'];
function createModel(notes,{end,lanes,drums=false,four=false}){
 let current=copy(notes),undo=[],redo=[],revision=0;
 const valid=n=>Number.isFinite(n.time)&&n.time>=0&&n.time<=end&&lanes.includes(n.lane)&&Number.isFinite(n.duration)&&n.duration>=0&&n.time+n.duration<=end+1;
 function normalize(n){n={...n};if(drums){n.duration=0;n.drumVoice=four&&n.lane===3?'floor':voices[n.lane];n.voiceMapped=true;}if(!valid(n))throw Error('Choose a valid lane and time within this song.');if(n.rollDuration&&n.time+n.rollDuration>end)throw Error('The drum roll would extend past the song.');return n;}
 function commit(next,metadata){if(next.length>25000)throw Error('This chart has reached the note limit.');const seen=new Set();for(const n of next){const key=n.lane+':'+n.time.toFixed(6);if(seen.has(key))throw Error('There is already a note on that lane at this time.');seen.add(key);}undo.push({notes:copy(current),metadata});if(undo.length>100)undo.shift();redo=[];current=next;revision++;}
 return {get revision(){return revision;},get notes(){return copy(current);},get canUndo(){return undo.length>0;},get canRedo(){return redo.length>0;},replace(notes,metadata){if(notes.some(n=>!valid(n)))throw Error('A recorded note falls outside this song or lane.');commit(copy(notes),metadata);},add(n){commit([...current,normalize(n)]);return current.length-1;},update(i,n){if(!current[i])throw Error('Select a note first.');const next=copy(current);next[i]=normalize({...next[i],...n});commit(next);},batch(operations){const updates=new Map(),removed=new Set(),added=[];for(const op of operations){if(op.type==='add'){added.push(normalize(op.note));continue;}if(!current[op.index])throw Error('The chart changed. Review the instruction again.');if(op.type==='remove')removed.add(op.index);else if(op.type==='update')updates.set(op.index,normalize({...current[op.index],...op.changes}));else throw Error('Unknown note edit.');}commit([...current.flatMap((n,i)=>removed.has(i)?[]:[updates.get(i)||n]),...added]);},remove(i){if(!current[i])throw Error('Select a note first.');commit(current.filter((_,j)=>j!==i));},undo(){if(!undo.length)return;const entry=undo.pop();redo.push({notes:copy(current),metadata:entry.metadata});current=entry.notes;revision++;return entry.metadata;},redo(){if(!redo.length)return;const entry=redo.pop();undo.push({notes:copy(current),metadata:entry.metadata});current=entry.notes;revision++;return entry.metadata;},sorted(){return copy(current).sort((a,b)=>a.time-b.time||a.lane-b.lane).map((n,id)=>({...n,id}));}};
}
// Shared perspective projection and inverse keep click/drag timing aligned with playback.
function highwayPoint({time,lane,playhead,approach,width,height,pads,kick=false}){
 const top=44,target=height-78,p=1-(time-playhead)/approach,z=p*p;
 const road=width*(.24+.64*z),col=road/pads;
 return {x:kick?width/2:width/2+(lane+.5-pads/2)*col,y:top+(target-top)*z,w:kick?road:col*.56,p,z,visible:p>=0&&p<=1.045};
}
function highwayTime({y,playhead,approach,height}){const z=Math.max(0,(y-44)/(height-122));return playhead+approach*(1-Math.sqrt(z));}
function mount({getContext,apply,exportBackup,getAudioContext,getDrumKit=()=>null,getDrumKitReady=()=>null,onInputState=()=>{},getAudioDrumReady=()=>false,onAddedToSetlist=()=>{}}){
 const $=id=>document.getElementById(id),dialog=$('chartEditorDialog'),canvas=$('editorCanvas'),ctx=canvas.getContext('2d');
 let context,model,part,level,lanes=[],selected=-1,dirty=false,sourceUrl='',audio=null,frame=0,drag=null,busy=false,playing=false,playhead=0,visualAnchor=0,visualStarted=0,previewGeneration=0,instructionPlan=null;
 const P=root.RiffChartPerformance,recordUI=!!P&&!!$('editorMode'),activePads=new Map();
 const Lyrics=root.RiffVocalLyrics,lyricsUI=!!Lyrics&&!!$('editorLyricsPanel');
 let lyricDraft=null,lyricsDirty=false,lyricSource='manual',lyricSourceUrl='',lyricLookup=null,lyricGeneration=0,lyricFinding=false,speechCapture=null,offerBrowserWords=false;
 let take=null,recording=false,recordStarting=false,recordGeneration=0,transport=null,previewTransport=null,microphone=null,lastTake=null,lastMicPitch='',takePreviewRange=null,recordGain=null;
 let ownWordTake=null,wordFinalizing=false,wordFinalTimer=null;
 const SongSounds=root.RiffSongDrumSounds;let drumSoundDraft=null,customDrumDraft=null,customPreviewPlayer=null,customPreviewGeneration=0,drumSoundPlayer=null,drumSoundLoaded=null,drumFeedbackPlayer=null,drumSoundOutput=null,previewDrumAt=-Infinity;
 const KitLibrary=root.RiffDrumKitLibrary;let drumAudioSource=null,drumAudioHits=[],drumAudioFilename='';
 const colors=['#ff5269','#ffe45e','#54baff','#ffac48','#68e477','#bd88ff'];
 const start=()=>Number($('editorStart').value)||0,span=()=>Number($('editorSpan').value),end=()=>Math.min(context.song.musicEnd,start()+span());
 const highway=()=>$('editorView').value==='highway';
 const recordMode=()=>recordUI&&$('editorMode').value==='record';
 const singing=()=>part==='vocals'&&['sing','sing-lyrics'].includes($('editorVocalInput')?.value);
 const ownWords=()=>lyricsUI&&part==='vocals'&&$('editorVocalInput')?.value==='sing-lyrics';
 const mobileMicrophone=()=>{const nav=root.navigator||{};return nav.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(nav.userAgent||'')||/Mac/i.test(nav.platform||'')&&nav.maxTouchPoints>1||!!root.matchMedia?.('(max-width: 850px), (pointer: coarse) and (max-width: 1180px)')?.matches;};
 if(recordUI&&mobileMicrophone()){if($('editorMicProfile'))$('editorMicProfile').value='phone';if($('editorMicPlayback'))$('editorMicPlayback').value='speakers';}
 const recordingEnd=()=>Math.min(context.song.musicEnd,context.song.buffer?.duration??context.song.musicEnd);
 const now=()=>recording&&transport?Math.min(recordingEnd(),transport.position):playing?(previewTransport?previewTransport.position:audio&&!audio.paused?audio.currentTime:Math.min(context.song.musicEnd,visualAnchor+(performance.now()-visualStarted)/1000*Number($('editorRate').value))):playhead;
 const viewNotes=()=>recording&&take?take.snapshot(now(),{from:Math.max(0,now()-.5),to:now()+span()+.5}):recordMode()&&!takePreviewRange&&$('editorRecordBase').value==='blank'?[]:model?.notes||[];
 const range=()=>highway()?[Math.max(0,now()-.15),Math.min(context.song.musicEnd,now()+span())]:[start(),end()];
 const status=t=>{$('editorStatus').textContent=t;$('editorPlacementStatus').textContent=t;};
 function stop(){drag=null;const completed=recording||recordStarting?finishTake():null;stopDrumFeedback();previewDrumAt=-Infinity;if(playing)playhead=now();previewTransport?.stop();previewTransport=null;playing=false;takePreviewRange=null;previewGeneration++;cancelAnimationFrame(frame);if(audio)audio.pause();$('editorListen').textContent='▶ Play preview';refreshTakeReview();customDrumFields();draw();return completed;}
 function seek(time){stop();playhead=Math.max(0,Math.min(context.song.musicEnd,time));if(audio)audio.currentTime=playhead;$('editorCursor').value=String(playhead);selected=-1;fields();draw();}
 function labels(){return part==='drums'?(lanes.length===5?['Red · Snare','Yellow · Hi-hat','Blue · Tom','Green · Floor tom','Purple · Kick']:['Red · Snare','Yellow · Hi-hat','Blue · Tom','Orange · Cymbal','Green · Floor tom','Purple · Kick']):lanes.map((_,i)=>['Green','Red','Yellow','Blue','Orange'][i]+(part==='vocals'?' · Pitch '+(i+1):''));}
 function fields(){if($('editorApplyInstruction'))$('editorApplyInstruction').disabled=busy||!instructionPlan||instructionPlan.model!==model||instructionPlan.revision!==model?.revision||instructionPlan.selected!==selected;const n=model?.notes[selected];$('editorTime').value=(n?.time??now()).toFixed(3);$('editorLane').value=String(n?.lane??lanes[0]);$('editorDuration').value=String(n?.duration??0);$('editorDurationLabel').hidden=part==='drums';$('editorDelete').disabled=!n||busy;$('editorUpdate').textContent='Update selected note';$('editorUpdate').disabled=!n||busy;$('editorUndo').disabled=!model?.canUndo||busy;$('editorRedo').disabled=!model?.canRedo||busy;$('editorSave').disabled=!dirty||busy;$('editorPart').disabled=dirty||busy;$('editorLevel').disabled=dirty||busy;$('editorExport').disabled=dirty||busy;if(recordUI)recordFields();copyFields();}
 function copyFields(){
   const locked=recording||recordStarting||wordFinalizing,existing=!!context?.song?.charts?.[part]?.[level]?.length,disabled=!dirty||!model?.notes.length||busy||locked;
   for(const id of ['editorSaveCopy','editorSaveTakeCopy'])if($(id))$(id).disabled=disabled;
   if($('editorCopyTitle'))$('editorCopyTitle').disabled=busy||locked;
   if($('editorSave'))$('editorSave').textContent=wordFinalizing?'Finishing lyrics…':existing?'Save edits · replace this chart':'Save edits';
   if($('editorAddToSetlist'))$('editorAddToSetlist').textContent=wordFinalizing?'Finishing lyrics…':existing?'Replace chart & return to setlist':'Add to setlist';
   const scope=(part?part[0].toUpperCase()+part.slice(1):'')+' · '+(root.RiffDifficulties?.NAMES[level]||level||'');
   if($('editorSaveHelp'))$('editorSaveHelp').textContent='Save as separate chart keeps your original and saves a new setlist entry. '+(existing?'Save edits replaces this song’s '+scope+' chart. Other difficulties and instruments stay unchanged.':'Save edits keeps this chart on the current song.')+' Close to discard unsaved edits.';
   if($('editorTakeSaveHelp'))$('editorTakeSaveHelp').textContent='Save as separate chart keeps the original and adds your take as a new setlist entry. '+(existing?'Replace chart & return to setlist overwrites '+scope+' on this song.':'Add to setlist saves this song and returns to Your setlist.');
 }
 function changed(){dirty=true;fields();draw();status('Unsaved edits · Save as separate chart to keep the original, or Save edits to update this song.');}
 function armPlacement(){stop();selected=-1;drag=null;$('editorTool').value='add';fields();draw();status('ADD MODE · Click a colored lane on the highway where you want the note. Click its ring for a hit at the current position.');}
 function addAt(n){const existing=model.notes.findIndex(note=>note.lane===n.lane&&Math.abs(note.time-n.time)<.001);if(existing>=0){selected=existing;fields();draw();status('A note is already here. It is selected; move it or choose a different position.');return;}selected=model.add(n);changed();status('Added '+(labels()[lanes.indexOf(n.lane)]||'note')+' at '+n.time.toFixed(3)+'s · Click again to add another, or choose Select / move.');}
 function safe(fn){if(busy||recording||recordStarting)return;try{fn();}catch(e){status(e.message);}}
 function load(){stop();clearInstruction();part=$('editorPart').value;level=$('editorLevel').value;const D=root.RiffDifficulties,four=part==='drums'&&D.drumLayout(context.song.quality)==='four';const frets=context.song.quality?.imports?.[part]?.levels?.includes(level)?5:D.frets(part,level);lanes=part==='drums'?(four?[0,1,2,3,5]:[0,1,2,3,4,5]):Array.from({length:frets},(_,i)=>i);model=createModel(context.song.charts[part]?.[level]||[],{end:context.song.musicEnd,lanes,drums:part==='drums',four});selected=-1;dirty=false;lastTake=null;if($('editorCopyTitle'))$('editorCopyTitle').value=context.song.title.slice(0,465)+' — My '+part[0].toUpperCase()+part.slice(1)+' chart';loadDrumSounds();if(recordMode()&&context.song.quality?.recordingProject&&!Object.values(context.song.charts[part]||{}).some(notes=>notes.length)){playhead=0;$('editorStart').value='0';$('editorCursor').value='0';}loadLyrics();$('editorLane').replaceChildren(...lanes.map((lane,i)=>new Option(labels()[i],lane)));if(recordUI){if(!context.song.charts[part])$('editorMode').value='record';configureRecording();}fields();draw();status('Editing '+part+' · '+level+'. Other difficulties keep their own notes.');}
 function fillLevels(){const saved=context.song.charts[$('editorPart').value],available=saved?Object.keys(saved).filter(l=>['easy','medium','hard','expert'].includes(l)):root.RiffDifficulties.LEVELS;$('editorLevel').replaceChildren(...available.map(l=>new Option(l[0].toUpperCase()+l.slice(1),l)));$('editorLevel').value=available.includes(context.difficulty)?context.difficulty:available.at(-1);load();}
 function color(lane){return part==='drums'?colors[lanes.length===5&&lane===3?4:lane]:['#68e477','#ff5269','#ffe45e','#54baff','#ffac48'][lane];}
 function screenPoint(n){return highwayPoint({time:n.time,lane:lanes.filter(l=>l!==5).indexOf(n.lane),playhead:now(),approach:span(),width:canvas.width,height:canvas.height,pads:lanes.filter(l=>l!==5).length,kick:part==='drums'&&n.lane===5});}
 function highwayDraw(){const w=canvas.width,h=canvas.height,pads=lanes.filter(l=>l!==5),point=(lane,z)=>({x:w/2+(lane-pads.length/2)*w*(.24+.64*z)/pads.length,y:44+(h-122)*z});
 const gradient=ctx.createLinearGradient(0,44,0,h);gradient.addColorStop(0,'#101724');gradient.addColorStop(1,'#06080c');ctx.fillStyle=gradient;ctx.beginPath();const a=point(0,0),b=point(pads.length,0),c=point(pads.length,1.08),d=point(0,1.08);ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.lineTo(d.x,d.y);ctx.closePath();ctx.fill();
 for(let lane=0;lane<=pads.length;lane++){const a=point(lane,0),b=point(lane,1.08);ctx.strokeStyle=lane===0||lane===pads.length?'#a7b7c5':'#263746';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
 const beat=context.song.beat,offset=context.song.offset||0;for(let t=Math.ceil((now()-.1-offset)/beat)*beat+offset;t<=now()+span();t+=beat){const p=screenPoint({time:t,lane:pads[0]});if(!p.visible)continue;const l=point(0,p.z),r=point(pads.length,p.z);ctx.strokeStyle='#334352';ctx.beginPath();ctx.moveTo(l.x,l.y);ctx.lineTo(r.x,r.y);ctx.stroke();}
 const visible=viewNotes().map((n,i)=>({n,i,p:screenPoint(n)})).filter(({p,i})=>p.visible&&!(drag?.moved&&drag.index===i)).sort((a,b)=>b.n.time-a.n.time);
 for(const {n,i,p} of visible){ctx.fillStyle=color(n.lane);if(n.duration){const tail=screenPoint({...n,time:n.time+n.duration});ctx.globalAlpha=.45;ctx.fillRect(p.x-4,Math.max(44,tail.y),8,Math.max(1,p.y-Math.max(44,tail.y)));ctx.globalAlpha=1;}
 ctx.beginPath();if(part==='drums'&&n.lane===5)ctx.roundRect(p.x-p.w/2,p.y-3,Math.max(1,p.w),6,3);else ctx.ellipse(p.x,p.y,Math.max(6,p.w/2),Math.max(4,10*p.z),0,0,Math.PI*2);ctx.fill();ctx.strokeStyle=i===selected?'#fff':'#ffffff66';ctx.lineWidth=i===selected?3:1;ctx.stroke();ctx.lineWidth=1;
 }
 const left=point(0,1),right=point(pads.length,1);ctx.strokeStyle='#e8ff65';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(left.x,left.y);ctx.lineTo(right.x,right.y);ctx.stroke();ctx.lineWidth=1;
 pads.forEach((lane,i)=>{const p=screenPoint({lane,time:now()});ctx.strokeStyle=[...activePads.values()].includes(lane)?'#fff':color(lane);ctx.lineWidth=[...activePads.values()].includes(lane)?5:2;ctx.beginPath();ctx.ellipse(p.x,p.y,Math.max(10,p.w/2),10,0,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;ctx.fillStyle=color(lane);ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillText(labels()[lanes.indexOf(lane)],p.x,h-47);});
 if(part==='drums'){ctx.strokeStyle=colors[5];ctx.strokeRect(w*.12,h-33,w*.76,23);ctx.fillStyle=colors[5];ctx.textAlign='center';ctx.fillText('KICK · separate pedal lane',w/2,h-17);}
 ctx.font='14px system-ui';ctx.fillStyle='#e8ff65';ctx.textAlign='left';ctx.fillText((recording?(transport.beatsRemaining?'COUNT IN · '+transport.beatsRemaining:'RECORDING'):$('editorTool').value==='add'?'ADD MODE':playing?'PLAYING':'PAUSED')+' · '+now().toFixed(3)+'s',12,23);ctx.textAlign='right';ctx.fillStyle='#c1cbd5';ctx.fillText((recordMode()?'Your played ':'Existing ')+part+' notes · '+level,w-12,23);
 }
 function draw(){if(!model)return;const w=canvas.width,h=canvas.height,top=36,bottom=h-18,row=(bottom-top)/span(),col=w/lanes.length;ctx.clearRect(0,0,w,h);ctx.fillStyle='#090c12';ctx.fillRect(0,0,w,h);ctx.font='13px system-ui';
 if(highway())highwayDraw();else{
 labels().forEach((label,i)=>{ctx.fillStyle=color(lanes[i]);ctx.textAlign='center';ctx.fillText(label,(i+.5)*col,22);ctx.strokeStyle='#33414e';ctx.beginPath();ctx.moveTo(i*col,top);ctx.lineTo(i*col,bottom);ctx.stroke();});
 for(let t=Math.ceil(start()*4)/4;t<=end();t+=.25){const y=top+(t-start())*row;ctx.strokeStyle=Number.isInteger(t)?'#627080':'#202b36';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();if(Number.isInteger(t)){ctx.fillStyle='#c3cbd2';ctx.textAlign='left';ctx.fillText(t.toFixed(0)+'s',4,y-3);}}
 viewNotes().forEach((n,i)=>{if(drag?.moved&&drag.index===i)return;if(n.time<start()||n.time>end())return;const lane=lanes.indexOf(n.lane);if(lane<0)return;const x=(lane+.5)*col,y=top+(n.time-start())*row;ctx.fillStyle=color(n.lane);if(n.duration){ctx.globalAlpha=.4;ctx.fillRect(x-5,y,10,n.duration*row);ctx.globalAlpha=1;}ctx.beginPath();ctx.roundRect(x-col*.28,y-7,col*.56,14,5);ctx.fill();if(i===selected){ctx.strokeStyle='white';ctx.lineWidth=3;ctx.stroke();ctx.lineWidth=1;}});
 const y=top+(now()-start())*row;ctx.strokeStyle='#fff';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
 if(drag?.moved){const n=model.notes[drag.index],{x,y}=drag.point;ctx.fillStyle=color(n.lane);ctx.shadowColor='#fff';ctx.shadowBlur=12;ctx.beginPath();ctx.ellipse(x,y,25,10,0,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();ctx.lineWidth=1;ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='13px system-ui';ctx.fillText('Release to move · song keeps playing',x,Math.max(18,y-22));}
 $('editorPlayhead').textContent='Position '+now().toFixed(3)+'s';if(playing)$('editorCursor').value=String(now());
 const [from,to]=range();canvas.setAttribute('aria-label',(highway()?'Playable highway':'Timeline')+' showing '+(recordMode()?'your played':'existing')+' '+part+' notes from '+from.toFixed(2)+' to '+to.toFixed(2)+' seconds. Pause and select notes to edit.');if(!playing)renderList();renderLyrics();
 }
 function renderList(){const list=$('editorNotes'),notes=viewNotes();list.replaceChildren(...notes.map((n,i)=>({n,i})).filter(({n})=>n.time>=range()[0]&&n.time<=range()[1]).sort((a,b)=>a.n.time-b.n.time||a.n.lane-b.n.lane).map(({n,i})=>{const button=document.createElement('button');button.type='button';button.className='quiet';button.textContent=n.time.toFixed(3)+'s · '+(labels()[lanes.indexOf(n.lane)]||'Lane '+n.lane);button.setAttribute('aria-pressed',String(i===selected));button.onclick=()=>{stop();selected=i;fields();draw();};return button;}));}
 function coordinates(event){const r=canvas.getBoundingClientRect();return {x:(event.clientX-r.left)/r.width*canvas.width,y:(event.clientY-r.top)/r.height*canvas.height};}
 function position(event){const {x,y}=coordinates(event),pads=lanes.filter(l=>l!==5);let lane,time;
 if(highway()){time=highwayTime({y,playhead:now(),approach:span(),height:canvas.height});const z=Math.max(0,(y-44)/(canvas.height-122)),road=canvas.width*(.24+.64*z),index=Math.floor((x-(canvas.width-road)/2)/road*pads.length);lane=part==='drums'&&y>=canvas.height-36?5:pads[Math.max(0,Math.min(pads.length-1,index))];if(lane===5)time=now();}
 else{lane=lanes[Math.max(0,Math.min(lanes.length-1,Math.floor(x/canvas.width*lanes.length)))];time=start()+(y-36)/(canvas.height-54)*span();}
 const snap=Number($('editorSnap').value);if(snap)time=Math.round(time/snap)*snap;return {lane,time:Math.round(Math.max(0,Math.min(context.song.musicEnd,time))*1000)/1000,duration:0};}
 function hit(event){const {x,y}=coordinates(event);let found=-1,best=Infinity;model.notes.forEach((n,i)=>{let nx,ny,nw;
 if(highway()){const p=screenPoint(n);if(!p.visible)return;nx=p.x;ny=p.y;nw=p.w;}
 else{if(n.time<start()||n.time>end())return;nx=(lanes.indexOf(n.lane)+.5)*canvas.width/lanes.length;ny=36+(n.time-start())/span()*(canvas.height-54);nw=canvas.width/lanes.length*.8;}
 const distance=Math.abs(ny-y);if(Math.abs(nx-x)<Math.max(8,nw/2)&&distance<16&&distance<best){found=i;best=distance;}});return found;}
 function cancelLyricLookup(){lyricGeneration++;lyricLookup?.abort();lyricLookup=null;lyricFinding=false;}
 function freezeOwnWords(){speechCapture?.abort();root.clearTimeout?.(wordFinalTimer);wordFinalTimer=null;wordFinalizing=false;if(ownWordTake)ownWordTake.acceptResults=false;}
 function showLyricDraft(){
   $('editorLyricsText').value=lyricDraft.text;$('editorShowLyrics').checked=lyricDraft.enabled;lyricSource=lyricDraft.source;lyricSourceUrl=lyricDraft.sourceUrl;
   $('editorLyricsSource').hidden=!lyricDraft.sourceUrl;if(lyricDraft.sourceUrl)$('editorLyricsSource').href=lyricDraft.sourceUrl;
 }
 function applyOwnWords(){
   const own=ownWordTake;if(!own||own.model!==model||!own.stopped||recording||recordStarting||busy||!dialog.open)return false;
   const text=$('editorTranscript').value;if(!text.trim())return false;
   try{
     const incoming=Lyrics.fromText(text,{end:context.song.musicEnd,source:'recognized',estimated:true});if(!incoming.plainText.trim())return false;
     const guide=Lyrics.mergeTake(own.before,text,{start:own.start,end:own.end,duration:context.song.musicEnd,replace:own.replace,enabled:$('editorShowLyrics').checked});
     if(!own.committed){model.replace(model.notes,own.history);own.committed=true;}
     lyricDraft=guide;own.lyricsApplied=true;own.history.afterLyrics=guide;own.history.afterTranscript=text;own.review.recordedWords=incoming.cues.filter(cue=>cue.text).length||(incoming.plainText?1:0);own.history.afterTake=own.review;
     lastTake=own.review;lyricsDirty=true;dirty=true;$('editorRecordBase').value='draft';showLyricDraft();fields();draw();
     $('editorLyricsStatus').textContent='Your sung words are in this draft · Preview and correct the estimated words/times, then Save edits to show them during the song.';
     return true;
   }catch(error){$('editorLyricsStatus').textContent='Your notes are kept. Could not attach these words: '+error.message;return false;}
 }
 function completeOwnWords(own){
   if(!own||own!==ownWordTake||own.model!==model)return;root.clearTimeout?.(wordFinalTimer);wordFinalTimer=null;wordFinalizing=false;own.acceptResults=false;
   if(own.stopped){speechCapture?.abort();const applied=applyOwnWords();if(!applied&&dialog.open){$('editorTranscriptPanel').hidden=false;$('editorTranscriptPanel').open=true;$('editorLyricsStatus').textContent='No words were recognized. Your pitch notes are kept; type or paste words in Review my sung words, or try another take.';}}
   if(model)fields();
 }
 function loadLyrics(){
   if(!lyricsUI)return;freezeOwnWords();ownWordTake=null;offerBrowserWords=false;cancelLyricLookup();speechCapture?.dispose();lyricsDirty=false;
   lyricDraft=Lyrics.read(context.song.quality?.vocalLyrics,context.song.musicEnd);lyricSource=lyricDraft.source;lyricSourceUrl=lyricDraft.sourceUrl;
   $('editorLyricsText').value=lyricDraft.text;$('editorShowLyrics').checked=lyricDraft.enabled;
   $('editorLyricsTitle').value=context.lyricsIdentity?.title||context.song.quality?.lookupIdentity?.title||context.song.title;
   $('editorLyricsArtist').value=context.lyricsIdentity?.artist||context.song.quality?.lookupIdentity?.artist||context.song.quality?.chartArtist||'';
   $('editorTranscript').value='';$('editorTranscriptPanel').hidden=true;$('editorHeardWords').textContent='';
   $('editorLyricsStatus').textContent=lyricDraft.plainText?'Saved lyric guide loaded.':'Add lyrics or find them by title and artist.';
   $('editorSpeechStatus').textContent='Word recognition off. You can still sing pitch notes.';
   const source=$('editorLyricsSource');source.hidden=!lyricDraft.sourceUrl;if(lyricDraft.sourceUrl)source.href=lyricDraft.sourceUrl;
 }
 function lyricsFields(){
   if(!lyricsUI)return;const capturing=recording||recordStarting;
   $('editorLyricsPanel').hidden=part!=='vocals';$('editorSpeechOptions').hidden=!$('editorRecognizeLyrics').checked;
   for(const id of ['editorLyricsTitle','editorLyricsArtist','editorLyricsText','editorUseLyrics','editorTranscript','editorUseTranscript','editorRecognizeLyrics','editorSpeechMode','editorSpeechLanguage'])$(id).disabled=busy||capturing;
   $('editorRecognizeLyrics').disabled=busy||capturing||ownWords();
   $('editorFindLyrics').disabled=busy||capturing||lyricFinding;$('editorShowLyrics').disabled=busy;
   $('editorSpeechPrepare').disabled=busy||capturing||!microphone?.ready||!!speechCapture?.preparing;
   $('editorSpeechPrepare').textContent=speechCapture?.ready?'Lyric recognition ready':'Enable lyric recognition';
   if($('editorBrowserSpeech')){$('editorBrowserSpeech').hidden=!offerBrowserWords||$('editorSpeechMode').value!=='local';$('editorBrowserSpeech').disabled=busy||capturing||wordFinalizing||!microphone?.ready||!!speechCapture?.preparing;}
 }
 function renderLyrics(){
   if(!lyricsUI)return;const guide=$('editorLyricsGuide'),heard=$('editorHeardWords').textContent,live=ownWords()&&ownWordTake&&((recording||recordStarting)||!ownWordTake.lyricsApplied);
   const words=live?ownWordTake.liveGuide:lyricDraft;
   guide.hidden=part!=='vocals'||!$('editorShowLyrics').checked||!words?.plainText&&!heard&&!live;
   const line=Lyrics.at(words,now());$('editorLyricsGuideLabel').textContent=live?(recording||recordStarting?'My sung words · live draft':'My sung words · review'):line.timing==='synced'?'Lyrics · synced lines':line.timing==='estimated'?'Lyrics · estimated word timing':'Lyrics · untimed guide';
   const current=live&&!line.current?(wordFinalizing?'Finishing your sung words…':ownWordTake.stopped?'No words recognized. Correct or type your words below.':'Sing your own words after the count-in.'):line.current;
   if($('editorLyricsCurrent').textContent!==current)$('editorLyricsCurrent').textContent=current;
   if($('editorLyricsNext').textContent!==line.next)$('editorLyricsNext').textContent=line.next;
 }
 function useLyrics(text,{source='manual',sourceUrl='',estimated=false}={}){
   if(busy||recording||recordStarting||part!=='vocals')return;
   try{freezeOwnWords();ownWordTake=null;lyricDraft=Lyrics.fromText(text,{end:context.song.musicEnd,source,sourceUrl,estimated,enabled:$('editorShowLyrics').checked});lyricsDirty=true;showLyricDraft();changed();$('editorLyricsStatus').textContent='Lyrics added to your draft · '+(lyricDraft.timing==='untimed'?'Untimed words are shown as a guide.':'Preview to check the line timing.')+' Save edits to keep them.';}catch(error){$('editorLyricsStatus').textContent=error.message;}
 }
 async function findLyrics(){
   if(busy||recording||recordStarting||lyricFinding)return;cancelLyricLookup();const generation=lyricGeneration;lyricLookup=new AbortController();lyricFinding=true;lyricsFields();$('editorLyricsStatus').textContent='Looking for lyrics for this recording…';
   try{
     const query=new URLSearchParams({title:$('editorLyricsTitle').value.trim(),artist:$('editorLyricsArtist').value.trim(),duration:String(context.song.musicEnd)});
     const response=await root.fetch('/api/song-lyrics?'+query,{signal:lyricLookup.signal});const result=await response.json();if(generation!==lyricGeneration||!dialog.open)return;
     if(!response.ok)throw Error(result.error||'Lyrics could not be found. Paste lyrics instead.');
     if(result.instrumental){$('editorLyricsStatus').textContent='This recording is listed as instrumental. You can paste your own lyrics.';return;}
     const found=Lyrics.fromText(result.syncedLyrics||result.plainLyrics||'',{end:context.song.musicEnd,source:'lrclib',sourceUrl:result.sourceUrl});
     if(!found.plainText)throw Error('No words were supplied. Paste your own lyrics.');
     $('editorLyricsText').value=found.text;lyricSource='lrclib';lyricSourceUrl=found.sourceUrl;$('editorLyricsSource').hidden=!found.sourceUrl;if(found.sourceUrl)$('editorLyricsSource').href=found.sourceUrl;
     $('editorLyricsStatus').textContent='Found '+(found.cues.length?'timed':'untimed')+' lyrics. Review them, then choose Use these lyrics in draft.';
   }catch(error){if(generation===lyricGeneration)$('editorLyricsStatus').textContent=error.message;}finally{if(generation===lyricGeneration){lyricFinding=false;lyricLookup=null;lyricsFields();}}
 }
 function ensureSpeech(){
   if(speechCapture)return speechCapture;speechCapture=new Lyrics.SpeechCapture({onStatus:message=>{if(dialog.open)$('editorSpeechStatus').textContent=message;},onText:(text,interim)=>{
     if(!dialog.open||ownWordTake&&!ownWordTake.acceptResults)return;$('editorTranscript').value=text;$('editorTranscriptPanel').hidden=!text&&!interim;$('editorHeardWords').textContent=interim?'Hearing: '+interim:text?'Heard: '+text.split('\n').at(-1).replace(/^\[[^\]]+\]/,''):'';
     if(ownWordTake){ownWordTake.liveGuide=Lyrics.fromText(text,{end:context.song.musicEnd,source:'recognized',estimated:true});if(ownWordTake.stopped)applyOwnWords();}renderLyrics();
   },onComplete:()=>completeOwnWords(ownWordTake)});return speechCapture;
 }
 async function prepareSpeech(){
   if(!lyricsUI||!microphone?.ready||recording||recordStarting||busy)return;
   const speech=ensureSpeech(),mode=$('editorSpeechMode').value,task=speech.prepare({mode,language:$('editorSpeechLanguage').value});offerBrowserWords=false;fields();const ready=await task;offerBrowserWords=!ready&&mode==='local'&&!!(root.SpeechRecognition||root.webkitSpeechRecognition);fields();
 }
 if(lyricsUI){
   $('editorFindLyrics').onclick=findLyrics;
   $('editorUseLyrics').onclick=()=>useLyrics($('editorLyricsText').value,{source:lyricSource,sourceUrl:lyricSourceUrl});
   $('editorLyricsText').oninput=()=>{freezeOwnWords();ownWordTake=null;lyricSource='manual';lyricSourceUrl='';$('editorLyricsSource').hidden=true;};
   $('editorUseTranscript').onclick=()=>{freezeOwnWords();if(ownWordTake?.stopped)applyOwnWords();else useLyrics($('editorTranscript').value,{source:'recognized',estimated:true});};
   $('editorTranscript').oninput=()=>{freezeOwnWords();if(ownWordTake?.stopped)applyOwnWords();};
   $('editorShowLyrics').onchange=()=>{lyricDraft={...lyricDraft,enabled:$('editorShowLyrics').checked};lyricsDirty=true;changed();};
   $('editorRecognizeLyrics').onchange=()=>{freezeOwnWords();speechCapture?.dispose();$('editorSpeechStatus').textContent=$('editorRecognizeLyrics').checked?'Connect a microphone, then Enable lyric recognition before recording.':'Word recognition off. You can still sing pitch notes.';fields();renderLyrics();};
   for(const id of ['editorSpeechMode','editorSpeechLanguage'])$(id).onchange=()=>{freezeOwnWords();speechCapture?.dispose();$('editorSpeechStatus').textContent='Choose Enable lyric recognition to use these settings.';fields();};
   $('editorSpeechPrepare').onclick=prepareSpeech;
   if($('editorBrowserSpeech'))$('editorBrowserSpeech').onclick=async()=>{if(busy||recording||recordStarting||wordFinalizing||!microphone?.ready)return;freezeOwnWords();$('editorSpeechMode').value='browser';await prepareSpeech();};
 }
 function drumSoundsOn(){return part==='drums'&&SongSounds&&$('editorCopyDrumSounds')?.checked;}
 const DRUM_VOICES=['snare','hihat','tom','cymbal','floor','kick'];
 const drumVoiceLabel=voice=>({snare:'Snare',hihat:'Hi-hat',tom:'Tom',cymbal:'Cymbal',floor:'Floor tom',kick:'Kick'}[voice]);
 function customDrumsOn(){return part==='drums'&&SongSounds&&$('editorUseCustomDrums')?.checked;}
 const perSongDrumVolume=bank=>getDrumKit()?.enabled?bank?.volume??.65:Number($('editorDrumSoundsVolume').value)/100;
 const sampledDrumsOn=()=>drumSoundsOn()||customDrumsOn()||!!getDrumKit()?.enabled;
 function customDrumFields(){
   if(!$('editorCustomDrums'))return;
   const locked=busy||recording||recordStarting||playing;
   if($('editorUploadDrumAudioOption'))$('editorUploadDrumAudioOption').hidden=part!=='drums';
   if($('editorUploadDrumAudio'))$('editorUploadDrumAudio').disabled=locked||!SongSounds||!getAudioContext;
   if($('editorDrumAudioDone')){$('editorDrumAudioDone').hidden=!recordMode();$('editorDrumAudioDone').disabled=locked;}
   if($('editorDrumAudio')){
     $('editorDrumAudio').disabled=locked||!SongSounds||!KitLibrary||!getAudioContext;
     $('editorDrumAudioSplit').disabled=locked||!drumAudioSource||drumAudioHits.length!==6;
     if($('editorDrumAudioSplitStatus'))$('editorDrumAudioSplitStatus').textContent=drumAudioSource?KitLibrary.splitHint(drumAudioHits):'Automatic splitting is available for exactly six separate hits in the shown color order. Other recordings use the sample range controls below.';
     for(const id of ['editorDrumAudioVoice','editorDrumAudioHit','editorDrumAudioStart','editorDrumAudioEnd','editorDrumAudioPreview','editorDrumAudioAssign'])$(id).disabled=locked||!drumAudioSource;
   }
   $('editorUseCustomDrums').disabled=locked||!SongSounds||!Object.keys(customDrumDraft?.voices||{}).length;
   for(const voice of DRUM_VOICES){const clip=customDrumDraft?.voices[voice];
     $('editorDrumFile_'+voice).disabled=locked||!SongSounds||!getAudioContext;
     $('editorDrumPreview_'+voice).disabled=locked||!clip;
     $('editorDrumRemove_'+voice).disabled=locked||!clip;
     const fourthGreen=voice==='floor'&&lanes.length===5;
     $('editorDrumName_'+voice).textContent=(clip?clip.name+' · '+(clip.frames/clip.rate).toFixed(2)+' s':'No sound uploaded')+(voice==='cymbal'&&lanes.length===5?' · kept for five-lane play':fourthGreen?' · four-lane Green':'');
   }
 }
 function customDrumSettings(){
   if(part!=='drums'||!SongSounds||!customDrumDraft||!$('editorUseCustomDrums'))return undefined;
   return SongSounds.read({...customDrumDraft,enabled:!!customDrumsOn(),volume:perSongDrumVolume(customDrumDraft)},context.song.id);
 }
 async function uploadCustomDrum(voice,file){
   if(!file||part!=='drums'||busy||recording||recordStarting||playing||!SongSounds||!getAudioContext)return;
   const feedback=$('editorCustomDrumStatus'),input=$('editorDrumFile_'+voice);
   if(!Number.isFinite(file.size)||file.size<=0||file.size>SongSounds.MAX_CUSTOM_BYTES){feedback.textContent='Choose a drum sound file up to 8 MB. Your previous sound is kept.';input.value='';return;}
   if(file.type&&!/^audio\//i.test(file.type)&&!['application/octet-stream','video/mp4'].includes(file.type)){feedback.textContent='Choose an audio file for '+drumVoiceLabel(voice)+'. Your previous sound is kept.';input.value='';return;}
   stopDrumFeedback();busy=true;fields();feedback.textContent='Opening '+drumVoiceLabel(voice)+' sound…';
   try{
     const bytes=await file.arrayBuffer();if(bytes.byteLength!==file.size)throw Error('The selected audio file could not be read completely.');
     let decoded;try{decoded=await getAudioContext().context.decodeAudioData(bytes);}catch{throw Error('This audio format could not be opened. Try WAV or MP3.');}
     const clip=SongSounds.uploaded(decoded,file.name);
     customDrumDraft={...(customDrumDraft||SongSounds.empty(context.song.id)),enabled:true,volume:Number($('editorDrumSoundsVolume').value)/100,voices:{...customDrumDraft?.voices,[voice]:clip}};
     $('editorUseCustomDrums').checked=true;drumSoundLoaded=null;dirty=true;
     feedback.textContent=drumVoiceLabel(voice)+' loaded. Preview it, then Save edits or Add to setlist to keep your drum sounds.';status('Your drum sound is in this draft · Save edits to use it for this song.');
   }catch(error){feedback.textContent=error.message+' Your previous sound and notes are kept.';}
   finally{input.value='';busy=false;fields();draw();}
 }
 async function previewDrumClip(voice,clip){
   if(busy||recording||recordStarting||playing||!clip||!getAudioContext)return;
   stopDrumFeedback();const owner=context.song,generation=customPreviewGeneration;
   try{const output=getAudioContext();await output.context.resume();if(!dialog.open||context.song!==owner||generation!==customPreviewGeneration||recording||recordStarting||playing||busy)return;
     if(!customPreviewPlayer)customPreviewPlayer=SongSounds.create({context:output.context,output:output.destination||output.context.destination});
     customPreviewPlayer.set({...SongSounds.empty(owner.id),volume:Number($('editorDrumSoundsVolume').value)/100,voices:{[voice]:clip}},owner.id);customPreviewPlayer.prepare();customPreviewPlayer.play(DRUM_VOICES.indexOf(voice));
     $('editorCustomDrumStatus').textContent='Previewing '+drumVoiceLabel(voice)+' · '+clip.name+'. Preview does not add a chart note.';
   }catch(error){$('editorCustomDrumStatus').textContent='Could not preview this sound: '+error.message;}
 }
 const previewCustomDrum=voice=>previewDrumClip(voice,customDrumDraft?.voices[voice]);
 function drumAudioRange(index){
   const from=drumAudioHits[index]??0,to=Math.min(drumAudioSource.duration,from+5,(drumAudioHits[index+1]??drumAudioSource.duration)-.01);
   $('editorDrumAudioStart').value=from.toFixed(3);$('editorDrumAudioEnd').value=Math.min(drumAudioSource.duration,Math.max(from+.025,to)).toFixed(3);
 }
 function selectedDrumClip(){return KitLibrary.segment(drumAudioSource,Number($('editorDrumAudioStart').value),Number($('editorDrumAudioEnd').value),drumAudioFilename+' · '+drumVoiceLabel($('editorDrumAudioVoice').value));}
 function assignDrumClips(clips,message){
   stopDrumFeedback();customDrumDraft={...(customDrumDraft||SongSounds.empty(context.song.id)),enabled:true,volume:Number($('editorDrumSoundsVolume').value)/100,voices:{...customDrumDraft?.voices,...clips}};
   $('editorUseCustomDrums').checked=true;drumSoundLoaded=null;changed();drumSoundFields();$('editorDrumAudioStatus').textContent=message+(getDrumKit()?.enabled?' The reusable kit is the active drum sound source. Turn it off in Controllers / Drums to use these song samples.':' Enable Hear drum hits while recording to play with these sounds as you add notes.')+' Save edits or Add to setlist keeps them with this song.';
 }
 if($('editorUploadDrumAudio'))$('editorUploadDrumAudio').onclick=()=>{
   if(part!=='drums'||busy||recording||recordStarting||playing)return;
   $('editorCustomDrums').open=true;$('editorCustomDrums').scrollIntoView?.({block:'start',behavior:'smooth'});$('editorDrumAudio')?.focus?.({preventScroll:true});
 };
 if($('editorDrumAudioDone'))$('editorDrumAudioDone').onclick=()=>{if(busy||recording||recordStarting||playing)return;$('editorCustomDrums').open=false;$('editorRecordPanel').scrollIntoView?.({block:'start',behavior:'smooth'});$('editorRecordStart').focus?.({preventScroll:true});};
 if($('editorDrumAudio')){
   $('editorDrumAudio').onchange=async()=>{
     const input=$('editorDrumAudio'),file=input.files?.[0];if(!file||part!=='drums'||busy||recording||recordStarting||playing||!KitLibrary||!SongSounds||!getAudioContext)return;
     const feedback=$('editorDrumAudioStatus');
     if(!Number.isFinite(file.size)||file.size<1||file.size>20*1024*1024){feedback.textContent='Choose drum audio up to 20 MB. Your samples and notes are kept.';input.value='';return;}
     if(file.type&&!/^audio\//i.test(file.type)&&!['application/octet-stream','video/mp4'].includes(file.type)){feedback.textContent='Choose a drum audio file. Your samples and notes are kept.';input.value='';return;}
     stopDrumFeedback();busy=true;fields();feedback.textContent='Opening drum audio…';
     try{
       const bytes=await file.arrayBuffer();if(bytes.byteLength!==file.size)throw Error('The selected audio file could not be read completely.');
       let buffer;try{buffer=await getAudioContext().context.decodeAudioData(bytes);}catch{throw Error('This audio format could not be opened. Try WAV or MP3.');}
       const hits=KitLibrary.detectHits(buffer);drumAudioSource=buffer;drumAudioHits=hits;drumAudioFilename=(file.name||'Drum recording').slice(0,120);
       $('editorDrumAudioHit').replaceChildren(...hits.map((time,i)=>new Option('Hit '+(i+1)+' · '+time.toFixed(3)+' s',i)));drumAudioRange(0);
       feedback.textContent='Drum audio ready · '+hits.length+' possible hits. Use color-order splitting only for the shown order, or select a color and sample range. Your current sounds stay until you assign samples.';
     }catch(error){feedback.textContent=error.message+' Your previous drum audio, samples and notes are kept.';}
     finally{input.value='';busy=false;fields();}
   };
   $('editorDrumAudioHit').onchange=()=>{if(drumAudioSource&&!busy&&!recording&&!recordStarting&&!playing)drumAudioRange(Number($('editorDrumAudioHit').value));};
   $('editorDrumAudioPreview').onclick=async()=>{if(busy||recording||recordStarting||playing||!drumAudioSource)return;try{await previewDrumClip($('editorDrumAudioVoice').value,selectedDrumClip());$('editorDrumAudioStatus').textContent=$('editorCustomDrumStatus').textContent;}catch(error){$('editorDrumAudioStatus').textContent=error.message;}};
   $('editorDrumAudioAssign').onclick=()=>{if(busy||recording||recordStarting||playing||!drumAudioSource)return;try{const voice=$('editorDrumAudioVoice').value;assignDrumClips({[voice]:selectedDrumClip()},drumVoiceLabel(voice)+' sample assigned.');}catch(error){$('editorDrumAudioStatus').textContent=error.message+' Your previous sounds and notes are kept.';}};
   $('editorDrumAudioSplit').onclick=()=>{if(busy||recording||recordStarting||playing||!drumAudioSource)return;try{const bank=KitLibrary.orderedKit(drumAudioSource,drumAudioHits,drumAudioFilename);assignDrumClips(bank.voices,'All six colors assigned in the shown order. Preview each sound before recording.');}catch(error){$('editorDrumAudioStatus').textContent=error.message+' Your previous sounds and notes are kept.';}};
 }
 if($('editorCustomDrums')){
   for(const voice of DRUM_VOICES){
     $('editorDrumFile_'+voice).onchange=()=>uploadCustomDrum(voice,$('editorDrumFile_'+voice).files?.[0]);
     $('editorDrumPreview_'+voice).onclick=()=>previewCustomDrum(voice);
     $('editorDrumRemove_'+voice).onclick=()=>{if(busy||recording||recordStarting||playing||!customDrumDraft?.voices[voice])return;stopDrumFeedback();const clips={...customDrumDraft.voices};delete clips[voice];customDrumDraft={...customDrumDraft,voices:clips,enabled:!!customDrumsOn()&&!!Object.keys(clips).length};$('editorUseCustomDrums').checked=customDrumDraft.enabled;drumSoundLoaded=null;changed();drumSoundFields();$('editorCustomDrumStatus').textContent=drumVoiceLabel(voice)+' upload removed from this draft. Save edits to keep the change.';};
   }
   $('editorUseCustomDrums').onchange=()=>{if(busy||recording||recordStarting||playing)return;stopDrumFeedback();if(customDrumDraft)customDrumDraft={...customDrumDraft,enabled:!!customDrumsOn()};drumSoundLoaded=null;changed();drumSoundFields();};
 }
 function loadDrumSounds(){
   drumAudioSource=null;drumAudioHits=[];drumAudioFilename='';
   if($('editorDrumAudio')){$('editorDrumAudio').value='';$('editorDrumAudioHit').replaceChildren();$('editorDrumAudioStart').value='0';$('editorDrumAudioEnd').value='1';$('editorDrumAudioStatus').textContent='Upload drum audio, choose each color’s sample, then record your notes. Each sample can be 0.025–5 seconds.';}
   drumSoundPlayer?.dispose();drumFeedbackPlayer?.dispose();customPreviewPlayer?.dispose();customPreviewPlayer=null;drumSoundPlayer=null;drumFeedbackPlayer=null;drumSoundOutput=null;drumSoundLoaded=null;previewDrumAt=-Infinity;
   drumSoundDraft=SongSounds&&context.song.quality?.songDrumSounds?SongSounds.read(context.song.quality.songDrumSounds,context.song.id):null;
   customDrumDraft=SongSounds&&context.song.quality?.customDrumSounds?SongSounds.read(context.song.quality.customDrumSounds,context.song.id):null;
   if($('editorUseCustomDrums'))$('editorUseCustomDrums').checked=!!customDrumDraft?.enabled;
   if($('editorCustomDrumStatus'))$('editorCustomDrumStatus').textContent='Choose a file for any pad, preview it, then Save edits or Add to setlist to keep the sounds.';
   if($('editorCopyDrumSounds'))$('editorCopyDrumSounds').checked=!!drumSoundDraft?.enabled;
   if($('editorDrumSoundsVolume'))$('editorDrumSoundsVolume').value=String(Math.round((getDrumKit()?.enabled?getDrumKit().volume:customDrumDraft?.enabled?customDrumDraft.volume:drumSoundDraft?.volume??.65)*100));
   drumSoundFields();
 }
 function drumSoundFields(){
   if(!$('editorDrumSoundsPanel'))return;
   $('editorDrumSoundsPanel').hidden=part!=='drums';$('editorCopyDrumSounds').disabled=!SongSounds||busy||recording||recordStarting||!context?.song?.buffer;
   $('editorDrumSoundsVolume').disabled=!!getDrumKit()?.enabled||!(drumAudioSource||customDrumsOn()||drumSoundsOn())||busy||recording||recordStarting;
   if($('editorReusableDrumKit')){$('editorReusableDrumKit').hidden=!getDrumKit()?.enabled;$('editorReusableDrumKit').textContent='Drum sound source: '+(getDrumKit()?.name||'My reusable kit')+'. This saved kit is used for recording, previews and Play Track instead of older song samples. Change its sounds and volume in Controllers / Drums → Reusable drum sound kit. Turn off Use saved kit on every song there to use this song’s own samples.';}
   customDrumFields();
   const realKit=$('editorDrumInput')?.value==='audio';
   if($('editorHearDrums'))$('editorHearDrums').disabled=busy||realKit;
   if($('editorDrumFeedbackStatus'))$('editorDrumFeedbackStatus').textContent=realKit?'Audio kit selected · recording uses your real drum sound to avoid feedback.':$('editorHearDrums')?.checked===false?'Recording drum sounds off · your hits still add notes.':'Recording drum sounds on · each pad sounds immediately as you add its note.';
   const names=Object.keys(drumSoundDraft?.voices||{}).map(voice=>({hihat:'hi-hat',floor:'floor tom'}[voice]||voice));
   $('editorDrumSoundsStatus').textContent=!drumSoundsOn()?'Copied drum sounds off. Your song audio plays normally.':names.length?'Copied '+names.join(', ')+'. Preview to check them; Save edits or Add to setlist keeps them.':'Stop recording to copy song samples at your note times. Your selected kit or the matching built-in drum sounds while you record.';
 }
 function copyDrumSamples(){
   if(!drumSoundsOn()||!context.song.buffer)return;
   drumSoundDraft=SongSounds.capture(context.song.buffer,model.sorted(),{recordingId:context.song.id,four:lanes.length===5,volume:perSongDrumVolume(drumSoundDraft),previous:drumSoundDraft});
   drumSoundLoaded=null;drumSoundFields();
 }
 function drumSoundSettings(){
   if(part!=='drums'||!SongSounds||!$('editorCopyDrumSounds'))return undefined;
   if(drumSoundsOn())copyDrumSamples();
   if(!drumSoundDraft&&!drumSoundsOn())return undefined;
   return SongSounds.read({...drumSoundDraft,enabled:!!drumSoundsOn(),volume:perSongDrumVolume(drumSoundDraft)},context.song.id);
 }
 function selectedDrumSamples(){
   const volume=Number($('editorDrumSoundsVolume').value)/100;
   return SongSounds.select({songDrumSounds:drumSoundDraft?{...drumSoundDraft,enabled:!!drumSoundsOn(),volume}:null,customDrumSounds:customDrumDraft?{...customDrumDraft,enabled:!!customDrumsOn(),volume}:null},context.song.id,getDrumKit());
 }
 function prepareDrumPlayer(output,{keepActive=false}={}){
   if(!sampledDrumsOn())return;
   if(!drumSoundPlayer)drumSoundPlayer=SongSounds.create({context:output.context,output:output.destination||output.context.destination});
   if(!drumSoundLoaded||drumSoundLoaded.copied!==drumSoundDraft||drumSoundLoaded.custom!==customDrumDraft||drumSoundLoaded.reusable!==getDrumKit()){const selected=selectedDrumSamples();drumSoundPlayer.set(selected.bank,context.song.id,{keepActive,fallback:selected.fallback});drumSoundPlayer.prepare();drumSoundLoaded={copied:drumSoundDraft,custom:customDrumDraft,reusable:getDrumKit()};}
 }
 function stopDrumFeedback(){customPreviewGeneration++;drumSoundPlayer?.stop();drumFeedbackPlayer?.stop();customPreviewPlayer?.stop();}
 function prepareRecordingDrums(output){
   drumSoundOutput=output;prepareDrumPlayer(output);
   if($('editorHearDrums')?.checked!==false&&$('editorDrumInput').value!=='audio'&&root.RiffDrumSounds){
     if(!drumFeedbackPlayer)drumFeedbackPlayer=root.RiffDrumSounds.create({context:output.context,output:output.destination||output.context.destination});
     drumFeedbackPlayer.prepare();
   }
 }
 function playRecordedDrum(lane){
   if(part!=='drums'||$('editorHearDrums')?.checked===false||$('editorDrumInput').value==='audio'||document.hidden)return;
   if(sampledDrumsOn()&&(getDrumKit()?.enabled?getDrumKit().volume:Number($('editorDrumSoundsVolume').value)/100)<=0)return;
   try{
     // The start gesture prepares the complete selected bank. Live inputs only
     // schedule a prepared sound; sample extraction waits until the take stops.
     if(sampledDrumsOn()&&drumSoundOutput&&drumSoundPlayer?.play(lane,lanes.length===5))return;
   }catch{}
   drumFeedbackPlayer?.play(lane,lanes.length===5);
 }
 if($('editorHearDrums'))$('editorHearDrums').onchange=()=>{if(!$('editorHearDrums').checked)stopDrumFeedback();else if(drumSoundOutput)prepareRecordingDrums(drumSoundOutput);drumSoundFields();};
 function previewDrumSounds(time){
   if(previewTransport){
     // Schedule samples ahead on the backing track's audio clock. Waiting for
     // the visible hit line would add the device's output latency a second time.
     const t=previewTransport,limit=takePreviewRange?.end??($('editorLoop').checked?end():context.song.musicEnd),until=Math.min(limit,t.offset+(t.context.currentTime+.12-t.startAt)*t.rate);
     if(drumSoundPlayer&&until>=previewDrumAt)for(const note of model.notes)if(note.time>previewDrumAt&&note.time<=until&&note.time<limit){const when=t.startAt+(note.time-t.offset)/t.rate;if(when>=t.context.currentTime-.025)drumSoundPlayer.play(note.lane,lanes.length===5,{when});}
     previewDrumAt=Math.max(previewDrumAt,until);return;
   }
   if(sampledDrumsOn()&&drumSoundPlayer&&time>=previewDrumAt)for(const note of model.notes)if(note.time>previewDrumAt&&note.time<=time&&time-note.time<.12)drumSoundPlayer.play(note.lane,lanes.length===5);
   previewDrumAt=time;
 }
 if($('editorCopyDrumSounds'))for(const id of ['editorCopyDrumSounds','editorDrumSoundsVolume'])$(id).onchange=()=>{
   if(busy||recording||recordStarting)return;stop();if(drumSoundsOn()&&!drumSoundDraft)drumSoundDraft=SongSounds.empty(context.song.id);
   if(drumSoundDraft)drumSoundDraft={...drumSoundDraft,enabled:!!drumSoundsOn(),volume:perSongDrumVolume(drumSoundDraft)};
   drumSoundLoaded=null;changed();drumSoundFields();
 };
 function recordFields(){
   const capturing=recording||recordStarting,locked=capturing||wordFinalizing,isSinging=singing();
   drumSoundFields();
   $('editorRecordPanel').hidden=!recordMode();$('editorRecordStyleLabel').hidden=!['guitar','bass'].includes(part);$('editorDrumInputLabel').hidden=part!=='drums';$('editorVocalInputLabel').hidden=part!=='vocals';$('editorVocalRangeLabel').hidden=part!=='vocals';$('editorVocalMicPanel').hidden=!recordMode()||!isSinging;
   $('editorRecordStart').disabled=busy||locked||!context?.song?.buffer||isSinging&&!microphone?.ready||ownWords()&&!speechCapture?.ready;$('editorRecordStop').disabled=!capturing;$('editorCaptureBar').hidden=!capturing;
   $('editorMode').disabled=busy||locked;$('editorPart').disabled=dirty||busy||locked;$('editorLevel').disabled=dirty||busy||locked;
   $('editorSave').disabled=!dirty||busy||locked;$('editorSave').textContent=wordFinalizing?'Finishing lyrics…':'Save edits';$('editorExport').disabled=dirty||busy||locked;$('editorUndo').disabled=!model?.canUndo||busy||locked;$('editorRedo').disabled=!model?.canRedo||busy||locked;
   for(const id of ['editorRecordBase','editorRecordStyle','editorDrumInput','editorVocalInput','editorVocalRange','editorRecordCountIn','editorRecordOffset','editorRate','editorLoop','editorStart','editorCursor','editorView','editorSpan','editorSnap','editorJumpTime','editorJump','editorStepBack','editorStepForward','editorRestartSection'])$(id).disabled=busy||locked;
   for(const id of ['editorTool','editorLiveDrag','editorPlace','editorSelectMode','editorTime','editorLane','editorDuration','editorAddAtTime','editorNudgeEarlier','editorNudgeLater'])$(id).disabled=busy||recordMode();
   if(recordMode()){$('editorUpdate').disabled=true;$('editorDelete').disabled=true;$('editorApplyInstruction').disabled=true;}
   $('editorInstructionPanel').hidden=recordMode();$('editorListen').disabled=busy||capturing;
   $('editorMicConnect').disabled=busy||locked||!!microphone?.connecting;$('editorMicDisconnect').disabled=!microphone?.ready&&!microphone?.connecting;$('editorVocalMicDevice').disabled=busy||locked||!!microphone?.connecting;
   for(const id of ['editorMicProfile','editorMicPlayback'])if($(id))$(id).disabled=busy||locked||!!microphone?.connecting;
   if($('editorAutoPreviewTake'))$('editorAutoPreviewTake').disabled=busy||capturing;
   lyricsFields();
   refreshTakeReview();
   if(!context?.song?.buffer&&recordMode())$('editorRecordState').textContent='Attach the matching song audio before recording notes.';
 }
 function configureRecording(){
   if(!recordUI)return;
   if(!recordMode()||!singing()){freezeOwnWords();microphone?.stop();speechCapture?.dispose();}
   if(ownWords())$('editorRecognizeLyrics').checked=true;
   const isSinging=singing();$('editorRecordPads').hidden=!recordMode()||isSinging;
   const hint=part==='drums'?(lanes.length===5?'D Red · F Yellow · J Blue · K Green · Space / Enter Kick.':'D Red · F Yellow · J Blue · K Orange · L Green · Space / Enter Kick.')+($('editorDrumInput').value==='audio'?' Use your learned kit with Use audio drums for play enabled in Controllers / drums.':' Mapped drum controllers and MIDI use their saved pad colors.'):part==='vocals'?ownWords()?'Sing any melody and words after the count-in. Your words join the draft after Stop; preview and correct them, then Save edits to show them during the song.':isSinging?'Sing one clear note at a time after the count-in. Pitch and holds are added automatically.':'D F J K L play five pitches from low to high. Hold a key for a long note.':['D F J K L play the available fret colors.',$('editorRecordStyle').value==='strum'?'Hold frets, then press Enter / Space or your controller strum bar.':'Tap frets to add notes; hold them to record sustains.'].join(' ');
   $('editorRecordHint').textContent=hint+' Notes use the selected snap and input timing adjustment.';
   $('editorRecordPads').replaceChildren(...lanes.map(lane=>{
     const button=document.createElement('button'),action=lane===5?'kick':'lane'+lane;button.type='button';button.className='editor-record-pad';button.style.setProperty('--pad-color',color(lane));button.dataset.recordLane=String(lane);
     button.textContent=labels()[lanes.indexOf(lane)]+(part==='vocals'?' · '+P.pitchName(Number($('editorVocalRange').value)+lane*3):'')+' · '+(lane===5?'Space':['D','F','J','K','L'][lane]);
     button.addEventListener('pointerdown',event=>{event.preventDefault();if(event.button>0)return;button.setPointerCapture?.(event.pointerId);recordInput(action,true,'pointer:'+event.pointerId,{source:'keys',eventTime:event.timeStamp});});
     for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,event=>{event.preventDefault();recordInput(action,false,'pointer:'+event.pointerId,{source:'keys',eventTime:event.timeStamp});});
     for(const type of ['keydown','keyup'])button.addEventListener(type,event=>{if(!['Space','Enter'].includes(event.code))return;event.preventDefault();event.stopPropagation();if(!event.repeat)recordInput(action,type==='keydown','pad-key:'+lane,{source:'keys',eventTime:event.timeStamp});});
     return button;
   }));
   if(['guitar','bass'].includes(part)&&$('editorRecordStyle').value==='strum'){
     const button=document.createElement('button');button.type='button';button.className='editor-record-pad';button.style.setProperty('--pad-color','#e8ff65');button.textContent='Strum · Enter / Space';
     button.addEventListener('pointerdown',event=>{event.preventDefault();button.setPointerCapture?.(event.pointerId);recordInput('strum',true,'strum-pointer:'+event.pointerId,{source:'keys',eventTime:event.timeStamp});});
     for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,event=>{event.preventDefault();recordInput('strum',false,'strum-pointer:'+event.pointerId,{source:'keys',eventTime:event.timeStamp});});$('editorRecordPads').append(button);
   }
   recordFields();onInputState();
 }
 function recordInput(action,down,owner,options={}){
   if(!recordUI||!dialog.open||!recording||!take||!transport?.audible)return false;
   if(action==='pause'){if(down)stop();return true;}
   if(singing())return false;
   if(options.source==='audio'&&(part!=='drums'||$('editorDrumInput').value!=='audio'))return false;
   if(options.source==='controller'&&part==='drums'&&$('editorDrumInput').value==='audio')return false;
   // Touch/key events retain the original input time if a busy frame delays
   // delivery. Detector callbacks already supply their own age and latency.
   const eventAge=Number.isFinite(options.eventTime)?(performance.now()-options.eventTime)/1000:0;
   const age=Number.isFinite(options.ageSeconds)?Math.max(0,options.ageSeconds):eventAge>=0&&eventAge<60?eventAge:0,latency=Number.isFinite(options.latencyMs)?Math.max(0,Math.min(1000,options.latencyMs))/1000:0;
   if(age>.3)return false;const time=now()-(age+latency)*transport.rate;if(time<transport.offset)return false;
   const added=take.input(action,down,owner,time),lane=action==='kick'?5:/^lane[0-4]$/.test(action)?Number(action.slice(4)):null;
   if(added&&down&&part==='drums'&&options.source!=='audio')playRecordedDrum(lane);
   if(down&&lanes.includes(lane))activePads.set(owner,lane);else if(!down)activePads.delete(owner);
   for(const button of $('editorRecordPads').children)button.classList.toggle('active',[...activePads.values()].includes(Number(button.dataset.recordLane)));
   // The recording animation loop paints these notes on the next display frame.
   // Avoid a second full canvas render inside every touch/controller callback.
   $('editorRecordCount').textContent=take.count+' notes recorded';$('editorCaptureCount').textContent=take.count+' notes';return true;
 }
 function finishTake(message='Take stopped'){
   if(!recording&&!recordStarting)return;const position=now(),startedAt=transport?.offset??position,count=take?.count||0,notes=take?.finish(position);let completed=null,issue='';recordGeneration++;
   const own=ownWords()&&ownWordTake?.model===model?ownWordTake:null;
   if(own){own.end=position;own.stopped=true;own.review.end=position;own.review.recordedNotes=count;wordFinalizing=position>startedAt&&!!speechCapture?.active;}
   speechCapture?.stop(position);transport?.stop();transport=null;recordGain?.disconnect();recordGain=null;recording=false;recordStarting=false;playing=false;playhead=position;cancelAnimationFrame(frame);activePads.clear();
   if(count&&notes){try{model.replace(notes,own?.history);if(own)own.committed=true;dirty=true;lastTake=own?.review||{input:part==='vocals'?$('editorVocalInput').value:part==='drums'?$('editorDrumInput').value:$('editorRecordStyle').value,recordedNotes:count,start:startedAt,end:position};completed=lastTake;$('editorRecordBase').value='draft';}catch(error){issue='Could not apply this take: '+error.message;if(own)own.review.recordedNotes=0;}}
   stopDrumFeedback();if(completed&&part==='drums')try{copyDrumSamples();}catch(error){issue='Your notes are kept. Drum samples could not be copied: '+error.message;}
   const words=own&&applyOwnWords();
   if(own&&(completed||words||wordFinalizing)){lastTake=own.review;own.history.afterTake=lastTake;completed=lastTake;}
   if(own&&wordFinalizing){$('editorSpeechStatus').textContent='Finishing your sung words… Review and Save edits when the words are ready.';wordFinalTimer=root.setTimeout(()=>completeOwnWords(own),1800);}
   else if(own&&!words)completeOwnWords(own);
   take=null;selected=-1;fields();onInputState();
   const text=issue||(completed?message+' · '+count+(count===1?' note':' notes')+(own?(wordFinalizing?' · finishing your words':words?' + your sung words':' · no words recognized'):'')+' in your draft. Choose Preview last take, edit or Undo, then Save edits or Add to setlist.':message+' · No notes were added. Your previous draft is kept.');$('editorRecordState').textContent=text;status(text);
   configureRecording();draw();return completed;
 }
 function takeTime(time){return Math.floor(time/60)+':'+String(Math.floor(time%60)).padStart(2,'0');}
 function refreshTakeReview(){
   if(!recordUI)return;
   if($('editorTakeReview'))$('editorTakeReview').hidden=!lastTake||recording||recordStarting;
   if($('editorTakeRange'))$('editorTakeRange').textContent=lastTake?'Last take · '+takeTime(lastTake.start)+'–'+takeTime(lastTake.end)+' · '+lastTake.recordedNotes+(lastTake.recordedNotes===1?' note':' notes')+(lastTake.sungLyrics?' · '+(wordFinalizing?'finishing words':(lastTake.recordedWords||0)+' lyric lines'):'')+' in this draft':'';
   if($('editorPreviewTake')){$('editorPreviewTake').disabled=!lastTake||busy||recording||recordStarting;$('editorPreviewTake').textContent=playing&&takePreviewRange?'Stop preview':'Preview last take';}
   if($('editorAddToSetlist')){$('editorAddToSetlist').disabled=!lastTake||!model?.notes.length||busy||recording||recordStarting||wordFinalizing;$('editorAddToSetlist').textContent=wordFinalizing?'Finishing lyrics…':'Add to setlist';}
   copyFields();
 }
 async function previewLastTake(){
   if(!lastTake||busy||recording||recordStarting)return;
   if(playing&&takePreviewRange){stop();return;}
   const selectedTake=lastTake,from=Math.max(0,selectedTake.start-1),to=Math.min(context.song.musicEnd,selectedTake.end+.5);
   seek(from);$('editorStart').value=String(from);$('editorRecordBase').value='draft';
   await playPreview({takeRange:{start:from,end:to}});
   if(playing){canvas.focus?.({preventScroll:true});canvas.scrollIntoView?.({block:'center',behavior:'smooth'});}
 }
 async function stopAndReviewTake(){const completed=stop();if(completed&&$('editorAutoPreviewTake')?.checked)return previewLastTake();}
 async function startTake(){
   if(!recordUI||!recordMode()||busy||recording||recordStarting||wordFinalizing)return;
   if(!context.song.buffer||!getAudioContext){status('Attach matching song audio before recording notes.');return;}
   if(singing()&&!microphone?.ready){status('Connect a microphone first, or choose Pitch keys.');return;}
   if(ownWords()&&!speechCapture?.ready){status('Enable lyric recognition before recording your own notes + lyrics. You can choose Sing pitch notes or type lyrics if recognition is unavailable.');return;}
   if(part==='drums'&&$('editorDrumInput').value==='audio'&&!getAudioDrumReady()){status('Connect your audio kit, finish its soundcheck and enable Use audio drums for play in Controllers / drums first.');return;}
   const offset=Number($('editorRecordOffset').value);if(!Number.isFinite(offset)||Math.abs(offset)>1000){status('Use an input timing adjustment between -1000 and 1000 ms.');return;}
   stop();freezeOwnWords();cancelLyricLookup();clearInstruction();if(playhead>=context.song.musicEnd)playhead=0;const generation=++recordGeneration;recordStarting=true;fields();
   try{
     if(ownWords())ownWordTake={model,before:lyricDraft,start:playhead,end:playhead,replace:$('editorRecordBase').value==='blank',stopped:false,acceptResults:true,committed:false,lyricsApplied:false,liveGuide:Lyrics.fromText('',{end:context.song.musicEnd}),review:{input:'sing',sungLyrics:true,recordedNotes:0,recordedWords:0,start:playhead,end:playhead},history:{kind:'sung-lyrics-take',beforeLyrics:lyricDraft,afterLyrics:lyricDraft,beforeTake:lastTake,afterTake:null,beforeTranscript:$('editorTranscript').value,afterTranscript:''}};
     else ownWordTake=null;
     // Start word capture in the tap itself for mobile engines that require
     // activation. The song clock stays null through audio setup/count-in.
     if(lyricsUI&&singing()&&$('editorRecognizeLyrics').checked){if(speechCapture?.ready)speechCapture.start(microphone.recognitionTrack||microphone.audioTrack,()=>recording&&transport?.audible?now():null,playhead,{microphone:microphone.profile==='phone',requireTrack:microphone.usb||microphone.profile==='gh-usb'});else $('editorSpeechStatus').textContent='Pitch notes are recording. Enable lyric recognition before the next take to capture words.';}
     const output=getAudioContext();
     if(part==='drums')$('editorRecordState').textContent='Preparing your drum sounds…';
     // Resume during the user gesture, then wait for saved-kit selection before
     // preparing all six sounds and scheduling the backing track/count-in.
     await Promise.all([output.context.resume(),part==='drums'?getDrumKitReady():null]);
     if(generation!==recordGeneration||!dialog.open)return;
     if(part==='drums')prepareRecordingDrums(output);if(singing()&&microphone?.playback==='speakers'){recordGain=output.context.createGain();recordGain.gain.value=.4;recordGain.connect(output.destination||output.context.destination);output.destination=recordGain;}transport=new P.Transport({...output,buffer:context.song.buffer,onEnded:()=>{finishTake('Song complete');draw();}});
     take=P.createTake({part,lanes,end:context.song.musicEnd,base:$('editorRecordBase').value==='draft'?model.notes:[],style:$('editorRecordStyle').value,offsetMs:offset,snap:Number($('editorSnap').value),pitchBase:Number($('editorVocalRange').value),rate:Number($('editorRate').value)});
     $('editorLoop').checked=false;$('editorView').value='highway';selected=-1;
     const started=await transport.start({offset:playhead,rate:Number($('editorRate').value),beats:Number($('editorRecordCountIn').value),beat:context.song.beat});
     if(generation!==recordGeneration||!dialog.open||!started)return;
     recordStarting=false;recording=true;playing=true;fields();onInputState();$('editorRecordState').textContent='Recording '+part+' · Play after the count-in. Stop recording to review your take.';status('RECORDING · Your inputs add notes at the hit line.');canvas.focus?.({preventScroll:true});canvas.scrollIntoView?.({block:'center',behavior:'smooth'});
     function tick(){if(!dialog.open||!recording)return;if(transport.context.state!=='running'){stop();status('Recording stopped because audio was suspended. Your draft is kept.');return;}if(now()+1e-7>=recordingEnd()){finishTake('Song complete');return;}$('editorRecordCount').textContent=take.count+' notes recorded';$('editorCaptureCount').textContent=take.count+' notes';$('editorCaptureLabel').textContent=transport.beatsRemaining?'Count in · '+transport.beatsRemaining:'Recording '+part;draw();frame=requestAnimationFrame(tick);}tick();
   }catch(error){if(generation!==recordGeneration)return;stopDrumFeedback();freezeOwnWords();ownWordTake=null;transport?.stop();transport=null;recordGain?.disconnect();recordGain=null;recordStarting=false;recording=false;take=null;playing=false;fields();onInputState();status('Recording could not start: '+error.message);}
 }
 function ensureMicrophone(){
   if(microphone)return microphone;
   microphone=new P.Microphone({onStatus:message=>{$('editorMicStatus').textContent=message;if(model)fields();},onLevel:level=>{if($('editorMicLevel'))$('editorMicLevel').value=level;},onDisconnect:()=>{if(recording||recordStarting)stop();freezeOwnWords();applyOwnWords();speechCapture?.dispose();if(model)fields();},onPitch:(pitch,at)=>{
     const label=pitch?P.pitchName(pitch.midi)+' · '+Math.round(pitch.confidence*100)+'%':'Waiting for a clear sung note';if(label!==lastMicPitch){lastMicPitch=label;$('editorMicStatus').textContent=label;}
     if(!dialog.open||!recording||!transport?.audible||!singing())return;
     const time=now()-Math.max(0,(performance.now()-at)/1000)*transport.rate;if(time<transport.offset)return;
     if(take.voice(pitch,time)){$('editorCaptureCount').textContent=take.count+' notes';$('editorRecordCount').textContent=take.count+' notes recorded';draw();}
   }});return microphone;
 }
 if(recordUI){
   $('editorMode').onchange=()=>{stop();selected=-1;configureRecording();fields();draw();status(recordMode()?'Choose Blank highway and Start recording to play your own notes.':'Edit your draft, or Play preview to check it.');};
   for(const id of ['editorRecordStyle','editorDrumInput','editorVocalRange','editorRecordBase'])$(id).onchange=()=>{configureRecording();fields();draw();};
   $('editorVocalInput').onchange=()=>{freezeOwnWords();ownWordTake=null;if(ownWords()){$('editorRecognizeLyrics').checked=true;$('editorShowLyrics').checked=true;$('editorSpeechStatus').textContent='Connect your microphone and enable lyric recognition, then sing any melody and words.';}configureRecording();fields();draw();};
   $('editorRecordStart').onclick=startTake;$('editorRecordStop').onclick=stopAndReviewTake;$('editorCaptureStop').onclick=stopAndReviewTake;
   if($('editorPreviewTake'))$('editorPreviewTake').onclick=previewLastTake;
   $('editorMicConnect').onclick=async()=>{const mic=ensureMicrophone(),ok=await mic.connect($('editorVocalMicDevice').value,{profile:$('editorMicProfile')?.value||'automatic',playback:$('editorMicPlayback')?.value||'headphones'});if(!dialog.open){mic.stop();return;}const selected=mic.deviceId||$('editorVocalMicDevice').value;$('editorVocalMicDevice').replaceChildren(new Option('Default microphone',''),...mic.devices.map(device=>new Option(device.name,device.id)));$('editorVocalMicDevice').value=selected;fields();if(ok&&lyricsUI&&$('editorRecognizeLyrics').checked)await prepareSpeech();};
   $('editorMicDisconnect').onclick=()=>{if(recording||recordStarting)stop();freezeOwnWords();applyOwnWords();microphone?.stop();speechCapture?.dispose();fields();};$('editorVocalMicDevice').onchange=()=>{freezeOwnWords();microphone?.stop('Input changed. Connect this microphone before recording.');speechCapture?.dispose();fields();};
   for(const id of ['editorMicProfile','editorMicPlayback'])if($(id))$(id).onchange=()=>{freezeOwnWords();if(id==='editorMicProfile'){$('editorVocalMicDevice').value='';if($('editorMicProfile').value==='phone'&&$('editorMicPlayback'))$('editorMicPlayback').value='speakers';}microphone?.stop('Microphone setup changed. Tap Connect microphone to use it.');speechCapture?.dispose();fields();};
   dialog.addEventListener('keyup',event=>{const action=recordKey(event);if(!action||!recording||['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName))return;event.preventDefault();event.stopPropagation();recordInput(action,false,'key:'+event.code,{source:'keys',eventTime:event.timeStamp});});
   root.addEventListener('blur',()=>{if(dialog.open&&(recording||recordStarting||playing))stop();});
   document.addEventListener?.('visibilitychange',()=>{if(dialog.open&&document.hidden){stop();freezeOwnWords();applyOwnWords();microphone?.stop('Microphone off while Riffbound is in the background.');speechCapture?.dispose();if(model)fields();}});
 }
 function recordKey(event){const lane=['KeyD','KeyF','KeyJ','KeyK','KeyL'].indexOf(event.code);if(lane>=0)return 'lane'+lane;if(['Space','Enter'].includes(event.code))return part==='drums'?'kick':['guitar','bass'].includes(part)?'strum':null;return null;}
 canvas.addEventListener('pointerdown',event=>safe(()=>{
   if(recordMode())return;
   if(busy)return;const tool=$('editorTool').value,live=playing&&tool==='select'&&$('editorLiveDrag').checked;
   if(playing&&!live)stop();const i=hit(event);
   if(tool==='delete'){if(i>=0){model.remove(i);selected=-1;changed();}return;}
   if(tool==='add'){addAt(position(event));return;}
   selected=i;drag=i>=0?{index:i,x:event.clientX,y:event.clientY,point:coordinates(event),moved:false}:null;
   canvas.setPointerCapture(event.pointerId);fields();draw();if(live&&i>=0)status('LIVE MOVE · Drag the note and release at its new lane/time. The song keeps playing.');
 }));
 canvas.addEventListener('pointermove',event=>{if(!drag||busy)return;drag.point=coordinates(event);drag.moved=Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>4;draw();});
 canvas.addEventListener('pointerup',event=>safe(()=>{
   const held=drag;drag=null;
   if(held&&Math.hypot(event.clientX-held.x,event.clientY-held.y)>4){const drop=position(event);if(part==='drums'&&model.notes[held.index].lane===5)drop.lane=5;const {lane,time}=drop;model.update(held.index,{lane,time});changed();status('Moved note to '+time.toFixed(3)+'s'+(playing?' · Preview is still playing.':'')+' Undo can restore it. Save edits when ready.');}else draw();
 }));
 canvas.addEventListener('pointercancel',()=>{drag=null;draw();});
 function clearInstruction(){instructionPlan=null;$('editorApplyInstruction').disabled=true;$('editorInstructionReview').textContent='';}
 $('editorInstruction').oninput=clearInstruction;
 $('editorReviewInstruction').onclick=()=>safe(()=>{
   stop();clearInstruction();const windowRange=range(),candidate=root.RiffChartInstructions.plan($('editorInstruction').value,{notes:model.notes,part,lanes,selected,from:windowRange[0],to:windowRange[1],beat:context.song.beat,end:context.song.musicEnd});
   // Validate the whole edit atomically before offering it for review.
   const trial=createModel(model.notes,{end:context.song.musicEnd,lanes,drums:part==='drums',four:part==='drums'&&!lanes.includes(4)});trial.batch(candidate.operations);
   instructionPlan={...candidate,model,revision:model.revision,selected};
   $('editorInstructionReview').textContent=part.toUpperCase()+' · '+level+' only. '+candidate.scope+'\n'+candidate.details.join('\n')+(candidate.timingHint?'\n'+candidate.timingHint:'');
   fields();status('Review the proposed changes below. Nothing has changed yet.');
 });
 $('editorApplyInstruction').onclick=()=>safe(()=>{
   if(!instructionPlan||instructionPlan.model!==model||instructionPlan.revision!==model.revision||instructionPlan.selected!==selected)throw Error('The chart or selection changed. Review the instruction again.');
   stop();const plan=instructionPlan;model.batch(plan.operations);selected=-1;drag=null;instructionPlan=null;changed();$('editorInstructionReview').textContent='Applied to your draft. Use Play preview to check it. Undo reverses this whole instruction.';status('Instruction applied · Preview the draft, then Save edits when it is right.');
 });
 $('editorPlace').onclick=()=>safe(armPlacement);
 $('editorSelectMode').onclick=()=>{if(!playing||!$('editorLiveDrag').checked)stop();$('editorTool').value='select';drag=null;draw();status('SELECT MODE · Grab a note and drag it. With live moving on, the preview keeps playing.');};
 $('editorTool').onchange=()=>{if($('editorTool').value==='add')armPlacement();else{stop();drag=null;draw();status($('editorTool').value==='delete'?'DELETE MODE · Click a note to remove it.':'SELECT MODE · Click a note to edit.');}};
 function readNote(){if($('editorTime').value.trim()==='')throw Error('Enter a note time or use Add note on highway.');return {lane:Number($('editorLane').value),time:Number($('editorTime').value),duration:part==='drums'?0:Number($('editorDuration').value)};}
 $('editorAddAtTime').onclick=()=>safe(()=>{const n=readNote();stop();addAt(n);});
 $('editorUpdate').onclick=()=>safe(()=>{const n=readNote();stop();if(selected<0){armPlacement();return;}model.update(selected,n);changed();});
 $('editorDelete').onclick=()=>safe(()=>{stop();model.remove(selected);selected=-1;changed();});
 for(const direction of [-1,1])$('editorNudge'+(direction<0?'Earlier':'Later')).onclick=()=>safe(()=>{stop();const n=model.notes[selected];if(!n)throw Error('Select a note first.');model.update(selected,{time:Math.round((n.time+direction*.01)*1000)/1000});changed();});
 for(const action of ['Undo','Redo'])$('editor'+action).onclick=()=>{
   if(busy||recording||recordStarting||wordFinalizing)return;stop();freezeOwnWords();ownWordTake=null;const history=model[action.toLowerCase()]();
   if(history?.kind==='sung-lyrics-take'){
     const key=action==='Undo'?'before':'after';lyricDraft=history[key+'Lyrics'];lastTake=history[key+'Take'];$('editorTranscript').value=history[key+'Transcript'];$('editorTranscriptPanel').hidden=!$('editorTranscript').value;$('editorHeardWords').textContent='';lyricsDirty=true;showLyricDraft();
   }
   selected=-1;changed();if(history?.kind==='sung-lyrics-take')status(action+' · Your sung notes and words changed together. Preview, then Save edits when ready.');
 };
 $('editorStart').oninput=()=>{seek(start());selected=-1;fields();draw();};
 $('editorCursor').oninput=()=>seek(Number($('editorCursor').value));
 $('editorView').onchange=()=>{stop();draw();};
 $('editorRestartSection').onclick=()=>seek(start());
 for(const direction of [-1,1])$('editorStep'+(direction<0?'Back':'Forward')).onclick=()=>seek(now()+direction*.1);$('editorSpan').onchange=()=>{stop();draw();};$('editorJump').onclick=()=>{const value=Number($('editorJumpTime').value);if(!Number.isFinite(value))return;$('editorStart').value=String(Math.max(0,Math.min(context.song.musicEnd,value)));seek(value);fields();};
 $('editorPart').onchange=fillLevels;$('editorLevel').onchange=load;
 function finishTakePreview(){const finish=takePreviewRange?.end;stop();if(Number.isFinite(finish)){playhead=finish;if(audio)audio.currentTime=finish;$('editorCursor').value=String(finish);fields();draw();status('Take preview finished · Choose Preview last take to replay, or Add to setlist to keep the song.');}}
 async function playPreview({takeRange=null}={}){if(playing){stop();if(selected<0)fields();return;}const generation=++previewGeneration;takePreviewRange=takeRange;const repeat=()=>!takePreviewRange&&$('editorLoop').checked;try{
 const bufferedDrums=part==='drums'&&sampledDrumsOn()&&context.song.buffer&&getAudioContext&&P;
 if(!bufferedDrums&&context.song.audioBlob&&!audio){sourceUrl=URL.createObjectURL(context.song.audioBlob);audio=new Audio(sourceUrl);audio.onended=()=>{if(playing){if(takePreviewRange)finishTakePreview();else stop();}};}
 if(repeat()){if(playhead<start()||playhead>=end())playhead=start();}else if(playhead>=context.song.musicEnd)playhead=0;visualAnchor=playhead;visualStarted=performance.now();
 if(bufferedDrums){
   audio?.pause();const output=getAudioContext();await Promise.all([output.context.resume(),getDrumKitReady()]);if(generation!==previewGeneration||!dialog.open)return;
   copyDrumSamples();prepareDrumPlayer(output);
   const session=new P.Transport({...output,buffer:context.song.buffer,onEnded:()=>{if(playing&&previewTransport===session&&!repeat()){if(takePreviewRange)finishTakePreview();else stop();}}});previewTransport=session;
   const started=await session.start({offset:playhead,rate:Number($('editorRate').value),beats:0});if(!started||generation!==previewGeneration){session.stop();if(previewTransport===session)previewTransport=null;return;}
 }else{
   if(audio){audio.currentTime=playhead;audio.playbackRate=Number($('editorRate').value);await audio.play();if(generation!==previewGeneration){audio?.pause();return;}}
   if(part==='drums'&&sampledDrumsOn()){copyDrumSamples();const output=getAudioContext();await output.context.resume();if(generation!==previewGeneration)return;prepareDrumPlayer(output);}
 }previewDrumAt=playhead-.00001;
 playing=true;customDrumFields();$('editorTool').value='select';visualStarted=performance.now();status(takePreviewRange?'LAST TAKE PREVIEW · Your recorded section is playing. Your draft is kept until Save edits.':(repeat()?'SECTION REPEAT':'FULL SONG PREVIEW')+' · Grab and drag notes while the song plays. Pause if you want more time.');$('editorListen').textContent='Ⅱ Pause preview';refreshTakeReview();if(!audio&&!previewTransport)status('Chart-only visual preview · attach matching audio to hear this song.');
 async function tick(){if(!dialog.open||!playing||generation!==previewGeneration)return;const limit=takePreviewRange?.end??(repeat()?end():context.song.musicEnd);if(now()>=limit){if(takePreviewRange){finishTakePreview();return;}if(repeat()){if(drag){drag=null;status('Section looped; unfinished move cancelled. Grab the note again on this pass.');}playhead=start();visualAnchor=start();visualStarted=performance.now();drumSoundPlayer?.stop();previewDrumAt=playhead-.00001;if(previewTransport){try{await previewTransport.start({offset:playhead,rate:Number($('editorRate').value),beats:0});}catch(e){stop();status('Audio preview could not restart: '+e.message);return;}if(!playing||generation!==previewGeneration)return;}else if(audio)audio.currentTime=start();}else{stop();return;}}previewDrumSounds(now());if(!highway()&&!repeat()&&(now()<start()||now()>end()))$('editorStart').value=String(Math.floor(now()/span())*span());draw();frame=requestAnimationFrame(tick);}tick();
 }catch(e){stop();status('Audio preview could not start: '+e.message);}}
 $('editorListen').onclick=()=>playPreview();
 $('editorRate').onchange=()=>{const position=now();if(previewTransport&&playing){const takeRange=takePreviewRange;stop();playhead=position;return playPreview({takeRange});}if(audio)audio.playbackRate=Number($('editorRate').value);visualAnchor=position;visualStarted=performance.now();};
 async function saveEdits({addToSetlist=false,separateChart=false}={}){
   if(busy||!model||recording||recordStarting||separateChart&&(!dirty||!model.notes.length)||addToSetlist&&!separateChart&&(!lastTake||!model.notes.length))return;stop();
   if(wordFinalizing){status('Finishing your sung words. Review them, then Save edits or Add to setlist.');return;}
   freezeOwnWords();applyOwnWords();busy=true;dialog.inert=true;fields();let saved;
   try{saved=await apply({owner:context.song,part,level,notes:model.sorted(),recorded:lastTake,...(part==='drums'?{songDrumSounds:drumSoundSettings(),customDrumSounds:customDrumSettings()}:{}),...(addToSetlist?{addToSetlist:true}:{}),...(separateChart?{separateChart:true,copyTitle:$('editorCopyTitle')?.value}:{}),...(lyricsUI&&part==='vocals'&&lyricsDirty?{lyrics:lyricDraft}:{})});context.song=saved;dirty=false;lyricsDirty=false;status(separateChart?'Separate chart saved. Your original chart is unchanged.':'Saved to this device. Play this difficulty in Riffbound or export a Riffpack backup.');}
   catch(e){status((separateChart?'Could not save separate chart: ':addToSetlist?'Could not add to setlist: ':'Could not save edits: ')+e.message+' Your edits are still open.');}
   finally{busy=false;dialog.inert=false;fields();}
   if(saved&&addToSetlist){close();onAddedToSetlist(saved);}
 }
 $('editorSave').onclick=()=>saveEdits();
 if($('editorAddToSetlist'))$('editorAddToSetlist').onclick=()=>saveEdits({addToSetlist:true});
 for(const id of ['editorSaveCopy','editorSaveTakeCopy'])if($(id))$(id).onclick=()=>saveEdits({addToSetlist:true,separateChart:true});
 $('editorExport').onclick=()=>{if(dirty||busy)return;close();exportBackup();};
 function close(){if(busy)return;stop();if((dirty||wordFinalizing)&&!root.confirm('Discard unsaved chart edits?'))return;freezeOwnWords();ownWordTake=null;microphone?.stop();speechCapture?.dispose();cancelLyricLookup();dialog.close();onInputState();drumSoundPlayer?.dispose();drumFeedbackPlayer?.dispose();customPreviewPlayer?.dispose();customPreviewPlayer=null;drumSoundPlayer=null;drumFeedbackPlayer=null;drumSoundOutput=null;drumSoundLoaded=null;drumAudioSource=null;drumAudioHits=[];drumAudioFilename='';if(audio){audio.src='';audio=null;}if(sourceUrl){URL.revokeObjectURL(sourceUrl);sourceUrl='';}model=null;}
 root.addEventListener('beforeunload',event=>{if(dialog.open&&(dirty||recording||recordStarting||wordFinalizing)){event.preventDefault();event.returnValue='';}});
 $('editorClose').onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('keydown',e=>{if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;if(recordUI&&(recording||recordStarting)){if(e.target.tagName==='BUTTON'&&['Space','Enter'].includes(e.code))return;if(e.code==='Escape'){e.preventDefault();e.stopPropagation();stop();return;}const action=recordKey(e);if(action){e.preventDefault();e.stopPropagation();if(!e.repeat)recordInput(action,true,'key:'+e.code,{source:'keys',eventTime:e.timeStamp});}return;}if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();if(selected>=0&&!busy)$('editorDelete').click();}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$('editor'+(e.shiftKey?'Redo':'Undo')).click();}});
 return {get recording(){return dialog.open&&recording;},get inputContext(){return dialog.open&&(recording||recordStarting)?part==='drums'?(lanes.length===5?'drums-four':'drums-five'):'frets':null;},get part(){return part;},get acceptsAudioDrums(){return dialog.open&&recording&&part==='drums'&&$('editorDrumInput').value==='audio';},input:recordInput,suspend(message){stop();if(message)status(message);},open({mode='edit'}={}){context=getContext();if(!context?.song)return;dirty=false;playhead=0;if(recordUI){$('editorMode').value=mode==='record'?'record':'edit';$('editorRecordBase').value='blank';$('editorRecordStyle').value=context.song.quality?.guitarPlayStyle||context.playStyle||'tap';$('editorDrumInput').value||= 'pads';$('editorVocalInput').value||= 'keys';$('editorVocalRange').value||= '48';$('editorRecordCountIn').value||= '4';$('editorRecordOffset').value||= '0';}$('editorLoop').checked=false;$('editorCursor').max=String(context.song.musicEnd);$('editorCursor').value=String(playhead);$('editorTitle').textContent='Edit chart · '+context.song.title;$('editorPart').replaceChildren(...(recordUI?['guitar','drums','bass','vocals']:Object.keys(context.song.charts)).map(p=>new Option(p[0].toUpperCase()+p.slice(1)+(context.song.charts[p]?'':' · new chart'),p)));$('editorPart').value=context.instrument;$('editorStart').max=String(context.song.musicEnd);$('editorStart').value='0';$('editorJumpTime').max=String(context.song.musicEnd);fillLevels();dialog.showModal();onInputState();draw();}};
}
const api={createModel,highwayPoint,highwayTime,mount};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffChartEditor=api;
})(typeof window!=='undefined'?window:globalThis);
