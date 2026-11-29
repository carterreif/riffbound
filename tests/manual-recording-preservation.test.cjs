const test=require('node:test'),assert=require('node:assert/strict'),Updates=require('../public/reference-updates.js'),Authored=require('../public/authored-drums.js');
test('a known recording with a manually played Drum take is never replaced by a reference update',async()=>{
  const song={id:'551b1a24c46298a1467c11c1cceffa5e7fb7cc6be63c16a378a34b755b7960c3',musicEnd:272.66185941043085,beat:.5,bpm:120,charts:{drums:{expert:[{lane:0,time:1,duration:0}]}},quality:{scoreRevision:1,manualEdits:{drums:{expert:{recorded:{input:'pads'}}}}}};
  assert.equal(Updates.upgrade(song),song);let fetched=false;assert.equal(await Authored.upgrade(song,async()=>{fetched=true;throw Error('Do not fetch another chart');}),song);assert.equal(fetched,false);
});
