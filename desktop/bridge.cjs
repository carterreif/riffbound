'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),{createHash}=require('node:crypto');
const ARGS=['--mode','vigem','--accurate-drums'];
function mapperPath(env=process.env,exists=fs.existsSync){
 const roots=[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)']].filter(Boolean);
 return roots.map(p=>path.join(p,'RB4InstrumentMapper','RB4InstrumentMapper.CLI.exe')).find(exists)||null;
}
function verifyInstaller(dir,name){
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),entry=manifest.find(x=>x.name===name);
 if(!entry)throw Error('Installer is not in the bundled manifest.');
 const file=path.join(dir,entry.name),hash=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 if(hash!==entry.sha256)throw Error('Installer integrity check failed. Reinstall Riffbound.');return file;
}
function createBridge({launch=spawn,find=mapperPath,onChange=()=>{}}={}){
 let child=null,lastError='',logs=[],intentional=false;
 const state=()=>({running:!!child,installed:!!find(),lastError,logs:logs.slice(-12)});
 function report(){onChange(state());}
 function start(){
  if(child)return state();const file=find();if(!file)throw Error('Drum components are missing. Choose Install / repair drum support first.');
  lastError='';intentional=false;logs=[];
  const proc=launch(file,ARGS,{cwd:path.dirname(file),windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});child=proc;
  const append=data=>{for(const line of String(data).split(/\r?\n/).filter(Boolean))logs.push(line.slice(0,500));logs=logs.slice(-12);report();};
  proc.stdout?.on('data',append);proc.stderr?.on('data',append);
  proc.on('error',error=>{if(child!==proc)return;child=null;lastError=error.message;report();});
  proc.on('exit',code=>{if(child!==proc)return;child=null;if(!intentional)lastError='Mapper stopped (code '+code+'). Check the driver setup and pairing. '+logs.slice(-2).join(' ');report();});report();return state();
 }
 function stop(){intentional=true;const proc=child;child=null;proc?.kill();report();return state();}
 return {state,start,stop};
}
module.exports={ARGS,mapperPath,verifyInstaller,createBridge};
