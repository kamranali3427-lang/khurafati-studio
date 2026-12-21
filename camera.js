/* Khurafati Studio camera engine: moves a virtual camera over a still image and records the canvas to video.
   The image is never regenerated, so this is a real render, not a mock-up. */
(function (global) {
  const PI = Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIO = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const hold = (p, a, b) => easeIO(clamp((p - a) / (b - a), 0, 1));

  /* pose(p, seconds) returns the camera at progress p (0..1):
     s = zoom, x and y = shift as a fraction of the spare image (-1..1), r = roll in radians.
     raw: skip the easing curve. blur: add motion blur. */
  const CAMERAS = [
    { id: 'dolly-in', name: 'Dolly in', hint: 'Push toward the subject', pose: p => ({ s: 1.03 + 0.28 * p, x: 0, y: 0, r: 0 }) },
    { id: 'dolly-out', name: 'Dolly out', hint: 'Pull back to reveal the scene', pose: p => ({ s: 1.31 - 0.28 * p, x: 0, y: 0, r: 0 }) },
    { id: 'pan-left', name: 'Pan left', hint: 'Sweep the camera to the left', pose: p => ({ s: 1.22, x: -0.9 + 1.8 * p, y: 0, r: 0 }) },
    { id: 'pan-right', name: 'Pan right', hint: 'Sweep the camera to the right', pose: p => ({ s: 1.22, x: 0.9 - 1.8 * p, y: 0, r: 0 }) },
    { id: 'crane-up', name: 'Crane up', hint: 'Rise and tilt up', pose: p => ({ s: 1.12 + 0.1 * p, x: 0, y: -0.9 + 1.8 * p, r: 0 }) },
    { id: 'crane-down', name: 'Crane down', hint: 'Sink and tilt down', pose: p => ({ s: 1.22 - 0.1 * p, x: 0, y: 0.9 - 1.8 * p, r: 0 }) },
    { id: 'orbit-left', name: 'Orbit left', hint: 'Arc around the subject', pose: p => ({ s: 1.2 + 0.1 * Math.sin(p * PI), x: -0.85 + 1.7 * p, y: -0.2 * Math.sin(p * PI), r: -0.025 + 0.05 * p }) },
    { id: 'orbit-right', name: 'Orbit right', hint: 'Arc the other way', pose: p => ({ s: 1.2 + 0.1 * Math.sin(p * PI), x: 0.85 - 1.7 * p, y: -0.2 * Math.sin(p * PI), r: 0.025 - 0.05 * p }) },
    { id: 'roll', name: 'Dutch roll', hint: 'Tilt the horizon', pose: p => ({ s: 1.1, x: 0, y: 0, r: 0.13 * p }) },
    { id: 'handheld', name: 'Handheld', hint: 'Natural camera shake', raw: true, pose: (p, sec) => { const t = p * sec; return { s: 1.1, x: 0.22 * Math.sin(2 * PI * 0.7 * t) + 0.12 * Math.sin(2 * PI * 1.9 * t + 1), y: 0.2 * Math.sin(2 * PI * 0.9 * t + 2) + 0.1 * Math.sin(2 * PI * 2.3 * t), r: 0.006 * Math.sin(2 * PI * 0.5 * t) + 0.004 * Math.sin(2 * PI * 1.7 * t) }; } },
    { id: 'crash-zoom', name: 'Crash zoom', hint: 'Slow start, sudden punch in', raw: true, pose: p => ({ s: 1.02 + 0.6 * Math.pow(p, 4), x: 0, y: 0, r: 0 }) },
    { id: 'whip-pan', name: 'Whip pan', hint: 'Fast blurred swipe', raw: true, blur: true, pose: p => ({ s: 1.25, x: lerp(-0.9, 0.9, hold(p, 0.25, 0.55)), y: 0, r: 0 }) },
    { id: 'breathe', name: 'Breathe', hint: 'Gentle push and pull', raw: true, pose: p => ({ s: 1.1 + 0.08 * Math.sin(2 * PI * p), x: 0, y: 0, r: 0 }) }
  ];
  const CAM = Object.fromEntries(CAMERAS.map(c => [c.id, c]));

  const LOOKS = {
    natural: '',
    cinematic: 'contrast(1.08) saturate(1.12)',
    warm: 'sepia(0.22) saturate(1.25) hue-rotate(-6deg) brightness(1.02)',
    cold: 'hue-rotate(14deg) saturate(0.95) brightness(1.03) contrast(1.05)',
    noir: 'grayscale(1) contrast(1.25) brightness(0.95)'
  };
  const SIZES = { '9:16': [540, 960], '16:9': [960, 540], '1:1': [720, 720], '3:4': [600, 800] };

  function makeGrain() {
    const t = document.createElement('canvas'); t.width = t.height = 160;
    const x = t.getContext('2d'), d = x.createImageData(160, 160);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    return t;
  }
  const GRAIN = makeGrain();
  const pad = n => String(Math.floor(n)).padStart(2, '0');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function pickMime() {
    if (!global.MediaRecorder) return '';
    /* MP4 first: it plays everywhere and uploads straight to Reels, Shorts and WhatsApp. WebM is the fallback. */
    return ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  }

  class Stage {
    constructor(root) {
      this.root = root;
      const q = s => root.querySelector(s);
      this.canvas = q('canvas'); this.ctx = this.canvas.getContext('2d');
      this.video = q('video');
      this.tc = q('.tc'); this.rec = q('.rec'); this.tag = q('.tag');
      this.busyEl = q('.busy'); this.busyBar = q('.busy .bar i'); this.busyText = q('.busy-text');
      this.btnPlay = q('.btn-play'); this.scrub = q('.scrub');
      this.btnBack = q('.btn-back'); this.btnDl = q('.btn-dl');
      this.src = null; this.iw = 1; this.ih = 1;
      this.cfg = { cam: 'dolly-in', intensity: 1, ease: 'smooth', look: 'cinematic', grain: true, seconds: 5 };
      this.p = 0; this.playing = !global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!this.playing) this.p = 0.5;
      this.dirty = true; this.active = false; this.mode = 'preview'; this.last = 0;
      this.setAspect('9:16');
      if (this.btnPlay) this.btnPlay.addEventListener('click', () => this.togglePlay());
      if (this.scrub) this.scrub.addEventListener('input', () => { this.playing = false; this.p = this.scrub.value / 1000; this.dirty = true; this.syncPlay(); });
      this.syncPlay();
      this._loop = this._loop.bind(this);
    }
    setAspect(a) {
      const [w, h] = SIZES[a] || SIZES['9:16'];
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      this.aspect = a;
      this.root.style.setProperty('--ar', w + ' / ' + h);
      this.root.style.setProperty('--arn', String(w / h));
      this.dirty = true;
    }
    get size() { return SIZES[this.aspect]; }
    setSource(src) { this.src = src; this.iw = src.naturalWidth || src.width; this.ih = src.naturalHeight || src.height; this.dirty = true; }
    setConfig(c) { Object.assign(this.cfg, c); this.updateTag(); this.dirty = true; }
    updateTag() { if (this.tag) this.tag.textContent = (CAM[this.cfg.cam] || CAMERAS[0]).name + ' · ' + this.aspect + ' · ' + this.cfg.seconds + 's'; }
    togglePlay() {
      if (!this.video.hidden) { if (this.video.paused) this.video.play(); else this.video.pause(); return; }
      this.playing = !this.playing; this.syncPlay();
    }
    syncPlay() { if (this.btnPlay) { this.btnPlay.setAttribute('aria-label', this.playing ? 'Pause preview' : 'Play preview'); this.btnPlay.classList.toggle('is-paused', !this.playing); } }
    start() { if (this.active) return; this.active = true; this.last = performance.now(); this.dirty = true; requestAnimationFrame(this._loop); }
    stop() { this.active = false; }
    _loop(now) {
      if (!this.active) return;
      const dt = now - this.last; this.last = now;
      if (this.mode === 'record') {
        const p = (now - this.recStart) / this.recDur;
        this.draw(clamp(p, 0, 1)); this._tick(clamp(p, 0, 1));
        if (this.onProgress) this.onProgress(clamp(p, 0, 1));
        if (p >= 1 && this._recResolve) { const r = this._recResolve; this._recResolve = null; r(); }
      } else if (!this.video.hidden) {
        /* result video is showing, nothing to draw */
      } else if (this.playing) {
        this.p = (this.p + dt / (this.cfg.seconds * 1000)) % 1;
        this.draw(this.p); this._tick(this.p);
        if (this.scrub) this.scrub.value = Math.round(this.p * 1000);
      } else if (this.dirty) {
        this.draw(this.p); this._tick(this.p);
      }
      this.dirty = false;
      requestAnimationFrame(this._loop);
    }
    _tick(p) {
      if (!this.tc) return;
      const t = p * this.cfg.seconds;
      this.tc.textContent = pad(t / 60) + ':' + pad(t % 60) + ':' + pad((t % 1) * 24);
    }
    _pose(p) {
      const cam = CAM[this.cfg.cam] || CAMERAS[0], W = this.canvas.width, H = this.canvas.height, I = this.cfg.intensity;
      const e = cam.raw || this.cfg.ease === 'linear' ? p : easeIO(p);
      const o = cam.pose(e, this.cfg.seconds);
      let s = 1 + (o.s - 1) * I; const r = o.r * I;
      s = Math.max(s, Math.abs(Math.cos(r)) + Math.abs(Math.sin(r)) * Math.max(W / H, H / W));
      const c = Math.max(W / this.iw, H / this.ih);
      const pad2 = Math.abs(Math.sin(r)) * Math.max(W, H) * 0.5;
      const sw = Math.max(0, (this.iw * c * s - W) / 2 - pad2), sh = Math.max(0, (this.ih * c * s - H) / 2 - pad2);
      return { k: c * s, tx: clamp(o.x * I, -1, 1) * sw, ty: clamp(o.y * I, -1, 1) * sh, r };
    }
    _drawPose(p) {
      const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height, q = this._pose(p);
      ctx.save(); ctx.translate(W / 2 + q.tx, H / 2 + q.ty); ctx.rotate(q.r); ctx.scale(q.k, q.k);
      ctx.drawImage(this.src, -this.iw / 2, -this.ih / 2); ctx.restore();
    }
    draw(p) {
      const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (!this.src) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
      const cam = CAM[this.cfg.cam] || CAMERAS[0], look = LOOKS[this.cfg.look] || '';
      ctx.filter = look || 'none';
      const n = cam.blur ? 6 : 1;
      for (let k = 0; k < n; k++) { ctx.globalAlpha = 1 / (k + 1); this._drawPose(clamp(p - k * 0.008, 0, 1)); }
      ctx.globalAlpha = 1; ctx.filter = 'none';
      if (this.cfg.look === 'cinematic' || this.cfg.look === 'noir') {
        const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      if (this.cfg.grain) {
        ctx.save(); ctx.globalAlpha = 0.09; ctx.globalCompositeOperation = 'overlay';
        ctx.translate(-Math.random() * 160, -Math.random() * 160);
        ctx.fillStyle = ctx.createPattern(GRAIN, 'repeat'); ctx.fillRect(0, 0, W + 160, H + 160); ctx.restore();
      }
    }
    busy(text, p) {
      this.busyEl.hidden = false; this.busyText.textContent = text;
      this.busyBar.style.width = Math.round((p || 0) * 100) + '%';
    }
    busyOff() { this.busyEl.hidden = true; }
    async record(seconds, onProgress) {
      if (!global.MediaRecorder || !this.canvas.captureStream) throw new Error('This browser cannot record video from a canvas. Try Chrome, Edge or Firefox.');
      const mime = pickMime(), stream = this.canvas.captureStream(30), chunks = [];
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6000000 } : {});
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      const done = new Promise((res, rej) => {
        rec.onstop = () => res(new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }));
        rec.onerror = e => rej(e.error || new Error('Recording failed'));
      });
      this.cfg.seconds = seconds; this.onProgress = onProgress;
      this.rec.hidden = false; this.mode = 'record'; this.recDur = seconds * 1000; this.recStart = performance.now();
      rec.start(250);
      await new Promise(r => { this._recResolve = r; });
      await sleep(160);
      rec.stop(); stream.getTracks().forEach(t => t.stop());
      this.mode = 'preview'; this.rec.hidden = true; this.onProgress = null; this.dirty = true;
      const blob = await done;
      return { blob, ext: /mp4/.test(blob.type) ? 'mp4' : 'webm' };
    }
    showVideo(url) {
      this.video.src = url; this.video.hidden = false; this.canvas.hidden = true;
      this.video.muted = true; this.video.loop = true;
      const pr = this.video.play(); if (pr && pr.catch) pr.catch(() => {});
      if (this.scrub) this.scrub.hidden = true;
      if (this.btnBack) this.btnBack.hidden = false;
      if (this.btnDl) this.btnDl.hidden = false;
    }
    showPreview() {
      this.video.pause(); this.video.hidden = true; this.canvas.hidden = false;
      if (this.scrub) this.scrub.hidden = false;
      if (this.btnBack) this.btnBack.hidden = true;
      if (this.btnDl) this.btnDl.hidden = true;
      this.dirty = true;
    }
  }

  global.Cam = { CAMERAS, CAM, LOOKS, SIZES, Stage };
})(window);
