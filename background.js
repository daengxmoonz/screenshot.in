// screenshot.in: popup minta mulai -> halaman di-scroll per layar sampai bawah,
// tiap layar difoto, disatukan jadi satu gambar, lalu hasilnya dibuka di tab baru.

importScripts('shared.js');

const CAPTURE_GAP_MS = 550;    // Chrome membatasi captureVisibleTab sekitar 2x per detik
const MAX_PAGE_CSS_PX = 60000; // batas tinggi halaman (supaya infinite scroll tidak jalan terus)
const MAX_PART_PX = 30000;     // batas tinggi satu gambar; lebih dari ini dipecah jadi beberapa bagian
const OVERLAP_CSS_PX = 4;      // tiap layar ditumpuk sedikit supaya sambungan tidak meninggalkan garis

let job = null; // { tabId, done, total }

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'start') {
    if (!job) start(msg.tab);
    sendResponse(job);
  } else if (msg.type === 'status') {
    sendResponse(job);
  }
});

async function start(tab) {
  job = { tabId: tab.id, done: 0, total: 1 };
  try {
    await capturePage(tab);
    await setBadge('', '');
  } catch (err) {
    console.error('screenshot.in:', err);
    broadcast({ type: 'error', message: friendlyError(err) });
    await setBadge('ERR', '#dc2626');
    setTimeout(() => setBadge('', ''), 4000);
  } finally {
    job = null;
  }
}

function progress(done, total) {
  job.done = done;
  job.total = total;
  broadcast({ type: 'progress', done, total });
  setBadge(`${Math.min(99, Math.round((done / total) * 100))}%`, '#16a34a');
}

function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {}); // popup bisa saja sudah tertutup
}

function friendlyError(err) {
  const m = String((err && err.message) || err);
  if (/cannot (access|be scripted)|chrome:\/\/|extensions gallery|webstore/i.test(m)) {
    return "Chrome doesn't allow extensions to capture this page.";
  }
  if (/TAB_CLOSED|No tab with id/i.test(m)) return 'The tab was closed during capture.';
  if (/TAB_NAVIGATED|activeTab|all_urls/i.test(m)) {
    return 'The page changed during capture. Click the icon to try again.';
  }
  return 'Capture failed. Reload the page and try again.';
}

// Izin activeTab hanya berlaku untuk tab yang diklik, dan captureVisibleTab memotret tab yang
// sedang tampil. Jadi sebelum tiap foto: pastikan tab itu masih ada, masih di situs yang sama,
// dan sedang tampil di depan (misalnya kalau pengguna sempat pindah tab).
async function ensureFront(tab, startUrl) {
  const t = await chrome.tabs.get(tab.id).catch(() => null);
  if (!t) throw new Error('TAB_CLOSED');
  try {
    if (t.url && startUrl && new URL(t.url).origin !== new URL(startUrl).origin) throw new Error('TAB_NAVIGATED');
  } catch (e) {
    if (e.message === 'TAB_NAVIGATED') throw e;
  }
  if (!t.active) {
    await chrome.tabs.update(tab.id, { active: true });
    await sleep(400);
  }
}

async function captureTab(tab, startUrl) {
  await ensureFront(tab, startUrl);
  try {
    return await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } catch (err) {
    // tab lain sempat tampil tepat saat memotret: bawa tab kembali ke depan lalu coba sekali lagi
    await ensureFront(tab, startUrl);
    await sleep(CAPTURE_GAP_MS);
    return chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  }
}

async function capturePage(tab) {
  const settings = await getSettings();
  const target = { tabId: tab.id };
  const info = await run(target, preparePage);
  const pageH = Math.min(info.height, MAX_PAGE_CSS_PX);
  const step = Math.max(1, info.viewH - OVERLAP_CSS_PX);
  const total = Math.max(1, Math.ceil(Math.max(0, pageH - info.viewH) / step) + 1);
  const shots = [];

  try {
    let y = 0;
    for (let i = 0; i < total + 1; i++) {
      progress(i, total);
      // Mulai layar kedua, elemen fixed/sticky (header, tombol chat) disembunyikan biar tidak dobel.
      await ensureFront(tab, tab.url);
      const actualY = await run(target, scrollToY, [y, settings.hideFixed && i > 0]);
      await sleep(CAPTURE_GAP_MS);
      const dataUrl = await captureTab(tab, tab.url);
      shots.push({ y: actualY, dataUrl });

      const reachedEnd = actualY + info.viewH >= pageH - 1;
      const stuck = i > 0 && actualY < y - 1; // halaman tidak bisa di-scroll lebih jauh
      if (reachedEnd || stuck) break;
      y += step;
    }
    progress(total, total);
  } finally {
    await run(target, restorePage).catch(() => {});
  }

  await stitchAndOpen(shots, info, pageH, tab, settings);
}

