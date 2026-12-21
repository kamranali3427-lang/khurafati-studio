/* Khurafati Studio mixer: puts an audio clip (a voice or a sound effect) onto a video take.
   There is no video muxer in a plain browser page, so the clip is played into a canvas and recorded again,
   in real time, together with the audio. window.Mixer = { mix, pickMime } */
(function (global) {
  'use strict';
  const Mixer = {};

  Mixer.pickMime = function () {
    if (!global.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find(t => MediaRecorder.isTypeSupported(t)) || '';
  };

  const once = (target, ev) => new Promise((res, rej) => {
    const ok = () => { target.removeEventListener('error', bad); res(); };
    const bad = () => { target.removeEventListener(ev, ok); rej(new Error('Video load nahi hui.')); };
    target.addEventListener(ev, ok, { once: true }); target.addEventListener('error', bad, { once: true });
  });

  /* A WebM made by MediaRecorder has no duration until the end is reached once. */
  async function realDuration(v) {
    if (isFinite(v.duration) && v.duration > 0) return v.duration;
    v.currentTime = 1e6;
    await once(v, 'timeupdate').catch(() => {});
    const d = v.duration; v.currentTime = 0;
    await once(v, 'seeked').catch(() => {});
    return isFinite(d) && d > 0 ? d : 0;
  }

  /* o: { video: Blob, audio: Blob, fit: 'loop' | 'freeze', onProgress(p, elapsed, total), signal }
     returns { blob, ext, mime, seconds } */
  Mixer.mix = async function (o) {
    const Ctx = global.AudioContext || global.webkitAudioContext;
    if (!global.MediaRecorder || !Ctx || !HTMLCanvasElement.prototype.captureStream) throw new Error('Ye browser video aur audio ko saath record nahi kar sakta. Chrome ya Edge try karo.');
    const mime = Mixer.pickMime();
    if (!mime) throw new Error('Is browser mein video record karne ka format nahi mila.');
    const ac = new Ctx();                       /* created first, while the tap that started this is still fresh */
    const vurl = URL.createObjectURL(o.video);
    const v = document.createElement('video');
    let ended = false, raf = 0, mr = null, src = null, timer = 0;
    const cleanup = () => {
      ended = true; cancelAnimationFrame(raf); clearTimeout(timer);
      try { if (src) src.stop(); } catch (e) { /* not started */ }
      try { v.pause(); } catch (e) { /* ignore */ }
      v.removeAttribute('src'); v.load(); URL.revokeObjectURL(vurl);
      try { ac.close(); } catch (e) { /* ignore */ }
    };
    try {
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = vurl;
      await once(v, 'loadedmetadata');
      const vd = await realDuration(v);
      if (!vd) throw new Error('Is video ki length nahi mili.');
      const buf = await ac.decodeAudioData(await o.audio.arrayBuffer());
      const total = Math.max(vd, buf.duration);
      /* canvas at the video's own size, even numbers, at most 1280 on the long side */
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.max(2, Math.round(v.videoWidth * k / 2) * 2), h = Math.max(2, Math.round(v.videoHeight * k / 2) * 2);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { alpha: false });
      ctx.drawImage(v, 0, 0, w, h);
      const dest = ac.createMediaStreamDestination();
      src = ac.createBufferSource(); src.buffer = buf; src.connect(dest);
      const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const chunks = [];
      mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000, audioBitsPerSecond: 128000 });
      mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise(res => { mr.onstop = res; });
      if (o.fit !== 'freeze') v.addEventListener('ended', () => { if (!ended) { v.currentTime = 0; v.play().catch(() => {}); } });
      await ac.resume();

      return await new Promise((resolve, reject) => {
        const t0 = performance.now();
        const abort = () => { cleanup(); try { mr.state !== 'inactive' && mr.stop(); } catch (e) { /* ignore */ } reject(new Error('Cancel kar diya.')); };
        if (o.signal) { if (o.signal.aborted) return abort(); o.signal.addEventListener('abort', abort, { once: true }); }
        const finish = async () => {
          if (ended) return;
          mr.state !== 'inactive' && mr.stop();
          await stopped;
          cleanup();
          const blob = new Blob(chunks, { type: mr.mimeType || mime });
          resolve({ blob, ext: /mp4/.test(mime) ? 'mp4' : 'webm', mime, seconds: total });
        };
        const tick = () => {
          if (ended) return;
          ctx.drawImage(v, 0, 0, w, h);
          const el = (performance.now() - t0) / 1000;
          if (o.onProgress) o.onProgress(Math.min(1, el / total), Math.min(el, total), total);
          if (el >= total + 0.25) finish().catch(reject);
          else { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }
        };
        mr.start(250);
        v.currentTime = 0;
        v.play().catch(err => { cleanup(); try { mr.state !== 'inactive' && mr.stop(); } catch (e) { /* ignore */ } reject(err); });
        src.start();
        raf = requestAnimationFrame(tick);
        /* a hidden tab stops animation frames, so a timer also draws and keeps the clock honest */
        const slow = () => { if (ended) return; if (document.hidden) tick(); timer = setTimeout(slow, 500); };
        timer = setTimeout(slow, 500);
      });
    } catch (e) { cleanup(); throw e; }
  };

  global.Mixer = Mixer;
})(window);
