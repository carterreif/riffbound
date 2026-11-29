'use strict';
const {app,BrowserWindow,ipcMain,dialog}=require('electron');
const path=require('node:path'),{spawn}=require('node:child_process');
const {createBridge,verifyInstaller}=require('./bridge.cjs');
const SITE='https://riffbound.aaronreifschneider.chatgpt.site';
const {sendState}=require('./lifecycle.cjs');
let win,installing=false;const bridge=createBridge({onChange:s=>sendState(win,s)});
function authorized(event){if(event.sender!==win?.webContents||event.senderFrame!==event.sender.mainFrame)throw Error('Unavailable.');const u=new URL(event.senderFrame.url);if(u.origin!==SITE)throw Error('Unavailable.');}
function elevate(file){return new Promise((resolve,reject)=>{
 const literal="'"+file.replaceAll("'","''")+"'";
 const script="$p=Start-Process -FilePath "+literal+" -Verb RunAs -Wait -PassThru; exit $p.ExitCode";
 const p=spawn('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,shell:false});p.on('error',reject);p.on('exit',code=>[0,3010,1641].includes(code)?resolve({restart:code!==0}):reject(Error('Setup did not finish (code '+code+'). Approve the Windows prompt and retry.')));
});}
app.whenReady().then(()=>{
 app.setAppUserModelId('net.riffbound.windows');
 win=new BrowserWindow({width:1400,height:950,backgroundColor:'#090c10',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 win.removeMenu();win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(e,url)=>{if(new URL(url).origin!==SITE)e.preventDefault();});
 const ses=win.webContents.session;
 // Native bridge is restricted to the main Riffbound origin. Browser permissions
 // still prompt individually; the wrapper never grants MIDI or microphone silently.
 ses.setPermissionRequestHandler(async(contents,permission,callback,details)=>{
  const origin=details.requestingUrl||contents.getURL();if(!origin.startsWith(SITE+'/')||!['media','midi','midiSysex','fullscreen'].includes(permission))return callback(false);
  const answer=await dialog.showMessageBox(win,{type:'question',buttons:['Allow','Cancel'],defaultId:1,cancelId:1,message:'Allow Riffbound '+permission+' access?',detail:'Only allow access to devices you intend to use.'});callback(answer.response===0);
 });
 ipcMain.handle('rb4-status',e=>{authorized(e);return {...bridge.state(),installing};});
 ipcMain.handle('rb4-start',e=>{authorized(e);if(installing)throw Error('Setup is still running.');return bridge.start();});
 ipcMain.handle('rb4-stop',e=>{authorized(e);return bridge.stop();});
 ipcMain.handle('rb4-setup',async e=>{
  authorized(e);if(installing)throw Error('Setup is already running.');
  const answer=await dialog.showMessageBox(win,{type:'question',buttons:['Install drum support','Cancel'],defaultId:1,cancelId:1,message:'Install or repair Rock Band drum support?',detail:'Runs the bundled RB4InstrumentMapper/GameInput and ViGEmBus installers. Windows will ask for administrator approval. A restart may be required.'});
  if(answer.response!==0)return {canceled:true};installing=true;bridge.stop();
  try{let restart=false;for(const name of ['RB4InstrumentMapperInstaller-x64.exe','ViGEmBus-1.22.0.exe']){const r=await elevate(verifyInstaller(path.join(process.resourcesPath,'rb4-setup'),name));restart||=r.restart;}return {...bridge.state(),restart};}finally{installing=false;}
 });
 if(process.platform==='win32'&&bridge.state().installed)try{bridge.start();}catch{}
 win.loadURL(SITE);win.on('closed',()=>{win=null;bridge.stop();});
});
app.on('window-all-closed',()=>app.quit());app.on('before-quit',()=>bridge.stop());