async function stitchAndOpen(shots, info, pageH, tab, settings) {
  const frames = await Promise.all(
    shots.map(async (s) => ({
      y: s.y,
      bmp: await createImageBitmap(await (await fetch(s.dataUrl)).blob()),
    })),
  );
  frames.sort((a, b) => a.y - b.y);

  const scale = frames[0].bmp.width / info.viewW; // devicePixelRatio + zoom
  const width = frames[0].bmp.width;
  const total = Math.min(
    Math.round(pageH * scale),
    Math.max(...frames.map((f) => Math.round(f.y * scale) + f.bmp.height)),
  );
  // Baris paling atas tiap layar (kecuali yang pertama) dilewati dan ditumpuk ke layar sebelumnya.
  // Tepi layar yang kadang meleset 1 px (skala layar 125%/150%) jadi tidak terlihat sebagai garis.
  const skip = Math.max(1, Math.round(scale));
  const parts = Math.ceil(total / MAX_PART_PX);
  const blobs = [];

  for (let p = 0; p < parts; p++) {
    const offset = p * MAX_PART_PX;
    const h = Math.min(MAX_PART_PX, total - offset);
    const canvas = new OffscreenCanvas(width, h);
    const ctx = canvas.getContext('2d');
    frames.forEach((f, k) => {
      const srcTop = k === 0 ? 0 : skip;
      const srcH = f.bmp.height - srcTop;
      const top = Math.round(f.y * scale) + srcTop - offset;
      if (top < h && top + srcH > 0) ctx.drawImage(f.bmp, 0, srcTop, width, srcH, 0, top, width, srcH);
    });
    blobs.push(await canvas.convertToBlob({ type: 'image/png' }));
  }

  const thumb = await makeThumb(frames[0].bmp);
  frames.forEach((f) => f.bmp.close());

  const id = crypto.randomUUID();
  const created = Date.now();
  await shotPut(id, {
    created,
    title: tab.title || '',
    url: tab.url || '',
    name: fileBase(tab.title, created),
    width,
    height: total,
    scale,
    parts: blobs,
    thumb,
  });
  const auto = settings.autoDownload ? '?download=1' : '';
  await chrome.tabs.create({ url: `result.html${auto}#${id}`, index: tab.index + 1, openerTabId: tab.id });
}

// ---------- fungsi yang dijalankan di dalam halaman (harus berdiri sendiri) ----------

function preparePage() {
  const style = document.createElement('style');
  style.id = '__ssin_style';
  style.textContent =
    'html,body{scroll-behavior:auto!important;scrollbar-width:none!important}' +
    '::-webkit-scrollbar{display:none!important}';
  (document.head || document.documentElement).appendChild(style);
  window.__ssin = { x: window.scrollX, y: window.scrollY, hidden: [], hiddenDone: false };
  const root = document.scrollingElement || document.documentElement;
  return {
    height: Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0),
    viewH: window.innerHeight,
    viewW: window.innerWidth,
  };
}

function scrollToY(y, hideFixed) {
  const s = window.__ssin;
  if (hideFixed && s && !s.hiddenDone) {
    for (const el of document.querySelectorAll('body *')) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky') {
        const st = el.style;
        s.hidden.push([el, st.getPropertyValue('visibility'), st.getPropertyPriority('visibility'), st.getPropertyValue('opacity'), st.getPropertyPriority('opacity')]);
        // opacity juga dinolkan: anak elemen yang memaksa visibility:visible tetap ikut hilang
        st.setProperty('visibility', 'hidden', 'important');
        st.setProperty('opacity', '0', 'important');
      }
    }
    s.hiddenDone = true;
  }
  window.scrollTo(0, y);
  return window.scrollY;
}

function restorePage() {
  const s = window.__ssin;
  if (!s) return;
  for (const [el, vis, visP, op, opP] of s.hidden) {
    if (vis) el.style.setProperty('visibility', vis, visP);
    else el.style.removeProperty('visibility');
    if (op) el.style.setProperty('opacity', op, opP);
    else el.style.removeProperty('opacity');
  }
  window.scrollTo(s.x, s.y);
  const style = document.getElementById('__ssin_style');
  if (style) style.remove();
  delete window.__ssin;
}

// ---------- helper ----------

async function run(target, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target, func, args });
  return res.result;
}

function setBadge(text, color) {
  const jobs = [chrome.action.setBadgeText({ text })];
  if (color) jobs.push(chrome.action.setBadgeBackgroundColor({ color }));
  return Promise.all(jobs);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
