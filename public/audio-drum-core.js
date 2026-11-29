/* Local, calibrated acoustic drum recognition. No chart or song is consulted. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RiffAudioDrumCore=api;})(typeof window==='object'?window:globalThis,()=>{
 'use strict';
 const SIZE=2048,HOP=256,BANDS=48,ROLES=['snare','hihat','tom','cymbal','floor','kick'];
 const LABELS=['Red snare','Yellow hi-hat','Blue tom','Orange cymbal','Green floor tom','Kick'];
 const COMBINATIONS=[...ROLES.flatMap((role,i)=>ROLES.slice(i+1).map(other=>role+'+'+other)),'snare+hihat+kick','snare+cymbal+kick','snare+floor+kick'];
 const label=key=>key.split('+').map(r=>LABELS[ROLES.indexOf(r)]).join(' + ');
 const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0),norm=a=>Math.sqrt(dot(a,a));
 const unit=a=>{const n=norm(a);return Array.from(a,x=>x/Math.max(n,1e-12));};
 function validFeature(a){return Array.isArray(a)&&a.length===BANDS&&a.every(x=>Number.isFinite(x)&&x>=0&&x<=1e6)&&norm(a)>1e-8;}
 function template(samples){if(samples.length<3||!samples.every(validFeature))return null;const normalized=samples.map(unit),mean=unit(Array.from({length:BANDS},(_,i)=>normalized.reduce((n,a)=>n+a[i],0)/samples.length));return normalized.every(a=>dot(a,mean)>.72)?mean:null;}
 function conflicts(templates){const roles=ROLES.filter(r=>validFeature(templates[r])),pairs=[];for(let i=0;i<roles.length;i++)for(let j=i+1;j<roles.length;j++)if(dot(unit(templates[roles[i]]),unit(templates[roles[j]]))>.965)pairs.push([roles[i],roles[j]]);return pairs;}
 function classify(feature,templates,combinations={}){
  if(!validFeature(feature))return {roles:[],confidence:0};const roles=ROLES.filter(r=>validFeature(templates[r]));if(roles.length<2)return {roles:[],confidence:0};
  const v=unit(feature),w=roles.map(r=>unit(templates[r])),scores=w.map(t=>dot(v,t)),order=scores.map((s,i)=>i).sort((a,b)=>scores[b]-scores[a]);
  const learned=COMBINATIONS.filter(key=>validFeature(combinations[key]));
  if(learned.length){
   const candidates=[...roles.map((r,i)=>({roles:[r],score:scores[i]})),...learned.map(key=>({roles:key.split('+'),score:dot(v,unit(combinations[key]))}))].sort((a,b)=>b.score-a.score);
   const [first,next]=candidates;
   // Measured combined attacks compete with individual sounds. Never add colors
   // just because a combination was selected in setup or a chart expects them.
   // Only near-exact measured overlaps use a narrower margin against
   // competing attacks. Lower-confidence matches keep the original guard.
   if(first.score>=.86){const margin=first.roles.length>1&&first.score>=.98?.015:.035;if(first.score-next.score<margin)return {roles:[],confidence:first.score};return {roles:first.roles,confidence:first.score};}
  }
  const best=order[0],second=order[1];
  // A mathematical mixture of two unrelated drums can fit a changed snare
  // spectrum. Multiple colors require a measured combination from this kit;
  // never synthesize untrained pad pairs from a single ambiguous attack.
  if(scores[best]<.79||scores[best]-scores[second]<.035)return {roles:[],confidence:scores[best]||0};
  return {roles:[roles[best]],confidence:scores[best]};
 }
 const similarity=(a,b)=>validFeature(a)&&validFeature(b)?dot(unit(a),unit(b)):0;
 function recognize(feature,templates,combinations={},ringing={},variants={}){
  let result=classify(feature,templates,combinations);
  // A mean can hide a distinct, valid strike. Only rescue an uncertain result
  // using a measured example, with a stricter confidence and runner-up margin.
  // Confident original results (including snare) retain their exact behavior.
  if(!result.roles.length&&validFeature(feature)&&ROLES.filter(r=>validFeature(templates[r])).length>=2){
   const candidates=ROLES.filter(r=>validFeature(templates[r])).map(role=>({role,score:Math.max(similarity(feature,templates[role]),...(Array.isArray(variants[role])?variants[role]:[]).slice(0,3).filter(validFeature).map(v=>similarity(feature,v)))}));
   for(const key of COMBINATIONS)if(validFeature(combinations[key]))candidates.push({role:key,score:similarity(feature,combinations[key])});
   candidates.sort((a,b)=>b.score-a.score);const best=candidates[0],next=candidates[1];
   // Toms use the mean separation margin, or a slightly narrower margin
   // for strong measured matches. Taking
   // the strongest of three real strikes must not demand a larger gap.
   // Changed/open hi-hat attacks allow a lower score only with twice that
   // separation. Cymbal recovery needs a wide gap too; kick uses the mean margin.
   // Snare retains its previous recovery thresholds.
   const minimum=best?.role==='hihat'?.82:best?.role==='cymbal'?.86:.90;
   const margin=['hihat','cymbal'].includes(best?.role)?.07:['tom','floor'].includes(best?.role)?(best.score>=.92?.025:.035):best?.role==='kick'?.035:.06;
   if(best&&['snare','hihat','tom','cymbal','floor','kick'].includes(best.role)&&variants[best.role]?.length>=3&&best.score>=minimum&&best.score-(next?.score||0)>=margin)result={roles:[best.role],confidence:best.score,matchedVariant:true};
  }
  // A changed/open hi-hat can be farther from its learned attack while still
  // being much clearer than every other voice. Recover only uncertain hits,
  // require three measured examples, and keep combinations as rivals.
  if(!result.roles.length&&validFeature(feature)&&validFeature(templates.hihat)&&variants.hihat?.length>=3){
   const examples=(Array.isArray(variants.hihat)?variants.hihat:[]).slice(0,3).filter(validFeature);
   const own=Math.max(similarity(feature,templates.hihat),...examples.map(v=>similarity(feature,v)));
   const rivals=ROLES.filter(r=>r!=='hihat'&&validFeature(templates[r])).map(r=>Math.max(similarity(feature,templates[r]),...(Array.isArray(variants[r])?variants[r]:[]).slice(0,3).filter(validFeature).map(v=>similarity(feature,v))));
   for(const key of COMBINATIONS)if(validFeature(combinations[key]))rivals.push(similarity(feature,combinations[key]));
   if(examples.length===3&&rivals.length&&own>=.75&&own-Math.max(...rivals)>=.15)result={roles:['hihat'],confidence:own,matchedVariant:true,distinctHihat:true};
  }
  // Similar measured overlaps can agree on some pads even when the full
  // combination is uncertain. Keep only the intersection of every close
  // candidate; never invent extra colors or consult expected chart notes.
  if(!result.roles.length&&validFeature(feature)){
   const candidates=ROLES.filter(r=>validFeature(templates[r])).map(role=>({roles:[role],score:Math.max(similarity(feature,templates[role]),...(Array.isArray(variants[role])?variants[role]:[]).slice(0,3).filter(validFeature).map(v=>similarity(feature,v)))}));
   for(const key of COMBINATIONS)if(validFeature(combinations[key]))candidates.push({roles:key.split('+'),score:similarity(feature,combinations[key])});
   candidates.sort((a,b)=>b.score-a.score);const best=candidates[0];
   if(best?.score>=.90){const close=candidates.filter(c=>best.score-c.score<.035);
    if(close.length>=2&&close.some(c=>c.roles.length>1)){const common=best.roles.filter(role=>close.every(c=>c.roles.includes(role)));
     if(common.length)result={roles:common,confidence:Math.min(...close.map(c=>c.score)),partialMatch:true};
    }
   }
  }
  // Snare attacks vary with position and strength. Compare every saved snare
  // example before accepting a tom or an added crash, even when the averaged
  // templates gave the original classifier a confident result.
  if(result.roles.length&&validFeature(feature)&&validFeature(templates.snare)){
   const score=r=>Math.max(similarity(feature,templates[r]),...(Array.isArray(variants[r])?variants[r]:[]).slice(0,3).filter(validFeature).map(v=>similarity(feature,v)));
   const snare=score('snare');
   // Low drums need a stronger lead over the learned snare; a changed
   // snare attack can otherwise look like a floor tom. Bright cymbals
   // also compete with snare examples rather than only hi-hat examples.
   if(result.roles.length===1&&['tom','floor','cymbal'].includes(result.roles[0])){
    const role=result.roles[0],margin=role==='cymbal'?.06:.10;
    if(score(role)-snare<margin)result={roles:[],confidence:result.confidence};
   }
   if(result.roles.includes('snare')&&result.roles.includes('cymbal')){
    const key=result.roles.join('+'),combined=similarity(feature,combinations[key]);
    if(combined-snare<.06){
     const rival=Math.max(...ROLES.filter(r=>r!=='snare').map(score));
     result=snare>=.86&&snare-rival>=.025?{roles:['snare'],confidence:snare,partialMatch:true}:{roles:[],confidence:Math.max(combined,snare)};
    }
   }
  }
  // Hi-hat/cymbal means must also compete against measured strike examples.
  // A close rival is uncertain even when averaging hid it from classify().
  // Never turn an ambiguous cymbal directly into a hi-hat or vice versa.
  if(result.roles.length===1&&['hihat','cymbal'].includes(result.roles[0])){
   const role=result.roles[0],other=role==='hihat'?'cymbal':'hihat';
   const examples=r=>(Array.isArray(variants[r])?variants[r]:[]).slice(0,3).filter(validFeature);
   const rivals=examples(other);
   if(rivals.length===3){
    const own=Math.max(result.confidence,...examples(role).map(v=>similarity(feature,v)));
    const rival=Math.max(similarity(feature,templates[other]),...rivals.map(v=>similarity(feature,v)));
    if(own-rival<.035)result={roles:[],confidence:Math.max(own,rival)};
   }
  }
  if(!result.roles.length)return result;
  let tail=0,hatTail=0,cymbalTail=0,tailRole='';for(const role of ROLES)for(const sample of (Array.isArray(ringing[role])?ringing[role]:[]).slice(0,8)){const score=similarity(feature,sample);if(score>tail){tail=score;tailRole=role;}if(role==='hihat')hatTail=Math.max(hatTail,score);if(role==='cymbal')cymbalTail=Math.max(cymbalTail,score);}
  // Learned tails must win decisively. No blanket cooldown: a clear new hit
  // or measured combination can still score immediately during ringing.
  // Open hi-hat decay can closely resemble a kick. A near-exact measured
  // hi-hat tail may win with a smaller margin; a stronger fresh attack
  // still wins, and no color is blocked merely because a hi-hat was hit.
  // Near-exact learned Orange decay can also resemble low drums. Keep it
  // as cymbal ringing rather than firing another color; fresh attacks win.
  if(cymbalTail>=.97&&cymbalTail>result.confidence+.02)return {roles:[],confidence:cymbalTail,reason:'ringing',ringingRole:'cymbal'};
  if(hatTail>=.97&&hatTail>result.confidence+.02)return {roles:[],confidence:hatTail,reason:'ringing'};
  if(tail>=.9&&(tail>result.confidence+.035||(result.matchedVariant&&result.confidence-tail<.02)))return {roles:[],confidence:tail,reason:'ringing',ringingRole:tailRole};
  return result;
 }
 const lane=(role,four=false)=>({snare:0,hihat:1,tom:2,cymbal:3,floor:four?3:4,kick:5}[role]);
 function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
  for(let len=2;len<=n;len<<=1){const angle=-2*Math.PI/len,cr=Math.cos(angle),ci=Math.sin(angle);for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<len/2;j++){const k=i+j,l=k+len/2,tr=wr*re[l]-wi*im[l],ti=wr*im[l]+wi*re[l];re[l]=re[k]-tr;im[l]=im[k]-ti;re[k]+=tr;im[k]+=ti;const next=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=next;}}}
 }
 class StreamDetector{
  constructor(sampleRate,{threshold=.012,templates={},ringing={},variants={}}={}){this.rate=sampleRate;this.threshold=threshold;this.setProfile(templates,ringing,variants);this.bandFloor=new Float64Array(BANDS);this.roleEnergy={};this.ring=new Float32Array(SIZE);this.re=new Float64Array(SIZE);this.im=new Float64Array(SIZE);this.prev=new Float64Array(BANDS);this.window=Float64Array.from({length:SIZE},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(SIZE-1)));this.map=Int16Array.from({length:SIZE/2},(_,i)=>{const hz=i*sampleRate/SIZE;return hz>=45&&hz<Math.min(12000,sampleRate/2)?Math.min(BANDS-1,Math.floor(Math.log(hz/45)/Math.log(12000/45)*BANDS)):-1;});this.position=0;this.samples=0;this.last=-1;this.lastMeter=-1;this.energy=0;this.pending=null;this.attackPeak=0;this.attackArmed=true;}
  setProfile(templates={},ringing={},variants={}){this.templates=Object.fromEntries(ROLES.filter(r=>validFeature(templates[r])).map(r=>[r,unit(templates[r])]));this.ringing=ringing||{};this.variants=variants||{};}
  push(channels,startTime,onFrame){const n=channels[0]?.length||0;for(let i=0;i<n;i++){let sample=0;for(const channel of channels)sample+=channel[i]||0;sample/=Math.max(1,channels.length);this.ring[this.position]=sample;this.position=(this.position+1)%SIZE;this.samples++;if(this.samples>=SIZE&&this.samples%HOP===0)this.analyze(startTime+i/this.rate,onFrame);}}
  analyze(time,emit){let energy=0,peak=0;for(let i=0;i<SIZE;i++){const x=this.ring[(this.position+i)%SIZE];energy+=x*x;peak=Math.max(peak,Math.abs(x));this.re[i]=x*this.window[i];this.im[i]=0;}const rms=Math.sqrt(energy/SIZE),fresh=rms>=this.energy*.98;this.energy=rms;fft(this.re,this.im);const bands=new Float64Array(BANDS);
   for(let i=1;i<this.map.length;i++){const b=this.map[i];if(b>=0){bands[b]+=(this.re[i]**2+this.im[i]**2)/(SIZE*SIZE);}}
   let flux=0,total=0;const feature=Array.from(bands,(p,i)=>{const value=Math.sqrt(p),rise=Math.max(0,value-this.prev[i]);flux+=rise;total+=value;this.prev[i]=value;return rise;});
   // Rearm on a spectral valley, not a fixed delay. One sustained rising
   // attack must finish before another onset can begin; rapid fresh attacks
   // can still follow as soon as their spectral growth falls and rises again.
   if(!this.attackArmed){this.attackPeak=Math.max(this.attackPeak,flux);if(flux<this.attackPeak*.35)this.attackArmed=true;}
   if(time-this.lastMeter>.1){this.lastMeter=time;emit({type:'meter',rms,clipping:peak>=.985,time});}
   // Low-frequency resonances need a longer rebound guard than sharp attacks.
   // Bright ringing masks new cymbal attacks, so use a smaller spectral rise
   // there while rejecting a falling energy envelope. The classifier still
   // decides the colors; detection never consults the chart or repeats a lane.
   const low=feature.reduce((n,x,i)=>n+(i<20?x:0),0)>flux*.65;
   const bright=feature.reduce((n,x,i)=>n+(i>30?x:0),0)>flux*.65;
   // Compare new spectral growth with its recent background, rather than
   // accepting every small surge while a loud drum is fading. Update this
   // baseline continuously so it releases for quiet strikes after ringing.
   const contrast=flux>Math.max(1e-9,(this.fluxFloor||0)*(low?1.5:2));this.fluxFloor=(this.fluxFloor||0)*.9+flux*.1;
   // Only a clear match to a learned quieter voice gets a lower volume gate.
   // Compare its own spectral bands so a fading snare cannot mask a new tom.
   let assisted=false;
   if(Object.keys(this.templates).length>=2){
    const match=recognize(feature,this.templates,{},this.ringing,this.variants),role=match.roles.length===1?match.roles[0]:null;
    for(const r of ['hihat','tom','floor','cymbal','kick']){const weights=this.templates[r];if(!weights)continue;
     const growth=dot(feature,weights),magnitude=Array.from(bands,(p,i)=>Math.sqrt(p)*weights[i]).reduce((a,b)=>a+b,0),background=dot(Array.from(this.bandFloor),weights),rising=magnitude>=(this.roleEnergy[r]||0)*.98;
     this.roleEnergy[r]=magnitude;
     if(role===r&&(match.confidence>=.86||(r==='hihat'&&match.distinctHihat))&&rms>=this.threshold/2&&rising&&growth>magnitude*.13&&growth>Math.max(1e-9,background*2))assisted=true;
    }
   }
   for(let i=0;i<BANDS;i++)this.bandFloor[i]=this.bandFloor[i]*.9+feature[i]*.1;
   // Spectral growth catches a fresh hit without counting an unchanged ringing tail.
   if(this.pending){const p=this.pending;for(let i=0;i<BANDS;i++)p.feature[i]=Math.max(p.feature[i],feature[i]);p.clipping||=peak>=.985;p.rms=Math.max(p.rms,rms);if(time>=p.until){this.pending=null;emit({type:'onset',feature:p.feature,rms:p.rms,clipping:p.clipping,time:p.time});}}
   else if(this.attackArmed&&((rms>=this.threshold&&flux>total*(bright?.06:.13)&&fresh&&contrast)||assisted)&&time-this.last>(low?.045:.03)){this.last=time;this.attackArmed=false;this.attackPeak=flux;this.pending={feature,time:time-.003,until:time+.027,rms,clipping:peak>=.985};}
  }
 }
 return {SIZE,HOP,BANDS,ROLES,LABELS,COMBINATIONS,label,unit,template,conflicts,similarity,recognize,lane,validFeature,StreamDetector};
});
