// Reproduce public-demo timing references from the exact original chart.
// Stores word fingerprints and times only; lyric text remains runtime data.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const C=require('../public/community-charts.js'),M=require('../public/midi-chart.js'),Lyrics=require('../public/vocal-lyrics.js');
const catalog=require('../public/demo-catalog.js'),directory=path.join(__dirname,'../public');
(async()=>{
  const reviewed=await Promise.all(catalog.filter(entry=>entry.charts.vocals).map(async entry=>{
    const filename=path.join(directory,entry.metadata),record=JSON.parse(fs.readFileSync(filename,'utf8')),sourceMd5=record.quality.communityReferences.vocals.md5;
    if(record.quality.packageAudio.sourceMd5!==sourceMd5)throw Error(entry.title+': chart and audio sources differ');
    const downloaded=await C.download({md5:sourceMd5},(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(20000)}));
    const parsed=M.parse(downloaded.data,{part:'vocals',metadata:downloaded.metadata,shiftMs:Number(downloaded.metadata.delay||0),legacyRunningStatus:true});
    const original=record.charts.vocals.expert,notes=parsed.charts.vocals.expert;
    if(original.length!==notes.length||original.some((note,i)=>['time','duration','pitch'].some(key=>Math.abs(note[key]-notes[i][key])>.00001)))throw Error(entry.title+': original vocal notes do not match');
    const reference=Lyrics.timingReference(parsed.vocalLyrics,{duration:record.musicEnd,sourceMd5,chartSha256:createHash('sha256').update(downloaded.data).digest('hex')});
    if(!reference||reference.words.some(word=>word.time<0||word.time>record.musicEnd||word.end>record.musicEnd))throw Error(entry.title+': no usable native lyric timing');
    return {entry,filename,record,reference};
  }));
  for(const {entry,filename,record,reference} of reviewed){record.quality.vocalLyricTiming=reference;entry.vocalLyricTiming=reference;fs.writeFileSync(filename,JSON.stringify(record));console.log(JSON.stringify({title:entry.title,words:reference.words.length,first:reference.words[0].time,chartSha256:reference.chartSha256}));}
  fs.writeFileSync(path.join(directory,'demo-catalog.js'),'/* Public demos; authored parts and matching package audio. */\n(function(root){const catalog='+JSON.stringify(catalog)+';if(typeof module!=="undefined"&&module.exports)module.exports=catalog;else root.RiffDemoCatalog=catalog;})(typeof window!=="undefined"?window:globalThis);\n');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
