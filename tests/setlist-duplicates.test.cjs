const test=require('node:test'),assert=require('node:assert/strict'),P=require('../public/part-charts.js');
const demo={id:'public',title:"When I'm Gone",artist:'3 Doors Down',charts:{guitar:{},drums:{},vocals:{}}};
test('saved copy with another audio ID appears once beside its public demo',()=>{
 const saved={id:'saved',title:'When I’m Gone',artist:'3 Doors Down',charts:{drums:{}}};assert.deepEqual(P.setlist([demo],[saved]),[saved]);assert.equal(saved.id,'saved');
});
test('legacy summaries without artists and repeated saved copies collapse without deleting files',()=>{
 const saved=[{id:'one',title:"WHEN I'M GONE",charts:{drums:{}}},{id:'two',title:"When I'm Gone",charts:{drums:{}}}];assert.equal(P.setlist([demo],saved).length,1);assert.equal(P.setlist([demo],saved,'two')[0].id,'two');assert.equal(saved.length,2);
});
test('different known artists remain distinct; punctuation and instrument suffixes match',()=>{
 const another={...demo,id:'other',artist:'Another Artist'};assert.equal(P.setlist([demo,another],[]).length,2);
 assert.equal(P.setlist([{...demo,title:'Rock & Roll Band',artist:'Boston'}],[{id:'saved',title:'Rock and Roll Band — Drums',quality:{lookupIdentity:{artist:'Boston'}},charts:{drums:{}}}]).length,1);
});
