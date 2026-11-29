// Public RhythmVerse catalogs. No official YARG-only setlist downloads.
export const PARTS=['guitar','bass','drums','vocals'];
export const key=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const clean=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/[\x00-\x1f]/g,' ').slice(0,180).trim();
export function normalizeRow(raw,title,artist){
 const d=raw?.data||{},f=raw?.file||{},name=clean(f.file_title||d.title),band=clean(f.file_artist||d.artist),id=String(f.file_id||'');
 if(key(name)!==key(title)||key(band)!==key(artist)||!/^[\w.-]{1,80}$/.test(id)||Number(f.deleted)===1||Number(f.retired)===1||Number(f.destroyed)===1)return null;
 const parts=PARTS.filter(p=>{const levels=f.difficulties?.[p];return !!levels&&['e','m','h','x','all'].some(l=>levels[l]===1||levels[l]==='1')||Number(f['diff_'+p])>0;});
 if(f.vocals_lyrics_only===1||f.vocals_lyrics_only==='1')parts.splice(parts.indexOf('vocals'),parts.includes('vocals')?1:0);
 const source=clean(f.gamesource||f.source),format=clean(f.gameformat),official=/yarg.*(?:official|setlist)|official.*yarg/i.test(source+' '+clean(f.pack_name));
 const fullBand=parts.length===4&&!official;
 let download=null;try{const u=new URL(f.download_url,'https://rhythmverse.co');if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!/%(?:2f|5c)/i.test(u.pathname)&&((u.hostname==='rhythmverse.co'&&/^\/download_file\/[\w-]+\/[\w.-]+\/[^/?#]+$/.test(u.pathname))||(u.hostname==='files.enchor.us'&&/^\/[a-f0-9]{32}\.sng$/.test(u.pathname))))download=u.href;}catch{}
 const filename=String(f.file_name||''),supported=!!download&&/\.(zip|sng)$/i.test(new URL(download).pathname+'')&&!/\.yargsng$/i.test(filename)&&['ch','ps'].includes(format);
 return {id,title:name,artist:band,parts,fullBand,format,source:'RhythmVerse · '+(format==='ch'?'Clone Hero community':format==='ps'?'Phase Shift community':'YARG-compatible community'),page:'https://rhythmverse.co/download/'+encodeURIComponent(id),download,automatic:fullBand&&supported,reason:official?'The official YARG setlist is licensed for YARG only.':!fullBand?'This file does not list all four authored instruments.':!supported?'Download and convert this package to an unencrypted ZIP or SNG containing pitched vocal MIDI, then import it.':'Ready to import; actual instrument tracks will be checked.'};
}
export async function bounded(response,limit,signal){
 const reader=response.body?.getReader();if(!reader)throw Error('Streaming response unavailable.');let size=0;const chunks=[];
 try{while(true){if(signal?.aborted)throw Error('Canceled');const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit)throw Error('Catalog response exceeded its size limit.');chunks.push(r.value);}const bytes=new Uint8Array(size);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length;}return bytes;}finally{await reader.cancel().catch(()=>{});}
}
export async function search({title,artist},fetcher=fetch,signal){
 if(!title||!artist||title.length>160||artist.length>160)throw Error('Enter a title and artist, up to 160 characters each.');
 const rows=[],errors=[];let blocked=false;
 for(const system of ['ch','ps','yarg']){
  if(signal?.aborted)throw Error('Canceled');
  try{
   for(let page=1;page<=2;page++){
   const response=await fetcher('https://rhythmverse.co/api/'+system+'/songfiles/search/live',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({text:title,fullband:'1',data_type:'full',records:'50',page:String(page)}),signal,redirect:'manual'});
   if(!response.ok){if([401,403,429].includes(response.status)){blocked=true;throw Error('RhythmVerse access unavailable (HTTP '+response.status+').');}throw Error('Catalog request failed (HTTP '+response.status+').');}
   const json=JSON.parse(new TextDecoder().decode(await bounded(response,4*1024*1024,signal)));
   if(json.status!=='success'||!json.data)throw Error('Catalog returned an unsupported response.');
   for(const raw of Array.isArray(json.data.songs)?json.data.songs:[]){const row=normalizeRow(raw,title,artist);if(row&&!rows.some(r=>r.id===row.id))rows.push(row);}
   if(rows.some(r=>r.fullBand)||Number(json.data.records?.total_filtered||0)<=page*50)break;
   }
  }catch(error){if(signal?.aborted)throw error;errors.push(String(error.message));if(blocked)break;}
 }
 rows.sort((a,b)=>Number(b.automatic)-Number(a.automatic)||Number(b.fullBand)-Number(a.fullBand));
 return {rows:rows.slice(0,12),errors,limited:true,message:'Searched bounded RhythmVerse Clone Hero, Phase Shift and YARG-compatible community results. Official YARG-only setlists are excluded.'};
}
export async function searchResponse(request,fetcher=fetch){
 const u=new URL(request.url),title=u.searchParams.get('title')||'',artist=u.searchParams.get('artist')||'';
 const controller=new AbortController(),abort=()=>controller.abort();request.signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,35000);
 try{return Response.json(await search({title,artist},fetcher,controller.signal),{headers:{'Cache-Control':'public, max-age=300'}});}catch(error){return Response.json({error:error.message},{status:400});}finally{clearTimeout(timer);request.signal.removeEventListener('abort',abort);}
}
export async function packageResponse(request,fetcher=fetch){
 const u=new URL(request.url),identity={title:u.searchParams.get('title')||'',artist:u.searchParams.get('artist')||''},id=u.searchParams.get('id')||'';
 const controller=new AbortController(),abort=()=>controller.abort();request.signal.addEventListener('abort',abort,{once:true});let timer=setTimeout(abort,90000);
 try{
  const result=await search(identity,fetcher,controller.signal),row=result.rows.find(r=>r.id===id&&r.automatic);if(!row)throw Error('No compatible full-band download was verified for this file.');
  // Only the exact first-party URL returned by this fresh catalog search.
  const response=await fetcher(row.download,{signal:controller.signal,redirect:'manual',credentials:'omit'});
  if(!response.ok||response.status>=300){await response.body?.cancel();throw Error('The selected host requires a manual download (HTTP '+response.status+').');}
  if(Number(response.headers.get('Content-Length'))>96*1024*1024){await response.body?.cancel();throw Error('Package exceeds the 96 MB limit.');}
  let bytes=0;const reader=response.body.getReader();
  const stream=new ReadableStream({async pull(c){try{const r=await reader.read();if(r.done){clearTimeout(timer);request.signal.removeEventListener('abort',abort);c.close();return;}bytes+=r.value.length;if(bytes>96*1024*1024)throw Error('Package exceeds the 96 MB limit.');c.enqueue(r.value);}catch(error){clearTimeout(timer);controller.abort();await reader.cancel().catch(()=>{});c.error(error);}},cancel(){clearTimeout(timer);controller.abort();return reader.cancel();}});
  return new Response(stream,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch(error){clearTimeout(timer);request.signal.removeEventListener('abort',abort);return Response.json({error:error.message},{status:422});}
}
