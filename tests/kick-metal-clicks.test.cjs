const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),A=require('../public/autochart.js');
function fixture({metal=null,gain=.1}={}){
 const sr=22050,samples=new Float32Array(sr*3),events=[];let seed=37;
 for(const time of [.5,1.3,2.1]){events.push({lane:5,time},{lane:metal==='crash'?3:1,time});let low=0;
  for(let i=0;i<sr*.5;i++){const t=i/sr;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const r=seed/2147483648-1;low+=.35*(r-low);const high=r-low;
   samples[Math.round(time*sr)+i]+=.8*Math.sin(2*Math.PI*52*t)*Math.exp(-t*18)+.012*high*Math.exp(-t*500)+(metal?gain*high*Math.exp(-t*(metal==='crash'?10:65)):0);
  }
 }return {sr,samples,events};
}
test('faint beater clicks cannot add a yellow or orange pad to a kick',()=>{
 const f=fixture();for(const lane of [1,3]){const events=f.events.map(e=>({...e,lane:e.lane===5?5:lane})),kept=A.rejectKickMetalClicks(events,f.samples,f.sr);assert.deepEqual(kept,events.filter(e=>e.lane===5));}
});
for(const metal of ['hat','crash'])for(const gain of [.1,.006])test(`real ${metal} at gain ${gain} retains its simultaneous kick`,()=>{
 const f=fixture({metal,gain});assert.deepEqual(A.rejectKickMetalClicks(f.events,f.samples,f.sr),f.events);
});
test('isolated pads and red/blue/green hits are outside the kick-click filter',()=>{
 const f=fixture(),events=[{time:.5,lane:0},{time:.5,lane:2},{time:.5,lane:4},{time:.8,lane:1},{time:1.7,lane:3}];assert.deepEqual(A.rejectKickMetalClicks(events,f.samples,f.sr),events);
});
const root=process.env.RIFFBOUND_WASTED_ROOT;
test('player-described kick-only opening loses faint metal duplicates without changing kick timing',{skip:!root},()=>{
 const song=JSON.parse(fs.readFileSync(path.join(root,'meta.json'))),b=fs.readFileSync(path.join(root,'drums.f32')),samples=new Float32Array(b.buffer,b.byteOffset,b.length/4),notes=song.charts.drums.expert,kept=A.rejectKickMetalClicks(notes,samples,22050);
 assert.deepEqual(kept.filter(n=>![1,3].includes(n.lane)),notes.filter(n=>![1,3].includes(n.lane)));
 const removed=notes.filter(n=>n.time<50&&[1,3].includes(n.lane)&&!kept.includes(n));const candidates=notes.filter(n=>n.time<50&&[1,3].includes(n.lane)&&notes.some(k=>k.lane===5&&Math.abs(k.time-n.time)<.035));assert.ok(removed.length>candidates.length/2,`Removed ${removed.length}/${candidates.length} opening duplicates`);
});
