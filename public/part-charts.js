/* Each chart job owns one instrument and its own mutable data. */
(function(root){
  'use strict';
  const PARTS=['guitar','drums','bass','vocals'];
  const MAPS=['imports','communityReferences','chartTimings','chartAdjustments','timingReviews','recordingReviews','audioReviews','mixAnalysis','sources','methods','unavailable'];
  const clone=value=>JSON.parse(JSON.stringify(value));
  function only(map,parts){
    return Object.fromEntries(parts.filter(part=>PARTS.includes(part)&&map?.[part]!==undefined).map(part=>[part,clone(map[part])]));
  }
  function setlist(demos,saved,selectedId){
    const normalize=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’'`]/g,'').replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const identity=track=>({title:normalize(track.title?.replace(/\s+[—–-]\s+(?:guitar|drums|bass|vocals)$/i,'')),artist:normalize(track.artist||track.quality?.lookupIdentity?.artist||track.quality?.chartArtist||track.quality?.publicDemo?.artist||Object.values(track.quality?.communityReferences||{}).find(r=>r?.artist)?.artist)});
    const groups=[],savedIds=new Set(saved.map(t=>t.id));
    const rank=t=>(t.id===selectedId?1000:0)+(savedIds.has(t.id)?100:0)+(t.chartOnly?0:10)+Object.keys(t.charts||{}).length;
    for(const track of [...demos,...saved]){
      const id=identity(track),group=groups.find(g=>g.track.id===track.id||!track.quality?.chartCopy&&!g.track.quality?.chartCopy&&id.title&&g.identity.title===id.title&&(!id.artist||!g.identity.artist||id.artist===g.identity.artist));
      if(!group){groups.push({track,identity:id});continue;}
      if(rank(track)>rank(group.track))group.track=track;
      if(!group.identity.artist&&id.artist)group.identity.artist=id.artist;
    }
    return groups.map(g=>g.track);
  }
  function lighterGuitar(levels){
    return Object.fromEntries(Object.entries(levels).map(([level,notes])=>{
      const windows=new Map();for(const n of notes){const key=Math.floor(n.time/8);if(!windows.has(key))windows.set(key,[]);windows.get(key).push(n);}
      const selected=[];
      for(const block of windows.values()){
        const groups=[];for(const n of block){let g=groups[groups.length-1];if(!g||g[0].time!==n.time){g=[];groups.push(g);}g.push(n);}
        const keep=new Set(groups.filter(g=>g.length>1)),counts=new Map();for(const n of block)counts.set(n.lane,(counts.get(n.lane)||0)+1);
        for(const lane of counts.keys())if(![...keep].some(g=>g.some(n=>n.lane===lane))){const choices=groups.filter(g=>g.some(n=>n.lane===lane));keep.add(choices[Math.floor(choices.length/2)]);}
        let size=[...keep].reduce((sum,g)=>sum+g.length,0);const budget=Math.ceil(block.length*.65);
        while(size<budget&&keep.size<groups.length){
          let best,score=-Infinity;
          for(let i=0;i<groups.length;i++){const g=groups[i];if(keep.has(g))continue;
            const spacing=keep.size?Math.min(...[...keep].map(k=>Math.abs(g[0].time-k[0].time))):1;
            const rarity=g.reduce((sum,n)=>sum+1/counts.get(n.lane),0),velocity=Math.max(...g.map(n=>n.velocity||.5));
            const previous=groups[i-1],change=previous&&!previous.some(n=>g.some(m=>m.lane===n.lane)),value=spacing*(change?1.12:1)+rarity*.08+velocity*.015;
            if(value>score){score=value;best=g;}
          }if(!best)break;keep.add(best);size+=best.length;
        }
        selected.push(...groups.filter(g=>keep.has(g)).flat());
      }
      return [level,selected.map((n,id)=>({...n,id}))];
    }));
  }
  function original(result,identity={}){
    const charts=clone(result.charts),before=charts.guitar;
    if(before)charts.guitar=lighterGuitar(before);
    return {...result,charts,quality:{...result.quality,lookupIdentity:identity,originalSong:{policy:'isolated-own-instrument-v1',estimated:true,availableParts:Object.keys(charts),guitarDensity:before?{policy:'phrase-color-preserving-thinning-v1',targetFraction:.65,timestampsUnchanged:true,chordsPreserved:true,counts:Object.fromEntries(Object.keys(before).map(l=>[l,{before:before[l].length,after:charts.guitar[l].length}]))}:null}}};
  }
  function fromAudio(result,identity={},recordingId){
    const parts=Object.keys(result.charts||{}).filter(part=>PARTS.includes(part)),quality={...result.quality};
    // Generated parts must not inherit downloaded-chart provenance or timing.
    for(const key of ['imports','communityReferences','chartTimings','chartAdjustments','timingReviews','recordingReviews'])quality[key]={};
    for(const key of ['scoreReview','scoreRevision','scoreReference','preserveEasyMedium','onlineLookup','fullBandSource','fullBandSourceCheck','sheetMusic','chartTiming'])delete quality[key];
    quality.lookupIdentity={title:String(identity.title||''),artist:String(identity.artist||'')};
    quality.audioCharting={policy:'audio-only-v1',parts,reference:'lane-and-difficulty-conventions-only',estimated:true};
    quality.audioReviews=Object.fromEntries(parts.map(part=>[part,{...quality.audioReviews?.[part],chartOrigin:'audio-only-v1',estimated:true,timingVerified:false,recordingId}]));
    quality.sources=Object.fromEntries(parts.map(part=>[part,quality.audioReviews[part].separation?'Estimate from AI-separated '+part+' audio':'Estimate from uploaded '+part+' audio']));
    quality.methods=Object.fromEntries(parts.map(part=>[part,quality.methods?.[part]||quality.method||'Own-instrument audio analysis']));
    return {...result,quality};
  }
  function reviewQuality(quality){
    const audioReviews={...quality?.audioReviews},timingReviews={...quality?.timingReviews};
    for(const part of PARTS){
      const review=audioReviews[part];
      // Older Whole song imports may have reused Guitar waveform verification.
      // Preserve saved notes/offsets, but do not advertise another part as proven.
      if(review?.policy==='authored-recording-alignment-v1'&&review.timingVerified&&review.referenceInstrument!==part){
        audioReviews[part]={...review,timingVerified:false};
        timingReviews[part]={status:'uncertain',suggestedMs:null,message:'This part’s timing was checked using another instrument. Preview it or find its own authored chart.'};
      }
    }
    return {...quality,audioReviews,timingReviews};
  }
  function lookup(result,parts){
    const accepted=[],issues={...result?.issues};
    for(const part of parts.filter(p=>PARTS.includes(p))){
      const levels=result?.charts?.[part];if(!levels)continue;
      const owners=[result.imports?.[part]?.sourcePart,result.references?.[part]?.part].filter(Boolean);
      try{
        if(owners.some(owner=>owner!==part))throw Error('The source belongs to another instrument, not '+part+'.');
        isolate({instrument:part,charts:{[part]:levels}},part);
        if(!levels.expert.length)throw Error('No playable '+part+' notes were found.');
        accepted.push(part);
      }catch(error){issues[part]='Rejected '+part+' chart: '+error.message;}
    }
    const safe={...result,charts:only(result?.charts,accepted),issues};
    if(!accepted.includes('vocals'))delete safe.vocalLyrics;
    for(const key of ['imports','references','sources','timings','recordingReviews'])safe[key]=only(result?.[key],accepted);
    // Audio may still belong to the song even when none of its charts qualify.
    return safe;
  }
  function isolate(result,part){
    if(!PARTS.includes(part)||!result||result.instrument!==undefined&&result.instrument!==part)throw Error('The analysis returned a different instrument. Its chart was not applied.');
    if(!result.charts?.[part]||!Array.isArray(result.charts[part].expert))throw Error('No independent '+part+' chart was returned. Other instrument charts were not used.');
    if(part==='drums'&&Object.values(result.charts.drums).some(notes=>Array.isArray(notes)&&notes.some(n=>n.pitch!==undefined||n.duration>0)))throw Error('The analysis returned pitched or sustained notes for Drums. Its chart was not applied.');
    const quality={...result.quality};
    for(const key of MAPS)quality[key]=only(quality[key],[part]);
    if(part!=='drums')for(const key of ['preserveEasyMedium','scoreReview','scoreRevision','scoreReference','tomEvidencePolicy'])delete quality[key];
    return {...result,instrument:part,charts:{[part]:clone(result.charts[part])},quality};
  }
  const api={only,isolate,lookup,reviewQuality,setlist,lighterGuitar,original,fromAudio};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffPartCharts=api;
})(typeof window!=='undefined'?window:globalThis);
