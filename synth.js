(() => {
const canvas=document.getElementById('sky');
const startBtn=document.getElementById('startBtn');
const calmBtn=document.getElementById('calmBtn');
const phaseSlider=document.getElementById('moon');
const phaseLabel=document.getElementById('phaseLabel');
const tempoLabel=document.getElementById('tempoLabel');
const info=document.getElementById('info');
const ctx=canvas.getContext('2d');
let width=0,height=0;

function resize(){
  const dpr=window.devicePixelRatio||1;
  width=canvas.clientWidth;height=canvas.clientHeight;
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
}
resize();
window.addEventListener('resize',resize);

const phase=()=>parseFloat(phaseSlider.value)/100;

// share of the moon disc that is lit, from the same dark-disc offset drawMoon() uses
function darkOffset(p){return 0.12+1.88*Math.pow(p,1.4);}
function litFraction(p){
  const k=darkOffset(p);
  if(k>=2)return 1;
  const h=k/2;
  const overlap=2*Math.acos(h)-h*Math.sqrt(4-k*k);
  return 1-overlap/Math.PI;
}

function updateLabel(){
  const p=phase();
  const lit=Math.round(litFraction(p)*100);
  phaseLabel.textContent=p<0.03?'new moon':(p>0.97?'full moon':lit+'% lit');
}

let audioCtx=null,droneOsc=null,droneGain=null;
let baseLevel=0;
let audioOn=false;

function beatsPerMinute(){return 6+phase()*30;}

function updateTempo(){
  tempoLabel.textContent='Tide pulse: '+Math.round(beatsPerMinute())+' beats a minute, loudness '+Math.round(phase()*100)+'%';
}

// builds the audio graph once; after that the sea is only suspended and resumed
// the drone is a triangle wave at 110 Hz, so small laptop and phone speakers can actually play the moon's heartbeat
function buildAudio(){
  audioCtx=new (window.AudioContext||window.webkitAudioContext)();
  droneOsc=audioCtx.createOscillator();
  droneGain=audioCtx.createGain();
  droneOsc.type='triangle';
  droneOsc.frequency.value=110;
  droneGain.gain.value=0;
  droneOsc.connect(droneGain);
  droneGain.connect(audioCtx.destination);
  droneOsc.start();
}

// the start button is a real toggle: on resumes the audio clock, off suspends it
function setSea(on){
  audioOn=on;
  if(on){
    if(!audioCtx)buildAudio();
    else if(audioCtx.state==='suspended')audioCtx.resume();
    updateAudio();
  }else if(audioCtx){
    audioCtx.suspend();
  }
  startBtn.textContent=on?'Pause the sea':'Start the sea';
  info.textContent=on?'The sea is on. Slide the moon to change the tide.':'The sea is paused. Click the water to drop a note.';
}

// the drone follows the moon slider; the beat swell in onTideBeat is the only other thing that moves its gain
function updateAudio(){
  updateTempo();
  if(!audioCtx)return;
  const p=phase();
  const t=audioCtx.currentTime;
  const g=droneGain.gain;
  baseLevel=0.02+p*0.18;
  droneOsc.frequency.setTargetAtTime(110+p*10,t,0.2);
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value,t);
  g.setTargetAtTime(audioOn?baseLevel:0,t,0.2);
}

// glideFrom (optional): start higher and slide down to the pitch, like a drop falling through water
// blips only need the sea switched on: a brand-new AudioContext can sit in 'suspended' for a moment, and checking its state would swallow the very first note
function playBlip(pitch,vol=0.2,decay=0.5,glideFrom=0){
  if(!audioCtx||!audioOn)return;
  const t=audioCtx.currentTime;
  const osc=audioCtx.createOscillator();
  const gain=audioCtx.createGain();
  osc.type='sine';
  if(glideFrom>0){
    osc.frequency.setValueAtTime(glideFrom,t);
    osc.frequency.exponentialRampToValueAtTime(pitch,t+0.3);
  }else{
    osc.frequency.setValueAtTime(pitch,t);
  }
  gain.gain.setValueAtTime(vol,t);
  gain.gain.exponentialRampToValueAtTime(0.001,t+decay);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t+decay+0.1);
}

