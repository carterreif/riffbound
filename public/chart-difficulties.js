/* One measured Expert chart, four playable arrangements. No invented onsets. */
(function(root){
  'use strict';
  const MAX_DURATION=15*60,MAX_REFERENCE_DURATION=MAX_DURATION+15;
  const LEVELS=['easy','medium','hard','expert'];
  const NAMES={easy:'Easy',medium:'Medium',hard:'Hard',expert:'Expert'};
  const WINDOWS={easy:.19,medium:.16,hard:.14,expert:.125};
  const APPROACH={easy:3.1,medium:2.7,hard:2.4,expert:2.15};
  const frets=(instrument,level)=>['guitar','bass'].includes(instrument)?level==='easy'?3:level==='medium'?4:5:5;
  function drumLayout(quality){
    if(['four','five'].includes(quality?.drumLayout))return quality.drumLayout;
    const ref=quality?.communityReferences?.drums;
    if(ref)return /^Guitar Hero(?:\b|:)|^Band Hero\b/i.test(ref.game||ref.setlist||'')&&!ref.guitarOnly?'five':'four';
    return quality?.imports?.drums?.layout==='four'?'four':'five';
  }
  function fourDrums(notes){
    const floorTimes=new Set(notes.filter(n=>n.voiceMapped&&n.drumVoice==='floor').map(n=>n.time));
    const pads=new Map(),orangeTimes=new Set(notes.filter(n=>n.lane===3).map(n=>n.time));
    for(const note of notes){
      // Five-lane Orange + Green becomes Blue + Green in Clone Hero.
      // This preserves the two-pad chord rather than dropping its tom hit.
      const voiceLane=note.voiceMapped?{snare:0,hihat:1,tom:2,cymbal:floorTimes.has(note.time)?2:3,floor:3,kick:5}[note.drumVoice]:undefined;
      // Detected/source-marked voices take priority over an ambiguous pad color.
      // Keep the floor tom Green when a cymbal arrives with it; never swap it Blue.
      const lane=voiceLane??(note.lane===4?(orangeTimes.has(note.time)?2:3):note.lane),key=note.time+':'+lane,prior=pads.get(key),next={...note,lane,duration:0};
      if(prior){
        if(prior.drumVoice!==next.drumVoice){delete prior.drumVoice;delete prior.voiceMapped;}
        if(prior.rollDuration||next.rollDuration)prior.rollDuration=Math.max(prior.rollDuration||0,next.rollDuration||0);
        if(prior.velocity!==undefined||next.velocity!==undefined)prior.velocity=Math.max(prior.velocity||0,next.velocity||0);
        if(prior.ghost!==undefined||next.ghost!==undefined)prior.ghost=prior.ghost===true&&next.ghost===true;
      }else pads.set(key,next);
    }
    return [...pads.values()].sort((a,b)=>a.time-b.time||a.lane-b.lane).map((n,id)=>({...n,id}));
  }
  const fourDrumLevels=levels=>Object.fromEntries(Object.entries(levels).map(([level,notes])=>[level,fourDrums(notes)]));
  const drumPlayLayout=quality=>['four','five'].includes(quality?.drumPlayLayout)?quality.drumPlayLayout:drumLayout(quality);
  const drumViews=new WeakMap();
  const DRUM_VOICES=['snare','hihat','tom','cymbal','floor','kick'];
  const drumVoice=lane=>DRUM_VOICES[lane];
  function fiveDrumMap(reference,beat){
    const map=new Map(),groups=new Map();let lastHat=-Infinity;
    for(const n of reference){const key=n.time.toFixed(6);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(n);}
    for(const group of [...groups.values()].sort((a,b)=>a[0].time-b[0].time)){
      const time=group[0].time,kick=group.some(n=>n.lane===5),yellow=group.some(n=>n.lane===1),green=group.some(n=>n.lane===3),tom=group.some(n=>n.lane===2);
      for(const n of group){
        // Source Pro markers take priority. Four-pad sources without markers
        // need an adaptation: separated kick accents and cymbal/tom chords
        // guide the cymbal split, without adding attacks or shifting time.
        let lane=DRUM_VOICES.indexOf(n.drumVoice);
        if(lane<0){lane=n.lane===3?4:n.lane;if(n.lane===1&&(kick&&time-lastHat>=beat*1.5||green))lane=3;if(n.lane===3&&!yellow&&kick)lane=3;if(n.lane===3&&yellow&&tom)lane=4;}
        map.set(n.time.toFixed(6)+':'+n.lane,lane);
      }
      if(yellow)lastHat=time;
    }
    return map;
  }
  function playDrums(notes,quality,{reference=notes,beat=.5}={}){
    const source=drumLayout(quality),target=drumPlayLayout(quality);if(source===target)return notes;
    beat=Number.isFinite(beat)&&beat>0?beat:.5;
    let views=drumViews.get(reference);if(!views){views=new Map();drumViews.set(reference,views);}const key=source+':'+target+':'+beat;
    if(!views.has(key))views.set(key,{notes:new WeakMap(),mapping:target==='five'?fiveDrumMap(reference,beat):null});const view=views.get(key);
    if(!view.notes.has(notes)){
      if(target==='four')view.notes.set(notes,fourDrums(notes));
      else{
        const merged=new Map(),fallback=fiveDrumMap(notes,beat);for(const n of notes){const lane=DRUM_VOICES.includes(n.drumVoice)?DRUM_VOICES.indexOf(n.drumVoice):view.mapping.get(n.time.toFixed(6)+':'+n.lane)??fallback.get(n.time.toFixed(6)+':'+n.lane)??(n.lane===3?4:n.lane),next={...n,lane},id=n.time.toFixed(6)+':'+lane,old=merged.get(id);
          if(old){if(n.rollDuration)old.rollDuration=Math.max(old.rollDuration||0,n.rollDuration);if(n.velocity)old.velocity=Math.max(old.velocity||0,n.velocity);if(n.ghost!==undefined||old.ghost!==undefined)old.ghost=n.ghost===true&&old.ghost===true;}
          else merged.set(id,next);
        }
        view.notes.set(notes,[...merged.values()].sort((a,b)=>a.time-b.time||a.lane-b.lane).map((n,id)=>({...n,id})));
      }
    }
    return view.notes.get(notes);
  }
  function reduce(notes,instrument,beat,level){
    const drums=instrument==='drums';
    const gap=level==='easy'?Math.max(.35,beat*1.15):level==='medium'?Math.max(.18,beat*.6):Math.max(.08,beat*.28);
    const kickGap=level==='easy'?Math.max(.55,beat*2):level==='medium'?Math.max(.25,beat):Math.max(.12,beat*.5);
    const maxHands=drums?(level==='hard'?2:1):(level==='easy'?1:2),groups=[];
    for(const note of notes){
      let group=groups[groups.length-1];
      // Only true simultaneous notes form a chord; no grid snapping.
      if(!group||note.time-group.time>.001){group={time:note.time,notes:[]};groups.push(group);}
      group.notes.push(note);
    }
    let lastHand=-Infinity,lastKick=-Infinity;const selected=[];
    for(const group of groups){
      if(drums&&group.time-lastKick>=kickGap){
        const kick=group.notes.find(n=>n.lane===5);if(kick){selected.push(kick);lastKick=kick.time;}
      }
      if(group.time-lastHand<gap)continue;
      const hands=group.notes.filter(n=>!drums||n.lane!==5);
      if(drums)hands.sort((a,b)=>[0,4,1,3,2][a.lane]-[0,4,1,3,2][b.lane]);
      if(hands.length){selected.push(...hands.slice(0,maxHands));lastHand=group.time;}
    }
    return selected.sort((a,b)=>a.time-b.time||a.lane-b.lane);
  }
  function build(expert,instrument,beat=.5){
    beat=Number.isFinite(beat)&&beat>0?beat:.5;
    const full=expert.map(n=>{
      if(instrument!=='drums')return {...n};
      // Drum lanes identify kit voices, never pitches or held frets.
      const {pitch,...hit}=n;return {...hit,duration:0};
    }).sort((a,b)=>a.time-b.time||a.lane-b.lane);
    // Soft attacks remain on Expert; accents carry the simpler arrangements.
    const hard=reduce(full.filter(n=>!n.ghost),instrument,beat,'hard'),medium=reduce(hard,instrument,beat,'medium'),easy=reduce(medium,instrument,beat,'easy');
    const result={};
    for(const [level,source] of Object.entries({easy,medium,hard,expert:full})){
      const count=frets(instrument,level),notes=[],lastTimes=new Map();
      for(const note of source){
        const lane=count<5?Math.round(note.lane*(count-1)/4):note.lane;
        // Collapsing five pitch positions to three/four frets can merge a chord.
        // Expert is preserved byte-for-byte apart from IDs and object identity.
        if(level!=='expert'&&Math.abs(note.time-(lastTimes.get(lane)??-Infinity))<=.001)continue;lastTimes.set(lane,note.time);
        notes.push({...note,lane,id:notes.length});
      }
      result[level]=notes;
    }
    return result;
  }
  function upgrade(charts,instrument,beat){
    if(!charts||!Array.isArray(charts.expert))return charts;
    if(instrument==='drums'&&Object.values(charts).some(notes=>Array.isArray(notes)&&notes.some(n=>n.duration!==0||n.pitch!==undefined))){
      charts=Object.fromEntries(Object.entries(charts).map(([level,notes])=>[level,Array.isArray(notes)?notes.map(n=>{const {pitch,...hit}=n;return {...hit,duration:0};}):notes]));
    }
    if(Array.isArray(charts.medium)&&Array.isArray(charts.hard))return charts;
    // The hidden normal key preserves old Standard charts in portable backups.
    // New arrangements come from the original Expert events without audio analysis.
    return {...charts,...build(charts.expert,instrument,beat)};
  }
  function upgradeAll(charts,beat){return Object.fromEntries(Object.entries(charts).map(([instrument,levels])=>[instrument,upgrade(levels,instrument,beat)]));}
  const api={MAX_DURATION,MAX_REFERENCE_DURATION,LEVELS,NAMES,WINDOWS,APPROACH,frets,drumLayout,drumPlayLayout,drumVoice,DRUM_VOICES,playDrums,fourDrums,fourDrumLevels,build,upgrade,upgradeAll};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RiffDifficulties=api;
})(typeof window!=='undefined'?window:globalThis);
