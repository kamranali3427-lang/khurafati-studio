/* Khurafati Studio procedural scene painter.
   Demo mode only: scenes are drawn from keywords in the prompt, no AI model is involved.
   To go live, replace Scene.make() with a call to an image or video model. */
(function (global) {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function toRGB(c) {
    if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    return c.match(/[\d.]+/g).slice(0, 3).map(Number);
  }
  function mix(a, b, t) {
    const A = toRGB(a), B = toRGB(b);
    return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',') + ')';
  }
  function alpha(c, a) { const [r, g, b] = toRGB(c); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }

  const MOODS = {
    night:  { sky: ['#04050e', '#0a1030', '#1a2a5e', '#35508f'], stars: 1, moon: { x: 0.72, y: 0.2, r: 0.045 }, fog: '#2a3f78' },
    sunset: { sky: ['#1a0f3a', '#5b2370', '#d9534f', '#ff9a4a', '#ffd88a'], sun: { x: 0.5, y: 0.6, r: 0.07, c: '#ffe3a0' }, fog: '#ff9a6a' },
    dawn:   { sky: ['#2b3b6e', '#6f80b8', '#e8a7a4', '#ffd9a8'], sun: { x: 0.34, y: 0.6, r: 0.05, c: '#fff0c8' }, fog: '#f2c4b0' },
    day:    { sky: ['#2a67c0', '#5fa8e8', '#b9e0f7', '#eef7ff'], sun: { x: 0.72, y: 0.26, r: 0.06, c: '#fffbe0' }, fog: '#dff0fb' },
    storm:  { sky: ['#101319', '#262c37', '#464f5e', '#7b8594'], rain: 1, fog: '#59616f' },
    neon:   { sky: ['#06021a', '#190a42', '#5a1a7c', '#ff2d95'], fog: '#b0309a', glow: 1 }
  };
  const TERRAINS = [
    ['space', /space|galaxy|nebula|cosmos|planet|starship|astronaut|orbit|alien world/],
    ['city', /city|cyber|neon|street|tokyo|urban|downtown|skyline|skyscraper|cityscape|metropolis/],
    ['snow', /snow|winter|ice\b|arctic|glacier|frozen|blizzard/],
    ['ocean', /ocean|sea\b|beach|coast|wave|island|lake|harbor|harbour|boat|surf/],
    ['forest', /forest|jungle|woods|pine|rainforest/],
    ['desert', /desert|dune|sahara|canyon|mars|arid|sand/],
    ['mountain', /mountain|peak|alps|valley|hill|cliff|himalaya/]
  ];
  const MOOD_WORDS = [
    ['neon', /neon|cyber|synthwave|vaporwave/],
    ['storm', /storm|rain|thunder|cloudy|gloom/],
    ['night', /night|moon|midnight|dark|starry|stars/],
    ['sunset', /sunset|dusk|golden hour|evening|twilight|sundown/],
    ['dawn', /dawn|sunrise|morning|early light/],
    ['day', /\bday\b|noon|sunny|bright|summer|clear sky/]
  ];
  const DEFAULT_MOOD = { city: 'night', space: 'night', desert: 'sunset', ocean: 'sunset', forest: 'dawn', snow: 'dawn', mountain: 'sunset', none: 'sunset' };

  function analyse(prompt) {
    const p = (prompt || '').toLowerCase();
    let terrain = 'none';
    for (const [id, re] of TERRAINS) if (re.test(p)) { terrain = id; break; }
    let mood = null;
    for (const [id, re] of MOOD_WORDS) if (re.test(p)) { mood = id; break; }
    if (!mood) mood = DEFAULT_MOOD[terrain];
    return { terrain, mood, fog: /fog|mist|haze/.test(p), planet: /planet|moon|earth|mars/.test(p) };
  }

  function sky(c, W, H, hy, M) {
    const g = c.createLinearGradient(0, 0, 0, hy * 1.04);
    M.sky.forEach((col, i) => g.addColorStop(i / (M.sky.length - 1), col));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  function glow(c, x, y, r, col, a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, alpha(col, a)); g.addColorStop(1, alpha(col, 0));
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function stars(c, W, H, limit, r, n) {
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * limit, s = r() < 0.04 ? 1.8 : 0.5 + r() * 0.9;
      c.fillStyle = 'rgba(255,255,255,' + (0.35 + r() * 0.65) + ')';
      c.beginPath(); c.arc(x, y, s * Math.max(1, W / 700), 0, TAU); c.fill();
    }
  }
  function clouds(c, W, H, hy, col, r, n, a) {
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = hy * (0.15 + r() * 0.6), w = W * (0.18 + r() * 0.3), h = w * (0.12 + r() * 0.08);
      c.save(); c.translate(x, y); c.scale(w / h, 1);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, h);
      g.addColorStop(0, alpha(col, a)); g.addColorStop(1, alpha(col, 0));
      c.fillStyle = g; c.fillRect(-h, -h, h * 2, h * 2); c.restore();
    }
  }
  function ridge(r, amp, W) {
    const f1 = 0.002 + r() * 0.004, f2 = f1 * 2.3 + r() * 0.003, f3 = f2 * 2.1;
    const p1 = r() * TAU, p2 = r() * TAU, p3 = r() * TAU, step = 14, jit = [];
    for (let i = 0; i < Math.ceil(W / step) + 3; i++) jit.push(r());
    return x => {
      const k = Math.floor(x / step), f = x / step - k;
      const j = jit[k] * (1 - f) + jit[k + 1] * f;
      return amp * (0.55 * Math.sin(x * f1 + p1) + 0.3 * Math.sin(x * f2 + p2) + 0.15 * Math.sin(x * f3 + p3)) + amp * 0.1 * (j - 0.5);
    };
  }
  function mountains(c, W, H, base, M, r, o) {
    const n = o.layers || 4, horizon = M.sky[M.sky.length - 1];
    const far = o.far || mix(horizon, '#0a0c18', 0.35), near = o.near || '#05060c';
    for (let k = 0; k < n; k++) {
      const t = k / Math.max(1, n - 1), y0 = base + t * H * (o.drop || 0.14), amp = H * (o.amp || 0.16) * (1 - t * 0.45), f = ridge(r, amp, W);
      c.fillStyle = mix(far, near, t * 0.9);
      c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) c.lineTo(x, y0 - amp * 0.5 + f(x));
      c.lineTo(W, H); c.closePath(); c.fill();
      const g = c.createLinearGradient(0, y0 - amp, 0, y0 + amp * 0.9);
      g.addColorStop(0, alpha(o.haze || horizon, 0)); g.addColorStop(1, alpha(o.haze || horizon, 0.38 * (1 - t)));
      c.fillStyle = g; c.fillRect(0, y0 - amp, W, amp * 2);
    }
  }
  function pines(c, W, baseY, r, col, size, count) {
    c.fillStyle = col;
    for (let i = 0; i < count; i++) {
      const x = r() * (W + 80) - 40, h = size * (0.6 + r() * 0.8), w = h * 0.36;
      for (let t = 0; t < 3; t++) {
        const top = baseY - h + t * h * 0.25, bot = baseY - h * (0.62 - t * 0.3), ww = w * (0.55 + t * 0.3);
        c.beginPath(); c.moveTo(x, top); c.lineTo(x + ww, bot + h * 0.12); c.lineTo(x - ww, bot + h * 0.12); c.closePath(); c.fill();
      }
      c.fillRect(x - w * 0.05, baseY - h * 0.1, w * 0.1, h * 0.12);
    }
  }
  function water(c, W, H, hy, M, r, sunX) {
    const horizon = M.sky[M.sky.length - 1];
    const g = c.createLinearGradient(0, hy, 0, H);
    g.addColorStop(0, mix(horizon, '#0a1630', 0.35)); g.addColorStop(1, '#050b1a');
    c.fillStyle = g; c.fillRect(0, hy, W, H - hy);
    for (let i = 0; i < 160; i++) {
      const y = hy + Math.pow(r(), 1.6) * (H - hy), w = 20 + r() * W * 0.18, x = r() * W;
      c.fillStyle = 'rgba(255,255,255,' + (0.03 + r() * 0.06) + ')'; c.fillRect(x, y, w, Math.max(1, H / 600));
    }
    if (sunX != null) {
      const col = M.sun ? M.sun.c : '#cfe0ff';
      for (let i = 0; i < 46; i++) {
        const y = hy + (i / 46) * (H - hy) * 0.9, w = (8 + i * i * 0.28) * (W / 700), x = sunX + (r() - 0.5) * w * 0.6;
        c.fillStyle = alpha(col, 0.55 * (1 - i / 52)); c.fillRect(x - w / 2, y, w, Math.max(1.5, H / 500));
      }
    }
  }
  function dunes(c, W, H, base, M, r) {
    const night = M.stars, horizon = M.sky[M.sky.length - 1];
    for (let k = 0; k < 5; k++) {
      const t = k / 4, y0 = base + t * H * 0.3, amp = H * (0.07 + t * 0.05), f = 0.0025 + r() * 0.003 - t * 0.0006, ph = r() * TAU;
      let col = mix('#e9a45c', '#3b1a14', t * 0.85);
      col = mix(col, night ? '#0b1233' : horizon, night ? 0.6 : 0.18 * (1 - t));
      c.fillStyle = col; c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) c.lineTo(x, y0 - amp * Math.pow(Math.abs(Math.sin(x * f + ph)), 0.7));
      c.lineTo(W, H); c.closePath(); c.fill();
    }
  }
  function city(c, W, H, gy, M, r) {
    const horizon = M.sky[M.sky.length - 1], neon = !!M.glow;
    const lights = neon ? ['#ff2d95', '#2de2ff', '#ffd23f', '#b04dff'] : ['#ffd89a', '#ffe9c0', '#9fd4ff'];
    for (let L = 0; L < 3; L++) {
      const body = mix(mix(horizon, '#080814', 0.72), '#030309', L * 0.45);
      const maxH = H * (0.46 - L * 0.1), unit = W / (14 + L * 3);
      let x = -unit * 0.5;
      while (x < W) {
        const w = unit * (0.5 + r() * 0.9), h = maxH * (0.35 + r() * 0.65), top = gy - h + L * H * 0.015;
        c.fillStyle = body; c.fillRect(x, top, w, gy - top + H);
        if (r() < 0.25) c.fillRect(x + w * 0.45, top - h * 0.12, Math.max(1.5, w * 0.04), h * 0.12);
        const cell = Math.max(5, W / 90), cols = Math.floor(w / cell) - 1;
        for (let yy = top + cell; yy < gy - cell; yy += cell * 1.6) {
          for (let i = 0; i < cols; i++) {
            if (r() < 0.2 - L * 0.04) {
              c.fillStyle = alpha(lights[Math.floor(r() * lights.length)], 0.85 - L * 0.2);
              c.fillRect(x + cell * 0.5 + i * cell, yy, cell * 0.5, cell * 0.7);
            }
          }
        }
        if (neon && L < 2 && r() < 0.28) {
          const col = lights[Math.floor(r() * 2)];
          c.save(); c.shadowColor = col; c.shadowBlur = cell * 3; c.fillStyle = col;
          c.fillRect(x + w * 0.15, top + h * (0.2 + r() * 0.4), w * 0.7, Math.max(2, cell * 0.35)); c.restore();
        }
        x += w + unit * 0.05;
      }
    }
    const g = c.createLinearGradient(0, gy, 0, H);
    g.addColorStop(0, mix(horizon, '#0a0a14', 0.55)); g.addColorStop(1, '#020208');
    c.fillStyle = g; c.fillRect(0, gy, W, H - gy);
    for (let i = 0; i < 70; i++) {
      const col = lights[Math.floor(r() * lights.length)], x = r() * W, y = gy + r() * (H - gy) * 0.8;
      c.fillStyle = alpha(col, 0.12 + r() * 0.2); c.fillRect(x, y, Math.max(2, W / 260), (H - y) * (0.1 + r() * 0.25));
    }
  }
  function nebula(c, W, H, r) {
    const bg = c.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#02030a'); bg.addColorStop(1, '#080b20');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    const pal = ['#7a2cff', '#ff2d95', '#2cc8ff', '#ffb347'];
    c.save(); c.globalCompositeOperation = 'screen';
    for (let i = 0; i < 6; i++) glow(c, r() * W, r() * H, Math.max(W, H) * (0.3 + r() * 0.35), pal[Math.floor(r() * pal.length)], 0.25);
    c.restore();
    stars(c, W, H, H, r, Math.round(W * H / 1500));
  }
  function planet(c, W, H, r, M) {
    const R = Math.min(W, H) * (0.2 + r() * 0.06), x = W * (0.3 + r() * 0.4), y = H * (0.66 + r() * 0.08);
    glow(c, x, y, R * 1.9, '#6fb7ff', 0.28);
    const g = c.createRadialGradient(x - R * 0.4, y - R * 0.4, R * 0.1, x, y, R);
    g.addColorStop(0, '#f6d9b0'); g.addColorStop(0.5, '#c06a54'); g.addColorStop(1, '#2a1030');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
    c.save(); c.beginPath(); c.arc(x, y, R, 0, TAU); c.clip();
    for (let i = 0; i < 9; i++) { c.fillStyle = 'rgba(40,10,30,' + (0.05 + r() * 0.1) + ')'; c.fillRect(x - R, y - R + r() * R * 2, R * 2, R * 0.08 + r() * R * 0.12); }
    const sh = c.createRadialGradient(x + R * 0.5, y + R * 0.4, R * 0.2, x + R * 0.4, y + R * 0.3, R * 1.3);
    sh.addColorStop(0, 'rgba(0,0,10,0)'); sh.addColorStop(1, 'rgba(0,0,10,0.8)');
    c.fillStyle = sh; c.fillRect(x - R, y - R, R * 2, R * 2); c.restore();
  }
  function rain(c, W, H, r) {
    c.strokeStyle = 'rgba(200,215,235,0.16)'; c.lineWidth = Math.max(1, W / 700);
    const n = Math.round(W * H / 2400);
    for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H, l = 18 + r() * 34; c.beginPath(); c.moveTo(x, y); c.lineTo(x - l * 0.2, y + l); c.stroke(); }
  }
  function flakes(c, W, H, r) {
    const n = Math.round(W * H / 3500);
    for (let i = 0; i < n; i++) { c.fillStyle = 'rgba(255,255,255,' + (0.3 + r() * 0.6) + ')'; c.beginPath(); c.arc(r() * W, r() * H, (0.7 + r() * 1.8) * Math.max(1, W / 700), 0, TAU); c.fill(); }
  }
  function fogBand(c, W, H, y, col, a, spread) {
    const g = c.createLinearGradient(0, y - spread, 0, y + spread);
    g.addColorStop(0, alpha(col, 0)); g.addColorStop(0.5, alpha(col, a)); g.addColorStop(1, alpha(col, 0));
    c.fillStyle = g; c.fillRect(0, y - spread, W, spread * 2);
  }

  const STYLE_FILTERS = {
    cinematic: 'contrast(1.1) saturate(1.1)',
    dreamy: 'saturate(1.25) brightness(1.05)',
    noir: 'grayscale(1) contrast(1.3)',
    vivid: 'saturate(1.5) contrast(1.12)'
  };
  function applyStyle(cv, style) {
    const f = STYLE_FILTERS[style];
    if (!f) return cv;
    const o = canvas(cv.width, cv.height), x = o.getContext('2d');
    if (!('filter' in x)) return cv;
    x.filter = f; x.drawImage(cv, 0, 0);
    if (style === 'dreamy') { x.filter = 'blur(' + Math.round(cv.width / 70) + 'px)'; x.globalAlpha = 0.35; x.globalCompositeOperation = 'screen'; x.drawImage(cv, 0, 0); }
    return o;
  }

  /* Stylised example characters, drawn flat. Uploaded photos use the same slot. */
  function portrait(o) {
    const W = 384, H = 480, cv = canvas(W, H), c = cv.getContext('2d');
    const bg = c.createLinearGradient(0, 0, W, H); bg.addColorStop(0, o.bg[0]); bg.addColorStop(1, o.bg[1]);
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    glow(c, W * 0.3, H * 0.25, W * 0.7, '#ffffff', 0.18);
    const cx = W / 2;
    if (o.hair === 'long') { c.fillStyle = o.hairC; c.beginPath(); c.ellipse(cx, H * 0.45, W * 0.27, H * 0.31, 0, 0, TAU); c.fill(); c.fillRect(cx - W * 0.27, H * 0.45, W * 0.54, H * 0.4); }
    c.fillStyle = o.outfit; c.beginPath(); c.ellipse(cx, H * 1.02, W * 0.48, H * 0.3, 0, 0, TAU); c.fill();
    c.fillStyle = mix(o.outfit, '#ffffff', 0.18); c.beginPath(); c.moveTo(cx - W * 0.13, H * 0.74); c.lineTo(cx, H * 0.86); c.lineTo(cx + W * 0.13, H * 0.74); c.closePath(); c.fill();
    c.fillStyle = mix(o.skin, '#000000', 0.12); c.fillRect(cx - W * 0.07, H * 0.6, W * 0.14, H * 0.16);
    c.fillStyle = o.skin; c.beginPath(); c.ellipse(cx, H * 0.43, W * 0.2, H * 0.25, 0, 0, TAU); c.fill();
    c.beginPath(); c.arc(cx - W * 0.2, H * 0.45, W * 0.035, 0, TAU); c.arc(cx + W * 0.2, H * 0.45, W * 0.035, 0, TAU); c.fill();
    c.fillStyle = o.hairC; c.beginPath();
    if (o.hair === 'long') { c.moveTo(cx - W * 0.21, H * 0.45); c.quadraticCurveTo(cx - W * 0.2, H * 0.17, cx, H * 0.17); c.quadraticCurveTo(cx + W * 0.2, H * 0.17, cx + W * 0.21, H * 0.45); c.quadraticCurveTo(cx + W * 0.13, H * 0.3, cx - W * 0.02, H * 0.3); c.quadraticCurveTo(cx - W * 0.14, H * 0.32, cx - W * 0.21, H * 0.45); }
    else { c.moveTo(cx - W * 0.21, H * 0.4); c.quadraticCurveTo(cx - W * 0.22, H * 0.15, cx, H * 0.15); c.quadraticCurveTo(cx + W * 0.22, H * 0.15, cx + W * 0.21, H * 0.4); c.quadraticCurveTo(cx + W * 0.1, H * 0.27, cx - W * 0.1, H * 0.29); c.quadraticCurveTo(cx - W * 0.17, H * 0.31, cx - W * 0.21, H * 0.4); }
    c.fill();
    if (o.beard) { c.fillStyle = alpha(o.hairC, 0.92); c.beginPath(); c.moveTo(cx - W * 0.2, H * 0.47); c.quadraticCurveTo(cx - W * 0.17, H * 0.68, cx, H * 0.69); c.quadraticCurveTo(cx + W * 0.17, H * 0.68, cx + W * 0.2, H * 0.47); c.quadraticCurveTo(cx + W * 0.1, H * 0.56, cx, H * 0.55); c.quadraticCurveTo(cx - W * 0.1, H * 0.56, cx - W * 0.2, H * 0.47); c.fill(); }
    c.fillStyle = '#fff'; [-1, 1].forEach(s => { c.beginPath(); c.ellipse(cx + s * W * 0.085, H * 0.42, W * 0.036, H * 0.017, 0, 0, TAU); c.fill(); });
    c.fillStyle = '#1b1210'; [-1, 1].forEach(s => { c.beginPath(); c.arc(cx + s * W * 0.085, H * 0.42, W * 0.017, 0, TAU); c.fill(); });
    c.strokeStyle = o.hairC; c.lineWidth = W * 0.012; c.lineCap = 'round';
    [-1, 1].forEach(s => { c.beginPath(); c.moveTo(cx + s * W * 0.05, H * 0.375); c.lineTo(cx + s * W * 0.12, H * 0.37); c.stroke(); });
    c.strokeStyle = mix(o.skin, '#000', 0.25); c.lineWidth = W * 0.008; c.beginPath(); c.moveTo(cx, H * 0.43); c.lineTo(cx - W * 0.014, H * 0.5); c.lineTo(cx + W * 0.012, H * 0.505); c.stroke();
    c.strokeStyle = o.beard ? '#e8c9b8' : mix(o.skin, '#b03a3a', 0.6); c.lineWidth = W * 0.012; c.beginPath(); c.moveTo(cx - W * 0.05, H * 0.565); c.quadraticCurveTo(cx, H * 0.585, cx + W * 0.05, H * 0.565); c.stroke();
    return cv;
  }
  const EXAMPLES = [
    { id: 'ex-mira', name: 'Mira', example: true, make: () => portrait({ bg: ['#2b2f5a', '#7a3f86'], skin: '#c98d6b', hair: 'long', hairC: '#1c1218', outfit: '#e0533d' }) },
    { id: 'ex-kabir', name: 'Kabir', example: true, make: () => portrait({ bg: ['#3a2a1a', '#c0702f'], skin: '#a86f4d', hair: 'short', hairC: '#14100e', beard: true, outfit: '#2c6e6a' }) }
  ];

  function place(c, W, H, img, r) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const portraitFrame = H >= W;
    const bw = portraitFrame ? W * 0.8 : H * 0.62, bh = bw * 1.25;
    const o = canvas(bw, bh), x = o.getContext('2d');
    const k = Math.max(bw / iw, bh / ih);
    x.drawImage(img, (bw - iw * k) / 2, (bh - ih * k) / 2, iw * k, ih * k);
    x.globalCompositeOperation = 'destination-in';
    x.save(); x.translate(bw / 2, bh * 0.46); x.scale(1, bh / bw * 1.05);
    const g = x.createRadialGradient(0, 0, bw * 0.28, 0, 0, bw * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(-bw, -bw, bw * 2, bw * 2); x.restore();
    const px = portraitFrame ? (W - bw) / 2 : W * (0.5 + (r() - 0.5) * 0.3) - bw / 2, py = H * 0.985 - bh;
    c.save(); c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = bw * 0.06; c.drawImage(o, px, py); c.restore();
  }

  function make(prompt, W, H, opts) {
    opts = opts || {};
    const seed = (hashStr((prompt || '').toLowerCase().trim()) + (opts.variant || 0) * 7919) >>> 0;
    const r = rng(seed), info = analyse(prompt), M = MOODS[info.mood];
    const cv = canvas(W, H), c = cv.getContext('2d');
    const hy = H * (H > W ? 0.6 : 0.58) + (r() - 0.5) * H * 0.04;
    if (info.terrain === 'space') {
      nebula(c, W, H, r);
      if (info.planet || r() < 0.7) planet(c, W, H, r, M);
    } else {
      sky(c, W, H, hy, M);
      if (M.stars) stars(c, W, H, hy * 0.85, r, Math.round(W * H / 1700));
      let sunX = null;
      if (M.sun) {
        sunX = W * (M.sun.x + (r() - 0.5) * 0.2);
        const sy = hy - H * (M.sun.y > 0.5 ? 0.02 : 0) - (M.sun.y < 0.5 ? hy * (0.6 - M.sun.y) : 0);
        glow(c, sunX, sy, H * 0.55, M.sun.c, 0.55);
        c.fillStyle = M.sun.c; c.beginPath(); c.arc(sunX, sy, H * M.sun.r, 0, TAU); c.fill();
      }
      if (M.moon) {
        const mx = W * (M.moon.x + (r() - 0.5) * 0.2), my = hy * (0.2 + r() * 0.15);
        glow(c, mx, my, H * 0.25, '#cfe0ff', 0.35);
        c.fillStyle = '#eef3ff'; c.beginPath(); c.arc(mx, my, H * M.moon.r, 0, TAU); c.fill();
        if (sunX == null) sunX = mx;
      }
      if (info.mood !== 'neon' && info.terrain !== 'city') clouds(c, W, H, hy, M.fog, r, info.mood === 'storm' ? 10 : 6, info.mood === 'storm' ? 0.5 : 0.28);
      const T = info.terrain;
      if (T === 'ocean') { mountains(c, W, H, hy - H * 0.02, M, r, { layers: 2, amp: 0.05, drop: 0.01 }); water(c, W, H, hy, M, r, sunX); }
      else if (T === 'city') {
        if (M.glow) glow(c, W / 2, hy, H * 0.7, '#ff2d95', 0.35);
        city(c, W, H, hy + H * 0.2, M, r);
      }
      else if (T === 'forest') {
        mountains(c, W, H, hy, M, r, { layers: 3, amp: 0.13 });
        const horizon = M.sky[M.sky.length - 1];
        for (let k = 0; k < 3; k++) {
          const by = hy + H * (0.16 + k * 0.1);
          pines(c, W, by, r, mix(mix(horizon, '#0a1a14', 0.55), '#020806', k * 0.5), H * (0.1 + k * 0.07), 22 + k * 6);
          fogBand(c, W, H, by - H * 0.03, horizon, 0.28, H * 0.06);
        }
        c.fillStyle = '#020806'; c.fillRect(0, H * 0.92, W, H * 0.08);
      }
      else if (T === 'desert') dunes(c, W, H, hy + H * 0.04, M, r);
      else if (T === 'snow') {
        mountains(c, W, H, hy - H * 0.04, M, r, { layers: 4, amp: 0.2, far: '#c6d3e8', near: '#f3f7ff', haze: '#ffffff' });
        flakes(c, W, H, r);
      }
      else mountains(c, W, H, hy - H * 0.02, M, r, { layers: 4, amp: 0.18 });
      if (info.fog || T === 'forest') fogBand(c, W, H, hy + H * 0.08, M.fog, 0.4, H * 0.12);
      else fogBand(c, W, H, hy, M.fog, 0.18, H * 0.08);
      if (M.rain || /rain/.test((prompt || '').toLowerCase())) rain(c, W, H, r);
    }
    if (opts.character) place(c, W, H, opts.character, r);
    return opts.style ? applyStyle(cv, opts.style) : cv;
  }

  global.Scene = { make, portrait, EXAMPLES, applyStyle, hashStr, rng, canvas };
})(window);
