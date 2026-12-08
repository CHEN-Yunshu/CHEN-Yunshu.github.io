/* Synthetic IVUS illustration. No patient images, measurements or external assets. */
(function () {
  'use strict';
  const canvas = document.getElementById('ivusReconstruction');
  if (!canvas) return;
  const toggle = document.getElementById('motionToggle');
  let ctx;
  try { ctx = canvas.getContext('2d', { alpha: true }); } catch (_) {}
  if (!ctx) {
    canvas.dataset.unavailable = 'true';
    if (toggle) toggle.hidden = true;
    return;
  }
  if (!canvas.hasAttribute('role')) canvas.setAttribute('role', 'img');
  if (!canvas.hasAttribute('aria-label')) canvas.setAttribute('aria-label', 'Illustration of lumen and EEM contours reconstructed into a vessel, with a moving cross-sectional slice.');

  const TAU = Math.PI * 2;
  const RINGS = 37, SIDES = 48, COUNT = RINGS * SIDES;
  const world = new Float32Array(COUNT * 2 * 3);
  const projected = new Float32Array(COUNT * 2 * 3);
  const faces = [];
  const palette = [
    ['rgba(46,224,193,.025)', 'rgba(60,233,204,.044)', 'rgba(72,237,211,.065)'],
    ['rgba(255,113,158,.030)', 'rgba(255,115,160,.050)', 'rgba(255,126,171,.072)']
  ];
  let width = 1, height = 1, scale = 1, elapsed = 0, raf = 0;
  let previous = 0, lastDraw = -Infinity, inView = true;
  let manualPaused = null;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = media.matches;
  let glow = null;

  function centre(z) {
    return [0.13 * Math.sin(z * 0.85), 0.1 * Math.cos(z * 1.05)];
  }
  function radius(z, angle, layer) {
    const waist = Math.exp(-Math.pow((z + 0.25) / 0.95, 2));
    if (layer === 0) return (0.91 + 0.055 * Math.cos(z * 1.25)) *
      (1 + 0.045 * Math.sin(angle * 3 + z * 0.6) + 0.055 * Math.cos(angle * 2 - z * 0.35));
    return (0.57 - 0.105 * waist + 0.025 * Math.sin(z * 1.3)) *
      (1 + 0.08 * Math.cos(angle * 2 + z * 0.55) + 0.035 * Math.sin(angle * 3));
  }
  for (let layer = 0; layer < 2; layer++) {
    for (let ring = 0; ring < RINGS; ring++) {
      const z = -2.65 + ring * 5.3 / (RINGS - 1), c = centre(z);
      for (let side = 0; side < SIDES; side++) {
        const angle = side * TAU / SIDES, r = radius(z, angle, layer);
        const i = (layer * COUNT + ring * SIDES + side) * 3;
        world[i] = c[0] + r * Math.cos(angle);
        world[i + 1] = c[1] + r * Math.sin(angle);
        world[i + 2] = z;
      }
    }
    for (let ring = 0; ring < RINGS - 1; ring += 2) {
      for (let side = 0; side < SIDES; side += 2) {
        const next = (side + 2) % SIDES;
        faces.push({
          a: (layer * COUNT + ring * SIDES + side) * 3,
          b: (layer * COUNT + ring * SIDES + next) * 3,
          c: (layer * COUNT + (ring + 2) * SIDES + next) * 3,
          d: (layer * COUNT + (ring + 2) * SIDES + side) * 3,
          layer, shade: side % 3, depth: 0
        });
      }
    }
  }

  // A deterministic, schematic ultrasound texture drawn once, never a case image.
  const texture = document.createElement('canvas');
  texture.width = texture.height = 192;
  const textureContext = texture.getContext('2d');
  if (textureContext) {
    const pixels = textureContext.createImageData(192, 192);
    let seed = 73427;
    for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 4294967296;
      const dx = (x - 95.5) / 76, dy = (y - 95.5) / 76;
      const r = Math.sqrt(dx * dx + dy * dy), angle = Math.atan2(dy, dx);
      const lumen = 0.49 + 0.04 * Math.cos(angle * 2);
      let intensity = r < 0.18 ? 2 : r < lumen ? 5 + noise * 9 : 15 + Math.pow(noise, 1.65) * 110;
      intensity += 34 * Math.exp(-Math.pow((r - lumen) / 0.033, 2));
      intensity += 15 * Math.exp(-Math.pow((r - 0.94) / 0.06, 2));
      intensity *= 0.8 + 0.2 * Math.sin(angle * 3 + r * 10);
      const i = (y * 192 + x) * 4;
      pixels.data[i] = intensity * 0.9;
      pixels.data[i + 1] = intensity;
      pixels.data[i + 2] = intensity * 1.07;
      pixels.data[i + 3] = r > 1.2 ? 0 : Math.min(255, (1.2 - r) * 800);
    }
    textureContext.putImageData(pixels, 0, 0);
  }

  let cy = 0, sy = 0, cx = 0, sx = 0, cr = 0, sr = 0;
  const cTilt = Math.cos(-0.23), sTilt = Math.sin(-0.23);
  function project(x, y, z, out, i) {
    const rollX = x * cr - y * sr, rollY = x * sr + y * cr;
    const a = rollX * cy + z * sy, depthA = -rollX * sy + z * cy;
    const b = rollY * cx - depthA * sx, depth = rollY * sx + depthA * cx;
    const perspective = 8.5 / (8.5 - depth);
    out[i] = width * 0.5 + (a * cTilt - b * sTilt) * scale * perspective;
    out[i + 1] = height * 0.5 - (a * sTilt + b * cTilt) * scale * perspective;
    out[i + 2] = depth;
  }
  const point = new Float32Array(3);
  function linePoint(x, y, z, move) {
    project(x, y, z, point, 0);
    if (move) ctx.moveTo(point[0], point[1]); else ctx.lineTo(point[0], point[1]);
  }
  function ringPath(ring, layer) {
    const base = (layer * COUNT + ring * SIDES) * 3;
    ctx.beginPath();
    for (let side = 0; side < SIDES; side++) {
      const i = base + side * 3;
      if (!side) ctx.moveTo(projected[i], projected[i + 1]);
      else ctx.lineTo(projected[i], projected[i + 1]);
    }
    ctx.closePath();
  }
  function sectionPath(z, layer) {
    const c = centre(z);
    ctx.beginPath();
    for (let side = 0; side < SIDES; side++) {
      const a = side * TAU / SIDES, r = radius(z, a, layer);
      linePoint(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z, !side);
    }
    ctx.closePath();
  }
  const corners = new Float32Array(12), sliceCentre = new Float32Array(3);
  const sliceX = new Float32Array(3), sliceY = new Float32Array(3);
  function drawSlice(z) {
    const c = centre(z), extent = 1.28;
    project(c[0] - extent, c[1] - extent, z, corners, 0);
    project(c[0] + extent, c[1] - extent, z, corners, 3);
    project(c[0] + extent, c[1] + extent, z, corners, 6);
    project(c[0] - extent, c[1] + extent, z, corners, 9);
    ctx.beginPath();
    ctx.moveTo(corners[0], corners[1]);
    for (let i = 3; i < 12; i += 3) ctx.lineTo(corners[i], corners[i + 1]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,199,106,.035)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,201,113,.25)'; ctx.lineWidth = 0.8; ctx.stroke();

    if (textureContext) {
      project(c[0], c[1], z, sliceCentre, 0);
      project(c[0] + 1, c[1], z, sliceX, 0);
      project(c[0], c[1] + 1, z, sliceY, 0);
      ctx.save();
      ctx.globalAlpha = 0.62;
      ctx.transform(sliceX[0] - sliceCentre[0], sliceX[1] - sliceCentre[1],
        sliceY[0] - sliceCentre[0], sliceY[1] - sliceCentre[1], sliceCentre[0], sliceCentre[1]);
      ctx.drawImage(texture, -extent, -extent, extent * 2, extent * 2);
      ctx.restore();
    }
    for (let layer = 0; layer < 2; layer++) {
      sectionPath(z, layer);
      ctx.strokeStyle = layer ? '#ff93b6' : '#6bffe1';
      ctx.lineWidth = 2.0;
      ctx.shadowColor = layer ? '#ff6a9e' : '#38ebc6';
      ctx.shadowBlur = 12;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    // Short amber corner marks make the moving acquisition plane legible.
    ctx.strokeStyle = '#f4cd89'; ctx.lineWidth = 1.7;
    for (let i = 0; i < 4; i++) {
      const a = i * 3, b = ((i + 1) % 4) * 3, d = ((i + 3) % 4) * 3;
      ctx.beginPath();
      ctx.moveTo(corners[a] + (corners[d] - corners[a]) * 0.13, corners[a + 1] + (corners[d + 1] - corners[a + 1]) * 0.13);
      ctx.lineTo(corners[a], corners[a + 1]);
      ctx.lineTo(corners[a] + (corners[b] - corners[a]) * 0.13, corners[a + 1] + (corners[b + 1] - corners[a + 1]) * 0.13);
      ctx.stroke();
    }
  }
  function draw() {
    if (width < 2 || height < 2) return;
    ctx.clearRect(0, 0, width, height);
    if (glow) { ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height); }
    const yaw = 0.98 + Math.sin(elapsed * 0.17) * 0.15;
    cy = Math.cos(yaw); sy = Math.sin(yaw);
    cx = Math.cos(0.28); sx = Math.sin(0.28);
    cr = Math.cos(elapsed * 0.085 + 0.3); sr = Math.sin(elapsed * 0.085 + 0.3);
    for (let i = 0; i < world.length; i += 3) project(world[i], world[i + 1], world[i + 2], projected, i);
    for (const face of faces) face.depth = (projected[face.a + 2] + projected[face.b + 2] + projected[face.c + 2] + projected[face.d + 2]) * 0.25;
    faces.sort((a, b) => a.depth - b.depth);
    for (const face of faces) {
      ctx.beginPath();
      ctx.moveTo(projected[face.a], projected[face.a + 1]);
      ctx.lineTo(projected[face.b], projected[face.b + 1]);
      ctx.lineTo(projected[face.c], projected[face.c + 1]);
      ctx.lineTo(projected[face.d], projected[face.d + 1]);
      ctx.closePath(); ctx.fillStyle = palette[face.layer][face.shade]; ctx.fill();
    }
    for (let layer = 0; layer < 2; layer++) {
      for (let ring = 0; ring < RINGS; ring++) {
        ringPath(ring, layer);
        const end = ring === 0 || ring === RINGS - 1;
        ctx.strokeStyle = layer ? (end ? 'rgba(255,146,182,.85)' : 'rgba(255,128,171,.21)') : (end ? 'rgba(98,255,219,.82)' : 'rgba(59,226,197,.26)');
        ctx.lineWidth = end ? 1.6 : 0.75; ctx.stroke();
      }
      ctx.strokeStyle = layer ? 'rgba(255,132,177,.14)' : 'rgba(80,235,206,.18)';
      ctx.lineWidth = 0.7;
      for (let side = 0; side < SIDES; side += 8) {
        ctx.beginPath();
        for (let ring = 0; ring < RINGS; ring++) {
          const i = (layer * COUNT + ring * SIDES + side) * 3;
          if (!ring) ctx.moveTo(projected[i], projected[i + 1]); else ctx.lineTo(projected[i], projected[i + 1]);
        }
        ctx.stroke();
      }
    }
    drawSlice(Math.sin(elapsed * 0.32 - 0.35) * 2.3);
  }

  function paused() { return manualPaused === null ? reduced : manualPaused; }
  function shouldRun() { return !paused() && !document.hidden && inView; }
  function updateButton() {
    if (!toggle) return;
    const stopped = paused(), label = stopped ? 'Resume animation' : 'Pause animation';
    toggle.setAttribute('aria-pressed', String(stopped));
    toggle.setAttribute('aria-label', label); toggle.title = label;
    toggle.dataset.paused = String(stopped);
  }
  function tick(now) {
    raf = 0;
    if (!shouldRun()) { previous = 0; return; }
    if (previous) elapsed += Math.min(80, now - previous) / 1000;
    previous = now;
    if (now - lastDraw >= 1000 / 30) { draw(); lastDraw = now; }
    raf = requestAnimationFrame(tick);
  }
  function reconcile() {
    updateButton(); previous = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!document.hidden && inView) draw();
    if (shouldRun()) raf = requestAnimationFrame(tick);
  }
  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width); height = Math.max(1, rect.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    scale = Math.min(width / 6.75, height / 3.75);
    glow = ctx.createRadialGradient(width * 0.49, height * 0.5, 0, width * 0.49, height * 0.5, Math.max(width, height) * 0.56);
    glow.addColorStop(0, 'rgba(20,110,117,.21)'); glow.addColorStop(1, 'rgba(7,21,37,0)');
    reconcile();
  }
  if (toggle) toggle.addEventListener('click', function () { manualPaused = !paused(); reconcile(); });
  document.addEventListener('visibilitychange', reconcile);
  const onPreference = function (event) { reduced = event.matches; reconcile(); };
  if (media.addEventListener) media.addEventListener('change', onPreference); else media.addListener(onPreference);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas); else window.addEventListener('resize', resize);
  if ('IntersectionObserver' in window) new IntersectionObserver(function (entries) {
    inView = entries[0].isIntersecting; reconcile();
  }, { threshold: 0.05 }).observe(canvas);
  resize();
})();
