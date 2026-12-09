/* Real AI contour geometry; axial scale normalized for display, not a physical vessel length. */
(function () {
  'use strict';
  const canvas = document.getElementById('ivusReconstruction');
  if (!canvas) return;
  const toggle = document.getElementById('motionToggle');
  const note = document.getElementById('modelNote');
  let ctx;
  try { ctx = canvas.getContext('2d', { alpha: true }); } catch (_) {}
  function unavailable() {
    canvas.dataset.unavailable = 'true';
    if (toggle) toggle.hidden = true;
    if (note) note.textContent = 'Preview unavailable';
    document.body.dataset.motionPaused = 'true';
  }
  if (!ctx) { unavailable(); return; }
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Rotating reconstruction from real AI lumen and EEM contours; axial scale normalized for display.');

  let world, projected, rings, ringCount, sideCount, layerCount;
  const faces = [], corners = new Float32Array(12);
  let width = 1, height = 1, scale = 1, elapsed = 0, raf = 0;
  let previous = 0, lastDraw = -Infinity, inView = true, ready = false;
  let manualPaused = null, xyExtent = 1.4;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = media.matches;
  let cy = 0, sy = 0, cx = 0, sx = 0, cr = 0, sr = 0;
  const cTilt = Math.cos(0.34), sTilt = Math.sin(0.34);

  function loadGeometry(data) {
    if (!data || data.axial_scale !== 'normalized' || !Array.isArray(data.rings) || data.rings.length < 3 || data.rings.length > 200) throw Error('Invalid geometry');
    rings = data.rings; ringCount = rings.length;
    sideCount = rings[0].lumen.length;
    if (sideCount < 12 || sideCount > 180) throw Error('Invalid geometry');
    layerCount = ringCount * sideCount;
    world = new Float32Array(layerCount * 6);
    projected = new Float32Array(world.length);
    xyExtent = 0;
    for (let layer = 0; layer < 2; layer++) {
      for (let ring = 0; ring < ringCount; ring++) {
        const section = rings[ring], points = section[layer ? 'lumen' : 'eem'];
        if (!Number.isFinite(section.z) || Math.abs(section.z) > 10 || !Array.isArray(points) || points.length !== sideCount) throw Error('Invalid geometry');
        for (let side = 0; side < sideCount; side++) {
          const p = points[side], i = (layer * layerCount + ring * sideCount + side) * 3;
          if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 10 || Math.abs(p[1]) > 10) throw Error('Invalid geometry');
          world[i] = p[0]; world[i + 1] = -p[1]; world[i + 2] = section.z;
          xyExtent = Math.max(xyExtent, Math.abs(p[0]), Math.abs(p[1]));
        }
      }
      for (let ring = 0; ring < ringCount - 1; ring += 2) {
        const following = Math.min(ring + 2, ringCount - 1);
        for (let side = 0; side < sideCount; side += 2) {
          const next = (side + 2) % sideCount;
          faces.push({
            a: (layer * layerCount + ring * sideCount + side) * 3,
            b: (layer * layerCount + ring * sideCount + next) * 3,
            c: (layer * layerCount + following * sideCount + next) * 3,
            d: (layer * layerCount + following * sideCount + side) * 3,
            layer, depth: 0
          });
        }
      }
    }
    xyExtent += 0.14;
    ready = true; canvas.dataset.ready = 'true';
    if (note) note.textContent = 'Real AI contours · axial scale normalized';
    resize();
  }

  function project(x, y, z, out, i) {
    const rollX = x * cr - y * sr, rollY = x * sr + y * cr;
    const a = rollX * cy + z * sy, depthA = -rollX * sy + z * cy;
    const b = rollY * cx - depthA * sx, depth = rollY * sx + depthA * cx;
    const perspective = 15 / (15 - depth);
    out[i] = width * 0.5 + (a * cTilt - b * sTilt) * scale * perspective;
    out[i + 1] = height * 0.52 - (a * sTilt + b * cTilt) * scale * perspective;
    out[i + 2] = depth;
  }
  function ringPath(ring, layer) {
    const base = (layer * layerCount + ring * sideCount) * 3;
    ctx.beginPath();
    for (let side = 0; side < sideCount; side++) {
      const i = base + side * 3;
      if (!side) ctx.moveTo(projected[i], projected[i + 1]); else ctx.lineTo(projected[i], projected[i + 1]);
    }
    ctx.closePath();
  }
  function drawSlice(ring) {
    const z = rings[ring].z, extent = xyExtent;
    project(-extent, -extent, z, corners, 0);
    project(extent, -extent, z, corners, 3);
    project(extent, extent, z, corners, 6);
    project(-extent, extent, z, corners, 9);
    ctx.beginPath();
    ctx.moveTo(corners[0], corners[1]);
    for (let i = 3; i < 12; i += 3) ctx.lineTo(corners[i], corners[i + 1]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(230,237,247,.025)'; ctx.fill();
    ctx.strokeStyle = 'rgba(210,223,239,.18)'; ctx.lineWidth = 0.6; ctx.stroke();
    // Show the actual sampled contours, without generated ultrasound imagery.
    ringPath(ring, 0); ctx.fillStyle = 'rgba(180,198,220,.065)'; ctx.fill();
    ctx.strokeStyle = 'rgba(173,193,214,.95)'; ctx.lineWidth = 1.6; ctx.stroke();
    ringPath(ring, 1); ctx.fillStyle = 'rgba(7,8,12,.42)'; ctx.fill();
    ctx.strokeStyle = '#f5f5f5'; ctx.lineWidth = 2.0; ctx.stroke();
    ctx.strokeStyle = 'rgba(235,240,250,.6)'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const a = i * 3, b = ((i + 1) % 4) * 3, d = ((i + 3) % 4) * 3;
      ctx.beginPath();
      ctx.moveTo(corners[a] + (corners[d] - corners[a]) * 0.08, corners[a + 1] + (corners[d + 1] - corners[a + 1]) * 0.08);
      ctx.lineTo(corners[a], corners[a + 1]);
      ctx.lineTo(corners[a] + (corners[b] - corners[a]) * 0.08, corners[a + 1] + (corners[b + 1] - corners[a + 1]) * 0.08);
      ctx.stroke();
    }
  }
  function draw() {
    if (!ready || width < 2 || height < 2) return;
    ctx.clearRect(0, 0, width, height);
    const yaw = 0.96 + Math.sin(elapsed * 0.13) * 0.12;
    cy = Math.cos(yaw); sy = Math.sin(yaw);
    cx = Math.cos(0.2); sx = Math.sin(0.2);
    cr = Math.cos(elapsed * 0.055 + 0.4); sr = Math.sin(elapsed * 0.055 + 0.4);
    for (let i = 0; i < world.length; i += 3) project(world[i], world[i + 1], world[i + 2], projected, i);
    for (const face of faces) face.depth = (projected[face.a + 2] + projected[face.b + 2] + projected[face.c + 2] + projected[face.d + 2]) * 0.25;
    faces.sort((a, b) => a.depth - b.depth);
    for (const face of faces) {
      ctx.beginPath();
      ctx.moveTo(projected[face.a], projected[face.a + 1]);
      ctx.lineTo(projected[face.b], projected[face.b + 1]);
      ctx.lineTo(projected[face.c], projected[face.c + 1]);
      ctx.lineTo(projected[face.d], projected[face.d + 1]); ctx.closePath();
      const highlight = Math.max(0, Math.min(1, (face.depth + 3) / 6));
      ctx.fillStyle = face.layer ? 'rgba(230,234,244,' + (0.022 + highlight * 0.045).toFixed(3) + ')' : 'rgba(149,171,194,' + (0.009 + highlight * 0.025).toFixed(3) + ')';
      ctx.fill();
    }
    for (let layer = 0; layer < 2; layer++) {
      for (let ring = 0; ring < ringCount; ring++) {
        ringPath(ring, layer);
        const end = ring === 0 || ring === ringCount - 1;
        ctx.strokeStyle = layer ? (end ? 'rgba(255,255,255,.9)' : 'rgba(236,239,247,.24)') : (end ? 'rgba(177,193,212,.7)' : 'rgba(143,164,189,.18)');
        ctx.lineWidth = end ? 1.4 : 0.65; ctx.stroke();
      }
      ctx.strokeStyle = layer ? 'rgba(236,239,247,.095)' : 'rgba(143,164,189,.085)';
      ctx.lineWidth = 0.6;
      for (let side = 0; side < sideCount; side += 8) {
        ctx.beginPath();
        for (let ring = 0; ring < ringCount; ring++) {
          const i = (layer * layerCount + ring * sideCount + side) * 3;
          if (!ring) ctx.moveTo(projected[i], projected[i + 1]); else ctx.lineTo(projected[i], projected[i + 1]);
        }
        ctx.stroke();
      }
    }
    drawSlice(Math.round((Math.sin(elapsed * 0.3 - 0.2) + 1) * 0.5 * (ringCount - 1)));
  }

  function paused() { return manualPaused === null ? reduced : manualPaused; }
  function shouldRun() { return ready && !paused() && !document.hidden && inView; }
  function updateButton() {
    document.body.dataset.motionPaused = String(!shouldRun());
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
    scale = Math.max(1, Math.min(width / 9.3, (height - 75) / 6.4));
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
  fetch(new URL('vessel.json', document.baseURI), { credentials: 'omit', redirect: 'error' })
    .then(function (response) { if (!response.ok) throw Error('Unavailable geometry'); return response.json(); })
    .then(loadGeometry).catch(unavailable);
})();
