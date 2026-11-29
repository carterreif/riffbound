const key=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export async function lyricsResponse(request,fetcher=fetch){
  const url=new URL(request.url),title=(url.searchParams.get('title')||'').trim(),artist=(url.searchParams.get('artist')||'').trim(),duration=Number(url.searchParams.get('duration'));
  if(!title||!artist||title.length>200||artist.length>200||!Number.isFinite(duration)||duration<1||duration>900)return Response.json({error:'Enter this song’s title and artist, and use a song up to 15 minutes long.'},{status:400});
  const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,12000);request.signal.addEventListener('abort',abort,{once:true});if(request.signal.aborted)abort();
  try{
    const query=new URLSearchParams({track_name:title,artist_name:artist,duration:String(duration)});
    const response=await fetcher('https://lrclib.net/api/get?'+query,{signal:controller.signal,redirect:'manual',headers:{Accept:'application/json'}});
    if(response.status===404)return Response.json({error:'No lyrics matched this song and recording length. Paste your own lyrics or an LRC file’s text below.'},{status:404});
    if(!response.ok)return Response.json({error:'The lyrics service is unavailable. Try later or paste lyrics.',...(response.status===429?{retryAfter:response.headers.get('Retry-After')||'60'}:{})},{status:response.status===429?429:502,headers:response.status===429?{'Retry-After':response.headers.get('Retry-After')||'60'}:{}});
    if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('Unsupported lyrics response.');
    const reader=response.body?.getReader();if(!reader)throw Error('No lyrics response.');let length=0,parts=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>128000)throw Error('The lyrics response is too large.');parts.push(value);}}finally{await reader.cancel().catch(()=>{});}
    const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}const found=JSON.parse(new TextDecoder().decode(bytes));
    if(key(found.trackName)!==key(title)||key(found.artistName)!==key(artist)||!Number.isFinite(found.duration)||Math.abs(found.duration-duration)>2)throw Error('These lyrics belong to another recording.');
    const syncedLyrics=typeof found.syncedLyrics==='string'?found.syncedLyrics:'',plainLyrics=typeof found.plainLyrics==='string'?found.plainLyrics:'';
    if(syncedLyrics.length>24000||plainLyrics.length>24000)throw Error('These lyrics are too long.');
    return Response.json({syncedLyrics,plainLyrics,instrumental:found.instrumental===true,source:'LRCLIB',sourceUrl:Number.isInteger(found.id)&&found.id>0?'https://lrclib.net/api/get/'+found.id:'https://lrclib.net',trackName:found.trackName,artistName:found.artistName},{headers:{'Cache-Control':'public, max-age=3600'}});
  }catch(error){return Response.json({error:controller.signal.aborted?'Lyrics lookup timed out. Try again or paste lyrics.':error.message},{status:502});}finally{clearTimeout(timer);request.signal.removeEventListener('abort',abort);}
}
