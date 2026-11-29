/* Same-origin catalog service: only complete authored community packages. */
(function(root){
 'use strict';const node=typeof module!=='undefined'&&module.exports,P=node?require('./full-band-packages.js'):root.RiffFullBandPackages;
 const key=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 async function bytes(response,limit,signal){let size=0;const reader=response.body.getReader(),chunks=[];try{while(true){if(signal?.aborted)throw Error('Canceled');const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit)throw Error('Source response exceeds its limit.');chunks.push(r.value);}const b=new Uint8Array(size);let p=0;for(const c of chunks){b.set(c,p);p+=c.length;}return b;}finally{await reader.cancel().catch(()=>{});}}
 async function fill(found,{title,artist,parts,chartOnly=false,packageSource=null,enabled=true,fetcher=root.fetch?.bind(root),signal,onProgress=()=>{},onResults=()=>{},duration,alignAudio}={}){
  if(!enabled||packageSource||!fetcher||!title||!artist||parts.every(p=>found.charts?.[p]))return found;
  let rows=[],issues=[];
  try{
   onProgress('Checking RhythmVerse and YARG-compatible full-band community charts…');
   const query=new URLSearchParams({title,artist}),response=await fetcher('/api/band-search?'+query,{signal,credentials:'same-origin'});
   if(!response.ok)throw Error('Full-band catalog lookup is unavailable.');const result=JSON.parse(new TextDecoder().decode(await bytes(response,512*1024,signal)));
   rows=(Array.isArray(result.rows)?result.rows:[]).filter(r=>key(r.title)===key(title)&&key(r.artist)===key(artist)&&r.fullBand&&['guitar','bass','drums','vocals'].every(p=>r.parts?.includes(p))).slice(0,12);issues=result.errors||[];onResults(rows,result.message||'');
   for(const row of rows.filter(r=>r.automatic).slice(0,2)){
    if(!/^[\w.-]{1,80}$/.test(row.id))continue;
    try{
     onProgress('Downloading the full-band community package…');const r=await fetcher('/api/band-package?'+new URLSearchParams({title,artist,id:row.id}),{signal,credentials:'same-origin'});
     if(!r.ok){const error=await r.json().catch(()=>({}));throw Error(error.error||'This package needs manual download.');}
     const data=await bytes(r,96*1024*1024,signal),file=new Blob([data]),downloaded=await P.openFile(file,signal);downloaded.container.sourcePage=/^https:\/\/rhythmverse\.co\/download\/[\w.%-]+$/.test(row.page||'')?row.page:null;
     if(key(downloaded.metadata.name)!==key(title)||key(downloaded.metadata.artist)!==key(artist))throw Error('Downloaded package identity did not match.');
     const C=node?require('./community-charts.js'):root.RiffCommunityCharts;
     const verified=await C.lookup({title,artist,parts,chartOnly,includeAudio:chartOnly,packageSource:downloaded,enabled:true,signal,fetcher,duration,alignAudio,requireAudioMatch:!chartOnly,checkDrums:true,onProgress});
     if(parts.every(p=>verified.charts?.[p]?.expert?.length))return {...verified,fullBandSource:{provider:row.source,parts:['guitar','bass','drums','vocals'],actualTracksChecked:true},message:verified.message+' Full-band source: '+row.source+'.'};
     issues.push('A full-band package was found but its requested parts did not match this recording.');
    }catch(error){if(signal?.aborted)throw error;issues.push(error.message);}
   }
  }catch(error){if(signal?.aborted)throw error;issues.push(error.message);onResults(rows,error.message);}
  const detail=rows.length?'RhythmVerse lists '+rows.length+' full-band match(es). Use the source links for packages requiring manual download/conversion.':'No compatible full-band community package was imported from RhythmVerse / YARG-compatible results.';
  return {...found,fullBandSourceCheck:{rows:rows.map(r=>({title:r.title,artist:r.artist,page:r.page,reason:r.reason})),issues},message:[found.message,detail,...issues.slice(0,2)].filter(Boolean).join(' ')};
 }
 const api={fill};if(node)module.exports=api;else root.RiffFullBandSources=api;
})(typeof window!=='undefined'?window:globalThis);
