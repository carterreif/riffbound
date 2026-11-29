// Append selected community packages as public demos, retaining authored parts
// and mixing only the audio bundled in that same chart package.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const C=require('../public/community-charts.js'),X=require('../public/chart-exchange.js'),L=require('../public/song-library.js'),A=require('../public/song-audio.js');
const specs=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),root=path.resolve(__dirname,'../public'),catalog=JSON.parse(fs.readFileSync(path.join(root,'demos/catalog.json'))),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'riff-demo-'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
(async()=>{for(const spec of specs){
 const downloaded=await C.download({md5:spec.md5},fetch,AbortSignal.timeout(90000)),charts={},imports={},references={},timings={},sources={};let first;
 for(const part of ['guitar','drums','bass','vocals'])try{
  const p=C.parsePart(downloaded,part,{...spec,name:spec.title,notesData:{drumType:spec.layout==='five'?2:0},five_lane_drums:spec.layout==='five',icon:spec.icon}),a=X.arrange(p,spec.duration);if(!a.charts[part]?.expert?.length)continue;first??=p;charts[part]=a.charts[part];
  imports[part]={sourcePart:part,id:hash(JSON.stringify(charts[part])),filename:spec.title+' · '+downloaded.file.name,layout:part==='drums'?p.playLayout:p.drumLayout,levels:Object.keys(p.charts[part]),derived:a.derived[part],derivedFrom:a.derivedFrom[part]};
  references[part]={md5:spec.md5,title:spec.title,artist:spec.artist,setlist:spec.setlist||'Community chart',game:spec.setlist||'',charter:spec.charter||'Community',url:'https://www.enchor.us/'};timings[part]=p.timing;sources[part]='Authored '+part+' · '+(spec.setlist||'Community chart');
 }catch(error){console.log(JSON.stringify({title:spec.title,part,unavailable:error.message}));}
 if(!Object.keys(charts).length)throw Error('No playable authored parts: '+spec.title);
 let index=0;const audio=await A.build(C.songAudio(downloaded.container),{duration:spec.duration,decode:async data=>{
  const file=path.join(tmp,'stem-'+index++);fs.writeFileSync(file,data);
  const b=execFileSync('ffmpeg',['-v','error','-i',file,'-f','f32le','-ac','2','-ar','22050','pipe:1'],{maxBuffer:200*1024*1024}),f=new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)),n=f.length/2,channels=[new Float32Array(n),new Float32Array(n)];for(let i=0;i<n;i++){channels[0][i]=f[i*2];channels[1][i]=f[i*2+1];}fs.unlinkSync(file);return {duration:n/22050,sampleRate:22050,numberOfChannels:2,getChannelData:i=>channels[i]};
 }});
 const wav=path.join(tmp,'song.wav'),mp3=path.join(root,'demos',spec.slug+'.mp3');fs.writeFileSync(wav,Buffer.from(await audio.blob.arrayBuffer()));execFileSync('ffmpeg',['-v','error','-y','-i',wav,'-map_metadata','-1','-codec:a','libmp3lame','-b:a','192k','-write_xing','1',mp3]);
 const bytes=fs.readFileSync(mp3),id=hash(bytes),instrument=charts.drums?'drums':Object.keys(charts)[0];
 const record=L.validate({id,title:spec.title,instrument,filename:spec.slug+'.mp3',musicEnd:audio.duration,bpm:first.bpm,beat:first.beat,offset:first.timing.offset,charts,waveform:audio.waveform,quality:{drumLayout:imports.drums?.layout==='four'?'four':'five',imports,communityReferences:references,chartTimings:timings,sources,lookupIdentity:{title:spec.title,artist:spec.artist},packageAudio:{sourceMd5:spec.md5,files:audio.files,sampleRate:22050},publicDemo:{slug:spec.slug,artist:spec.artist,authored:true,sourceAudioId:spec.md5,timingVerified:false}}});
 fs.writeFileSync(path.join(root,'demos',spec.slug+'.json'),JSON.stringify(record)+'\n');
 const entry={id,title:spec.title,artist:spec.artist,instrument,musicEnd:audio.duration,charts:Object.fromEntries(Object.keys(charts).map(p=>[p,{}])),metadata:'demos/'+spec.slug+'.json',audio:'demos/'+spec.slug+'.mp3',audioBytes:bytes.length,publicDemo:true};
 const old=catalog.findIndex(e=>e.title===spec.title&&e.artist===spec.artist);if(old<0)catalog.push(entry);else catalog[old]=entry;
 fs.writeFileSync(path.join(root,'demos/catalog.json'),JSON.stringify(catalog,null,2)+'\n');fs.writeFileSync(path.join(root,'demo-catalog.js'),'/* Public demos; authored parts and matching package audio. */\n(function(root){const catalog='+JSON.stringify(catalog)+';if(typeof module!=="undefined"&&module.exports)module.exports=catalog;else root.RiffDemoCatalog=catalog;})(typeof window!=="undefined"?window:globalThis);\n');
 console.log(JSON.stringify({title:spec.title,parts:Object.keys(charts),duration:audio.duration,audioBytes:bytes.length}));
}})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