const WAVELENGTH=200;
const NOTE_SPEED=60;
const MAX_NOTES=40;
const MAX_RIPPLES=80;
const HOVER_RADIUS=14;
const SCOOP_RADIUS=18;
const JUST_DROPPED_TIME=1.5;
const START_DEPTH=6;
const SINK_RATE=2;
const SPLASH_EVERY=0.3;
const BOTTOM_MARGIN=16;
const BOB_AMP=3;
const SEPARATION=11;
const SIDE_CLOSE=14;
const MIN_GAP=12;
const NUDGE_SPEED=70;
const EDGE_KEEP=4;
const SEPARATE_PASSES=3;
const MAX_WAVE=14+34;
const SEA_LEVEL=0.55;
const PENTATONIC=[0,2,4,7,9];
const TRAIL_LEN=12;
const BOTTOM_KEEP=8;
const ROW_SPREAD=8;
// dots within this many pixels of the bottom edge form the shared bottom row
const ROW_BAND=40;
// the bottom row alternates between two fixed lanes this far apart, so neighbours can never sit on top of each other
const LANE_GAP=13;
// a click that lands in the water makes a bigger splash ring than the small ones notes make on their own
const CLICK_RIPPLE_SIZE=1.8;
let time=0;
let lastFrame=null;
let beatClock=0;
let moonFlash=0;
const notes=[];
const ripples=[];
let mouseX=-999,mouseY=-999;

function amplitudeTarget(){return 14+phase()*34;}
let ampNow=14;

// the wave rolls right (x - t), the same way the notes drift
function surfaceY(x,t){
  return height*SEA_LEVEL+Math.sin((x-t*100)/WAVELENGTH)*ampNow;
}

function noteOnScreen(n){return n.x>=0&&n.x<=width;}

// a dot belongs to the bottom row when it sits in the band just above the bottom edge
function isBottomRow(n){return n.y>height-ROW_BAND;}

// keep a dot between just under the surface and the shared floor; the bob is added after this, so it moves freely
function clampY(n,y){
  const lo=surfaceY(n.x,time)+4;
  const hi=n.floor;
  return Math.max(lo,Math.min(hi,y));
}

function snapToPentatonic(hz){
  const semis=12*Math.log2(hz/220);
  const octave=Math.floor(semis/12);
  const within=semis-octave*12;
  let best=PENTATONIC[0],bestDist=Infinity;
  for(const s of PENTATONIC){
    const d=Math.abs(within-s);
    if(d<bestDist){bestDist=d;best=s;}
  }
  return 220*Math.pow(2,(octave*12+best)/12);
}

// close, overlapping dots slide apart sideways only (draw() resets y each frame, so x is the axis that sticks)
// bottom-edge dots share one floor and bob in a narrow band, so they get a wider reach: they start pushing apart sooner and harder
// a few passes per frame spread a stack within about a second
function separateNotes(dt){
  for(let pass=0;pass<SEPARATE_PASSES;pass++){
    const maxPush=NUDGE_SPEED*dt/SEPARATE_PASSES;
    for(let i=0;i<notes.length;i++){
      for(let j=i+1;j<notes.length;j++){
        const a=notes[i],b=notes[j];
        const bottom=isBottomRow(a)||isBottomRow(b);
        const reachY=bottom?SEPARATION*2:SEPARATION;
        const reachX=bottom?SIDE_CLOSE*1.5:SIDE_CLOSE;
        if(Math.abs(a.y-b.y)>=reachY)continue;
        const dx=a.x-b.x;
        const gap=Math.abs(dx);
        if(gap>=reachX)continue;
        const left=dx<=0?a:b;
        const right=left===a?b:a;
        if(left.speed>right.speed)[left.speed,right.speed]=[right.speed,left.speed];
        const push=maxPush*(1-gap/reachX);
        const room=Math.max(0,left.x-EDGE_KEEP);
        const leftMove=Math.min(push/2,room);
        left.x-=leftMove;
        right.x+=push-leftMove;
        if(right.x-left.x<MIN_GAP)right.x=left.x+MIN_GAP;
      }
    }
  }
}

