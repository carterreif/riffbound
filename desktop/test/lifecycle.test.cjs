const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sendState}=require('../lifecycle.cjs');
test('shutdown notifications never access destroyed window or contents',()=>{
 sendState(null,{});
 sendState({isDestroyed:()=>true,get webContents(){throw Error('destroyed');}},{});
 sendState({isDestroyed:()=>false,webContents:{isDestroyed:()=>true,send(){throw Error('destroyed');}}},{});
 let received;sendState({isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(...args)=>received=args}},{running:false});
 assert.deepEqual(received,['rb4-state',{running:false}]);
});
