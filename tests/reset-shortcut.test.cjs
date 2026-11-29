const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module');
const file=require.resolve('./upload-flow.test.cjs'),prefix=fs.readFileSync(file,'utf8').split('\ntest(')[0],{setup,until}=new Function('require',prefix+'\nreturn {setup,until};')(createRequire(file));
async function ready(options={}){const app=setup({chartFixture:[{time:1,lane:0,duration:0}],...options});await app.upload();await until(()=>!app.nodes.saveCurrentButton.disabled);return app;}
async function set(app,key){app.nodes.resetShortcut.value=key;await app.nodes.resetShortcut.emit('change');}
async function start(app){await app.nodes.playButton.click();await until(()=>app.sources.length>0);}
for(const part of ['guitar','drums','bass','vocals'])test(`${part}: reset key can be off while Retry still works`,async()=>{
 const app=await ready(),n=app.nodes;await app.radios.instrument.find(r=>r.value===part).emit('change');await until(()=>!n.saveCurrentButton.disabled);await set(app,'off');await start(app);const count=app.sources.length,first=app.sources.at(-1);app.tick(first.when+1.2);await app.key('keydown','KeyR');assert.equal(app.sources.length,count);assert.equal(first.stopped,undefined);assert.doesNotMatch(n.retryButton['aria-label'],/\(R\)/);await n.retryButton.click();await until(()=>app.sources.length===count+1);assert.equal(first.stopped,true);
});
for(const key of ['F2','Backspace'])test(`restart remaps to ${key} and ignores R, modifiers, repeats and text fields`,async()=>{
 const app=await ready(),n=app.nodes;await set(app,key);await start(app);const count=app.sources.length;
 await app.key('keydown','KeyR');await app.key('keydown',key,{ctrlKey:true});await app.key('keydown',key,{metaKey:true});await app.key('keydown',key,{altKey:true});await app.key('keydown',key,{repeat:true});await app.key('keydown',key,{target:n.addLookupTitle});assert.equal(app.sources.length,count);
 await app.key('keydown',key);await until(()=>app.sources.length===count+1);assert.match(n.retryButton['aria-label'],new RegExp(key));
});
test('paused reset uses selected shortcut, and keyboard-off keeps pause-menu Restart available',async()=>{
 const app=await ready(),n=app.nodes;await set(app,'off');await start(app);await n.pauseButton.click();await app.key('keydown','KeyR');assert.equal(n.pauseDialog.open,true);assert.equal(app.sources.length,1);await n.pauseRestart.click();await until(()=>app.sources.length===2);await n.pauseButton.click();await set(app,'F2');await app.key('keydown','F2');await until(()=>app.sources.length===3);assert.equal(n.pauseDialog.open,false);
});
test('shortcut persists across reload, defaults to R and rejects invalid saved values',async()=>{
 const values=new Map(),app=await ready({localValues:values});assert.equal(app.nodes.resetShortcut.value,'KeyR');await set(app,'off');const saved=JSON.parse(values.get('riffbound-preferences-v1'));assert.equal(saved.resetKey,'off');const fresh=setup({preferences:saved});assert.equal(fresh.nodes.resetShortcut.value,'off');const invalid=setup({preferences:{resetKey:'KeyD'}});assert.equal(invalid.nodes.resetShortcut.value,'KeyR');
});
test('settings dialog does not restart a song when the selected reset key is pressed',async()=>{
 const app=await ready();await set(app,'Backspace');await start(app);app.nodes.controllerDialog.open=true;await app.key('keydown','Backspace');assert.equal(app.sources.length,1);
});
