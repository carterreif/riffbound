/* Optional local Windows companion. Never starts the mapper on page load. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),base='http://127.0.0.1:37841',key='riffbound-drum-helper-token';
 if(!$('drumHelperConnect'))return;
 let token='',busy=false,connected=false;
 try{token=sessionStorage.getItem(key)||'';}catch{}
 const status=text=>$('drumHelperStatus').textContent=text;
 function controls(){for(const id of ['drumHelperStart','drumHelperStop'])$(id).disabled=busy||!connected;$('drumHelperConnect').disabled=busy;$('drumHelperDisconnect').disabled=busy||!connected;}
 function clear(){token='';connected=false;try{sessionStorage.removeItem(key);}catch{}controls();}
 async function call(path,timeout=8000){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeout);
  try{const response=await fetch(base+path,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',signal:abort.signal,headers:{'Content-Type':'application/json',...(token?{'X-Riffbound-Token':token}:{})},body:'{}'});const data=await response.json();if(!response.ok){if(response.status===401)clear();throw Error(data.error||'Helper request failed.');}return data;}finally{clearTimeout(timer);}
 }
 function render(data){connected=true;controls();status(!data.installed?'Helper connected, but RB4InstrumentMapper was not found. Install drum support using the Windows Preview first.':data.running?'Helper connected · drum mapper running. Hit a pad, select its virtual controller below, and apply the RB4 profile.':data.lastError?'Helper connected · '+data.lastError:'Helper connected · drum mapper stopped. Choose Start drum support.');}
 async function action(path){if(busy)return;busy=true;controls();status(path==='/pair'?'Approve the pairing prompt from Riffbound Drum Helper on this PC…':'Contacting the Windows helper…');try{const data=await call(path,path==='/pair'?120000:8000);if(data.token){token=data.token;try{sessionStorage.setItem(key,token);}catch{}}render(data);}catch(error){if(error instanceof TypeError||error.name==='AbortError'){connected=false;status('Cannot reach the Windows helper. Open Riffbound Drum Helper from your desktop or Start menu, allow local-network access if Edge asks, then Connect again. This requires a Windows PC.');}else status(error.message);}finally{busy=false;controls();}}
 $('drumHelperConnect').addEventListener('click',()=>action('/pair'));
 $('drumHelperStart').addEventListener('click',()=>action('/start'));
 $('drumHelperStop').addEventListener('click',()=>action('/stop'));
 $('drumHelperDisconnect').addEventListener('click',()=>{clear();status('Browser disconnected. The helper stays in the Windows tray; use Stop before disconnecting if you want to stop the mapper.');});
 setInterval(async()=>{if(busy||!token||document.hidden||!$('controllerDialog')?.open)return;busy=true;try{render(await call('/status'));}catch{connected=false;status('Helper connection lost. Open the helper and Connect again.');}finally{busy=false;controls();}},3000);
 controls();
})();