// the bottom row is one line: sort its dots by x, then ease each one right so it is always at least MIN_GAP from the dot before it
// the first dot never goes past the left edge, so no dot gets cut off there
// then park them on two fixed lanes (even index on the floor, odd index one LANE_GAP higher), never above the surface
// neighbours always sit on different lanes, and the spacing rule keeps same-lane dots apart
function spreadBottomRow(dt){
  const row=notes.filter(n=>isBottomRow(n)&&noteOnScreen(n)).sort((a,b)=>a.x-b.x);
  const k=Math.min(1,dt*ROW_SPREAD);
  for(let i=0;i<row.length;i++){
    const left=i>0?row[i-1].x+MIN_GAP:EDGE_KEEP+6;
    const want=Math.max(row[i].x,left);
    row[i].x=Math.max(left,row[i].x+(want-row[i].x)*k);
  }
  for(let i=0;i<row.length;i++){
    const floorY=Math.min(row[i].floor,height-BOTTOM_KEEP);
    const laneY=Math.max(surfaceY(row[i].x,time)+4,floorY-(i%2)*LANE_GAP);
    row[i].y=laneY;
  }
}

// size scales the ring: clicks pass a bigger one so the splash reads clearly on the water
function addRipple(x,y,size=1){
  ripples.push({x:x,y:y,age:0,size:size});
  if(ripples.length>MAX_RIPPLES)ripples.shift();
}

// on every tide beat the moon flashes and the notes ripple; the drone swell and soft re-pings only sound while the sea is on
// flash and swell share this one clock, so you see and hear the same beat
function onTideBeat(){
  moonFlash=1;
  const sounding=!!(audioCtx&&audioOn);
  if(sounding){
    const t=audioCtx.currentTime;
    const g=droneGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value,t);
    g.setTargetAtTime(baseLevel*1.5,t,0.08);
    g.setTargetAtTime(baseLevel*0.5,t+0.35,0.6);
  }
  for(const note of notes){
    if(!noteOnScreen(note))continue;
    if(sounding)playBlip(note.pitch,0.05,0.8);
    note.flash=1;
    addRipple(note.x,note.y);
  }
}

