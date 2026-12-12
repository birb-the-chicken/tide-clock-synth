// synth.js – basic working version for Tide Clock Synth
// This script sets up a simple audio drone, a moon phase slider affecting tempo/volume,
// draws a wave animation on a canvas, and lets you click to drop a note (a circle) that drifts.

(() => {
  // Grab UI elements (must exist in index.html)
  const startBtn = document.querySelector('button#start') || document.querySelector('button');
  const phaseSlider = document.querySelector('input[type="range"]');
  const canvas = document.querySelector('canvas#wave') || document.createElement('canvas');
  if (!canvas.id) canvas.id = 'wave';
  if (!canvas.parentNode) document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  let width, height;
  function resize() {
    width = canvas.width = canvas.clientWidth;
    height = canvas.height = canvas.clientHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  // Audio setup
  let audioCtx, droneOsc, gainNode;
  function startAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    droneOsc = audioCtx.createOscillator();
    gainNode = audioCtx.createGain();
    droneOsc.type = 'sine';
    droneOsc.frequency.setValueAtTime(30, audioCtx.currentTime); // low drone
    droneOsc.connect(gainNode).connect(audioCtx.destination);
    droneOsc.start();
    updateAudio();
  }

  // Update drone tempo (via playbackRate) and volume based on moon phase
  function updateAudio() {
    if (!audioCtx) return;
    const phase = parseFloat(phaseSlider.value); // 0 = new, 1 = full
    // tempo: map phase to a small detune range
    const detune = (phase - 0.5) * 200; // +/-100 cents
    droneOsc.detune.setTargetAtTime(detune, audioCtx.currentTime, 0.1);
    // volume: louder at full moon
    const vol = 0.1 + phase * 0.3; // 0.1 to 0.4
    gainNode.gain.setTargetAtTime(vol, audioCtx.currentTime, 0.1);
  }

  // Wave animation parameters
  let time = 0;
  const notes = [];

  function draw() {
    ctx.clearRect(0, 0, width, height);
    // Background gradient (night sky to water)
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#10284a');
    grad.addColorStop(0.6, '#0b1a2e');
    grad.addColorStop(1, '#001');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Moon glow
    const phase = parseFloat(phaseSlider.value);
    const moonX = width * 0.8;
    const moonY = height * 0.2;
    const moonRadius = 30 + phase * 10; // bigger at full
    const glow = ctx.createRadialGradient(moonX, moonY, moonRadius * 0.5, moonX, moonY, moonRadius * 2);
    glow.addColorStop(0, `rgba(255,255,200,${0.6 + phase * 0.4})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonRadius * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonRadius, 0, Math.PI * 2);
    ctx.fill();

    // Simple sine wave for water surface
    const amplitude = 20 + phase * 15; // taller at full
    const wavelength = 200;
    ctx.strokeStyle = '#4da6ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= width; x++) {
      const y = height * 0.7 + Math.sin((x + time * 100) / wavelength) * amplitude;
      ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Draw floating notes
    notes.forEach((note, i) => {
      // Update position: drift right slowly, rise/fall with sine wave
      note.x += 0.5;
      note.y = height * 0.7 + Math.sin((note.x + time * 100) / wavelength) * amplitude - note.offset;
      ctx.fillStyle = note.color;
      ctx.beginPath();
      ctx.arc(note.x, note.y, 6, 0, Math.PI * 2);
      ctx.fill();
    });
    // Remove notes that moved off‑screen
    while (notes.length && notes[0].x > width + 10) notes.shift();

    time += 0.016;
    requestAnimationFrame(draw);
  }

  // Click to drop a note
  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const heightFromSurface = Math.max(0, (height * 0.7) - y);
    const pitch = 200 + (heightFromSurface / height) * 400; // simple mapping
    // Play a short beep using the same AudioContext
    if (audioCtx) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pitch, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.5);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.5);
    }
    // Store visual note
    notes.push({
      x: x,
      offset: Math.random() * 20,
      color: `hsl(${Math.random() * 360},80%,60%)`
    });
  });

  // UI wiring
  if (startBtn) startBtn.addEventListener('click', startAudio);
  if (phaseSlider) {
    phaseSlider.min = 0;
    phaseSlider.max = 1;
    phaseSlider.step = 0.01;
    phaseSlider.value = 0; // start at new moon
    phaseSlider.addEventListener('input', updateAudio);
  }

  // Kick off drawing loop
  draw();
})();
