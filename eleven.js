/* Khurafati Studio: ElevenLabs client. Runs in the browser with the person's own API key.
   Text to speech, voice changer and sound effects, plus the voice and model lists.
   Nothing here is stored: app.js keeps the key in this browser's localStorage and passes it in.
   window.Eleven = { BASE, FORMAT, ElevenError, voices, models, tts, sts, sfx, estimate, pickModel } */
(function (global) {
  'use strict';
  const E = { BASE: 'https://api.elevenlabs.io', FORMAT: 'mp3_44100_128', SFX_MODEL: 'eleven_text_to_sound_v3' };

  class ElevenError extends Error {
    constructor(message, kind, status) { super(message); this.name = 'ElevenError'; this.kind = kind || 'failed'; this.status = status || 0; }
  }
  E.ElevenError = ElevenError;

  /* Turn an HTTP error into a short Hinglish message. ElevenLabs answers {"detail":{"status","message"}} or
     {"detail":"text"} or, for validation errors, {"detail":[{"msg"}]}. */
  function fail(status, text) {
    let msg = '', code = '';
    try {
      const j = JSON.parse(text), d = j && j.detail !== undefined ? j.detail : j;
      if (typeof d === 'string') msg = d;
      else if (Array.isArray(d)) msg = d.map(x => (x && (x.msg || x.message)) || '').filter(Boolean).join('; ');
      else if (d && typeof d === 'object') { msg = d.message || ''; code = d.status || d.code || ''; }
    } catch (e) { msg = String(text || '').slice(0, 200); }
    code = String(code || '');
    const all = code + ' ' + msg;
    let kind = 'failed', hint = 'ElevenLabs ne request nahi li.';
    if (/quota/i.test(all) || /credits? remaining|exceeds your/i.test(msg)) {
      kind = 'quota'; hint = 'Is mahine ke ElevenLabs credits khatam ho gaye (free plan par 10,000 credits). Agle mahine reset honge, ya plan upgrade karo.';
    } else if (/unusual_activity|detected_unusual|abuse/i.test(all)) {
      kind = 'blocked'; hint = 'ElevenLabs ne free plan rok diya (VPN, proxy ya shared network par aisa hota hai). VPN band karke dobara try karo, ya paid plan lo.';
    } else if (/missing_permissions/i.test(code)) {
      kind = 'key'; hint = 'Is API key ko ye kaam karne ki permission nahi. Nayi key banate waqt Text to Speech, Voices (read), Models (read), Sound Effects aur Voice Changer on karo.';
    } else if (status === 402 || /paid_plan|payment_required|not available for free|only available (to|for) paid/i.test(all)) {
      kind = 'plan'; hint = 'Ye voice ya feature free plan par API se nahi chalta. Koi premade voice chuno, ya paid plan lo.';
    } else if (status === 401 || /invalid_api_key/i.test(code)) {
      kind = 'key'; hint = 'API key galat ya band hai. ElevenLabs mein Developers, API Keys se nayi key lo.';
    } else if (status === 429 || /too_many_concurrent|rate_limit/i.test(all)) {
      kind = 'busy'; hint = 'Ek saath bahut requests ho gayi (free plan par 2 hi chalti hain). Thoda ruk ke dobara dabao.';
    } else if (status === 404 || /voice_not_found/i.test(code)) {
      kind = 'notfound'; hint = 'Ye voice nahi mili. Voices dobara load karo (Connect) aur dusri chuno.';
    } else if (status === 400 || status === 422) {
      kind = 'invalid'; hint = 'ElevenLabs ko ye input manzoor nahi hua.';
    } else if (status >= 500) {
      kind = 'server'; hint = 'ElevenLabs ka server abhi theek se nahi chal raha. Thodi der baad try karo.';
    }
    const m = hint + (msg ? ' (ElevenLabs: ' + String(msg).slice(0, 220) + ')' : '');
    return new ElevenError(m, kind, status);
  }

  async function call(key, path, o) {
    o = o || {};
    if (!key) throw new ElevenError('Pehle ElevenLabs API key daalo aur Connect dabao.', 'key');
    const headers = { 'xi-api-key': key };
    let body;
    if (o.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.json); }
    else if (o.form) body = o.form;
    let res;
    try { res = await fetch(E.BASE + path, { method: o.method || 'GET', headers, body, signal: o.signal }); }
    catch (e) {
      if (e && e.name === 'AbortError') throw new ElevenError('Cancel kar diya.', 'cancel');
      throw new ElevenError('ElevenLabs tak nahi pahunch paya. Internet check karo, ya app apni hosted copy ya localhost par kholo (Claude ke preview mein ye block hota hai).', 'network');
    }
    if (!res.ok) throw fail(res.status, await res.text().catch(() => ''));
    return res;
  }

  async function pack(res) {
    const blob = await res.blob(), cost = res.headers.get('character-cost');
    const audio = blob.type && /^audio\//.test(blob.type) ? blob : new Blob([blob], { type: 'audio/mpeg' });
    return { blob: audio, credits: cost && isFinite(+cost) ? +cost : null };
  }

  /* All voices this key can use: the account's own voices and the default premade ones. */
  E.voices = async function (key, signal) {
    const out = [], seen = new Set(); let token = '', paged = true;
    for (let page = 0; page < 5; page++) {
      let res;
      try { res = await call(key, '/v2/voices?page_size=100' + (token ? '&next_page_token=' + encodeURIComponent(token) : ''), { signal }); }
      catch (e) {
        if (page === 0 && e.status === 404) { res = await call(key, '/v1/voices', { signal }); paged = false; }
        else throw e;
      }
      const j = await res.json();
      (j.voices || []).forEach(v => {
        if (!v || !v.voice_id || seen.has(v.voice_id)) return;
        seen.add(v.voice_id);
        out.push({ id: v.voice_id, name: v.name || v.voice_id, category: v.category || '', labels: v.labels || {}, preview: v.preview_url || '' });
      });
      if (!paged || !j.has_more || !j.next_page_token) break;
      token = j.next_page_token;
    }
    return out;
  };

  E.models = async function (key, signal) {
    const j = await (await call(key, '/v1/models', { signal })).json();
    return (Array.isArray(j) ? j : []).filter(m => m && m.model_id).map(m => ({
      id: m.model_id, name: m.name || m.model_id, tts: !!m.can_do_text_to_speech, sts: !!m.can_do_voice_conversion,
      max: m.maximum_text_length_per_request || 0, cost: typeof m.token_cost_factor === 'number' ? m.token_cost_factor : 1,
      langs: Array.isArray(m.languages) ? m.languages.length : 0
    }));
  };

  /* The model to show first. Multilingual v2 is the safe default for Hindi and English. */
  E.pickModel = function (list, kind) {
    const pref = kind === 'sts' ? ['eleven_multilingual_sts_v2', 'eleven_english_sts_v2'] : ['eleven_multilingual_v2', 'eleven_flash_v2_5', 'eleven_turbo_v2_5', 'eleven_v3'];
    for (const id of pref) if (list.some(m => m.id === id)) return id;
    return list.length ? list[0].id : '';
  };

  /* Rough credits for a piece of text: one per character, half that for the fast "flash" and "turbo" models. */
  E.estimate = function (chars, model) {
    const f = model && typeof model.cost === 'number' ? model.cost : 1;
    return Math.ceil(chars * f);
  };

  const snap = v => [0, 0.5, 1].reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

  E.tts = async function (key, o) {
    const v3 = /^eleven_v3/.test(o.model || '');
    const vs = {};
    if (o.stability != null) vs.stability = v3 ? snap(o.stability) : o.stability; /* v3 only takes 0, 0.5 or 1 */
    if (o.similarity != null && !v3) vs.similarity_boost = o.similarity;
    const body = { text: o.text, model_id: o.model || 'eleven_multilingual_v2' };
    if (Object.keys(vs).length) body.voice_settings = vs;
    const res = await call(key, '/v1/text-to-speech/' + encodeURIComponent(o.voice) + '?output_format=' + E.FORMAT, { method: 'POST', json: body, signal: o.signal });
    return pack(res);
  };

  /* Voice changer (speech to speech). The path was /v1/speech-to-speech/{id} and is /v1/voice-changer/{id} now. Try the new one first. */
  E.sts = async function (key, o) {
    const mk = () => {
      const f = new FormData();
      f.append('audio', o.audio, o.filename || 'voice.wav');
      if (o.model) f.append('model_id', o.model);
      if (o.removeNoise) f.append('remove_background_noise', 'true');
      return f;
    };
    const id = encodeURIComponent(o.voice), q = '?output_format=' + E.FORMAT;
    let res;
    try { res = await call(key, '/v1/voice-changer/' + id + q, { method: 'POST', form: mk(), signal: o.signal }); }
    catch (e) {
      if (e.status === 404 || e.status === 405) res = await call(key, '/v1/speech-to-speech/' + id + q, { method: 'POST', form: mk(), signal: o.signal });
      else throw e;
    }
    return pack(res);
  };

  /* Sound effects. Sound model v2 is being removed in March 2027, so ask for v3 and fall back to the server default. */
  E.sfx = async function (key, o) {
    const body = { text: o.text, prompt_influence: o.influence == null ? 0.3 : o.influence };
    if (o.seconds) body.duration_seconds = o.seconds;
    const q = '?output_format=' + E.FORMAT;
    let res;
    try { res = await call(key, '/v1/sound-generation' + q, { method: 'POST', json: Object.assign({ model_id: E.SFX_MODEL }, body), signal: o.signal }); }
    catch (e) {
      if ((e.status === 400 || e.status === 422) && /model/i.test(e.message)) res = await call(key, '/v1/sound-generation' + q, { method: 'POST', json: body, signal: o.signal });
      else throw e;
    }
    return pack(res);
  };

  global.Eleven = E;
})(window);
