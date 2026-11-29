const Original=require('../../public/drum-sounds.js');

function repeatedKitRecording(){
 const rate=22050,pcm=new Float32Array(rate*23);
 const hits=[['snare',.5],['hihat',3],['hihat',3.5],['hihat',4],['hihat',4.5],['tom',6],['tom',7.3],['cymbal',10],['floor',16],['kick',19]];
 for(const [voice,time] of hits){const sample=Original.sample(voice,rate);for(let i=0;i<sample.length;i++)pcm[Math.round(time*rate)+i]+=sample[i]*.65;}
 // A handling noise between drums must never become the next drum color.
 const noise=Original.sample('snare',rate);for(let i=0;i<noise.length;i++)pcm[Math.round(2*rate)+i]+=noise[i]*.012;
 return {duration:pcm.length/rate,length:pcm.length,sampleRate:rate,numberOfChannels:1,getChannelData:()=>pcm};
}

module.exports={repeatedKitRecording};
