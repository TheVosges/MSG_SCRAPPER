// MSG_SCRAPPER bot — paste this into the DevTools Console (F12) of your already-open Edge tab.
// Loop: click "Download" -> WAIT until the file is fully downloaded -> click "Next" -> repeat.
// Stop anytime by typing:  stopBot()

(() => {
  // If the bot was pasted before, clean up the old instance first.
  if (window.__msgBot) window.__msgBot.cleanup();

  const CONFIG = {
    delayAfterNext: 1500,     // ms to wait after clicking Next (lets the media load)
    delayAfterDownload: 500,  // small pause after a file is fully saved
    captureTimeout: 3000,     // ms to wait for the Download click to reveal the file URL
    fallbackWait: 5000,       // if the URL can't be captured, just wait this long
    maxIterations: Infinity,  // safety limit (items per run)
    startNumber: 1001,        // file number for the next downloaded item (0001_, 0002_, ...)
    downloadFirstItem: false, // false = the item open right now is already saved, start with Next
  };

  // Unique start of each icon's <path d="..."> attribute
  const NEXT_PATH = 'M5.043 2.043a1 1 0 0 1 1.414 0l1.767';
  const DOWNLOAD_PATH = 'M8 1a1 1 0 0 0-1 1v5.09';
  // aria-labels (Polish + English UI)
  const NEXT_LABELS = ['Następne zdjęcie', 'Następny', 'Next photo', 'Next'];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Has layout (not display:none). Opacity is ignored on purpose: the arrows are
  // opacity 0 until you hover the side panel, but they are still clickable.
  const hasBox = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const isVisible = (el) => hasBox(el) && getComputedStyle(el).visibility !== 'hidden';

  // Prefer elements with a box; take the last one (viewer overlay is at the end of the DOM).
  const pick = (els) => {
    els = els.filter(Boolean);
    const boxed = els.filter(hasBox);
    return (boxed.length ? boxed : els).at(-1) || null;
  };

  const byPath = (prefix) =>
    [...document.querySelectorAll(`svg path[d^="${prefix}"]`)]
      .map((p) => p.closest('[role="button"], button, a') || p.closest('svg'));

  const findNext = () => {
    const byLabel = NEXT_LABELS.flatMap((l) =>
      [...document.querySelectorAll(`[role="button"][aria-label="${l}"]`)]);
    return pick(byLabel) || pick(byPath(NEXT_PATH));
  };

  const findDownload = () => pick(byPath(DOWNLOAD_PATH));

  const pointerOpts = (el) => {
    const r = el.getBoundingClientRect();
    return {
      bubbles: true, cancelable: true, view: window,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
    };
  };

  // Fake hovering over an element (and its panel) so the hidden arrow "wakes up".
  const hover = (el) => {
    const opts = pointerOpts(el);
    const targets = [el.parentElement?.parentElement, el.parentElement, el].filter(Boolean);
    for (const t of targets) {
      t.dispatchEvent(new PointerEvent('pointerover', opts));
      t.dispatchEvent(new PointerEvent('pointerenter', { ...opts, bubbles: false }));
      t.dispatchEvent(new MouseEvent('mouseover', opts));
      t.dispatchEvent(new MouseEvent('mouseenter', { ...opts, bubbles: false }));
      t.dispatchEvent(new PointerEvent('pointermove', opts));
      t.dispatchEvent(new MouseEvent('mousemove', opts));
    }
  };

  const realClick = async (el) => {
    hover(el);
    await sleep(150);
    const opts = pointerOpts(el);
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  };

  // Largest visible image/video src — used to detect when "Next" no longer changes anything.
  const currentMediaSrc = () => {
    const media = [...document.querySelectorAll('img, video')].filter(isVisible);
    let best = null, bestArea = 0;
    for (const m of media) {
      const r = m.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) { bestArea = area; best = m; }
    }
    return best ? best.currentSrc || best.src : null;
  };

  // ---------------------------------------------------------------------------
  // Download interception.
  // A page script can't see Edge's download progress, so instead we catch the
  // file URL that Messenger tries to download, fetch it ourselves (this is where
  // we WAIT until every byte has arrived) and then save it to disk.
  // ---------------------------------------------------------------------------
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  const origOpen = window.open;
  let pendingResolve = null; // set while we are waiting for a Download click to produce a URL
  let bypass = false;        // true while WE are clicking anchors (to save files)

  const takeUrl = (info) => {
    const resolve = pendingResolve;
    pendingResolve = null;
    resolve?.(info);
  };

  const isLocalUrl = (href) => href.startsWith('blob:') || href.startsWith('data:');

  HTMLAnchorElement.prototype.click = function () {
    if (!bypass && pendingResolve && this.href) {
      if (isLocalUrl(this.href)) {
        // Already in memory -> saving is instant, let it through.
        origAnchorClick.call(this);
        takeUrl({ native: true });
        return;
      }
      takeUrl({ url: this.href, name: this.download });
      return; // block the browser's own download; we'll fetch it ourselves
    }
    return origAnchorClick.call(this);
  };

  window.open = function (url, ...rest) {
    if (!bypass && pendingResolve && url) {
      takeUrl({ url: new URL(url, location.href).href });
      return null;
    }
    return origOpen.call(this, url, ...rest);
  };

  const onDocClick = (e) => {
    if (bypass || !pendingResolve) return;
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    if (isLocalUrl(a.href)) { takeUrl({ native: true }); return; }
    e.preventDefault();
    takeUrl({ url: a.href, name: a.download });
  };
  document.addEventListener('click', onDocClick, true);

  const fileNameFor = (i, info, resp, blob) => {
    let name = '';
    const cd = resp.headers.get('content-disposition') || '';
    const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    if (m) name = decodeURIComponent(m[1]);
    if (!name && info.name) name = info.name;
    if (!name) {
      try { name = decodeURIComponent(new URL(info.url).pathname.split('/').pop() || ''); } catch {}
    }
    if (!name || !name.includes('.')) {
      const ext = (blob.type.split('/')[1] || 'bin').split(';')[0].replace('jpeg', 'jpg');
      name = `${name || 'item'}.${ext}`;
    }
    return `${String(i).padStart(4, '0')}_${name}`;
  };

  const saveBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    bypass = true;
    try { origAnchorClick.call(a); } finally { bypass = false; }
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  const nativeDownload = (url) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.append(a);
    bypass = true;
    try { origAnchorClick.call(a); } finally { bypass = false; }
    a.remove();
  };

  const downloadCurrent = async (i) => {
    const btn = findDownload();
    if (!btn) { console.warn(`[bot] #${i}: Download button not found, skipping`); return; }

    const captured = new Promise((res) => {
      pendingResolve = res;
      setTimeout(() => { if (pendingResolve === res) { pendingResolve = null; res(null); } },
        CONFIG.captureTimeout);
    });
    await realClick(btn);
    const info = await captured;

    if (!info) {
      console.warn(`[bot] #${i}: couldn't capture the file URL — waiting ${CONFIG.fallbackWait} ms instead`);
      await sleep(CONFIG.fallbackWait);
      return;
    }
    if (info.native) {
      console.log(`[bot] #${i}: saved (in-memory file)`);
      await sleep(CONFIG.delayAfterDownload);
      return;
    }

    try {
      console.log(`[bot] #${i}: downloading…`);
      const sameOrigin = new URL(info.url).origin === location.origin;
      const resp = await fetch(info.url, { credentials: sameOrigin ? 'include' : 'omit' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob(); // <- resolves only when the whole file has arrived
      const name = fileNameFor(i, info, resp, blob);
      saveBlob(blob, name);
      console.log(`[bot] #${i}: saved ${name} (${(blob.size / 1024).toFixed(0)} KB)`);
    } catch (err) {
      console.warn(`[bot] #${i}: fetch failed (${err.message}) — using browser download, waiting ${CONFIG.fallbackWait} ms`);
      nativeDownload(info.url);
      await sleep(CONFIG.fallbackWait);
    }
    await sleep(CONFIG.delayAfterDownload);
  };

  // ---------------------------------------------------------------------------
  let running = true;
  const cleanup = () => {
    running = false;
    HTMLAnchorElement.prototype.click = origAnchorClick;
    window.open = origOpen;
    document.removeEventListener('click', onDocClick, true);
    delete window.__msgBot;
  };
  window.__msgBot = { cleanup };
  window.stopBot = () => { running = false; console.log('[bot] stopping after the current file...'); };

  (async () => {
    console.log('[bot] started — type stopBot() to stop');
    let count = CONFIG.startNumber - 1; // last used file number
    let done = 0;                       // items downloaded in this run
    try {
      if (CONFIG.downloadFirstItem) { await downloadCurrent(++count); done++; }

      let stuck = 0;
      while (running && done < CONFIG.maxIterations) {
        const next = findNext();
        if (!next) { console.log('[bot] Next button not found — reached the end.'); break; }

        const before = currentMediaSrc();
        await realClick(next);
        await sleep(CONFIG.delayAfterNext);

        if (before && currentMediaSrc() === before) {
          if (++stuck >= 3) { console.log('[bot] Media stopped changing — reached the end.'); break; }
          continue; // retry Next without downloading a duplicate
        }
        stuck = 0;

        await downloadCurrent(++count);
        done++;
      }
    } finally {
      cleanup();
      console.log(`[bot] done. Downloaded this run: ${done}, last file number: ${count}`);
    }
  })();
})();
