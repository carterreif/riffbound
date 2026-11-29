'use strict';
const {app,Tray,Menu,nativeImage,dialog,shell}=require('electron');
const {createBridge}=require('./bridge.cjs'),{createServer}=require('./server.cjs');
let tray,helper,quitting=false;
if(!app.requestSingleInstanceLock())app.quit();else{
 const bridge=createBridge({onChange:()=>{if(tray&&!quitting)menu();}});
 function menu(){tray.setContextMenu(Menu.buildFromTemplate([
  {label:'Riffbound Drum Helper · '+(bridge.state().running?'mapper running':'mapper stopped'),enabled:false},
  {label:'Open browser game',click:()=>shell.openExternal('https://riffbound.net')},
  {label:'Start drum support',click:()=>{try{bridge.start();}catch(e){dialog.showErrorBox('Drum support',e.message+' Use the Riffbound Windows Preview installer to install the mapper and driver.');}menu();}},
  {label:'Stop drum support',click:()=>{bridge.stop();menu();}},
  {label:'Disconnect paired browsers',click:()=>helper.revoke()},
  {label:'Start helper when I sign in',type:'checkbox',checked:app.getLoginItemSettings().openAtLogin,click:item=>app.setLoginItemSettings({openAtLogin:item.checked})},
  {type:'separator'},{label:'Quit helper',click:()=>app.quit()}
 ]));}
 app.whenReady().then(async()=>{
  if(process.platform!=='win32'){dialog.showErrorBox('Windows required','This helper is for Windows PCs.');return app.quit();}
  const icon=nativeImage.createFromPath(require('node:path').join(__dirname,'tray.png'));
  tray=new Tray(icon);tray.setToolTip('Riffbound Drum Helper');
  helper=createServer({bridge,approve:async origin=>{const result=await dialog.showMessageBox({type:'question',title:'Pair Riffbound browser',message:'Allow this Riffbound website to start and stop drum support?',detail:origin+'\nOnly approve if you just clicked Connect Windows helper. Access lasts until the helper exits or you disconnect paired browsers.',buttons:['Allow','Cancel'],defaultId:1,cancelId:1});return result.response===0;}});
  try{await helper.listen();menu();tray.on('double-click',()=>shell.openExternal('https://riffbound.net'));tray.displayBalloon({title:'Riffbound Drum Helper is ready',content:'In browser Riffbound, open Controllers / Drums and click Connect Windows helper. Right-click this tray icon to quit.'});}
  catch{dialog.showErrorBox('Helper could not start','Port 37841 is already in use. Close another running helper and try again.');app.quit();}
 });
 app.on('second-instance',()=>{dialog.showMessageBox({message:'Riffbound Drum Helper is already running.',detail:'Open browser Riffbound → Controllers / Drums → Connect Windows helper.'});});
 app.on('window-all-closed',()=>{});
 app.on('before-quit',()=>{if(quitting)return;quitting=true;bridge.stop();helper?.server.close();tray?.destroy();});
}
