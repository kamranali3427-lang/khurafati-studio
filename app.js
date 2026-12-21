/* Khurafati Studio app: tabs, forms, recording, takes, characters, voice lab, the free Live AI option and real AI video. */
(function () {
  'use strict';
  const { CAMERAS, CAM, LOOKS, SIZES, Stage } = window.Cam;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const pad3 = n => String(n).padStart(3, '0');
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function drawCover(c, im, w, h) {
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = Math.max(w / iw, h / ih);
    c.drawImage(im, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  }

  /* ---------- toast ---------- */
  const toastEl = $('#toast'); let toastT = 0;
  function toast(msg, kind) {
    toastEl.textContent = msg; toastEl.className = 'toast ' + (kind || ''); toastEl.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, kind === 'err' ? 7000 : 3600);
  }

  /* ---------- saving files (works inside Claude's preview and on a normal website) ---------- */
  let dlCap = null;
  const dlReady = (async () => { try { if (window.claude && window.claude.use) dlCap = await window.claude.use('downloads'); } catch (e) { /* normal site */ } })();
  async function saveBlob(blob, filename) {
    await Promise.race([dlReady, sleep(1200)]);
    if (dlCap) {
      try { await dlCap.save({ filename, data: blob }); toast('Saved ' + filename); return; }
      catch (e) {
        if (e && e.code === 'declined') return;
        if (e && e.code && !/unavailable|not_granted|capability|host_unavailable/.test(e.code)) { toast('Save nahi hua: ' + (e.message || e.code), 'err'); return; }
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  }

  function saveResult(r) {
    if (!r) return;
    if (r.blob) saveBlob(r.blob, 'khurafati-take-' + pad3(r.n) + '.' + r.ext);
    else if (r.url) window.open(r.url, '_blank', 'noopener');
  }

  /* ---------- segmented controls ---------- */
  function setSeg(el0, v, fire) {
    el0.dataset.value = v;
    $$('button', el0).forEach(b => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    if (fire) el0.dispatchEvent(new CustomEvent('seg', { detail: v, bubbles: true }));
  }
  function initSeg(el0) {
    const opts = el0.dataset.options.split(','), suf = el0.dataset.suffix || '';
    el0.setAttribute('role', 'radiogroup');
    opts.forEach(o => {
      const b = el('button', '', o + suf); b.type = 'button'; b.dataset.v = o; b.setAttribute('role', 'radio');
      b.addEventListener('click', () => setSeg(el0, o, true)); el0.appendChild(b);
    });
    setSeg(el0, el0.dataset.value || opts[0], false);
  }
  $$('.seg').forEach(initSeg);
  const segVal = name => $('.seg[data-name="' + name + '"]').dataset.value;

  /* ---------- takes ---------- */
  const takes = []; let takeN = 0;
  function addTake(t) {
    t.n = ++takeN; t.time = new Date(); takes.unshift(t); renderTakes();
    toast('Take ' + pad3(t.n) + ' Takes tab mein save ho gaya.');
    return t.n;
  }
  /* Web Share lets a phone send a file straight to the gallery, WhatsApp, Drive and so on */
  const CAN_SHARE = (() => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.png', { type: 'image/png' })] })); } catch (e) { return false; } })();
  async function shareBlob(blob, name) {
    const type = (blob.type || '').split(';')[0] || 'application/octet-stream';
    try { await navigator.share({ files: [new File([blob], name, { type })], title: name }); }
    catch (e) { if (e && e.name !== 'AbortError') toast('Share nahi ho paya. Download dabao.', 'err'); }
  }
  function takeFile(t) { return 'khurafati-take-' + pad3(t.n) + '.' + (t.type === 'audio' ? 'mp3' : t.ext); }
  async function downloadTake(t) {
    if (t.type === 'audio' && t.samples) {
      try { await saveBlob(window.Voice.toMp3(t.samples), takeFile(t)); } catch (e) { toast(e.message, 'err'); }
    } else if (!t.blob) window.open(t.url, '_blank', 'noopener');
    else await saveBlob(t.blob, takeFile(t));
  }
  function renderTakes() {
    const grid = $('#takes-grid'); grid.innerHTML = '';
    takes.forEach(t => {
      const card = el('article', 'take');
      const head = el('div', 'take-head'); head.append(el('span', '', 'TAKE ' + pad3(t.n)), el('span', '', t.type.toUpperCase()));
      let media;
      if (t.type === 'video') { media = el('video', 'take-media'); media.controls = true; media.loop = true; media.muted = true; media.playsInline = true; media.preload = 'metadata'; media.src = t.url; }
      else if (t.type === 'image') { media = el('img', 'take-media'); media.alt = t.title; media.src = t.url; }
      else { media = el('audio', 'take-media'); media.controls = true; media.src = t.url; }
      const body = el('div', 'take-body');
      const acts = el('div', 'take-actions');
      const dl = el('button', 'btn sm primary', 'Download'); dl.type = 'button'; dl.addEventListener('click', () => downloadTake(t));
      const del = el('button', 'btn sm danger', 'Delete'); del.type = 'button';
      del.addEventListener('click', () => { URL.revokeObjectURL(t.url); takes.splice(takes.indexOf(t), 1); renderTakes(); });
      acts.append(dl);
      if (t.type === 'video' && t.blob) {
        const av = el('button', 'btn sm', 'Add voice'); av.type = 'button';
        av.addEventListener('click', () => { elv.preMix = t.n; setSeg($('.seg[data-name="vo-mode"]'), 'ElevenLabs', true); if (location.hash === '#voice') route(); else location.hash = '#voice'; });
        acts.append(av);
      }
      if (CAN_SHARE && (t.blob || t.samples)) {
        const sh = el('button', 'btn sm', 'Share'); sh.type = 'button';
        sh.addEventListener('click', () => shareBlob(t.samples ? window.Voice.toMp3(t.samples) : t.blob, takeFile(t)));
        acts.append(sh);
      }
      acts.append(del);
      body.append(el('div', 'take-title', t.title), el('div', 'mono', t.meta + ' · ' + t.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), acts);
      card.append(head, media, body); grid.append(card);
    });
    $('#takes-empty').hidden = takes.length > 0;
    const c = $('#takes-count'); c.hidden = takes.length === 0; c.textContent = String(takes.length);
  }

  /* ---------- engine: demo scenes or free live AI ---------- */
  const embedded = !!(window.claude && typeof window.claude.use === 'function');
  let engineVal = embedded ? 'Demo' : 'Live AI';
  let vidAI = false, camAI = false, camPicked = false; /* real AI video mode on the two tabs that have it */
  const engine = () => engineVal;
  function setEngine(v, fromUser) {
    engineVal = v;
    $$('.seg[data-name$="-engine"]').forEach(s => { if (s.dataset.name === 'vid-engine' && vidAI) return; setSeg(s, v, false); });
    $('#mode-label').textContent = v === 'Live AI' ? 'Live AI mode' : 'Demo mode';
    $('#mode-btn').classList.toggle('live', v === 'Live AI');
    if (v === 'Live AI' && embedded && fromUser) toast('Claude ke preview ke andar baahar ka network band hota hai, isliye Live AI yahan nahi chalega. Files apni free hosting par kholo (DEPLOY.txt dekho).', 'warn');
  }
  $('#mode-btn').addEventListener('click', () => {
    const n = $('#mode-note'), open = n.hidden; n.hidden = !open; $('#mode-btn').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('seg', e => {
    const name = e.target.dataset.name;
    if (name === 'vid-engine') { if (e.detail === 'AI video') setVidAI(true, true); else { setVidAI(false); setEngine(e.detail, true); } return; }
    if (name === 'cam-mode') { setCamAI(e.detail === 'AI video', true); return; }
    if (/-engine$/.test(name)) { setEngine(e.detail, true); return; }
    if (name.startsWith('vid-')) { vidStage.showPreview(); schedVidPreview(); }
    if (name.startsWith('cam-')) { camStage.showPreview(); applyCam(); }
  });

  const STYLE_SUFFIX = {
    cinematic: ', cinematic film still, dramatic lighting, shallow depth of field, highly detailed',
    dreamy: ', dreamy soft glow, pastel haze, ethereal, highly detailed',
    vivid: ', vivid saturated colors, high contrast, sharp, highly detailed',
    noir: ', black and white film noir, deep shadows, film grain',
    '': ''
  };
  const POLL = { '9:16': [576, 1024], '16:9': [1024, 576], '1:1': [768, 768], '3:4': [768, 1024] };
  const HORDE = { '9:16': [384, 704], '16:9': [704, 384], '1:1': [512, 512], '3:4': [448, 576] };
  function tsignal(outer, ms) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    if (outer) { if (outer.aborted) c.abort(); else outer.addEventListener('abort', () => c.abort(), { once: true }); }
    c.signal.addEventListener('abort', () => clearTimeout(t), { once: true });
    return c.signal;
  }
  async function blobToCanvas(blob) {
    const bmp = await createImageBitmap(blob), cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return cv;
  }
  function b64Blob(b64, type) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); }
  const Live = {
    pollOffUntil: 0, /* Pollinations allows 1 anonymous image per ~45 s, so after a miss go straight to AI Horde for a while */
    async image(prompt, aspect, seed, o) {
      o = o || {};
      const say = o.onStatus || function () {}, errs = [], aborted = () => o.signal && o.signal.aborted;
      let allNet = true;
      if (Date.now() >= Live.pollOffUntil) try {
        say('Pollinations (free) se image maang raha hoon…');
        const d = POLL[aspect] || POLL['1:1'];
        const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt) + '?width=' + d[0] + '&height=' + d[1] + '&seed=' + (seed % 99999) + '&nologo=true&model=flux';
        const r = await fetch(url, { signal: tsignal(o.signal, 60000) });
        if (!r.ok) { allNet = false; throw new Error('Pollinations ' + r.status); }
        const b = await r.blob();
        if (!/^image\//.test(b.type)) { allNet = false; throw new Error('Pollinations ne image nahi di'); }
        return await blobToCanvas(b);
      } catch (e) { if (aborted()) throw e; if (!(e instanceof TypeError)) allNet = false; errs.push(e.message || String(e)); Live.pollOffUntil = Date.now() + 50000; }
      try { return await Live.horde(prompt, aspect, seed, o); }
      catch (e) { if (aborted()) throw e; if (!(e instanceof TypeError)) allNet = false; errs.push(e.message || String(e)); }
      const err = new Error('Free AI server tak nahi pahunch paya (' + errs.join(' | ') + ').'); err.network = allNet; throw err;
    },
    async horde(prompt, aspect, seed, o) {
      const say = o.onStatus || function () {}, d = HORDE[aspect] || HORDE['1:1'], base = 'https://aihorde.net/api/v2/';
      const agent = 'khurafati:1.0:free-app', hd = { 'Content-Type': 'application/json', apikey: '0000000000', 'Client-Agent': agent };
      say('AI Horde (free community GPUs) se image maang raha hoon…');
      const sub = await fetch(base + 'generate/async', {
        method: 'POST', headers: hd, signal: tsignal(o.signal, 30000),
        body: JSON.stringify({ prompt: prompt + ' ### blurry, low quality, deformed, watermark, text', params: { width: d[0], height: d[1], steps: 25, cfg_scale: 7, sampler_name: 'k_euler_a', n: 1, seed: String(seed % 99999) }, nsfw: false, censor_nsfw: true, r2: false, slow_workers: true })
      });
      const sj = await sub.json().catch(() => ({}));
      if (!sub.ok || !sj.id) throw new Error('AI Horde: ' + (sj.message || sub.status));
      const cancel = () => fetch(base + 'generate/status/' + sj.id, { method: 'DELETE', headers: hd }).catch(() => {});
      const t0 = Date.now();
      for (;;) {
        if (o.signal && o.signal.aborted) { cancel(); throw new DOMException('Cancelled', 'AbortError'); }
        if (Date.now() - t0 > 240000) { cancel(); throw new Error('AI Horde queue bahut lambi hai'); }
        await sleep(3000);
        const c = await (await fetch(base + 'generate/check/' + sj.id, { headers: { 'Client-Agent': agent }, signal: tsignal(o.signal, 20000) })).json();
        if (c.faulted) throw new Error('AI Horde job fail ho gaya');
        if (c.done) break;
        say('Queue mein hoon' + (c.queue_position ? ' (#' + c.queue_position + ')' : '') + (c.wait_time ? ', lagbhag ' + c.wait_time + 's' : '') + '…');
      }
      const st = await (await fetch(base + 'generate/status/' + sj.id, { headers: { 'Client-Agent': agent }, signal: tsignal(o.signal, 30000) })).json();
      const g = st.generations && st.generations[0];
      if (!g || !g.img) throw new Error('AI Horde ne image nahi di');
      const blob = /^https?:/.test(g.img) ? await (await fetch(g.img, { signal: tsignal(o.signal, 30000) })).blob() : b64Blob(g.img, 'image/webp');
      return await blobToCanvas(blob);
    }
  };

  /* one-time move of settings saved under the old app name */
  try { [['kinora.hf.token', 'khurafati.hf.token'], ['kinora.characters.v1', 'khurafati.characters.v1']].forEach(([a, b]) => { const v = localStorage.getItem(a); if (v && !localStorage.getItem(b)) localStorage.setItem(b, v); if (v) localStorage.removeItem(a); }); } catch (e) { /* storage blocked */ }

  /* keep the screen on during long recordings (phones lock after a while and stop the recording) */
  let wake = null, wakeN = 0;
  async function awake(on) {
    try {
      if (on) { wakeN++; if (!wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } }
      else { wakeN = Math.max(0, wakeN - 1); if (!wakeN && wake) { const w = wake; wake = null; await w.release(); } }
    } catch (e) { /* not supported or refused */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && wakeN && !wake) { wakeN--; awake(true); } });

  /* ---------- real AI video (free Hugging Face Spaces, see aivideo.js) ---------- */
  const HF_KEY = 'khurafati.hf.token';
  const lsRead = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsWrite = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* private mode */ } };
  $$('.hf-token').forEach(inp => {
    inp.value = lsRead(HF_KEY);
    inp.addEventListener('change', () => {
      const v = inp.value.trim(); lsWrite(HF_KEY, v);
      $$('.hf-token').forEach(o => { o.value = v; });
      toast(v ? 'Token is browser mein save ho gaya.' : 'Token hata diya.');
    });
  });
  let aiCtl = null;
  $$('.busy').forEach(b => {
    const c = el('button', 'btn sm busy-cancel', 'Cancel'); c.type = 'button'; c.hidden = true;
    c.addEventListener('click', () => { if (aiCtl) aiCtl.abort(); });
    b.append(c);
  });
  const CAM_HINT = { 'dolly-in': 'the camera slowly pushes in', 'dolly-out': 'the camera slowly pulls back', 'pan-left': 'the camera pans left', 'pan-right': 'the camera pans right', 'crane-up': 'the camera cranes up', 'crane-down': 'the camera cranes down', 'orbit-left': 'the camera orbits around the subject', 'orbit-right': 'the camera orbits around the subject', roll: 'the camera tilts slowly', handheld: 'handheld camera with a slight shake', 'crash-zoom': 'a sudden fast zoom in', 'whip-pan': 'a fast whip pan', breathe: '' };
  /* crop any canvas or image to the chosen format and make a JPEG that is small enough to upload quickly */
  function cropJpeg(src, aspect, maxSide) {
    const ab = aspect.split(':').map(Number), ar = ab[0] / ab[1];
    const iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height;
    let cw = iw, ch = Math.round(iw / ar);
    if (ch > ih) { ch = ih; cw = Math.round(ih * ar); }
    const k = Math.min(1, maxSide / Math.max(cw, ch)), cv = document.createElement('canvas');
    cv.width = Math.max(64, Math.round(cw * k)); cv.height = Math.max(64, Math.round(ch * k));
    cv.getContext('2d').drawImage(src, (iw - cw) / 2, (ih - ch) / 2, cw, ch, 0, 0, cv.width, cv.height);
    return new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
  }
  function aiSeconds(s) {
    const max = window.AIVideo.MAX_SECONDS;
    if (s > max) toast('AI video ' + max + ' second tak ki banti hai (free GPU time bachane ke liye), isliye ' + max + 's bana raha hoon.');
    return Math.min(s, max);
  }
  async function aiTake(stage, o, title) {
    const ctl = aiCtl = new AbortController(), cb = $('.busy-cancel', stage.busyEl);
    cb.hidden = false;
    try {
      const res = await window.AIVideo.generate(Object.assign({}, o, { token: lsRead(HF_KEY), signal: ctl.signal, onStatus: (t, p) => stage.busy(t, p) }));
      stage.busyOff();
      const url = res.blob ? URL.createObjectURL(res.blob) : res.url;
      const n = addTake({ type: 'video', blob: res.blob, url, ext: 'mp4', title, meta: res.model + ' · ' + o.aspect + ' · ' + o.seconds + 's' });
      stage.showVideo(url);
      return { blob: res.blob, url: res.url, ext: 'mp4', n };
    } finally { cb.hidden = true; if (aiCtl === ctl) aiCtl = null; }
  }
  function aiFail(err) {
    if (err.kind === 'cancel') { toast('Cancel kar diya.'); return; }
    if (err.kind === 'network' && embedded) { toast('Claude ke preview ke andar baahar ka network band hota hai, isliye AI video yahan nahi chalega. Files apni free hosting par kholo (DEPLOY.txt dekho).', 'err'); return; }
    toast(err.message || 'AI video nahi ban paayi.', 'err');
  }
  const embeddedAiToast = () => toast('Claude ke preview ke andar baahar ka network band hota hai, isliye AI video yahan nahi chalega. Files apni free hosting par kholo (DEPLOY.txt dekho).', 'warn');
  function setVidAI(on, fromUser) {
    vidAI = on; $('#vid-ai').hidden = !on;
    $$('.vid-cam-only').forEach(e => { e.hidden = on; });
    if (on && embedded && fromUser) embeddedAiToast();
  }
  function setCamAI(on, fromUser) {
    camAI = on; $('#cam-ai').hidden = !on;
    $$('.cam-only').forEach(e => { e.hidden = on; });
    $('#cam-go').textContent = on ? 'Generate AI video' : 'Render video';
    $('#cam-grid').closest('fieldset').querySelector('legend').textContent = on ? 'Camera move (optional hint for the AI)' : 'Camera move';
    if (on && embedded && fromUser) embeddedAiToast();
  }

  /* ---------- characters ---------- */
  const LS_KEY = 'khurafati.characters.v1';
  let chars = [], chrPending = null;
  const lsGet = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) { return []; } };
  function persistChars() {
    const arr = chars.filter(c => !c.example).map(c => ({ id: c.id, name: c.name, data: c.data }));
    try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); return true; }
    catch (e) { toast('Browser storage band hai, character sirf is session tak rahega.', 'warn'); return false; }
  }
  const charImg = id => { const c = chars.find(x => x.id === id); return c ? c.img : null; };
  async function initChars() {
    chars = window.Scene.EXAMPLES.map(e => ({ id: e.id, name: e.name, example: true, img: e.make() }));
    for (const rec of lsGet()) {
      try { const im = new Image(); im.src = rec.data; await im.decode(); chars.push({ id: rec.id, name: rec.name, data: rec.data, img: im }); } catch (e) { /* skip broken */ }
    }
    renderChars(); fillCharSelects();
  }
  function fillCharSelects() {
    ['#vid-char', '#cam-char', '#img-char'].forEach(sel => {
      const s = $(sel), keep = s.value; s.innerHTML = '';
      s.append(new Option('None', ''));
      chars.forEach(c => s.append(new Option(c.name + (c.example ? ' (example)' : ''), c.id)));
      if (chars.some(c => c.id === keep)) s.value = keep;
    });
  }
  function renderChars() {
    const g = $('#chr-grid'); g.innerHTML = '';
    chars.forEach(c => {
      const card = el('figure', 'chr'), cv = document.createElement('canvas'); cv.width = 240; cv.height = 300;
      drawCover(cv.getContext('2d'), c.img, 240, 300);
      card.append(cv, el('figcaption', '', c.name));
      if (c.example) card.append(el('span', 'fine', 'Example character'));
      else {
        const del = el('button', 'btn sm danger', 'Delete'); del.type = 'button';
        del.addEventListener('click', () => { chars = chars.filter(x => x.id !== c.id); persistChars(); renderChars(); fillCharSelects(); vidChanged(); });
        card.append(del);
      }
      g.append(card);
    });
  }
  const chrHint = $('#chr-preview').innerHTML;
  async function fileToCanvas(file, maxSide) {
    let src, url = null;
    try { src = await createImageBitmap(file); }
    catch (e) { url = URL.createObjectURL(file); src = new Image(); src.src = url; await src.decode(); }
    const iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height, k = Math.min(1, maxSide / Math.max(iw, ih));
    const cv = document.createElement('canvas'); cv.width = Math.round(iw * k); cv.height = Math.round(ih * k);
    cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
    if (url) URL.revokeObjectURL(url); if (src.close) src.close();
    return cv;
  }
  $('#chr-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const src = await fileToCanvas(f, 1400), cv = document.createElement('canvas'); cv.width = 384; cv.height = 480;
      drawCover(cv.getContext('2d'), src, 384, 480); chrPending = cv;
      const pv = $('#chr-preview'); pv.innerHTML = ''; pv.append(cv);
    } catch (err) { toast('Ye photo khul nahi paayi. JPG ya PNG try karo.', 'err'); }
    e.target.value = '';
  });
  $('#chr-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!chrPending) { toast('Pehle ek photo choose karo.', 'err'); return; }
    const name = $('#chr-name').value.trim() || 'Character', data = chrPending.toDataURL('image/jpeg', 0.86), im = new Image();
    im.src = data; await im.decode();
    chars.push({ id: 'u-' + Date.now().toString(36), name, data, img: im });
    persistChars(); renderChars(); fillCharSelects();
    chrPending = null; $('#chr-preview').innerHTML = chrHint; $('#chr-name').value = '';
    toast(name + ' save ho gaya. Ab ise kisi bhi scene mein chuno.');
  });

  /* ---------- text to video ---------- */
  const vidStage = new Stage($('#vid-stage')), camStage = new Stage($('#cam-stage'));
  const IDEAS_VID = ['A lone traveller crossing neon desert dunes at dusk', 'Rainy cyberpunk street at night, glowing signs', 'Misty pine forest at sunrise, soft fog', 'Astronaut drifting past a red planet in deep space', 'Calm ocean at golden hour, a small boat far away'];
  const IDEAS_IMG = ['Snow mountains under a starry night sky', 'Neon city skyline after a storm', 'Quiet beach at sunset, long shadows', 'Alien nebula with a glowing planet', 'Dark forest with drifting mist at dawn'];
  function fillIdeas(sel, list, target) {
    const box = $(sel);
    list.forEach(t => { const b = el('button', 'chip', t); b.type = 'button'; b.addEventListener('click', () => { $(target).value = t; $(target).dispatchEvent(new Event('input', { bubbles: true })); }); box.append(b); });
  }
  fillIdeas('#vid-ideas', IDEAS_VID, '#vid-prompt'); fillIdeas('#img-ideas', IDEAS_IMG, '#img-prompt');
  CAMERAS.forEach(c => $('#vid-cam').append(new Option(c.name + ' - ' + c.hint, c.id)));
  Object.keys(LOOKS).forEach(k => { $('#vid-look').append(new Option(cap(k), k)); $('#cam-look').append(new Option(cap(k), k)); });
  $('#vid-look').value = 'cinematic'; $('#cam-look').value = 'cinematic';

  let vidBusy = false, vidResult = null, vidTimer = 0;
  function vidCfg() {
    vidStage.setAspect(segVal('vid-aspect'));
    vidStage.setConfig({ cam: $('#vid-cam').value, look: $('#vid-look').value, seconds: +segVal('vid-len'), intensity: 1, ease: 'smooth' });
  }
  function vidPreview() {
    if (vidBusy) return;
    vidCfg();
    const d = SIZES[segVal('vid-aspect')];
    vidStage.setSource(window.Scene.make($('#vid-prompt').value, Math.round(d[0] * 1.4), Math.round(d[1] * 1.4), { character: charImg($('#vid-char').value) }));
  }
  function schedVidPreview() { clearTimeout(vidTimer); vidTimer = setTimeout(vidPreview, 350); }
  function vidChanged() { if (vidBusy) return; vidStage.showPreview(); vidStage.p = 0; schedVidPreview(); }
  ['#vid-prompt', '#vid-char', '#vid-cam', '#vid-look'].forEach(s => { $(s).addEventListener('input', vidChanged); $(s).addEventListener('change', vidChanged); });

  $('#vid-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (vidBusy) return;
    const prompt = $('#vid-prompt').value.trim();
    if (!prompt) { toast('Pehle prompt likho.', 'err'); return; }
    vidBusy = true; awake(true); const btn = $('#vid-go'); btn.disabled = true; btn.textContent = 'Working…';
    try {
      vidStage.showPreview(); vidCfg();
      const aspect = segVal('vid-aspect'), secs = +segVal('vid-len'), d = SIZES[aspect];
      if (vidAI) {
        const chr = charImg($('#vid-char').value), image = chr ? await cropJpeg(chr, aspect, 1024) : null;
        vidStage.busy('AI video shuru ho rahi hai…', 0.02);
        vidResult = await aiTake(vidStage, { mode: image ? 'i2v' : 't2v', prompt, image, aspect, seconds: aiSeconds(secs), model: 'ltx' }, prompt);
        return;
      }
      let src = null;
      if (engine() === 'Live AI') {
        try {
          vidStage.busy('Free AI model ko prompt bhej raha hoon…', 0.05);
          src = await Live.image(prompt + STYLE_SUFFIX.cinematic, aspect, window.Scene.hashStr(prompt), { onStatus: t => vidStage.busy(t, 0.1) });
        } catch (err) {
          toast(err.message + ' Demo scene use kar raha hoon.', 'err');
          if (err.network) setEngine('Demo');
        }
      }
      if (!src) {
        vidStage.busy('Scene paint ho raha hai…', 0.1); await nextFrame();
        src = window.Scene.make(prompt, Math.round(d[0] * 1.5), Math.round(d[1] * 1.5), { character: charImg($('#vid-char').value) });
      }
      vidStage.setSource(src); vidStage.p = 0;
      const out = await vidStage.record(secs, p => vidStage.busy('Take record ho raha hai', p));
      vidStage.busyOff();
      const url = URL.createObjectURL(out.blob);
      const n = addTake({ type: 'video', blob: out.blob, url, ext: out.ext, title: prompt, meta: CAM[$('#vid-cam').value].name + ' · ' + aspect + ' · ' + secs + 's' });
      vidResult = { blob: out.blob, ext: out.ext, n }; vidStage.showVideo(url);
    } catch (err) { if (err && err.name === 'AIError') aiFail(err); else toast(err.message || 'Kuch gadbad ho gayi.', 'err'); }
    finally { vidBusy = false; awake(false); btn.disabled = false; btn.textContent = 'Generate video'; vidStage.busyOff(); }
  });
  $('#vid-stage .btn-back').addEventListener('click', () => vidStage.showPreview());
  $('#vid-stage .btn-dl').addEventListener('click', () => saveResult(vidResult));

  /* ---------- camera moves ---------- */
  let camId = 'dolly-in', camSrc = null, camBusy = false, camResult = null;
  function markCam() { $$('.cam-btn').forEach(b => b.classList.toggle('on', b.dataset.id === camId)); }
  CAMERAS.forEach(c => {
    const b = el('button', 'cam-btn'); b.type = 'button'; b.dataset.id = c.id; b.append(el('b', '', c.name), el('small', '', c.hint));
    b.addEventListener('click', () => { camId = c.id; camPicked = true; markCam(); camStage.showPreview(); camStage.p = 0; camStage.playing = true; camStage.syncPlay(); applyCam(); });
    $('#cam-grid').append(b);
  });
  markCam();
  function applyCam() {
    const int = $('#cam-intensity').value / 100; $('#cam-int-out').textContent = Math.round(int * 100) + '%';
    camStage.setAspect(segVal('cam-aspect'));
    camStage.setConfig({ cam: camId, intensity: int, ease: $('#cam-ease').value, look: $('#cam-look').value, seconds: +segVal('cam-len') });
  }
  ['#cam-intensity', '#cam-ease', '#cam-look'].forEach(s => { $(s).addEventListener('input', () => { camStage.showPreview(); applyCam(); }); });
  function setCamSource(src, name) {
    camSrc = src; camStage.setSource(src); $('#cam-src-name').textContent = name; camStage.showPreview(); camStage.p = 0; applyCam();
  }
  function loadSample() { setCamSource(window.Scene.make('Neon city street at night, rain, glowing signs', 1400, 1400, {}), 'Sample scene loaded. You can also drop a photo here.'); }
  $('#cam-sample').addEventListener('click', loadSample);
  async function useCamFile(f) {
    if (!f || !/^image\//.test(f.type)) { toast('Sirf image file (JPG, PNG, WebP) chalegi.', 'err'); return; }
    try { setCamSource(await fileToCanvas(f, 2048), f.name); } catch (e) { toast('Ye photo khul nahi paayi. JPG ya PNG try karo.', 'err'); }
  }
  $('#cam-file').addEventListener('change', e => { useCamFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('#cam-drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => useCamFile(e.dataTransfer.files[0]));
  $('#cam-char').addEventListener('change', e => {
    const c = chars.find(x => x.id === e.target.value); if (c) setCamSource(c.img, 'Character: ' + c.name);
  });
  $('#cam-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (camBusy) return;
    if (!camSrc) { toast('Pehle photo choose karo ya Sample scene dabao.', 'err'); return; }
    camBusy = true; awake(true); const btn = $('#cam-go'); btn.disabled = true; btn.textContent = camAI ? 'Working…' : 'Recording…';
    try {
      camStage.showPreview(); applyCam(); camStage.p = 0;
      const secs = +segVal('cam-len'), aspect = segVal('cam-aspect');
      if (camAI) {
        const image = await cropJpeg(camSrc, aspect, 1024), user = $('#cam-ai-prompt').value.trim();
        const prompt = [user || 'natural subtle motion, cinematic, smooth', camPicked ? CAM_HINT[camId] : ''].filter(Boolean).join(', ');
        camStage.busy('AI video shuru ho rahi hai…', 0.02);
        camResult = await aiTake(camStage, { mode: 'i2v', prompt, image, aspect, seconds: aiSeconds(secs), model: segVal('cam-model') === 'Quality' ? 'wan' : 'ltx' }, (user || 'AI motion') + ' on ' + $('#cam-src-name').textContent.replace(/ loaded\..*$/, ''));
        return;
      }
      const out = await camStage.record(secs, p => camStage.busy('Take record ho raha hai', p));
      camStage.busyOff();
      const url = URL.createObjectURL(out.blob);
      const n = addTake({ type: 'video', blob: out.blob, url, ext: out.ext, title: CAM[camId].name + ' on ' + $('#cam-src-name').textContent.replace(/ loaded\..*$/, ''), meta: aspect + ' · ' + secs + 's · ' + cap($('#cam-look').value) });
      camResult = { blob: out.blob, ext: out.ext, n }; camStage.showVideo(url);
    } catch (err) { if (err && err.name === 'AIError') aiFail(err); else toast(err.message || 'Kuch gadbad ho gayi.', 'err'); }
    finally { camBusy = false; awake(false); btn.disabled = false; btn.textContent = camAI ? 'Generate AI video' : 'Render video'; camStage.busyOff(); }
  });
  $('#cam-stage .btn-back').addEventListener('click', () => camStage.showPreview());
  $('#cam-stage .btn-dl').addEventListener('click', () => saveResult(camResult));

  /* ---------- text to image ---------- */
  let imgBusy = false, imgAbort = null;
  const canvasBlob = cv => new Promise(r => cv.toBlob(r, 'image/png'));
  $('#img-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const prompt = $('#img-prompt').value.trim();
    if (!prompt) { toast('Pehle prompt likho.', 'err'); return; }
    if (imgAbort) imgAbort.abort();
    const ctl = imgAbort = new AbortController();
    imgBusy = true; const btn = $('#img-go'); btn.disabled = true; btn.textContent = 'Working…';
    const aspect = segVal('img-aspect'), style = $('#img-style').value, d = SIZES[aspect], gal = $('#img-gallery'), char = charImg($('#img-char').value);
    gal.innerHTML = '';
    const tiles = [0, 1, 2, 3].map(i => {
      const f = el('figure', 'tile loading'), ph = el('div', 'ph', 'Queue mein'); ph.style.aspectRatio = d[0] + '/' + d[1];
      const cap0 = el('figcaption');
      [['cam', 'Send to Camera'], ['dl', 'PNG'], ['keep', 'Keep']].forEach(a => { const b = el('button', 'btn sm', a[1]); b.type = 'button'; b.dataset.a = a[0]; b.disabled = true; cap0.append(b); });
      f.append(ph, cap0); gal.append(f); return f;
    });
    let useLive = engine() === 'Live AI';
    try {
      for (let i = 0; i < 4; i++) {
        if (ctl.signal.aborted) return;
        const f = tiles[i]; let cv = null;
        if (useLive) {
          try { cv = await Live.image(prompt + (STYLE_SUFFIX[style] || ''), aspect, window.Scene.hashStr(prompt) + i * 7919, { signal: ctl.signal, onStatus: t => { f.querySelector('.ph').textContent = t; } }); }
          catch (err) {
            if (ctl.signal.aborted) return;
            toast(err.message + ' Demo scenes bana raha hoon.', 'err'); useLive = false; if (err.network) setEngine('Demo');
          }
        }
        if (!cv) { f.querySelector('.ph').textContent = 'Painting…'; await nextFrame(); cv = window.Scene.make(prompt, d[0], d[1], { variant: i, style, character: char }); }
        f.classList.remove('loading'); f.querySelector('.ph').replaceWith(cv); f._cv = cv; $$('button', f).forEach(b => { b.disabled = false; });
      }
    } catch (err) { if (!ctl.signal.aborted) toast(err.message || 'Kuch gadbad ho gayi.', 'err'); }
    finally { if (imgAbort === ctl) { imgBusy = false; btn.disabled = false; btn.textContent = 'Generate 4 images'; } }
  });
  $('#img-gallery').addEventListener('click', async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const f = b.closest('.tile'), cv = f && f._cv; if (!cv) return;
    const prompt = $('#img-prompt').value.trim();
    if (b.dataset.a === 'cam') { setCamSource(cv, 'Image from Text to image'); location.hash = '#camera'; }
    else {
      const blob = await canvasBlob(cv);
      if (b.dataset.a === 'dl') saveBlob(blob, 'khurafati-image-' + Date.now().toString(36) + '.png');
      else addTake({ type: 'image', blob, url: URL.createObjectURL(blob), ext: 'png', title: prompt, meta: segVal('img-aspect') + ' · ' + (cap($('#img-style').value) || 'No style') });
    }
  });

  /* ---------- voice lab ---------- */
  const Voice = window.Voice, vo = { inp: null, out: null, rec: null, inUrl: null, outUrl: null, ready: false, timer: 0 };
  const VO_SLIDERS = { semi: '#vo-semi', vib: '#vo-vib', ring: '#vo-ring', echo: '#vo-echo', drive: '#vo-drive', whisper: '#vo-whisper' };
  function voParams() {
    return { semi: +$('#vo-semi').value, vib: $('#vo-vib').value / 100, ring: $('#vo-ring').value / 100, echo: $('#vo-echo').value / 100, drive: $('#vo-drive').value / 100, whisper: $('#vo-whisper').value / 100, band: $('#vo-band').checked ? 1 : 0 };
  }
  function setVoControls(p) {
    const d = Object.assign({}, Voice.DEFAULTS, p);
    $('#vo-semi').value = d.semi; $('#vo-semi-out').textContent = (d.semi > 0 ? '+' : '') + d.semi;
    ['vib', 'ring', 'echo', 'drive', 'whisper'].forEach(k => { $(VO_SLIDERS[k]).value = Math.round(d[k] * 100); });
    $('#vo-band').checked = !!d.band;
  }
  Voice.PRESETS.forEach(p => {
    const b = el('button', 'preset'); b.type = 'button'; b.dataset.id = p.id; b.append(el('b', '', p.name), el('small', '', p.hint));
    b.addEventListener('click', () => { $$('.preset').forEach(x => x.classList.toggle('on', x === b)); setVoControls(p.p); runVo(); });
    $('#vo-presets').append(b);
  });
  $$('.sliders input').forEach(i => i.addEventListener('input', () => {
    $$('.preset').forEach(x => x.classList.remove('on'));
    const s = (+$('#vo-semi').value); $('#vo-semi-out').textContent = (s > 0 ? '+' : '') + s;
    clearTimeout(vo.timer); vo.timer = setTimeout(runVo, 240);
  }));
  const fmtLen = a => (a.length / Voice.SR).toFixed(1) + ' s';
  function drawWave(cv, data, color) {
    if (!cv.clientWidth) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(90 * dpr);
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d'), step = 4 * dpr, bins = Math.floor(w / step), pk = Voice.peaks(data, bins);
    c.clearRect(0, 0, w, h); c.fillStyle = color;
    for (let i = 0; i < bins; i++) { const a = Math.max(2, pk[i] * h * 0.92); c.fillRect(i * step, (h - a) / 2, 2.4 * dpr, a); }
  }
  function redrawWaves() { if (vo.inp) drawWave($('#vo-wave-in'), vo.inp, '#9d99ab'); if (vo.out) drawWave($('#vo-wave-out'), vo.out, '#ff8a3d'); }
  function swapUrl(key, blob) { if (vo[key]) URL.revokeObjectURL(vo[key]); vo[key] = URL.createObjectURL(blob); return vo[key]; }
  function showIn() { $('#vo-audio-in').src = swapUrl('inUrl', Voice.toWav(vo.inp)); $('#vo-in-len').textContent = fmtLen(vo.inp); }
  async function runVo() {
    if (!vo.inp) return;
    const card = $('.wave-card.accent'); card.classList.add('working'); await nextFrame();
    try {
      vo.out = Voice.process(vo.inp, voParams());
      $('#vo-audio-out').src = swapUrl('outUrl', Voice.toWav(vo.out)); $('#vo-out-len').textContent = fmtLen(vo.out);
      redrawWaves();
    } catch (e) { toast('Voice process nahi ho payi: ' + e.message, 'err'); }
    card.classList.remove('working');
  }
  async function useAudio(buf, label) {
    const r = await Voice.decode(buf);
    vo.inp = r.data; $('#vo-src-label').textContent = label + (r.truncated ? ' (pehle 90 seconds use hue)' : '');
    showIn(); await runVo();
  }
  function initVoiceOnce() {
    if (vo.ready) return; vo.ready = true;
    vo.inp = Voice.sampleVoice(); showIn(); runVo();
  }
  $('#vo-sample').addEventListener('click', () => { vo.inp = Voice.sampleVoice(); $('#vo-src-label').textContent = 'Sample vowels loaded. Upload a voice note or video to use your own.'; showIn(); runVo(); });
  $('#vo-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { await useAudio(await f.arrayBuffer(), f.name); } catch (err) { toast('Is file ki audio decode nahi ho payi. MP3, WAV, M4A ya MP4 try karo.', 'err'); }
    e.target.value = '';
  });
  $('#vo-rec').addEventListener('click', async () => {
    const b = $('#vo-rec');
    if (vo.rec) { vo.rec.stop(); return; }
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true }), chunks = [], mr = new MediaRecorder(st);
      vo.rec = mr;
      mr.ondataavailable = ev => { if (ev.data.size) chunks.push(ev.data); };
      mr.onstop = async () => {
        st.getTracks().forEach(t => t.stop()); vo.rec = null; b.textContent = 'Record';
        try { await useAudio(await new Blob(chunks).arrayBuffer(), 'Your recording'); } catch (err) { toast('Recording decode nahi hui.', 'err'); }
      };
      mr.start(); b.textContent = 'Stop';
    } catch (err) { toast('Mic nahi khula. Claude ke preview mein mic block hota hai, voice note upload karo ya app apni hosting par kholo.', 'err'); }
  });
  $('#vo-mp3').addEventListener('click', async () => {
    if (!vo.out) return;
    const b = $('#vo-mp3'), t = b.textContent; b.disabled = true; b.textContent = 'Encoding…'; await nextFrame();
    try { await saveBlob(Voice.toMp3(vo.out), 'khurafati-voice.mp3'); } catch (e) { toast(e.message, 'err'); }
    b.disabled = false; b.textContent = t;
  });
  $('#vo-keep').addEventListener('click', () => {
    if (!vo.out) return;
    const samples = vo.out, blob = Voice.toWav(samples), preset = $('.preset.on b');
    addTake({ type: 'audio', blob, samples, url: URL.createObjectURL(blob), ext: 'wav', title: 'Voice: ' + (preset ? preset.textContent : 'custom'), meta: fmtLen(samples) + ' · mp3 on download' });
  });

  /* ---------- ElevenLabs (eleven.js) and voice on video (mixer.js) ---------- */
  const EL_KEY = 'khurafati.el.key';
  const elv = { voices: [], models: [], ok: false, busy: false, ctl: null, res: null, preMix: 0, audio: null, mixCtl: null };
  const elMode = () => segVal('el-mode');
  const MODEL_HINT = { eleven_multilingual_v2: 'Best for Hindi and English', eleven_flash_v2_5: 'Fast, half the credits', eleven_turbo_v2_5: 'Fast, half the credits', eleven_v3: 'Most expressive' };
  function elFail(err) {
    if (err && err.name === 'ElevenError') { if (err.kind === 'cancel') toast('Cancel kar diya.'); else toast(err.message, 'err'); }
    else toast((err && err.message) || 'Kuch gadbad ho gayi.', 'err');
  }
  function setVoMode(v) {
    const el_ = v === 'ElevenLabs';
    $('#vo-fx').hidden = el_; $('#vo-el').hidden = !el_;
    $('#vo-out-fx').hidden = el_; $('#vo-out-el').hidden = !el_;
    elPanes();
    if (el_) { elAuto(); refreshMix(); } else requestAnimationFrame(redrawWaves);
  }
  function elPanes() {
    const m = elMode(), on = !$('#vo-el').hidden;
    $('#el-pane-tts').hidden = m !== 'Text to speech'; $('#el-pane-sts').hidden = m !== 'Voice changer'; $('#el-pane-sfx').hidden = m !== 'Sound effect';
    $('#el-voice-row').hidden = m === 'Sound effect';
    $('#vo-source').hidden = on && m !== 'Voice changer';
  }
  document.addEventListener('seg', e => {
    const n = e.target.dataset.name;
    if (n === 'vo-mode') setVoMode(e.detail);
    if (n === 'el-mode') elPanes();
  });

  const elKeyInp = $('#el-key');
  elKeyInp.value = lsRead(EL_KEY);
  function fillSelect(sel, opts, keep) {
    const cur = keep ? sel.value : '';
    sel.innerHTML = '';
    opts.forEach(o => {
      if (o.group) { const g = document.createElement('optgroup'); g.label = o.group; o.items.forEach(i => g.append(new Option(i.label, i.value))); sel.append(g); }
      else sel.append(new Option(o.label, o.value));
    });
    if (cur && [...sel.options].some(x => x.value === cur)) sel.value = cur;
  }
  function elCount() {
    const m = elv.models.find(x => x.id === $('#el-model').value), n = $('#el-text').value.length;
    $('#el-count').textContent = n + ' characters' + (n ? ' · about ' + window.Eleven.estimate(n, m) + ' credits' : '');
  }
  function elModelChanged() {
    const m = elv.models.find(x => x.id === $('#el-model').value);
    $('#el-text').maxLength = Math.min((m && m.max) || 2500, 5000);
    const v3 = m && /^eleven_v3/.test(m.id); $('#el-sim').disabled = !!v3;
    elCount();
  }
  async function elConnect(silent) {
    const key = elKeyInp.value.trim(), st = $('#el-status'), btn = $('#el-connect');
    if (!key) { if (!silent) toast('Pehle ElevenLabs API key paste karo.', 'err'); return; }
    btn.disabled = true; st.textContent = 'Connecting…';
    try {
      const [voices, models] = await Promise.all([window.Eleven.voices(key), window.Eleven.models(key).catch(() => [])]);
      lsWrite(EL_KEY, key);
      elv.voices = voices; elv.models = models; elv.ok = true;
      const mine = voices.filter(v => v.category && v.category !== 'premade'), prem = voices.filter(v => !v.category || v.category === 'premade');
      const opt = v => ({ label: v.name + (v.labels && (v.labels.accent || v.labels.gender) ? ' · ' + [v.labels.gender, v.labels.accent].filter(Boolean).join(', ') : ''), value: v.id });
      const groups = [];
      if (mine.length) groups.push({ group: 'Your voices', items: mine.map(opt) });
      if (prem.length) groups.push({ group: 'Premade voices', items: prem.map(opt) });
      fillSelect($('#el-voice'), groups.length ? groups : [{ label: 'No voices found', value: '' }], true);
      $('#el-preview').disabled = !voices.length;
      const tts = models.filter(m => m.tts), sts = models.filter(m => m.sts);
      if (tts.length) {
        const first = window.Eleven.pickModel(tts, 'tts');
        fillSelect($('#el-model'), tts.sort((a, b) => (b.id === first) - (a.id === first)).map(m => ({ label: m.name + (MODEL_HINT[m.id] ? ' · ' + MODEL_HINT[m.id] : ''), value: m.id })), false);
      }
      if (sts.length) {
        const first = window.Eleven.pickModel(sts, 'sts');
        fillSelect($('#el-sts-model'), sts.sort((a, b) => (b.id === first) - (a.id === first)).map(m => ({ label: m.name, value: m.id })), false);
      }
      elModelChanged();
      st.textContent = 'Connected. ' + voices.length + ' voices ready.';
      if (!silent) toast('ElevenLabs connect ho gaya.');
    } catch (e) {
      elv.ok = false; st.textContent = 'Not connected.';
      if (!silent || !e || e.kind !== 'network') elFail(e);
    }
    btn.disabled = false;
  }
  function elAuto() { if (!elv.ok && elKeyInp.value.trim() && !embedded) elConnect(true); }
  $('#el-connect').addEventListener('click', () => elConnect(false));
  elKeyInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); elConnect(false); } });
  elKeyInp.addEventListener('change', () => { if (!elKeyInp.value.trim()) { lsWrite(EL_KEY, ''); elv.ok = false; $('#el-status').textContent = 'Key hata di.'; } });
  $('#el-text').addEventListener('input', elCount);
  $('#el-model').addEventListener('change', elModelChanged);
  [['el-stab', 'el-stab-out'], ['el-sim', 'el-sim-out'], ['el-sfx-len', 'el-sfx-len-out'], ['el-sfx-inf', 'el-sfx-inf-out']].forEach(([i, o]) => $('#' + i).addEventListener('input', () => { $('#' + o).textContent = $('#' + i).value; }));
  $('#el-sfx-auto').addEventListener('change', () => { $('#el-sfx-len').disabled = $('#el-sfx-auto').checked; });
  $('#el-preview').addEventListener('click', () => {
    const v = elv.voices.find(x => x.id === $('#el-voice').value);
    if (!v || !v.preview) { toast('Is voice ka preview nahi hai. Make voice se suno.', 'warn'); return; }
    try { if (elv.audio) elv.audio.pause(); elv.audio = new Audio(v.preview); elv.audio.play().catch(() => toast('Preview play nahi hua.', 'err')); } catch (e) { toast('Preview play nahi hua.', 'err'); }
  });

  function elShow(r, title, kind) {
    if (elv.res) URL.revokeObjectURL(elv.res.url);
    const url = URL.createObjectURL(r.blob);
    elv.res = { blob: r.blob, url, title, kind, credits: r.credits };
    const a = $('#el-audio'), meta = $('#el-res-meta');
    a.src = url; meta.textContent = title + (r.credits ? ' · ' + r.credits + ' credits' : '');
    a.onloadedmetadata = () => { if (isFinite(a.duration)) meta.textContent = title + ' · ' + a.duration.toFixed(1) + ' s' + (r.credits ? ' · ' + r.credits + ' credits' : ''); };
    $('#el-dl').disabled = false; $('#el-keep').disabled = false;
    refreshMix();
    toast('Taiyaar hai. Sun lo, phir download karo ya video par lagao.');
  }
  async function elRun(kind, btn) {
    if (elv.busy) return;
    const key = elKeyInp.value.trim() || lsRead(EL_KEY), voice = $('#el-voice').value;
    if (!key) { toast('Pehle ElevenLabs API key paste karke Connect dabao.', 'err'); return; }
    if (kind !== 'sfx' && !voice) { toast('Pehle Connect dabao aur ek voice chuno.', 'err'); return; }
    const E = window.Eleven, label = btn.textContent, vname = ($('#el-voice').selectedOptions[0] || {}).textContent || '';
    elv.busy = true; elv.ctl = new AbortController(); awake(true);
    btn.disabled = true; btn.textContent = 'Working…';
    try {
      let r, title;
      if (kind === 'tts') {
        const text = $('#el-text').value.trim(); if (!text) throw new E.ElevenError('Pehle text likho.', 'invalid');
        r = await E.tts(key, { voice, text, model: $('#el-model').value, stability: $('#el-stab').value / 100, similarity: $('#el-sim').value / 100, signal: elv.ctl.signal });
        title = 'Voice: ' + vname.split(' · ')[0];
      } else if (kind === 'sts') {
        if (!vo.inp) throw new E.ElevenError('Pehle Source mein audio upload ya record karo.', 'invalid');
        r = await E.sts(key, { voice, audio: Voice.toWav(vo.inp), model: $('#el-sts-model').value, removeNoise: $('#el-noise').checked, signal: elv.ctl.signal });
        title = 'Voice changer: ' + vname.split(' · ')[0];
      } else {
        const text = $('#el-sfx-text').value.trim(); if (!text) throw new E.ElevenError('Pehle likho kaisi awaaz chahiye.', 'invalid');
        r = await E.sfx(key, { text, seconds: $('#el-sfx-auto').checked ? 0 : +$('#el-sfx-len').value, influence: $('#el-sfx-inf').value / 100, signal: elv.ctl.signal });
        title = 'Sound: ' + text.slice(0, 40);
      }
      elShow(r, title, kind);
    } catch (e) { elFail(e); }
    finally { elv.busy = false; elv.ctl = null; awake(false); btn.disabled = false; btn.textContent = label; }
  }
  $('#el-go-tts').addEventListener('click', e => elRun('tts', e.currentTarget));
  $('#el-go-sts').addEventListener('click', e => elRun('sts', e.currentTarget));
  $('#el-go-sfx').addEventListener('click', e => elRun('sfx', e.currentTarget));
  $('#el-dl').addEventListener('click', () => { if (elv.res) saveBlob(elv.res.blob, 'khurafati-' + elv.res.kind + '-' + Date.now().toString(36) + '.mp3'); });
  $('#el-keep').addEventListener('click', () => {
    const r = elv.res; if (!r) return;
    const blob = r.blob; addTake({ type: 'audio', blob, url: URL.createObjectURL(blob), ext: 'mp3', title: r.title, meta: 'ElevenLabs · ' + (isFinite($('#el-audio').duration) ? $('#el-audio').duration.toFixed(1) + ' s' : 'audio') });
  });

  /* ---- put an audio take on a video take ---- */
  function refreshMix() {
    const vsel = $('#mix-video'), asel = $('#mix-audio'), pv = elv.preMix ? String(elv.preMix) : vsel.value, pa = asel.value;
    const vids = takes.filter(t => t.type === 'video' && t.blob), auds = takes.filter(t => t.type === 'audio' && t.blob);
    fillSelect(vsel, vids.length ? vids.map(t => ({ label: 'Take ' + pad3(t.n) + ' · ' + t.title.slice(0, 40), value: String(t.n) })) : [{ label: 'No video takes yet', value: '' }], false);
    const ao = [];
    if (elv.res) ao.push({ label: 'Latest ElevenLabs result', value: 'latest' });
    auds.forEach(t => ao.push({ label: 'Take ' + pad3(t.n) + ' · ' + t.title.slice(0, 40), value: String(t.n) }));
    fillSelect(asel, ao.length ? ao : [{ label: 'Make a voice or sound first', value: '' }], false);
    if ([...vsel.options].some(o => o.value === pv)) vsel.value = pv;
    if ([...asel.options].some(o => o.value === pa)) asel.value = pa;
    elv.preMix = 0;
  }
  $('#mix-go').addEventListener('click', async () => {
    if (elv.mixCtl) return;
    const vt = takes.find(t => String(t.n) === $('#mix-video').value && t.type === 'video' && t.blob);
    const av = $('#mix-audio').value, ablob = av === 'latest' ? (elv.res && elv.res.blob) : (takes.find(t => String(t.n) === av && t.type === 'audio') || {}).blob;
    if (!vt) { toast('Pehle koi video take banao (Text to video ya Camera moves).', 'err'); return; }
    if (!ablob) { toast('Pehle ElevenLabs se awaaz banao, ya koi audio take rakho.', 'err'); return; }
    const go = $('#mix-go'), cancel = $('#mix-cancel'), st = $('#mix-status'), prev = $('#mix-preview');
    elv.mixCtl = new AbortController(); awake(true);
    go.disabled = true; go.textContent = 'Recording…'; cancel.hidden = false; prev.hidden = true; prev.removeAttribute('src');
    try {
      const r = await window.Mixer.mix({ video: vt.blob, audio: ablob, fit: $('#mix-fit').value, signal: elv.mixCtl.signal, onProgress: (p, e, tot) => { st.textContent = 'Recording ' + e.toFixed(1) + ' / ' + tot.toFixed(1) + ' s. Is screen ko khula rakho.'; } });
      const url = URL.createObjectURL(r.blob);
      addTake({ type: 'video', blob: r.blob, url, ext: r.ext, title: vt.title + ' + voice', meta: 'Voiceover · ' + r.seconds.toFixed(1) + 's' });
      prev.src = url; prev.hidden = false; st.textContent = 'Ho gaya. Play karke suno, Takes tab mein bhi hai.';
      refreshMix();
    } catch (e) { st.textContent = ''; toast((e && e.message) || 'Mix nahi ho paya.', 'err'); }
    finally { elv.mixCtl = null; awake(false); go.disabled = false; go.textContent = 'Add voice to video'; cancel.hidden = true; }
  });
  $('#mix-cancel').addEventListener('click', () => { if (elv.mixCtl) elv.mixCtl.abort(); });

  /* ---------- install as an app ---------- */
  const DISMISS_KEY = 'khurafati.install.dismissed';
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  let deferredInstall = null;
  const recentlyDismissed = () => { const d = +lsRead(DISMISS_KEY); return d && Date.now() - d < 7 * 864e5; };
  function showInstall(text, canPrompt) {
    if (embedded || standalone() || recentlyDismissed()) return;
    $('#install-text').textContent = text; $('#install-go').hidden = !canPrompt; $('#install-bar').hidden = false;
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; showInstall('Khurafati Studio ko phone par app ki tarah install karo. Home screen par icon aayega aur poori screen mein khulega.', true); });
  window.addEventListener('appinstalled', () => { $('#install-bar').hidden = true; deferredInstall = null; toast('App install ho gayi. Home screen par dekho.'); });
  if (isIOS) showInstall('iPhone par: Safari mein Share dabao, phir "Add to Home Screen" chuno. Tab ye app ki tarah khulegi.', false);
  $('#install-go').addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) { /* closed */ }
    deferredInstall = null; $('#install-bar').hidden = true;
  });
  $('#install-x').addEventListener('click', () => { lsWrite(DISMISS_KEY, String(Date.now())); $('#install-bar').hidden = true; });

  /* ---------- tabs ---------- */
  const TABS = ['video', 'camera', 'image', 'characters', 'voice', 'takes'];
  function route() {
    let h = location.hash.slice(1); if (!TABS.includes(h)) h = 'video';
    $$('.view').forEach(v => { v.hidden = v.dataset.view !== h; });
    $$('.tabs a').forEach(a => { const on = a.dataset.tab === h; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (h === 'video' || vidStage.mode === 'record') vidStage.start(); else vidStage.stop();
    if (h === 'camera' || camStage.mode === 'record') { if (!camSrc) loadSample(); camStage.start(); } else camStage.stop();
    if (h === 'voice') { initVoiceOnce(); requestAnimationFrame(redrawWaves); if (!$('#vo-el').hidden) { elAuto(); refreshMix(); } }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  let rz = 0; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(redrawWaves, 150); });

  /* ---------- start ---------- */
  setEngine(engineVal, false);
  applyCam(); vidCfg();
  initChars().then(() => { route(); vidPreview(); });
  route();
  renderTakes();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !embedded) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.Khurafati = { vidStage, camStage, takes, Live, setEngine, setVidAI, setCamAI, elv, refreshMix };
})();
