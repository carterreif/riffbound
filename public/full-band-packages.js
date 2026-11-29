/* Bounded unencrypted community ZIP/SNG import. Parts come from parsed MIDI,
 * never metadata claims or another instrument's notes. */
(function(root){
 'use strict';const node=typeof module!=='undefined'&&module.exports,X=node?require('./chart-exchange.js'):root.RiffChartExchange,M=node?require('./midi-chart.js'):root.RiffMidiChart;
 const MAX=96*1024*1024,PARTS=['guitar','bass','drums','vocals'],cache=new WeakMap(),registry=new Map(),check=s=>{if(s?.aborted)throw Error('Canceled');};
 const community=()=>node?require('./community-charts.js'):root.RiffCommunityCharts;
 function crc32(bytes){let c=-1;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^-1)>>>0;}
 async function inflate(bytes,size,signal){
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')),reader=stream.getReader(),out=new Uint8Array(size);let p=0;
  try{while(true){check(signal);const r=await reader.read();if(r.done)break;if(p+r.value.length>size)throw Error('ZIP file expands beyond its declared size.');out.set(r.value,p);p+=r.value.length;}}finally{await reader.cancel().catch(()=>{});}if(p!==size)throw Error('ZIP file is incomplete.');return out;
 }
 function zipEntries(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===bytes.length){end=i;break;}
  if(end<0||v.getUint16(end+4,true)||v.getUint16(end+6,true))throw Error('Use a single ordinary ZIP file, not a split archive.');
  const count=v.getUint16(end+10,true),start=v.getUint32(end+16,true),length=v.getUint32(end+12,true);if(count<1||count>256||start+length>end)throw Error('Unsupported ZIP directory.');
  let p=start,total=0;const entries=[];
  for(let i=0;i<count;i++){
   if(p+46>start+length||v.getUint32(p,true)!==0x02014b50)throw Error('Invalid ZIP directory.');
   const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),crc=v.getUint32(p+16,true),compressed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),nl=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),offset=v.getUint32(p+42,true);
   if(p+46+nl+extra+comment>start+length)throw Error('Invalid ZIP entry bounds.');
   const path=new TextDecoder().decode(bytes.subarray(p+46,p+46+nl));p+=46+nl+extra+comment;
   if(path.includes('\\')||path.startsWith('/')||path.split('/').some(s=>s==='..'||s==='.')||flags&1||![0,8].includes(method)||size>80*1024*1024||compressed>MAX||offset+30>start||size===0xffffffff)throw Error('Unsupported, encrypted or unsafe ZIP entry.');
   if(path.endsWith('/'))continue;total+=size;if(total>128*1024*1024)throw Error('Expanded package exceeds its limit.');
   const localName=v.getUint16(offset+26,true),localExtra=v.getUint16(offset+28,true),at=offset+30+localName+localExtra;
   if(v.getUint32(offset,true)!==0x04034b50||at+compressed>start||new TextDecoder().decode(bytes.subarray(offset+30,offset+30+localName))!==path)throw Error('Invalid ZIP file bounds.');
   entries.push({path,name:path.split('/').at(-1),length:size,compressed,method,crc,at});
  }
  const charts=entries.filter(e=>/^notes\.(mid|chart)$/i.test(e.name));if(charts.length!==1)throw Error('Choose one song package containing one notes.mid or notes.chart.');
  const folder=charts[0].path.slice(0,-charts[0].name.length);return entries.filter(e=>e.path.slice(0,-e.name.length)===folder).map(e=>({...e,name:e.name.toLowerCase()}));
 }
 async function read(container,file,fetcher,signal){
  check(signal);const saved=cache.get(container);if(!saved)throw Error('Select this community package again.');const entry=container.header.files.find(e=>e===file||e.name===file.name&&e.length===file.length);if(!entry)throw Error('Unknown package entry.');
  if(entry.method!==undefined){const data=saved.bytes.subarray(entry.at,entry.at+entry.compressed),out=entry.method===0?data.slice():await inflate(data,entry.length,signal);if(out.length!==entry.length||crc32(out)!==entry.crc)throw Error('ZIP integrity check failed.');return out;}
  return community().unmask(saved.bytes.subarray(entry.offset,entry.offset+entry.length),container.header.mask);
 }
 async function openFile(file,signal,{requireFullBand=true}={}){
  check(signal);if(file.size<16||file.size>MAX)throw Error('Choose a ZIP or SNG package up to 96 MB.');const bytes=new Uint8Array(await file.arrayBuffer());check(signal);let header;
  if(new TextDecoder().decode(bytes.subarray(0,6))==='SNGPKG'){header=community().sngHeader(bytes.subarray(0,Math.min(bytes.length,512*1024)));let total=0;for(const e of header.files){total+=e.length;if(!/^[^/\\]+$/.test(e.name)||!Number.isSafeInteger(e.offset)||e.offset<0||e.length<0||e.length>80*1024*1024||e.offset+e.length>bytes.length||total>128*1024*1024)throw Error('Invalid SNG file bounds.');}}
  else if(bytes[0]===80&&bytes[1]===75)header={files:zipEntries(bytes)};
  else throw Error('This package needs conversion to an unencrypted ZIP or SNG. Official YARG-only packages are not supported.');
  const hash=await crypto.subtle.digest('SHA-256',bytes),sha=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join(''),id=sha.slice(0,32),container={kind:'full-band-community',sourceMd5:id,url:'https://riffbound.local/community/'+id,header};cache.set(container,{bytes});
  const ini=header.files.find(e=>e.name==='song.ini');if(ini){if(ini.length>128*1024)throw Error('Song metadata is too large.');header.metadata=X.parseIni(new TextDecoder().decode(await read(container,ini,null,signal)));}
  const metadata=header.metadata;if(!metadata?.name||!metadata.artist)throw Error('Package needs a song title and artist in song.ini or its SNG metadata.');
  const entry=header.files.find(e=>e.name==='notes.mid')||header.files.find(e=>e.name==='notes.chart');if(!entry||entry.length>X.MAX_BYTES)throw Error('Missing or oversized chart file.');
  const data=await read(container,entry,null,signal),parsed={},counts=[];let end=5;
  for(const part of PARTS){try{const result=entry.name==='notes.mid'?M.parse(data,{part,drumLayout:'auto',fallbackLayout:'pro',outputDrumLayout:'four',metadata,legacyRunningStatus:true}):community().parsePart({data,file:entry,metadata,container},part,{});if(!result.charts[part]?.expert?.length)continue;parsed[part]=result;for(const [difficulty,notes] of Object.entries(result.charts[part])){counts.push({instrument:part,difficulty,count:notes.length});for(const n of notes)end=Math.max(end,n.time+(n.duration||0)+.1);}}catch{}}
  if(requireFullBand&&PARTS.some(p=>!parsed[p]))throw Error('This package does not contain authored Guitar, Bass, Drums and pitched Vocals tracks. No audio-generated substitute was imported.');
  if(!Object.keys(parsed).length)throw Error('No playable authored instrument tracks were found.');
  const declared=Number(metadata.song_length)/1000,duration=Number.isFinite(declared)&&declared>=end-.75?declared:end;
  if(duration>900)throw Error('This song exceeds the 15-minute limit.');
  const row={md5:id,name:metadata.name,artist:metadata.artist,charter:metadata.charter||'Community',packName:'RhythmVerse / YARG-compatible full-band community package',song_length:duration*1000,five_lane_drums:parsed.drums?.drumLayout==='five',pro_drums:parsed.drums?.drumLayout==='pro',notesData:{drumType:parsed.drums?.drumLayout==='five'?2:parsed.drums?.drumLayout==='pro'?1:0,hasVocals:!!parsed.vocals,noteCounts:counts}};
  const downloaded={data,file:entry,metadata,container};registry.clear();registry.set(id,{row,downloaded});return downloaded;
 }
 async function openAudio(row,fetcher,signal){check(signal);const x=registry.get(row.md5);if(!x)throw Error('Select the audio package again.');return {metadata:x.downloaded.metadata,container:x.downloaded.container};}
 const api={openAudio,sourceUrl:id=>registry.get(id)?.downloaded.container.sourcePage||null,owns:c=>cache.has(c),has:id=>registry.has(id),rows:()=>[...registry.values()].map(x=>x.row),download:async(row,fetcher,signal)=>{check(signal);const x=registry.get(row.md5);if(!x)throw Error('Select the community package again.');return x.downloaded;},read,openFile};
 if(node)module.exports=api;else root.RiffFullBandPackages=api;
})(typeof window!=='undefined'?window:globalThis);
