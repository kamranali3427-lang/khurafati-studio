/* Khurafati Studio - native glue for the Android app.
 *
 * Inside an Android WebView two things the website relies on do not work:
 *   1. saving a file through a hidden <a download href="blob:..."> link
 *   2. navigator.share({ files })
 * Both are routed to the phone's own share sheet instead: the file is written
 * to the app cache with the Capacitor Filesystem plugin, then handed to the
 * Capacitor Share plugin so the user can save it to Files/Drive, send it on
 * WhatsApp, and so on.
 *
 * The plugins are passed in (not imported) so this file can be tested with fakes.
 */
export function installNativeShim(env) {
  const { win, Filesystem, Share, cacheDir } = env;
  const doc = win.document;
  const nav = win.navigator;
  const DIR = 'khurafati-share';
  const CHUNK = 3 * 524288; // 1.5 MB, a multiple of 3 so every base64 slice is clean

  const abort = () => new win.DOMException('Share canceled', 'AbortError');

  function notify(msg) {
    try {
      const t = doc.createElement('div');
      t.textContent = msg;
      t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);' +
        'max-width:86vw;padding:10px 16px;border-radius:12px;background:#2a1313;color:#ffd9d9;font:14px/1.4 system-ui,sans-serif;' +
        'z-index:99999;box-shadow:0 6px 24px rgba(0,0,0,.45)';
      doc.body.appendChild(t);
      win.setTimeout(() => t.remove(), 6000);
    } catch (e) { /* nothing more to do */ }
  }

  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new win.FileReader();
      r.onerror = () => reject(r.error || new Error('read failed'));
      r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)); };
      r.readAsDataURL(blob);
    });
  }

  const safeName = n => (String(n || 'file').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '') || 'file').slice(0, 120);

  async function writeToCache(blob, name) {
    const uniq = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const path = DIR + '/' + uniq + '/' + safeName(name);
    let first = true;
    for (let off = 0; first || off < blob.size; off += CHUNK) {
      const data = await toBase64(blob.slice(off, off + CHUNK));
      if (first) await Filesystem.writeFile({ path, data, directory: cacheDir, recursive: true });
      else await Filesystem.appendFile({ path, data, directory: cacheDir });
      first = false;
    }
    const res = await Filesystem.getUri({ path, directory: cacheDir });
    return res.uri;
  }

  async function shareFiles(entries, title) {
    // earlier shares are finished by now, so their cache copies can go
    try { await Filesystem.rmdir({ path: DIR, directory: cacheDir, recursive: true }); } catch (e) { /* none yet */ }
    const files = [];
    for (const [blob, name] of entries) files.push(await writeToCache(blob, name));
    try {
      await Share.share({ title: title || undefined, dialogTitle: title || undefined, files });
    } catch (e) {
      if (/cancel/i.test(String((e && (e.message || e.errorMessage)) || e))) throw abort();
      throw e;
    }
  }

  async function saveFromUrl(href, name) {
    const blob = await (await win.fetch(href)).blob();
    await shareFiles([[blob, name]], name);
  }

  function runSave(href, name) {
    saveFromUrl(href, name).catch(err => {
      if (err && err.name === 'AbortError') return;
      notify('Save nahi hua: ' + ((err && err.message) || err));
    });
  }

  const isSaveLink = a => a && a.hasAttribute && a.hasAttribute('download') && /^(blob|data):/.test(a.href || '');

  // programmatic a.click() as done by the app's saveBlob()
  const proto = win.HTMLAnchorElement.prototype;
  const origClick = proto.click;
  proto.click = function () {
    if (isSaveLink(this)) { runSave(this.href, this.getAttribute('download') || 'file'); return; }
    return origClick.apply(this, arguments);
  };
  // a real tap on such a link already in the page
  doc.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (isSaveLink(a)) { e.preventDefault(); runSave(a.href, a.getAttribute('download') || 'file'); }
  }, true);

  // navigator.share / canShare
  const def = (k, v) => { try { Object.defineProperty(nav, k, { value: v, configurable: true, writable: true }); } catch (e) { nav[k] = v; } };
  def('canShare', () => true);
  def('share', async data => {
    const d = data || {};
    const files = Array.from(d.files || []);
    if (files.length) { await shareFiles(files.map(f => [f, f.name]), d.title); return; }
    try { await Share.share({ title: d.title, text: d.text, url: d.url }); }
    catch (e) { if (/cancel/i.test(String((e && e.message) || e))) throw abort(); throw e; }
  });

  win.__khurafatiNative = true;
}
