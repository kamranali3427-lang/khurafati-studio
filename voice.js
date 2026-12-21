/* Khurafati Studio voice lab: offline DSP voice changer (pitch, vibrato, ring mod, echo, drive, phone band, whisper).
   It reshapes the recording you give it. It does not clone another person's voice; that needs a speech-to-speech model. */
(function (global) {
  const TAU = Math.PI * 2;
  const SR = 44100;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const PRESETS = [
    { id: 'original', name: 'Original', hint: 'No change', p: {} },
    { id: 'deep', name: 'Deep', hint: 'Lower, heavier voice', p: { semi: -5 } },
    { id: 'giant', name: 'Giant', hint: 'Very low with grit', p: { semi: -8, drive: 0.35, echo: 0.2 } },
    { id: 'high', name: 'High', hint: 'Lighter, brighter voice', p: { semi: 5 } },
    { id: 'chipmunk', name: 'Chipmunk', hint: 'Fast and squeaky', p: { semi: 9 } },
    { id: 'child', name: 'Child', hint: 'Small and soft', p: { semi: 4, vib: 0.15 } },
    { id: 'robot', name: 'Robot', hint: 'Metallic ring tone', p: { ring: 0.9, echo: 0.12 } },
    { id: 'alien', name: 'Alien', hint: 'Warbling and strange', p: { semi: 2, vib: 0.8 } },
    { id: 'phone', name: 'Telephone', hint: 'Narrow, tinny line', p: { band: 1, drive: 0.2 } },
    { id: 'megaphone', name: 'Megaphone', hint: 'Loud and clipped', p: { band: 1, drive: 0.7 } },
    { id: 'cave', name: 'Cave', hint: 'Big echoing room', p: { echo: 0.75 } },
    { id: 'whisper', name: 'Whisper', hint: 'Breathy, no pitch', p: { whisper: 1 } }
  ];
  const DEFAULTS = { semi: 0, vib: 0, ring: 0, echo: 0, drive: 0, band: 0, whisper: 0 };

  function biquad(type, f, q) {
    const w = TAU * f / SR, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
    let b0, b1, b2, a0 = 1 + a, a1 = -2 * c, a2 = 1 - a;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else { b0 = a; b1 = 0; b2 = -a; }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
    return x => {
      const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < x.length; i++) {
        const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
      }
      return y;
    };
  }

  /* Granular pitch shift: overlapping Hann grains read at a different speed, placed at the original rate. */
  function pitchShift(x, ratio) {
    if (Math.abs(ratio - 1) < 0.003) return x;
    const N = 2048, H = N / 4, out = new Float32Array(x.length), win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(TAU * i / N);
    for (let o = 0; o < x.length; o += H) {
      const r0 = o + N / 2 - (N * ratio) / 2;
      for (let n = 0; n < N; n++) {
        const oi = o + n; if (oi >= out.length) break;
        const pos = r0 + n * ratio, i0 = Math.floor(pos), f = pos - i0;
        if (i0 < 0 || i0 + 1 >= x.length) continue;
        out[oi] += win[n] * (x[i0] * (1 - f) + x[i0 + 1] * f) * 0.5;
      }
    }
    return out;
  }
  function vibrato(x, depth) {
    const out = new Float32Array(x.length), d = depth * 60, f = 6.2;
    for (let i = 0; i < x.length; i++) {
      const pos = i + d * Math.sin(TAU * f * i / SR) + d, i0 = Math.floor(pos), fr = pos - i0;
      out[i] = i0 >= 0 && i0 + 1 < x.length ? x[i0] * (1 - fr) + x[i0 + 1] * fr : 0;
    }
    return out;
  }
  function ringMod(x, amt) {
    const out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = x[i] * (1 - amt) + x[i] * Math.sin(TAU * 55 * i / SR) * amt;
    return out;
  }
  function echo(x, amt) {
    const d1 = Math.round(0.19 * SR), d2 = Math.round(0.31 * SR), tail = Math.round(1.6 * SR), fb = 0.15 + amt * 0.5;
    const y = new Float32Array(x.length + tail);
    for (let i = 0; i < y.length; i++) {
      const dry = i < x.length ? x[i] : 0;
      y[i] = dry + (i >= d1 ? y[i - d1] * fb * 0.8 : 0) + (i >= d2 ? y[i - d2] * fb * 0.55 : 0);
    }
    const out = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) out[i] = (i < x.length ? x[i] : 0) * (1 - amt * 0.35) + (y[i] - (i < x.length ? x[i] : 0)) * amt * 0.9;
    return out;
  }
  function drive(x, amt) {
    const k = 1 + amt * 9, n = Math.tanh(k), out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = Math.tanh(x[i] * k) / n;
    return out;
  }
  function whisper(x, amt) {
    const hp = biquad('hp', 1800, 0.7), env = new Float32Array(x.length);
    let e = 0;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); e = a > e ? a : e * 0.9985 + a * 0.0015; env[i] = e; }
    const noise = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) noise[i] = Math.random() * 2 - 1;
    const n = hp(noise), out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = x[i] * (1 - amt) + n[i] * env[i] * 2.4 * amt;
    return out;
  }

  function process(input, params) {
    const p = Object.assign({}, DEFAULTS, params);
    let y = input;
    if (p.semi) y = pitchShift(y, Math.pow(2, p.semi / 12));
    if (p.vib > 0.01) y = vibrato(y, p.vib);
    if (p.ring > 0.01) y = ringMod(y, p.ring);
    if (p.whisper > 0.01) y = whisper(y, p.whisper);
    if (p.band) { y = biquad('hp', 420, 0.8)(y); y = biquad('lp', 3300, 0.8)(y); }
    if (p.drive > 0.01) y = drive(y, p.drive);
    if (p.echo > 0.01) y = echo(y, p.echo);
    let peak = 0.0001;
    for (let i = 0; i < y.length; i++) { const a = Math.abs(y[i]); if (a > peak) peak = a; }
    const g = 0.92 / peak, out = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) out[i] = y[i] * g;
    return out;
  }

  async function decode(arrayBuffer) {
    const ctx = new OfflineAudioContext(1, 1, SR);
    const buf = await ctx.decodeAudioData(arrayBuffer);
    const n = Math.min(buf.length, SR * 90), out = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels;
    }
    return { data: out, truncated: buf.length > n };
  }

  /* A vowel-like test signal so the lab works before any upload. */
  function sampleVoice() {
    const dur = 3.4, n = Math.round(dur * SR), out = new Float32Array(n);
    const vowels = [[730, 1090, 2440], [270, 2290, 3010], [530, 1840, 2480], [570, 840, 2410], [300, 870, 2240], [730, 1090, 2440]];
    const seg = n / vowels.length;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const si = Math.min(vowels.length - 1, Math.floor(i / seg)), local = (i - si * seg) / seg, F = vowels[si];
      const f0 = 118 + 22 * Math.sin(local * Math.PI) + 6 * si;
      ph += TAU * f0 / SR;
      const env = Math.pow(Math.sin(Math.PI * clamp(local * 1.05, 0, 1)), 0.6);
      let v = 0;
      for (let h = 1; h * f0 < 4200; h++) {
        const fr = h * f0;
        let g = 0;
        for (let k = 0; k < 3; k++) g += (k === 0 ? 1 : 0.55 / k) / (1 + Math.pow((fr - F[k]) / (70 + k * 60), 2));
        v += g * Math.sin(ph * h) / h;
      }
      out[i] = v * env + (Math.random() - 0.5) * 0.01;
    }
    let pk = 0.001; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
    for (let i = 0; i < n; i++) out[i] *= 0.8 / pk;
    return out;
  }

  function peaks(x, bins) {
    const out = new Float32Array(bins), step = Math.max(1, Math.floor(x.length / bins));
    for (let b = 0; b < bins; b++) {
      let m = 0; const s = b * step;
      for (let i = s; i < Math.min(x.length, s + step); i++) { const a = Math.abs(x[i]); if (a > m) m = a; }
      out[b] = m;
    }
    return out;
  }

  function toWav(x) {
    const buf = new ArrayBuffer(44 + x.length * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true);
    v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, clamp(x[i], -1, 1) * 32767, true);
    return new Blob([buf], { type: 'audio/wav' });
  }
  function toMp3(x) {
    if (!global.lamejs) throw new Error('MP3 encoder did not load. Check your connection and reload.');
    const enc = new global.lamejs.Mp3Encoder(1, SR, 128), i16 = new Int16Array(x.length), out = [];
    for (let i = 0; i < x.length; i++) i16[i] = clamp(x[i], -1, 1) * 32767;
    for (let i = 0; i < i16.length; i += 1152) { const b = enc.encodeBuffer(i16.subarray(i, i + 1152)); if (b.length) out.push(new Uint8Array(b)); }
    const f = enc.flush(); if (f.length) out.push(new Uint8Array(f));
    return new Blob(out, { type: 'audio/mpeg' });
  }

  global.Voice = { PRESETS, DEFAULTS, SR, process, decode, sampleVoice, peaks, toWav, toMp3 };
})(window);
