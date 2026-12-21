/* Khurafati Studio AI video: real text-to-video and image-to-video from free public Hugging Face Spaces,
   talked to through Gradio's plain HTTP API (no library, no key). Spaces can change or go to sleep,
   so every call first asks the Space which inputs it has and fills them by name. */
(function (global) {
  'use strict';

  const SPACES = {
    ltx: { id: 'Lightricks/ltx-video-distilled', host: 'https://lightricks-ltx-video-distilled.hf.space', name: 'LTX-Video', t2v: '/text_to_video', i2v: '/image_to_video' },
    wan: { id: 'zerogpu-aoti/wan2-2-fp8da-aoti-faster', host: 'https://zerogpu-aoti-wan2-2-fp8da-aoti-faster.hf.space', name: 'Wan 2.2', i2v: '/generate_video' }
  };
  const LTX_DIMS = { '9:16': [768, 448], '16:9': [448, 768], '1:1': [512, 512], '3:4': [640, 480] }; /* [height, width], multiples of 32 */
  const MAX_SECONDS = 5; /* keeps one clip inside the free GPU quota */
  const TOTAL_MS = 9 * 60 * 1000;
  const QUOTA_RE = /quota|exceeded.*gpu|gpu.*(limit|exceeded)|create a free account|sign in/i;

  class AIError extends Error {
    constructor(message, kind) { super(message); this.name = 'AIError'; this.kind = kind || 'space'; }
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const abortErr = () => new AIError('Cancel kar diya.', 'cancel');
  const auth = token => (token ? { Authorization: 'Bearer ' + token } : {});

  /* fetch that turns "no network" and "cancelled" into AIError kinds the app can act on */
  async function hit(url, init, signal) {
    if (signal && signal.aborted) throw abortErr();
    try { return await fetch(url, Object.assign({}, init, { signal })); }
    catch (e) {
      if (signal && signal.aborted) throw abortErr();
      if (e && e.name === 'AbortError') throw abortErr();
      throw new AIError('Hugging Face tak nahi pahunch paya. Internet check karo, ya app apni hosted copy ya localhost par kholo.', 'network');
    }
  }
  function httpError(status, spaceName, spaceId) {
    if (status === 429) return new AIError('Hugging Face ne abhi bahut requests rok di hain. 1-2 minute baad dobara try karo.', 'busy');
    if (status === 401 || status === 403) return new AIError('Is Space ne access nahi diya (token galat ho sakta hai). Token hata ke dobara try karo.', 'space');
    if (status >= 500 || status === 404) return new AIError(spaceName + ' Space abhi soya ya restart ho raha hai. huggingface.co/spaces/' + spaceId + ' ek baar kholo (jaag jayega), 1-2 minute baad dobara try karo.', 'space');
    return new AIError(spaceName + ' ne error diya (HTTP ' + status + ').', 'space');
  }

  /* what does this Space accept right now? */
  async function probe(sp, o) {
    const r = await hit(sp.host + '/gradio_api/info', { headers: auth(o.token) }, o.signal);
    if (!r.ok) throw httpError(r.status, sp.name, sp.id);
    let j;
    try { j = await r.json(); } catch (e) { throw httpError(503, sp.name, sp.id); }
    const eps = (j && j.named_endpoints) || {};
    return eps;
  }
  /* fill the Space's inputs in order: what we know by name, else the Space's own default */
  function buildData(params, vals) {
    return params.map(p => (Object.prototype.hasOwnProperty.call(vals, p.parameter_name) ? vals[p.parameter_name] : (p.parameter_has_default ? p.parameter_default : null)));
  }
  async function upload(sp, blob, name, o) {
    const fd = new FormData(); fd.append('files', blob, name);
    const r = await hit(sp.host + '/gradio_api/upload', { method: 'POST', body: fd, headers: auth(o.token) }, o.signal);
    if (!r.ok) throw httpError(r.status, sp.name, sp.id);
    const j = await r.json().catch(() => null);
    const path = Array.isArray(j) ? j[0] : null;
    if (!path || typeof path !== 'string') throw new AIError(sp.name + ' ne photo upload nahi li.', 'space');
    return { path, orig_name: name, mime_type: blob.type || 'image/jpeg', size: blob.size, meta: { _type: 'gradio.FileData' } };
  }

  /* Server-sent events, read by hand: returns the data of the "complete" event */
  async function readStream(resp, signal) {
    const reader = resp.body.getReader(), dec = new TextDecoder();
    let buf = '', result = null, failure = null, finished = false;
    const onBlock = blk => {
      let ev = 'message', data = [];
      blk.split(/\r?\n/).forEach(l => {
        if (l.startsWith('event:')) ev = l.slice(6).trim();
        else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, ''));
      });
      const raw = data.join('\n');
      let val = null;
      if (raw && raw !== 'null') { try { val = JSON.parse(raw); } catch (e) { val = raw; } }
      if (ev === 'complete') { result = val; finished = true; }
      else if (ev === 'error') {
        let msg = typeof val === 'string' ? val : (val && (val.error || val.message)) || '';
        failure = String(msg); finished = true;
      }
    };
    try {
      for (;;) {
        if (signal && signal.aborted) throw abortErr();
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let m;
        while ((m = /\r?\n\r?\n/.exec(buf))) { onBlock(buf.slice(0, m.index)); buf = buf.slice(m.index + m[0].length); if (finished) break; }
        if (finished) break;
      }
      if (!finished && buf.trim()) onBlock(buf);
    } catch (e) {
      if (e instanceof AIError) throw e;
      if (signal && signal.aborted) throw abortErr();
      throw new AIError('Connection beech mein toot gaya. Dobara try karo.', 'busy');
    } finally { try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (e) { /* already closed */ } }
    if (failure !== null) throw new AIError(failure, 'failed');
    if (!finished) throw new AIError('Space ne bina jawab diye connection band kar diya. Dobara try karo.', 'busy');
    return result;
  }
  async function predict(sp, api, data, o) {
    const hd = Object.assign({ 'Content-Type': 'application/json' }, auth(o.token));
    const r = await hit(sp.host + '/gradio_api/call' + api, { method: 'POST', headers: hd, body: JSON.stringify({ data }) }, o.signal);
    if (!r.ok) throw httpError(r.status, sp.name, sp.id);
    const j = await r.json().catch(() => ({}));
    if (!j.event_id) throw new AIError(sp.name + ' ne job shuru nahi kiya.', 'space');
    const s = await hit(sp.host + '/gradio_api/call' + api + '/' + j.event_id, { headers: auth(o.token) }, o.signal);
    if (!s.ok || !s.body) throw httpError(s.status, sp.name, sp.id);
    return readStream(s, o.signal);
  }
  function findFile(x) {
    if (!x) return null;
    if (typeof x === 'string') return /\.(mp4|webm|mov)(\?|$)/i.test(x) ? { url: x } : null;
    if (Array.isArray(x)) { for (const v of x) { const f = findFile(v); if (f) return f; } return null; }
    if (x.video) return findFile(x.video);
    return (x.url || x.path) ? x : null;
  }

  async function run(key, o, say) {
    const sp = SPACES[key], api = o.mode === 't2v' ? sp.t2v : sp.i2v;
    if (!api) throw new AIError(sp.name + ' ye mode nahi karta.', 'space');
    say(sp.name + ' Space ko jaga raha hoon…', 0.03);
    const eps = await probe(sp, o);
    const ep = eps[api];
    if (!ep) throw new AIError(sp.name + ' Space badal gaya hai (' + api + ' nahi mila).', 'space');
    const secs = Math.max(1, Math.min(MAX_SECONDS, +o.seconds || 3));
    const vals = { prompt: o.prompt, randomize_seed: true };
    let image = null;
    if (o.mode === 'i2v') {
      if (!o.image) throw new AIError('Is mode ke liye photo chahiye.', 'space');
      say('Photo upload ho rahi hai…', 0.06);
      image = await upload(sp, o.image, 'frame.jpg', o);
    }
    if (key === 'ltx') {
      const d = LTX_DIMS[o.aspect] || LTX_DIMS['1:1'];
      Object.assign(vals, { height_ui: d[0], width_ui: d[1], duration_ui: secs, mode: o.mode === 't2v' ? 'text-to-video' : 'image-to-video' });
      if (image) vals.input_image_filepath = image;
    } else {
      Object.assign(vals, { input_image: image, duration_seconds: secs });
    }
    const data = buildData(ep.parameters || [], vals);
    const t0 = Date.now();
    const tick = setInterval(() => {
      const s = Math.round((Date.now() - t0) / 1000);
      say(sp.name + ': GPU queue mein hoon… ' + s + 's (1-3 minute lag sakta hai)', Math.min(0.92, 0.1 + s / 170));
    }, 1000);
    let out;
    try { out = await predict(sp, api, data, o); } finally { clearInterval(tick); }
    const f = findFile(Array.isArray(out) ? out[0] : out);
    if (!f) throw new AIError(sp.name + ' ne video nahi di.', 'space');
    const url = f.url || (sp.host + '/gradio_api/file=' + f.path);
    say('Video download ho rahi hai…', 0.96);
    let blob = null;
    try {
      const r = await hit(url, {}, o.signal);
      if (r.ok) { blob = await r.blob(); if (!/video/.test(blob.type)) blob = new Blob([blob], { type: 'video/mp4' }); }
    } catch (e) { if (e instanceof AIError && e.kind === 'cancel') throw e; /* the clip can still be played from its link */ }
    return { blob, url, model: sp.name, id: sp.id };
  }

  /* o: { mode: 't2v' | 'i2v', prompt, image (JPEG Blob for i2v), aspect, seconds, model: 'ltx' | 'wan', token, signal, onStatus(text, 0..1) } */
  async function generate(o) {
    const say = o.onStatus || function () {};
    const order = o.mode === 't2v' ? ['ltx'] : (o.model === 'wan' ? ['wan', 'ltx'] : ['ltx', 'wan']);
    /* one signal for the caller's Cancel button and for the overall time limit */
    const ctl = new AbortController();
    let timedOut = false;
    if (o.signal) { if (o.signal.aborted) ctl.abort(); else o.signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
    const guard = setTimeout(() => { timedOut = true; ctl.abort(); }, TOTAL_MS);
    const oo = Object.assign({}, o, { signal: ctl.signal });
    let last = null;
    try {
      for (let i = 0; i < order.length; i++) {
        try { return await run(order[i], oo, say); }
        catch (e) {
          if (!(e instanceof AIError)) throw e;
          if (e.kind === 'cancel' && timedOut) throw new AIError('Bahut der ho gayi (9 minute). Free GPU queue bahut lambi hai, thodi der baad try karo.', 'busy');
          /* quota is shared across Spaces, and cancel or no network will not change by trying the other one */
          if (e.kind === 'cancel' || e.kind === 'network') throw e;
          if (QUOTA_RE.test(e.message)) {
            throw new AIError('Aaj ka free GPU time khatam ho gaya. Kal dobara try karo, ya free Hugging Face token daalo (zyada time milta hai). Space ka message: ' + e.message.slice(0, 160), 'quota');
          }
          last = e;
          if (i + 1 < order.length) say(SPACES[order[i]].name + ' nahi chala (' + e.message.slice(0, 70) + '). Doosra model try kar raha hoon…', 0.05);
        }
      }
      throw last || new AIError('AI video nahi ban paayi.', 'space');
    } finally { clearTimeout(guard); }
  }

  global.AIVideo = { SPACES, LTX_DIMS, MAX_SECONDS, AIError, generate, _probe: probe, _findFile: findFile };
})(window);
