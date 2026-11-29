'use strict';
const {ipcRenderer}=require('electron');
// Fixed UI and fixed commands only. Do not expose filesystem/process APIs to the page.
window.addEventListener('DOMContentLoaded',()=>{
 if(location.origin!=='https://riffbound.aaronreifschneider.chatgpt.site'||window.top!==window)return;
 const panel=document.createElement('section');panel.style.cssText='padding:16px;border:1px solid #64733e;border-radius:8px;margin:18px 0;background:#101710';
 const title=document.createElement('h3');title.textContent='Windows Rock Band 4 drum support';panel.append(title);
 const hint=document.createElement('p');hint.textContent='Pair your kit with an Xbox Wireless Adapter for Windows. Start drum support here, then press a pad to reveal its virtual controller. Windows setup requires administrator approval.';panel.append(hint);
 const status=document.createElement('p');status.setAttribute('role','status');panel.append(status);
 const details=document.createElement('details'),summary=document.createElement('summary'),log=document.createElement('pre');summary.textContent='Drum connection details';log.style.cssText='white-space:pre-wrap;font-size:12px';details.append(summary,log);
 let pending=false;
 function render(s){status.textContent=s.running?'Drum mapper running. Hit a pad and choose its virtual Xbox controller below.':s.lastError|| (s.installed?'Drum support installed. Ready to start.':'Drum support needs setup.');log.textContent=(s.logs||[]).join('\n');}
 const buttons=[];
 function button(label,channel,then){const b=document.createElement('button');b.className='upload-button';b.textContent=label;buttons.push(b);panel.append(b);b.addEventListener('click',async()=>{if(pending)return;pending=true;buttons.forEach(x=>x.disabled=true);try{const s=await ipcRenderer.invoke(channel);render(s);if(s.restart)status.textContent='Setup complete. Restart Windows before connecting the drums.';if(s.canceled)status.textContent='Setup canceled. No connection was started.';await then?.(s);}catch(e){status.textContent=e.message;}finally{pending=false;buttons.forEach(x=>x.disabled=false);}});}
 button('Install / repair drum support','rb4-setup');button('Start drum support','rb4-start');button('Stop drum support','rb4-stop');
 // Never apply the drum model to an unrelated existing gamepad automatically.
 const map=document.createElement('button');map.className='quiet';map.textContent='Apply Rock Band 4 preset to selected device';map.addEventListener('click',()=>{const device=document.getElementById('controllerDevice'),model=document.getElementById('controllerDrumModel');if(!device?.value||!model){status.textContent='Hit a pad, then select the virtual controller in Device to configure first.';return;}model.value='rb4-drums';model.dispatchEvent(new Event('change',{bubbles:true}));const enable=document.getElementById('controllerEnabled');if(enable&&!enable.checked){enable.checked=true;enable.dispatchEvent(new Event('change',{bubbles:true}));}status.textContent='Rock Band 4 preset applied to the selected device. Test Red, Yellow, Blue, Green and Kick below.';});panel.append(map,details);
 const mount=()=>{const host=document.getElementById('controllerDialog');if(host&&!panel.isConnected)host.insertBefore(panel,document.getElementById('controllerDeviceStatus'));};mount();
 const observer=new MutationObserver(mount);observer.observe(document.body,{childList:true,subtree:true});
 ipcRenderer.on('rb4-state',(_e,s)=>render(s));ipcRenderer.invoke('rb4-status').then(render).catch(e=>status.textContent=e.message);
});