function drawMoon(p,flash){
  const mx=width*0.8;
  const my=height*0.2;
  // each beat swells the disc too, so the pulse shows even at full moon where the halo alpha is capped
  const r=(26+p*10)*(1+flash*0.08);
  const haloR=r*(2.6+p*1.8+flash*0.4);
  const glow=ctx.createRadialGradient(mx,my,r*0.5,mx,my,haloR);
  glow.addColorStop(0,`rgba(255,255,210,${Math.min(1,0.4+p*0.5+flash*0.35)})`);
  glow.addColorStop(0.45,`rgba(255,250,200,${Math.min(1,0.12+p*0.25+flash*0.15)})`);
  glow.addColorStop(1,'rgba(255,255,210,0)');
  ctx.fillStyle=glow;
  ctx.beginPath();
  ctx.arc(mx,my,haloR,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle=`rgba(251,251,232,${0.55+0.45*p})`;
  ctx.beginPath();
  ctx.arc(mx,my,r,0,Math.PI*2);
  ctx.fill();
  // a dark disc slides across the moon to make the phases
  const dark=r*darkOffset(p);
  ctx.save();
  ctx.beginPath();
  ctx.arc(mx,my,r,0,Math.PI*2);
  ctx.clip();
  ctx.fillStyle='#0e2543';
  ctx.beginPath();
  ctx.arc(mx+dark,my,r,0,Math.PI*2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle=`rgba(200,220,255,${0.4+0.2*(1-p)})`;
  ctx.lineWidth=1.5;
  ctx.beginPath();
  ctx.arc(mx,my,r,0,Math.PI*2);
  ctx.stroke();
  if(flash>0.01){
    ctx.strokeStyle=`rgba(255,255,220,${flash*0.7})`;
    ctx.lineWidth=2+flash*3;
    ctx.beginPath();
    ctx.arc(mx,my,r+4+(1-flash)*14,0,Math.PI*2);
    ctx.stroke();
  }
}

// a small dark pill with the Hz text, so the label reads over the water
function drawHzLabel(note,flipLeft,alpha){
  const text=Math.round(note.pitch)+' Hz';
  ctx.font='11px sans-serif';
  const tw=ctx.measureText(text).width;
  const lx=flipLeft?note.x-12:note.x+12;
  const ly=note.y+4;
  const left=flipLeft?lx-tw-6:lx-4;
  ctx.globalAlpha=alpha;
  ctx.fillStyle='rgba(8,20,38,0.78)';
  ctx.beginPath();
  if(ctx.roundRect)ctx.roundRect(left,ly-13,tw+8,17,6);
  else ctx.rect(left,ly-13,tw+8,17);
  ctx.fill();
  ctx.textAlign=flipLeft?'right':'left';
  ctx.fillStyle='rgba(232,241,255,0.95)';
  ctx.fillText(text,lx,ly);
}

function draw(now){
  if(lastFrame===null)lastFrame=now;
  const dt=Math.min(0.05,(now-lastFrame)/1000);
  lastFrame=now;
  time+=dt;
  ampNow+=(amplitudeTarget()-ampNow)*Math.min(1,dt*3);

  const beatsBefore=Math.floor(beatClock);
  beatClock+=dt*beatsPerMinute()/60;
  if(Math.floor(beatClock)>beatsBefore)onTideBeat();
  moonFlash=Math.max(0,moonFlash-dt*3);

  ctx.clearRect(0,0,width,height);

  const sky=ctx.createLinearGradient(0,0,0,height);
  sky.addColorStop(0,'#10284a');
  sky.addColorStop(0.6,'#0b1a2e');
  sky.addColorStop(1,'#050d18');
  ctx.fillStyle=sky;
  ctx.fillRect(0,0,width,height);

  drawMoon(phase(),moonFlash);

  ctx.beginPath();
  ctx.moveTo(0,height);
  for(let x=0;x<=width;x+=2)ctx.lineTo(x,surfaceY(x,time));
  ctx.lineTo(width,height);
  ctx.closePath();
  const water=ctx.createLinearGradient(0,height*0.6,0,height);
  water.addColorStop(0,'#1d4f7f');
  water.addColorStop(1,'#071a30');
  ctx.fillStyle=water;
  ctx.fill();

  ctx.beginPath();
  for(let x=0;x<=width;x+=2){
    const y=surfaceY(x,time);
    if(x===0)ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
  }
  ctx.strokeStyle='#4da6ff';
  ctx.lineWidth=2;
  ctx.stroke();

  // while the sea is paused the whole canvas dims a little, so the quiet state is visible at a glance
  if(!audioOn){
    ctx.fillStyle='rgba(5,13,24,0.28)';
    ctx.fillRect(0,0,width,height);
  }

  for(let i=ripples.length-1;i>=0;i--){
    const r=ripples[i];
    r.age+=dt;
    const k=r.age/0.8;
    const s=r.size||1;
    ctx.strokeStyle=`rgba(180,220,255,${0.6*(1-k)})`;
    ctx.lineWidth=1.5;
    ctx.beginPath();
    ctx.ellipse(r.x,r.y,(4+k*24)*s,(2+k*8)*s,0,0,Math.PI*2);
    ctx.stroke();
    if(r.age>=0.8)ripples.splice(i,1);
  }

  // notes drift, ease toward their own depth and bob; they loop from the left edge after the right
  ctx.font='11px sans-serif';
  ctx.textBaseline='alphabetic';
  for(const note of notes){
    note.x+=note.speed*dt;
    if(note.x>width+12){note.x-=width+24;note.trail=[];}
    note.depth+=(note.targetDepth-note.depth)*Math.min(1,dt*SINK_RATE);
    // settle inside the surface-and-floor range first, then add the bob
    const base=clampY(note,surfaceY(note.x,time)+note.depth);
    // dots near the shared floor bob less, so the bottom row settles into a calm line and spreads sideways instead of jittering into each other
    const nearFloor=Math.min(1,Math.max(0.3,(note.floor-base)/12));
    const bob=Math.sin(time*1.3+note.bobPhase)*BOB_AMP*nearFloor;
    // the final clamp keeps the dot inside the surface and the canvas
    note.y=Math.min(height-BOTTOM_KEEP,Math.max(surfaceY(note.x,time)+4,base+bob));
    // leave a short glowing trail of where the note has been
    note.trailT=(note.trailT||0)-dt;
    if(note.trailT<=0){
      (note.trail=note.trail||[]).push({x:note.x,y:note.y});
      if(note.trail.length>TRAIL_LEN)note.trail.shift();
      note.trailT=0.05;
    }
    if(note.targetDepth-note.depth>3){
      note.splashTimer=(note.splashTimer||0)-dt;
      if(note.splashTimer<=0){
        addRipple(note.x,note.y);
        note.splashTimer=SPLASH_EVERY;
      }
    }
    if(!note.landed&&note.targetDepth-note.depth<0.5){
      note.landed=true;
      addRipple(note.x,note.y);
    }
    note.flash=Math.max(0,note.flash-dt*2.5);
    note.labelTimer=Math.max(0,(note.labelTimer||0)-dt);
  }
  separateNotes(dt);
  spreadBottomRow(dt);

  for(const note of notes){
    const alpha=Math.max(0,Math.min(1,(width-12-note.x)/60,(note.x+12)/40));
    if(alpha<=0.01)continue;
    // trail: older points are fainter and smaller
    const tr=note.trail||[];
    for(let i=0;i<tr.length;i++){
      ctx.globalAlpha=alpha*0.35*(i+1)/tr.length;
      ctx.fillStyle=note.color;
      ctx.beginPath();
      ctx.arc(tr[i].x,tr[i].y,1.5+i*0.25,0,Math.PI*2);
      ctx.fill();
    }
    ctx.globalAlpha=alpha;
    const r=6+note.flash*4;
    ctx.fillStyle=note.color;
    ctx.beginPath();
    ctx.arc(note.x,note.y,r,0,Math.PI*2);
    ctx.fill();
    if(note.flash>0.01){
      ctx.strokeStyle=`rgba(255,255,255,${note.flash*0.8})`;
      ctx.lineWidth=2;
      ctx.stroke();
    }
    const hovered=Math.hypot(note.x-mouseX,note.y-mouseY)<HOVER_RADIUS;
    if(hovered||note.labelTimer>0)drawHzLabel(note,note.x>width-70,alpha);
  }
  ctx.globalAlpha=1;
  ctx.textAlign='left';

  requestAnimationFrame(draw);
}

canvas.addEventListener('mousemove',(e)=>{
  const rect=canvas.getBoundingClientRect();
  mouseX=e.clientX-rect.left;
  mouseY=e.clientY-rect.top;
});
canvas.addEventListener('mouseleave',()=>{
  mouseX=-999;
  mouseY=-999;
});

canvas.addEventListener('click',(e)=>{
  // only the very first click starts the audio; after a pause, clicks drop silent notes until Resume
  if(!audioCtx)setSea(true);
  const rect=canvas.getBoundingClientRect();
  const x=e.clientX-rect.left;
  const y=e.clientY-rect.top;

  // clicking right on a dot scoops that note out
  let hit=-1,hitDist=SCOOP_RADIUS;
  for(let i=0;i<notes.length;i++){
    const n=notes[i];
    if(!noteOnScreen(n))continue;
    const d=Math.hypot(n.x-x,n.y-y);
    if(d<hitDist){hitDist=d;hit=i;}
  }
  if(hit>=0){
    const gone=notes.splice(hit,1)[0];
    playBlip(gone.pitch*0.5,0.12,0.4);
    addRipple(gone.x,gone.y);
    info.textContent=`Scooped the ${Math.round(gone.pitch)} Hz note. Click the water for another.`;
    return;
  }

  const surf=surfaceY(x,time);
  const floor=height-BOTTOM_MARGIN-BOB_AMP;
  // the deepest a note may settle, leaving room for the lowest the wave can reach
  const roomDepth=Math.max(START_DEPTH,floor-(height*SEA_LEVEL+MAX_WAVE));
  const span=Math.max(1,floor-surf);
  // sky clicks plunge deeper the higher they are, across the whole sky above the water
  const plunge=y<surf?Math.max(0,Math.min(span,span*(surf-y)/Math.max(1,surf))):0;
  const rawNoteY=y<surf
    ?Math.min(floor,surf+6+plunge)
    :Math.min(floor,Math.max(surf+6,y));
  // scale the depth into the usable range instead of clamping, so different heights get different depths
  const rel=Math.min(1,Math.max(0,(rawNoteY-surf)/span));
  const targetDepth=START_DEPTH+rel*(roomDepth-START_DEPTH);
  // pitch and depth both come from rel, so a click's pitch always matches the depth it settles at
  const pitch=snapToPentatonic(220*Math.pow(2,(1-rel)*2.5));
  const glideFrom=plunge>0?pitch*1.4:0;
  playBlip(pitch,0.2,0.5,glideFrom);
  notes.push({
    x:x,
    depth:START_DEPTH,
    targetDepth:targetDepth,
    y:surf+START_DEPTH,
    floor:floor,
    speed:NOTE_SPEED*(0.85+Math.random()*0.3),
    bobPhase:Math.random()*Math.PI*2,
    pitch:pitch,
    flash:0,
    splashTimer:0,
    trail:[],
    landed:targetDepth-START_DEPTH<1,
    labelTimer:JUST_DROPPED_TIME,
    color:`hsl(${Math.random()*360},80%,65%)`
  });
  let overflow='';
  if(notes.length>MAX_NOTES){
    notes.shift();
    overflow='Oldest note sank. ';
  }
  addRipple(x,surf,CLICK_RIPPLE_SIZE);
  const splash=plunge>0?'Splash! ':'';
  // while paused the note is dropped silently, so say so instead of implying it sounds
  const quiet=audioOn?'':'Paused, silent until Start. ';
  info.textContent=splash+`${Math.round(pitch)} Hz note. `+quiet+overflow+'Click a dot to scoop it.';
});

calmBtn.addEventListener('click',()=>{
  const count=notes.length;
  notes.length=0;
  for(const fx of [0.2,0.5,0.8]){
    const cx=width*fx;
    addRipple(cx,surfaceY(cx,time));
  }
  info.textContent=count>0
    ?`Calmed: ${count} note${count===1?'':'s'} sank out of sight.`
    :'Already calm. Click the water to drop a note.';
});

startBtn.addEventListener('click',()=>setSea(!audioOn));
phaseSlider.addEventListener('input',()=>{
  updateAudio();
  updateLabel();
});

updateLabel();
updateTempo();
requestAnimationFrame(draw);
})();
