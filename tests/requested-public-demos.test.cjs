const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{webcrypto,createHash}=require('node:crypto');
const catalog=require('../public/demo-catalog.js'),P=require('../public/public-demos.js'),L=require('../public/song-library.js'),D=require('../public/chart-difficulties.js');
const expected=[['Consoler of the Lonely','The Raconteurs'],['Hold Up','The Raconteurs'],['New Low','Middle Class Rut'],["When I'm Gone",'3 Doors Down'],['Rock & Roll Band','Boston'],['Ready to Fall','Rise Against']];
for(const [title,artist] of expected)test('public setlist includes full authored '+title+' with its same-package audio',async()=>{
 const e=catalog.find(e=>e.title===title&&e.artist===artist);assert.ok(e);assert.equal(catalog.filter(x=>x.title===title).length,1);
 const api=P.create(catalog,{crypto:webcrypto,fetcher:async file=>new Response(fs.readFileSync(path.join(__dirname,'../public',file)))}),r=await api.get(e.id);assert.equal(r.chartOnly,undefined);assert.ok(r.musicEnd>150);assert.equal(r.audioBlob.size,e.audioBytes);assert.equal(createHash('sha256').update(Buffer.from(await r.audioBlob.arrayBuffer())).digest('hex'),r.id);
 assert.ok(r.charts.drums.expert.length>100);assert.ok(r.charts.guitar.expert.length>100);assert.ok(r.charts.vocals.expert.length>10);
 for(const [part,levels] of Object.entries(r.charts)){
  assert.ok(r.quality.imports[part].levels.includes('expert'));assert.equal(r.quality.communityReferences[part].md5,r.quality.packageAudio.sourceMd5);
  for(const level of D.LEVELS){assert.ok(levels[level].length);assert.ok(levels[level].every(n=>n.time<=r.musicEnd));}
 }
 for(const notes of Object.values(r.charts.drums))assert.ok(notes.every(n=>n.duration===0&&n.pitch===undefined));
 assert.equal(L.validate(r).id,e.id);
});
