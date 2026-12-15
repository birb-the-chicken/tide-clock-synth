(() => {
  const canvas = document.getElementById('sky');
  const startBtn = document.getElementById('startBtn');
  const calmBtn = document.getElementById('calmBtn');
  const phaseSlider = document.getElementById('moon');
  const phaseLabel = document.getElementById('phaseLabel');
  const tempoLabel = document.getElementById('tempoLabel');
  const info = document.getElementById('info');
  const ctx = canvas.getContext('2d');
  let width = 0, height = 0;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const phase = () => parseFloat(phaseSlider.value) / 100;

  // share of the moon's disc that is lit, from the same dark-disc offset that drawMoon() uses
  // (two equal circles of radius 1 whose centres are k apart: lit = 1 - overlap / pi)
  function darkOffset(p) {
    return 0.12 + 1.88 * Math.pow(p, 1.4);
  }
  function litFraction(p) {
    const k = darkOffset(p);
    if (k >= 2) return 1;
    const h = k / 2;
    const overlap = 2 * Math.acos(h) - h * Math.sqrt(4 - k * k);
    return 1 - overlap / Math.PI;
  }

  function updateLabel() {
    const p = phase();
    const lit = Math.round(litFraction(p) * 100);
    phaseLabel.textContent = p < 0.03 ? 'new moon' : (p > 0.97 ? 'full moon' : lit + '% lit');
  }

  let audioCtx = null, droneOsc = null, droneGain = null, pulseOsc = null, pulseDepth = null;

  function beatsPerMinute() {
    return 6 + phase() * 30;
  }

  function updateTempo() {
    const p = phase();
    tempoLabel.textContent = 'Tide pulse: ' + Math.round(beatsPerMinute()) + ' beats a minute, loudness ' + Math.round(p * 100) + '%';
  }

  function startAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return;
    }
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    droneOsc = audioCtx.createOscillator();
    droneGain = audioCtx.createGain();
    droneOsc.type = 'sine';
    droneOsc.frequency.value = 55;
    droneGain.gain.value = 0;
    droneOsc.connect(droneGain);
    droneGain.connect(audioCtx.destination);
    droneOsc.start();

    // slow tide pulse: an LFO wobbling the drone's loudness
    pulseOsc = audioCtx.createOscillator();
    pulseDepth = audioCtx.createGain();
    pulseOsc.type = 'sine';
    pulseOsc.connect(pulseDepth);
    pulseDepth.connect(droneGain.gain);
    pulseOsc.start();

    updateAudio();
    startBtn.textContent = 'The sea is on';
  }

  function updateAudio() {
    updateTempo();
    if (!audioCtx) return;
    const p = phase();
    const t = audioCtx.currentTime;
    const level = 0.02 + p * 0.18;
    droneOsc.frequency.setTargetAtTime(55 + p * 10, t, 0.2);
    droneGain.gain.setTargetAtTime(level, t, 0.2);
    pulseOsc.frequency.setTargetAtTime(beatsPerMinute() / 60, t, 0.2);
    pulseDepth.gain.setTargetAtTime(level * 0.5, t, 0.2);
  }

  // glideFrom (optional): start a little higher and slide down to the note's pitch, like a drop falling through water
  function playBlip(pitch, vol = 0.2, decay = 0.5, glideFrom = 0) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    if (glideFrom > 0) {
      osc.frequency.setValueAtTime(glideFrom, t);
      osc.frequency.exponentialRampToValueAtTime(pitch, t + 0.3);
    } else {
      osc.frequency.setValueAtTime(pitch, t);
    }
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + decay);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + decay + 0.1);
  }

  const WAVELENGTH = 200;
  const NOTE_SPEED = 60;   // pixels per second, the average drift
  const MAX_NOTES = 40;
  const MAX_RIPPLES = 80;  // keeps the splash rings from piling up forever
  const HOVER_RADIUS = 14; // how close the mouse must be to a dot to read its Hz
  const SCOOP_RADIUS = 18; // how close a click must be to a dot to scoop that note out
  const JUST_DROPPED_TIME = 1.5; // seconds the newest note shows its Hz after you drop it
  const START_DEPTH = 6;   // every note starts just under the surface and sinks to its target depth
  const SINK_RATE = 2;     // how quickly a note eases toward its target depth (per second)
  const SPLASH_EVERY = 0.3; // seconds between the small rings a sinking note leaves behind
  const BOTTOM_MARGIN = 16; // dots never sink closer than this to the bottom edge
  const BOB_AMP = 3;        // how far each dot bobs up and down on its own
  const SEPARATION = 11;    // dots closer than this vertically, and also close sideways, get pushed apart sideways
  const SIDE_CLOSE = 14;    // how close sideways two dots must be before they count as overlapping
  const MIN_GAP = 12;       // hard floor: two dots on the same lane are never closer sideways than this after a nudge
  const NUDGE_SPEED = 40;   // pixels per second that two overlapping dots slide apart sideways
  const EDGE_KEEP = 4;      // a dot pushed left stops at this distance from the left edge, so it never vanishes off screen
  const SEPARATE_PASSES = 2; // two passes per frame so a chain of three close dots fully untangles
  const MAX_WAVE = 14 + 34; // the tallest the swell can get (amplitudeTarget at full moon)
  // C major pentatonic, in semitones above the base note: notes snap here so drops sound like a tune
  const PENTATONIC = [0, 2, 4, 7, 9];
  let time = 0;
  let lastFrame = null;
  // counts tide pulse beats; each whole number crossed is one beat
  let beatClock = 0;
  // 1 right after each tide beat, fading back to 0 so the moon visibly pulses with the tide
  let moonFlash = 0;
  const notes = [];
  const ripples = [];
  // where the mouse is over the canvas; far away when it is not
  let mouseX = -999, mouseY = -999;
  // how many pairs of dots were close enough to need a nudge this frame (shown with the D key as a visible check)
  let crowded = 0;
  let showDebug = false;

  // the wave height the water is aiming for: calm at new moon, tall swells at full moon
  function amplitudeTarget() {
    return 14 + phase() * 34;
  }
  // the wave height actually shown, eased toward the target so the sea swells instead of jumping
  let ampNow = 14;

  // the wave rolls to the right (x - t), the same way the notes drift, so water and notes flow together
  function surfaceY(x, t) {
    return height * 0.7 + Math.sin((x - t * 100) / WAVELENGTH) * ampNow;
  }

  // a note is only audible and clickable while it is actually on screen (fading edges count as off)
  function noteOnScreen(n) {
    return n.x >= 0 && n.x <= width;
  }

  // keep a dot between just under the surface and its floor (the floor already leaves room for the bob)
  function clampY(n, y) {
    const lo = surfaceY(n.x, time) + 4;
    const hi = n.floor + BOB_AMP;
    return Math.max(lo, Math.min(hi, y));
  }

  // snap a raw frequency to the nearest pentatonic step, keeping the octave
  function snapToPentatonic(hz) {
    const semis = 12 * Math.log2(hz / 220);
    const octave = Math.floor(semis / 12);
    const within = semis - octave * 12;
    let best = PENTATONIC[0], bestDist = Infinity;
    for (const s of PENTATONIC) {
      const d = Math.abs(within - s);
      if (d < bestDist) { bestDist = d; best = s; }
    }
    return 220 * Math.pow(2, (octave * 12 + best) / 12);
  }

  // higher in the water column = higher pitch (about 220 Hz at the bottom, up to 1250 Hz near the top), snapped to the scale
  function pitchForHeight(y) {
    const top = height * 0.7 - ampNow;
    const span = Math.max(1, height - top);
    const rel = Math.min(1, Math.max(0, 1 - (y - top) / span));
    return snapToPentatonic(220 * Math.pow(2, rel * 2.5));
  }

  // dots that sit close vertically and overlap sideways slide apart sideways. Only x is changed here,
  // because draw() recomputes y every frame, so a vertical nudge would never stick. The push is strongest
  // when two dots sit right on top of each other and fades to nothing as they reach SIDE_CLOSE apart.
  // The push is shared between both dots. A dot near the left edge can only move as far as EDGE_KEEP allows,
  // and whatever it cannot move is handed to the other dot, so the pair always spreads out.
  // If the dot on the left is the faster one, it is catching up from behind, so the two swap speeds
  // and the pair drifts apart on its own instead of staying stuck together.
  // Last, a hard MIN_GAP guarantees that two dots on the same lane never sit on top of each other.
  // The whole pass runs SEPARATE_PASSES times per frame, with the first pass doing the counting for the D readout.
  function separateNotes(dt) {
    crowded = 0;
    for (let pass = 0; pass < SEPARATE_PASSES; pass++) {
      const maxPush = NUDGE_SPEED * dt / SEPARATE_PASSES;
      for (let i = 0; i < notes.length; i++) {
        for (let j = i + 1; j < notes.length; j++) {
          const a = notes[i], b = notes[j];
          if (Math.abs(a.y - b.y) >= SEPARATION) continue;
          const dx = a.x - b.x;
          const gap = Math.abs(dx);
          if (gap >= SIDE_CLOSE) continue;
          if (pass === 0) crowded++;
          const left = dx <= 0 ? a : b;
          const right = left === a ? b : a;
          if (left.speed > right.speed) [left.speed, right.speed] = [right.speed, left.speed];
          const push = maxPush * (1 - gap / SIDE_CLOSE);
          // the left dot takes half the push if it has room to the edge, otherwise as much as it can
          const room = Math.max(0, left.x - EDGE_KEEP);
          const leftMove = Math.min(push / 2, room);
          left.x -= leftMove;
          right.x += push - leftMove;
          // hard floor: the right dot is never closer than MIN_GAP to the left one on the same lane
          if (right.x - left.x < MIN_GAP) right.x = left.x + MIN_GAP;
        }
      }
    }
  }

  function addRipple(x, y) {
    ripples.push({ x: x, y: y, age: 0 });
    if (ripples.length > MAX_RIPPLES) ripples.shift();
  }

  // on every tide pulse beat, the moon flashes and each note in view is softly re-pinged and its dot flashes
  function onTideBeat() {
    moonFlash = 1;
    if (!audioCtx) return;
    for (const note of notes) {
      if (!noteOnScreen(note)) continue;
      playBlip(note.pitch, 0.05, 0.8);
      note.flash = 1;
      addRipple(note.x, note.y);
    }
  }

  function drawMoon(p, flash) {
    const mx = width * 0.8;
    const my = height * 0.2;
    // each tide beat also swells the disc itself, so the pulse shows even at full moon where the halo alpha is capped
    const r = (26 + p * 10) * (1 + flash * 0.08);
    // a wide halo that gets brighter and reaches further out as the moon fills; never fully invisible.
    // each tide beat adds a bright flash to the halo, which fades back out
    const haloR = r * (2.6 + p * 1.8 + flash * 0.4);
    const glow = ctx.createRadialGradient(mx, my, r * 0.5, mx, my, haloR);
    glow.addColorStop(0, `rgba(255,255,210,${Math.min(1, 0.4 + p * 0.5 + flash * 0.35)})`);
    glow.addColorStop(0.45, `rgba(255,250,200,${Math.min(1, 0.12 + p * 0.25 + flash * 0.15)})`);
    glow.addColorStop(1, 'rgba(255,255,210,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(mx, my, haloR, 0, Math.PI * 2);
    ctx.fill();
    // the disc itself keeps a pale floor brightness, so a new moon still reads against the dark sky
    ctx.fillStyle = `rgba(251,251,232,${0.55 + 0.45 * p})`;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    // phases: a dark disc, clipped to the moon, slides across it. Close to centre it hides almost
    // all of the moon (thin crescent at new moon); pushed fully to the right it uncovers the whole disc (full moon).
    // The offset is curved so the halfway slider position is about half lit (see litFraction)
    const dark = r * darkOffset(p);
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#0e2543';
    ctx.beginPath();
    ctx.arc(mx + dark, my, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // a thin rim keeps the whole round moon outlined, so the unlit part still reads
    ctx.strokeStyle = `rgba(200,220,255,${0.4 + 0.2 * (1 - p)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.stroke();
    // on each beat a bright ring bursts outward from the disc, so the pulse reads even at full moon
    if (flash > 0.01) {
      ctx.strokeStyle = `rgba(255,255,220,${flash * 0.7})`;
      ctx.lineWidth = 2 + flash * 3;
      ctx.beginPath();
      ctx.arc(mx, my, r + 4 + (1 - flash) * 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // a small dark pill with the Hz text on it, so the label reads clearly over the water
  function drawHzLabel(note, flipLeft, alpha) {
    const text = Math.round(note.pitch) + ' Hz';
    ctx.font = '11px sans-serif';
    const tw = ctx.measureText(text).width;
    const lx = flipLeft ? note.x - 12 : note.x + 12;
    const ly = note.y + 4;
    const left = flipLeft ? lx - tw - 6 : lx - 4;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(8,20,38,0.78)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(left, ly - 13, tw + 8, 17, 6);
    else ctx.rect(left, ly - 13, tw + 8, 17);
    ctx.fill();
    ctx.textAlign = flipLeft ? 'right' : 'left';
    ctx.fillStyle = 'rgba(232,241,255,0.95)';
    ctx.fillText(text, lx, ly);
  }

  function draw(now) {
    if (lastFrame === null) lastFrame = now;
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    time += dt;
    ampNow += (amplitudeTarget() - ampNow) * Math.min(1, dt * 3);

    // advance the tide pulse clock; crossing a whole number is a beat
    const beatsBefore = Math.floor(beatClock);
    beatClock += dt * beatsPerMinute() / 60;
    if (Math.floor(beatClock) > beatsBefore) onTideBeat();
    // the moon flash fades out smoothly after each beat
    moonFlash = Math.max(0, moonFlash - dt * 3);

    ctx.clearRect(0, 0, width, height);

    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#10284a');
    sky.addColorStop(0.6, '#0b1a2e');
    sky.addColorStop(1, '#050d18');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    drawMoon(phase(), moonFlash);

    // water body under the surface
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width; x += 2) ctx.lineTo(x, surfaceY(x, time));
    ctx.lineTo(width, height);
    ctx.closePath();
    const water = ctx.createLinearGradient(0, height * 0.6, 0, height);
    water.addColorStop(0, '#1d4f7f');
    water.addColorStop(1, '#071a30');
    ctx.fillStyle = water;
    ctx.fill();

    // surface line
    ctx.beginPath();
    for (let x = 0; x <= width; x += 2) {
      const y = surfaceY(x, time);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#4da6ff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // ripples where notes were dropped, scooped, re-pinged, splashed or calmed
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.age += dt;
      const k = r.age / 0.8;
      ctx.strokeStyle = `rgba(180,220,255,${0.6 * (1 - k)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, 4 + k * 24, 2 + k * 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (r.age >= 0.8) ripples.splice(i, 1);
    }

    // notes drift along the current at their own speed and ride the wave surface at their own depth.
    // They ease down from the surface toward their target depth, so sky drops visibly sink.
    // Each dot also bobs gently on its own, held between the surface and the shared floor so they never clump on the bottom edge.
    // They loop: a note that drifts off the right edge dissolves and reappears from the left.
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'alphabetic';
    for (const note of notes) {
      note.x += note.speed * dt;
      if (note.x > width + 12) note.x -= width + 24;
      note.depth += (note.targetDepth - note.depth) * Math.min(1, dt * SINK_RATE);
      const bob = Math.sin(time * 1.3 + note.bobPhase) * BOB_AMP;
      note.y = clampY(note, surfaceY(note.x, time) + note.depth + bob);
      // while a sky drop is still sinking, it leaves a small splash ring every so often
      if (note.targetDepth - note.depth > 3) {
        note.splashTimer = (note.splashTimer || 0) - dt;
        if (note.splashTimer <= 0) {
          addRipple(note.x, note.y);
          note.splashTimer = SPLASH_EVERY;
        }
      }
      // a sky drop makes one bigger splash when it finally settles at its depth
      if (!note.landed && note.targetDepth - note.depth < 0.5) {
        note.landed = true;
        addRipple(note.x, note.y);
      }
      note.flash = Math.max(0, note.flash - dt * 2.5);
      note.labelTimer = Math.max(0, (note.labelTimer || 0) - dt);
    }
    // once every dot has its place for this frame, slide any overlapping neighbours apart sideways
    separateNotes(dt);

    for (const note of notes) {
      // fade out near the right edge, fade back in after the left edge
      const alpha = Math.max(0, Math.min(1, (width - 12 - note.x) / 60, (note.x + 12) / 40));
      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      const r = 6 + note.flash * 4;
      ctx.fillStyle = note.color;
      ctx.beginPath();
      ctx.arc(note.x, note.y, r, 0, Math.PI * 2);
      ctx.fill();
      if (note.flash > 0.01) {
        ctx.strokeStyle = `rgba(255,255,255,${note.flash * 0.8})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // Hz text is hidden by default: it only shows when the mouse is over a dot, or right after you drop a note
      const hovered = Math.hypot(note.x - mouseX, note.y - mouseY) < HOVER_RADIUS;
      if (hovered || note.labelTimer > 0) {
        const flipLeft = note.x > width - 70;
        drawHzLabel(note, flipLeft, alpha);
      }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';

    // press D to see how many dot pairs are crowded this frame, so the clumping can be checked on screen
    if (showDebug) {
      const dbg = 'close pairs: ' + crowded + '  dots: ' + notes.length;
      ctx.font = '12px monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = crowded > 0 ? '#ffb3b3' : '#b3ffc8';
      ctx.fillText(dbg, width - 8, height - 8);
      ctx.textAlign = 'left';
    }

    requestAnimationFrame(draw);
  }

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = e.clientX - rect.left;
    mouseY = e.clientY - rect.top;
  });
  canvas.addEventListener('mouseleave', () => {
    mouseX = -999;
    mouseY = -999;
  });

  canvas.addEventListener('click', (e) => {
    if (!audioCtx) startAudio();
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // clicking right on a dot scoops that note out of the sea instead of dropping a new one
    let hit = -1, hitDist = SCOOP_RADIUS;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (!noteOnScreen(n)) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < hitDist) { hitDist = d; hit = i; }
    }
    if (hit >= 0) {
      const gone = notes.splice(hit, 1)[0];
      playBlip(gone.pitch * 0.5, 0.12, 0.4);
      addRipple(gone.x, gone.y);
      info.textContent = `Scooped the ${Math.round(gone.pitch)} Hz note. Click the water for another.`;
      return;
    }

    const surf = surfaceY(x, time);
    // every dropped note shares the same floor; sideways nudging keeps bottom dots from stacking
    const floor = height - BOTTOM_MARGIN - BOB_AMP;
    // the deepest a note may settle: the floor minus the lowest the wave can reach, so a tall swell never pins it flat
    const roomDepth = Math.max(START_DEPTH, floor - (height * 0.7 + MAX_WAVE));
    // a click above the surface (in the sky) plunges deeper the higher it is: plunge = min(room left above the floor, 60% of the gap)
    const plunge = y < surf ? Math.max(0, Math.min(floor - surf, (surf - y) * 0.6)) : 0;
    const rawNoteY = y < surf
      ? Math.min(floor, surf + 6 + plunge)
      : Math.min(floor, Math.max(surf + 6, y));
    const targetDepth = Math.min(rawNoteY - surf, roomDepth);
    // the pitch comes from the raw click depth, so a click near the bottom always sounds deep
    const pitch = pitchForHeight(rawNoteY);
    // a sky drop starts higher and glides down into its pitch, like something falling through water
    const glideFrom = plunge > 0 ? pitch * 1.4 : 0;
    playBlip(pitch, 0.2, 0.5, glideFrom);
    notes.push({
      x: x,
      depth: START_DEPTH,       // starts near the surface and eases down
      targetDepth: targetDepth, // where it settles
      y: surf + START_DEPTH,
      floor: floor,             // the lowest this dot may sink
      speed: NOTE_SPEED * (0.85 + Math.random() * 0.3), // each dot drifts at its own pace so neighbours pull apart
      bobPhase: Math.random() * Math.PI * 2,
      pitch: pitch,
      flash: 0,
      splashTimer: 0,
      landed: targetDepth - START_DEPTH < 1, // only sky drops that really sink get a landing splash
      labelTimer: JUST_DROPPED_TIME,
      color: `hsl(${Math.random() * 360},80%,65%)`
    });
    // when the sea is full, the oldest note quietly leaves so the new one always fits
    let overflow = '';
    if (notes.length > MAX_NOTES) {
      notes.shift();
      overflow = 'Oldest note sank. ';
    }
    addRipple(x, surf);
    const splash = plunge > 0 ? 'Splash! ' : '';
    info.textContent = splash + `${Math.round(pitch)} Hz note. ` + overflow + 'Click a dot to scoop it.';
  });

  // 'Calm the sea' empties every note at once, with a few ripples spreading across the water
  calmBtn.addEventListener('click', () => {
    const count = notes.length;
    notes.length = 0;
    for (const fx of [0.2, 0.5, 0.8]) {
      const cx = width * fx;
      addRipple(cx, surfaceY(cx, time));
    }
    info.textContent = count > 0
      ? `Calmed: ${count} note${count === 1 ? '' : 's'} sank out of sight.`
      : 'Already calm. Click the water to drop a note.';
  });

  // D toggles the crowding readout in the corner of the sea
  document.addEventListener('keydown', (e) => {
    if (e.key === 'd' || e.key === 'D') showDebug = !showDebug;
  });

  startBtn.addEventListener('click', startAudio);
  phaseSlider.addEventListener('input', () => {
    updateAudio();
    updateLabel();
  });

  updateLabel();
  updateTempo();
  requestAnimationFrame(draw);
})();
