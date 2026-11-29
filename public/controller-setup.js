/* Controller soundcheck: select a device, learn controls, test without scoring. */
(function(root){
  'use strict';
  root.RiffControllerSetup=function({document,hub,now=()=>performance.now(),getContext,beforeOpen}){
    const API=root.RiffControllerInput,$=id=>document.getElementById(id),dialog=$('controllerDialog');
    let selected='',context='drums-five',rows=new Map(),lastList='',lastMap='',notice='',guided=null;
    const element=(tag,text,className)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;};
    function actionLabel(action){return action.startsWith('lane')?API.labels(context)[Number(action.slice(4))]:({kick:'Kick pedal',strum:'Strum',overdrive:'Overdrive',pause:'Pause / resume'}[action]||action);}
    function message(text){notice=text;$('controllerStatus').textContent=text;}
    function refresh(){
      const devices=hub.list(),list=JSON.stringify(devices);if(!devices.some(d=>d.id===selected))selected=devices[0]?.id||'';
      if(list!==lastList){lastList=list;const options=devices.map(d=>{const o=element('option',`${d.kind==='midi'?'MIDI':'Controller'} · ${d.name}`);o.value=d.id;return o;});if(!options.length){const o=element('option','No devices detected');o.value='';options.push(o);}$('controllerDevice').replaceChildren(...options);}
      $('controllerDevice').value=selected;$('controllerEnabled').checked=hub.enabled;$('controllerContext').value=context;
      $('controllerDeviceStatus').textContent=hub.gamepadError||(!devices.length?'Connect your controller to Windows, then press a button to make it visible. For MIDI, choose Enable MIDI inputs.':`${devices.length} connected input device${devices.length===1?'':'s'}. Mapped devices work together; choose one below to edit or test it.`);
      $('controllerStorageStatus').textContent=hub.storageError;
      const device=devices.find(d=>d.id===selected),map=hub.mapping(selected,context),key=JSON.stringify([selected,context,map,hub.learning?.action,hub.learning?.id]);
      const rb4Button=$('browserRb4Apply'),rb4Status=$('browserRb4Status');
      if(rb4Button)rb4Button.disabled=!device||device.kind!=='gamepad'||!device.standard;
      if(rb4Status){const rb4=device&&hub.profileInfo(selected,context).effectiveProfile==='rb4-drums';rb4Status.textContent=!device?'No controller visible yet. Start the Windows mapper, pair the kit, focus this tab and hit a pad.':device.kind!=='gamepad'||!device.standard?'Selected device is not a standard virtual gamepad. Choose the mapper’s virtual Xbox controller, or use guided setup for this device.':rb4?'RB4 profile selected. Test each pad and kick below; this confirms browser input, not mapper or pairing status.':'Controller visible. Select the device responding to your kit and choose Use selected device as RB4 drums.';}
      const profile=$('controllerProfile');if(profile){profile.replaceChildren(...(device?API.profileChoices(device):['auto']).map(value=>{const option=element('option',API.PROFILES[value]);option.value=value;return option;}));profile.value=device?.profile||'auto';profile.disabled=!device;}
      const info=hub.profileInfo(selected,context),ready=Object.values(map).some(bindings=>bindings.length),ead=API.isEad(info.effectiveProfile);
      for(const [id,choices] of [['controllerDrumModel',['auto','ghwt-drums','ghwor-drums','gh-drums','stage-tour-drums','stage-tour-drums-wired','rb4-drums','wii-rb-drums','ps2-drums','ps3-drums','wii-drums','electronic-drums',...API.MIDI_KIT_PROFILES,...API.EAD_PROFILES]],['controllerGuitarModel',['auto','ghwt-guitar','ghwor-guitar','gh-xplorer','guitar','stage-tour-guitar','ps2-guitar','ps3-guitar','wii-guitar']]]){
        const control=$(id);if(!control)continue;const allowed=device?API.profileChoices(device):[];
        control.replaceChildren(...choices.map(value=>{const option=element('option',value==='auto'?'Automatic / choose model':API.PROFILES[value]);option.value=value;option.disabled=!allowed.includes(value);return option;}));
        control.value=choices.includes(info.profile)?info.profile:'auto';control.disabled=!device;
      }
      const eadToggle=$('controllerEadEnabled');if(eadToggle){eadToggle.checked=ead;eadToggle.disabled=device?.kind!=='midi'||context==='frets';}
      const eadModel=$('controllerEadModel');if(eadModel){eadModel.disabled=device?.kind!=='midi'||context==='frets';eadModel.value=ead?info.effectiveProfile:'ead-drums';}
      const guide=$('controllerEadGuide');if(guide){const model=info.effectiveProfile==='ead10-drums'?'ead10':info.effectiveProfile==='ead20-drums'?'ead20':'ead50';guide.href=`https://usa.yamaha.com/products/musical_instruments/drums/ea_drums/ead/${model}/downloads.html`;guide.textContent=ead?`${info.profileLabel} driver and setup guide ↗`:'Yamaha driver and setup guide ↗';}
      if($('controllerEadStatus'))$('controllerEadStatus').textContent=device?.kind!=='midi'?'Choose Enable MIDI inputs, then select your EAD MIDI input in Device to configure.':context==='frets'?'Choose a four- or five-lane Drums mapping layout to configure EAD triggers.':ead?(info.custom?`${info.profileLabel} selected. Your saved custom assignments are active; Restore built-in layout loads the complete preset for this layout.`:`${info.profileLabel} built-in drum mappings loaded for both four- and five-lane play. No pad-by-pad assignment needed when your scene uses the listed notes.`):'Choose your EAD model below to load all drum colors and kick together. Recognized EAD10, EAD20 and EAD50 MIDI names load automatically.';
      if($('controllerMappingMode'))$('controllerMappingMode').textContent=!device?'Built-in setups load when a supported device connects.':info.custom?'Using your saved custom assignments for this layout.':ready?(ead?`Built-in ${info.profileLabel} drum setup is active. All drum colors and kick are mapped.`:`Built-in ${info.profileLabel} setup is active. No pad-by-pad setup needed.`):`${info.profileLabel}: no built-in assignments for this layout. Choose the matching instrument setup or use Add input.`;
      if($('controllerRestoreBuiltins'))$('controllerRestoreBuiltins').disabled=!device||!info.custom;
      if(key!==lastMap){lastMap=key;rows=new Map();const elements=API.actions(context).map(action=>{
        const row=element('div',null,'controller-map-row');row.dataset.action=action;
        const label=element('strong',actionLabel(action)),bindings=element('span',map[action]?.length?map[action].map(API.bindingLabel).join(' / '):'Unassigned','controller-binding');
        const learn=element('button',hub.learning?.id===selected&&hub.learning.action===action?'Listening…':'Add input','quiet');learn.disabled=!device;learn.setAttribute('aria-label',`Assign ${actionLabel(action)}`);
        learn.addEventListener('click',()=>{guided=null;if(hub.learn(selected,context,action,now()))message(`Hit only ${actionLabel(action)} once, then release it. Waiting up to 10 seconds…`);});
        const clear=element('button','Clear','quiet');clear.disabled=!device||!map[action]?.length;clear.setAttribute('aria-label',`Clear ${actionLabel(action)}`);clear.addEventListener('click',()=>{guided=null;hub.cancelLearn();hub.clear(selected,context,action);message(`${actionLabel(action)} cleared.`);});
        const buttons=element('div',null,'controller-map-actions');buttons.append(learn,clear);row.append(label,bindings,buttons);rows.set(action,row);return row;
      });$('controllerMappings').replaceChildren(...elements);}
      $('controllerCancelLearn').hidden=!hub.learning;
      $('controllerPreset').disabled=!device||API.STAGE_PROFILES.includes(info.effectiveProfile)||(device.kind==='gamepad'&&!device.standard&&info.effectiveProfile!=='wii-rb-drums')||(device.kind==='midi'&&context==='frets');$('controllerPreset').textContent=device?.kind==='midi'?(ead?'Load complete EAD mapping':API.MIDI_KIT_PROFILES.includes(info.effectiveProfile)?'Load selected MIDI kit profile':'Use General MIDI drum preset'):API.baseProfile(info.effectiveProfile)==='gh-drums'?'Load complete Guitar Hero drum mapping':info.effectiveProfile==='wii-rb-drums'?'Load Wii Rock Band drum profile':info.effectiveProfile==='rb4-drums'?'Load Rock Band 4 profile':'Use standard gamepad preset';
      if($('controllerWorldTourPreset'))$('controllerWorldTourPreset').disabled=!device?.standard||!context.startsWith('drums');
      if($('controllerGuidedSetup'))$('controllerGuidedSetup').disabled=!device||!!hub.learning;
      $('controllerClear').disabled=!device;
      if(!notice)$('controllerStatus').textContent=ready?'Your controls are ready. Test the inputs, close setup and play. Use Add input only to customize a control.':'Choose a built-in instrument setup above, or use Add input for a device with a different button layout.';
    }
    function nextGuided(){
      if(!guided)return;const action=guided.queue[0];
      if(!hub.learn(guided.id,guided.context,action,now())){guided=null;return;}
      message(`Guided setup: ${actionLabel(action)} — press or hit this control once, then release it. Keep other controls released. Waiting 10 seconds…`);
    }
    $('browserRb4Check')?.addEventListener('click',()=>{hub.poll(now());refresh();message('Browser connection checked. Keep the mapper running, focus this tab and hit a pad to reveal its virtual controller.');});
    $('browserRb4Apply')?.addEventListener('click',()=>{if(!API.useRb4BrowserDevice(hub,selected)){message('Select a standard virtual Xbox controller first. No device mapping changed.');return;}guided=null;hub.cancelLearn();context='drums-four';lastMap='';$('controllerLastInput').textContent='Waiting for a hit…';if($('browserRb4Hit'))$('browserRb4Hit').textContent='Pad test: waiting for a mapped drum hit…';refresh();message('Rock Band 4 profile saved for the selected device. Controllers enabled; four-lane soundcheck selected. Saved custom assignments are kept. Test red, yellow, blue, green and kick before playing.');});
    $('controllerGuidedSetup')?.addEventListener('click',()=>{if(!selected)return;guided={id:selected,context,queue:API.actions(context).slice()};nextGuided();});
    hub.onChange=refresh;
    hub.onLearn=result=>{if(guided){if(result.timeout){guided=null;refresh();message('Setup timed out. Completed controls are saved. Choose guided setup to try again.');return;}guided.queue.shift();if(guided.queue.length){nextGuided();return;}guided=null;refresh();message('All controls assigned and saved for this device and layout. Test them, then close setup and play.');return;}refresh();message(result.timeout?'Assignment timed out. Choose Add input and try again.':`${actionLabel(result.action)} assigned to ${API.bindingLabel(result.binding)}.${result.moved?' This input was moved from its previous action.':''}${hub.storageError?' Mapping is temporary because storage is unavailable.':' Saved on this browser.'}`);};
    hub.onSignal=signal=>{
      if(!dialog.open||signal.id!==selected)return;
      const hits=API.matches(hub.mapping(selected,context),new Set(signal.tokens||[]));
      $('controllerLastInput').textContent=signal.label+(hits.length?' → '+hits.map(actionLabel).join(', '):' · not assigned in this layout');
      if($('browserRb4Hit')&&hub.profileInfo(selected,context).effectiveProfile==='rb4-drums'&&hits.length)$('browserRb4Hit').textContent='Pad test: '+hits.map(actionLabel).join(' + ');
      for(const action of hits){const row=rows.get(action);if(!row)continue;row.classList.remove('controller-hit');void row.offsetWidth;row.classList.add('controller-hit');}
    };
    $('controllerButton').addEventListener('click',()=>{beforeOpen();hub.setBlocked(true);hub.cancelLearn();context=getContext();notice='';lastMap='';dialog.showModal();hub.poll(now());refresh();});
    $('controllerDevice').addEventListener('change',()=>{guided=null;hub.cancelLearn();selected=$('controllerDevice').value;lastMap='';$('controllerLastInput').textContent='Waiting for a hit…';notice='';refresh();});
    $('controllerContext').addEventListener('change',()=>{guided=null;hub.cancelLearn();context=$('controllerContext').value;lastMap='';notice='';refresh();});
    $('controllerProfile')?.addEventListener('change',()=>{guided=null;hub.selectProfile(selected,$('controllerProfile').value);message('Built-in instrument setup selected and saved. Existing custom assignments are kept; choose Restore built-in layout to replace them for this layout.');});
    for(const id of ['controllerDrumModel','controllerGuitarModel'])$(id)?.addEventListener('change',()=>{
      const choice=$(id).value;if(!hub.selectProfile(selected,choice)){refresh();return;}
      if((choice==='stage-tour-drums'||choice==='stage-tour-drums-wired'||choice==='rb4-drums'||choice==='wii-rb-drums'))context='drums-four';else if(choice!=='auto')context=id==='controllerGuitarModel'?'frets':context==='frets'?'drums-five':context;
      guided=null;lastMap='';refresh();const raw=hub.list().find(d=>d.id===selected)?.standard===false;if(choice==='wii-rb-drums'){message('Wii Rock Band drums selected. Pair the kit with its matching Wii Rock Band USB drum dongle connected to this PC. Four pads and both kick inputs are mapped; test each one below. Saved custom mappings take priority. If this receiver differs, use Set up all controls once. This does not enable drum hardware hidden by Xbox console Edge.');return;}if(API.STAGE_PROFILES.includes(choice)){message('Stage Tour selected. Connect the instrument using its PC USB dongle or supported wired USB-C mode, then use Set up all controls. Assignments save for this device and layout. Hardware compatibility is not yet verified; no guessed preset is loaded. Guitar also works for Bass.');return;}if(raw&&(Object.hasOwn(API.CONSOLE_PROFILES,choice)||choice==='rb4-drums'||choice==='wii-rb-drums')){message('Console model saved. This adapter uses a nonstandard layout. Choose Set up all controls once; Riffbound will remember every assignment.');return;}message('Model selected and saved. Built-in mappings are ready for this layout. Existing custom assignments stay active; Restore built-in layout loads the selected preset. Test each pad or fret before playing.');
    });
    $('controllerEadEnabled')?.addEventListener('change',()=>{const device=hub.list().find(d=>d.id===selected);if(device?.kind!=='midi'||context==='frets'){refresh();return;}const enabled=$('controllerEadEnabled').checked,detected=API.detectProfile(device);if(hub.selectProfile(selected,enabled?(API.isEad(detected)?detected:($('controllerEadModel')?.value||'ead-drums')):'midi-drums'))message(enabled?'Complete EAD mappings selected for both drum layouts and saved. Existing custom assignments are kept; Restore built-in layout replaces a customized layout.':'EAD setup turned off for this device. General MIDI setup is selected; MIDI input and custom assignments remain active.');});
    $('controllerEadModel')?.addEventListener('change',()=>{const device=hub.list().find(d=>d.id===selected),choice=$('controllerEadModel').value;if(device?.kind==='midi'&&context!=='frets'&&API.isEad(choice)&&hub.selectProfile(selected,choice))message('EAD model saved. Built-in mappings cover every drum color and kick in both layouts. Existing custom assignments are kept; Restore built-in layout loads the preset for a customized layout.');else refresh();});
    $('controllerRestoreBuiltins')?.addEventListener('click',()=>{hub.restoreBuiltin(selected,context);message('Built-in assignments restored for this layout. Test the inputs, then return to play.');});
    $('controllerEnabled').addEventListener('change',()=>hub.setEnabled($('controllerEnabled').checked));
    $('controllerCancelLearn').addEventListener('click',()=>{guided=null;hub.cancelLearn();message('Assignment cancelled.');});
    $('controllerPreset').addEventListener('click',()=>{guided=null;const info=hub.profileInfo(selected,context);if(info.effectiveProfile==='wii-rb-drums'){hub.restoreBuiltin(selected,context);message('Wii Rock Band drum profile restored. Test red, yellow, blue, green and kick.');return;}if(info.effectiveProfile==='rb4-drums'){hub.restoreBuiltin(selected,context);message('Rock Band 4 controller profile restored. Test every pad and kick; raw adapters use guided setup.');return;}hub.usePreset(selected,context,(API.isEad(info.effectiveProfile)||API.MIDI_KIT_PROFILES.includes(info.effectiveProfile))?info.effectiveProfile:API.baseProfile(info.effectiveProfile)==='gh-drums'?'ghwt-xbox360':'standard');message('Complete preset applied to this device and layout. Test the inputs, then return to play.');});
    $('controllerWorldTourPreset')?.addEventListener('click',()=>{if(hub.usePreset(selected,context,'ghwt-xbox360')){hub.selectProfile(selected,'gh-drums');message('World Tour Xbox 360 preset saved: Red B, Yellow Y, Blue X, Orange RB, Green A, Kick LB; four-lane play merges Orange and Green. Back = Overdrive, Start = Pause. Test every pad before playing.');}});
    $('controllerClear').addEventListener('click',()=>{guided=null;hub.clearProfile(selected,context);message('All assignments cleared for this device and layout.');});
    $('controllerEnableMidi').addEventListener('click',async()=>{
      $('controllerEnableMidi').disabled=true;message('Waiting for MIDI permission…');
      try{await hub.enableMidi();const midi=hub.list().find(d=>d.id===selected&&d.kind==='midi')||hub.list().find(d=>d.kind==='midi');if(midi)selected=midi.id;refresh();message(midi?'MIDI connected. General MIDI drum mappings are built in; saved custom controls take priority. Test your pads, then play.':'MIDI enabled, but no MIDI inputs were found. Connect a USB-MIDI interface or USB drum kit, then try again.');}
      catch(error){message(error.message);}finally{$('controllerEnableMidi').disabled=false;}
    });
    const close=()=>{guided=null;hub.cancelLearn();hub.reset();};dialog.addEventListener('close',close);dialog.addEventListener('cancel',close);
    refresh();return {refresh};
  };
})(window);
