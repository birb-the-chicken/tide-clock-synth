(() => {
  const canvas = document.getElementById('sky');
  const startBtn = document.getElementById('startBtn');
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

  function updateLabel() {
    const p = phase();
    phaseLabel.textContent = p < 0.03 ? 'new moon' : (p > 0.97 ? 'full moon' : Math.round(p * 100) + '% lit');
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

  function playBlip(pitch) {
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, t);
    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  const WAVELENGTH = 200;
  const NOTE_SPEED = 60;   // pixels per second
  const MAX_NOTES = 40;
  let time = 0;
  let lastFrame = null;
  const notes = [];
  const ripples = [];

  // the wave height the water is aiming for: calm at new moon, tall swells at full moon
  function amplitudeTarget() {
    return 14 + phase() * 34;
  }
  // the wave height actually shown, eased toward the target so the sea swells instead of jumping
  let ampNow = 14;

  function surfaceY(x, t) {
    return height * 0.7 + Math.sin((x + t * 100) / WAVELENGTH) * ampNow;
  }

  // higher in the water column = higher pitch (about 220 Hz at the bottom, up to 1250 Hz near the top)
  function pitchForHeight(y) {
    const top = height * 0.7 - ampNow;
    const span = Math.max(1, height - top);
    const rel = Math.min(1, Math.max(0, 1 - (y - top) / span));
    return 220 * Math.pow(2, rel * 2.5);
  }

  function drawMoon(p) {
    const mx = width * 0.8;
    const my = height * 0.2;
    const r = 26 + p * 10;
    // a wide halo that gets brighter and reaches further out as the moon fills
    const haloR = r * (2.6 + p * 1.8);
    const glow = ctx.createRadialGradient(mx, my, r * 0.5, mx, my, haloR);
    glow.addColorStop(0, `rgba(255,255,210,${0.3 + p * 0.6})`);
    glow.addColorStop(0.45, `rgba(255,250,200,${p * 0.22})`);
    glow.addColorStop(1, 'rgba(255,255,210,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(mx, my, haloR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(251,251,232,${0.3 + 0.7 * p})`;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw(now) {
    if (lastFrame === null) lastFrame = now;
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    time += dt;
    ampNow += (amplitudeTarget() - ampNow) * Math.min(1, dt * 3);

    ctx.clearRect(0, 0, width, height);

    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#10284a');
    sky.addColorStop(0.6, '#0b1a2e');
    sky.addColorStop(1, '#050d18');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    drawMoon(phase());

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

    // ripples where notes were dropped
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

    // notes drift along the current and ride the wave surface at their own depth
    ctx.textAlign = 'center';
    for (const note of notes) {
      note.x += NOTE_SPEED * dt;
      note.y = surfaceY(note.x, time) + note.depth;
      ctx.fillStyle = note.color;
      ctx.beginPath();
      ctx.arc(note.x, note.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(232,241,255,0.75)';
      ctx.font = '11px sans-serif';
      ctx.fillText(Math.round(note.pitch) + ' Hz', note.x, note.y - 10);
    }
    for (let i = notes.length - 1; i >= 0; i--) {
      if (notes[i].x > width + 10) notes.splice(i, 1);
    }

    requestAnimationFrame(draw);
  }

  canvas.addEventListener('click', (e) => {
    if (!audioCtx) startAudio();
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const surf = surfaceY(x, time);
    // always land inside the water: at least 6px under the surface, at most 8px above the bottom
    const noteY = Math.min(height - 8, Math.max(surf + 6, y));
    const depth = noteY - surf;
    const pitch = pitchForHeight(noteY);
    playBlip(pitch);
    notes.push({
      x: x,
      depth: depth,
      y: noteY,
      pitch: pitch,
      color: `hsl(${Math.random() * 360},80%,65%)`
    });
    if (notes.length > MAX_NOTES) notes.shift();
    ripples.push({ x: x, y: surf, age: 0 });
    info.textContent = `Note at ${Math.round(pitch)} Hz. Higher in the water means a higher note. Drop another one.`;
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
