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
    if (!job) start(msg.tab, 'full');
    sendResponse(job);
  } else if (msg.type === 'status') {
    sendResponse(job);
  }
});

// Klik ikon = full page (lewat popup). Layar yang terlihat saja: Alt+Shift+V atau klik kanan.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'capture-visible') startFromShortcut(tab, 'visible');
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    const contexts = ['action', 'page'];
    chrome.contextMenus.create({ id: 'full', title: 'Capture full page', contexts });
    chrome.contextMenus.create({ id: 'visible', title: 'Capture visible area', contexts });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'full' || info.menuItemId === 'visible') startFromShortcut(tab, info.menuItemId);
});

async function startFromShortcut(tab, mode) {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (job || !tab) return;
  if (!/^(https?|file):/.test(tab.url || '')) {
    await setBadge('ERR', '#dc2626');
    setTimeout(() => setBadge('', ''), 4000);
    return;
  }
  start(tab, mode);
}

async function start(tab, mode) {
  job = { tabId: tab.id, done: 0, total: 1 };
  try {
    if (mode === 'visible') await captureVisible(tab);
    else await capturePage(tab);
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
  // Baris paling atas tiap layar (kecuali yang pertama) dilewati dan ditumpuk ke layar sebelumnya.
  // Tepi layar yang kadang meleset 1 px (skala layar 125%/150%) jadi tidak terlihat sebagai garis.
  const skip = Math.max(1, Math.round(scale));
  const { ops, total, fill } =
    info.mode === 'element' ? planElement(frames, info, pageH, scale, skip) : planWindow(frames, pageH, scale, skip);
  const parts = Math.ceil(total / MAX_PART_PX);
  const blobs = [];

  for (let p = 0; p < parts; p++) {
    const offset = p * MAX_PART_PX;
    const h = Math.min(MAX_PART_PX, total - offset);
    const canvas = new OffscreenCanvas(width, h);
    const ctx = canvas.getContext('2d');
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, width, h);
    }
    for (const o of ops) {
      const top = o.dy - offset;
      if (o.sh > 0 && top < h && top + o.sh > 0) ctx.drawImage(o.bmp, o.sx, o.sy, o.sw, o.sh, o.sx, top, o.sw, o.sh);
    }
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

// Halaman biasa: tiap layar ditempel utuh sesuai posisi scroll-nya.
function planWindow(frames, pageH, scale, skip) {
  const ops = frames.map((f, k) => {
    const sy = k === 0 ? 0 : skip;
    return { bmp: f.bmp, sx: 0, sy, sw: f.bmp.width, sh: f.bmp.height - sy, dy: Math.round(f.y * scale) + sy };
  });
  const total = Math.min(
    Math.round(pageH * scale),
    Math.max(...frames.map((f) => Math.round(f.y * scale) + f.bmp.height)),
  );
  return { ops, total, fill: null };
}

// Web app yang di-scroll di dalam kotak (Google Drive, Gmail, dll): layar pertama diambil utuh
// (header, sidebar), layar berikutnya cuma isi kotaknya, lalu bagian di bawah kotak dari layar terakhir.
function planElement(frames, info, pageH, scale, skip) {
  const first = frames[0].bmp;
  const width = first.width;
  const frameH = first.height;
  const L = Math.max(0, Math.round(info.box.left * scale));
  const T = Math.max(0, Math.round(info.box.top * scale));
  const W = Math.min(width - L, Math.round(info.box.width * scale));
  const H = Math.min(frameH - T, Math.round(info.box.height * scale));
  const contentH = Math.min(
    Math.round(pageH * scale),
    Math.max(...frames.map((f) => Math.round(f.y * scale) + H)),
  );
  const bottom = Math.max(0, frameH - T - H);

  const ops = [{ bmp: first, sx: 0, sy: 0, sw: width, sh: T + H, dy: 0 }];
  frames.slice(1).forEach((f) => {
    ops.push({ bmp: f.bmp, sx: L, sy: T + skip, sw: W, sh: H - skip, dy: T + Math.round(f.y * scale) + skip });
  });
  const last = frames[frames.length - 1].bmp;
  ops.push({ bmp: last, sx: 0, sy: T + H, sw: width, sh: bottom, dy: T + contentH });

  // Di samping kotak (mis. bawah sidebar) tidak ada isi: diwarnai sama dengan latar sidebar.
  let fill = null;
  if (W < width) {
    const x = L > 2 ? L - 2 : Math.min(width - 1, L + W + 1);
    const c = new OffscreenCanvas(1, 1).getContext('2d');
    c.drawImage(first, x, Math.max(0, T + H - 2), 1, 1, 0, 0, 1, 1);
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    fill = `rgb(${r},${g},${b})`;
  }
  return { ops, total: T + contentH + bottom, fill };
}

// Hanya layar yang sedang terlihat, tanpa scroll.
async function captureVisible(tab) {
  const settings = await getSettings();
  progress(0, 1);
  const view = await run({ tabId: tab.id }, () => ({ w: window.innerWidth, h: window.innerHeight }));
  const dataUrl = await captureTab(tab, tab.url);
  progress(1, 1);
  await stitchAndOpen([{ y: 0, dataUrl }], { mode: 'window', viewW: view.w, viewH: view.h }, view.h, tab, settings);
}

// ---------- fungsi yang dijalankan di dalam halaman (harus berdiri sendiri) ----------

function preparePage() {
  const style = document.createElement('style');
  style.id = '__ssin_style';
  style.textContent =
    '*,html,body{scroll-behavior:auto!important;scrollbar-width:none!important}' +
    '::-webkit-scrollbar{display:none!important}';
  (document.head || document.documentElement).appendChild(style);
  const s = { x: window.scrollX, y: window.scrollY, hidden: [], hiddenDone: false, el: null, elY: 0 };
  window.__ssin = s;
  const root = document.scrollingElement || document.documentElement;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rootH = Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0);

  // Apakah window-nya sendiri benar-benar bisa di-scroll? Dites langsung, karena banyak web app
  // (Google Drive, Gmail, Slack) punya scrollHeight lebih dari layar tapi html/body overflow:hidden.
  let rootScrolls = false;
  if (rootH - vh > 8) {
    const y0 = window.scrollY;
    window.scrollTo(0, y0 > 0 ? y0 - 1 : 1);
    rootScrolls = window.scrollY !== y0;
    window.scrollTo(s.x, y0);
  }
  if (rootScrolls) return { mode: 'window', height: rootH, viewH: vh, viewW: vw };

  // Kalau tidak: cari kotak yang di-scroll di dalam halaman, ambil yang paling luas di layar.
  let best = null;
  let bestArea = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.scrollHeight - el.clientHeight <= 8 || el.clientHeight < 100) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, vw) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    const area = w > 0 && h > 0 ? w * h : 0;
    if (area > bestArea) {
      best = el;
      bestArea = area;
    }
  }
  if (!best || bestArea < vw * vh * 0.15) return { mode: 'window', height: rootH, viewH: vh, viewW: vw };

  s.el = best;
  s.elY = best.scrollTop;
  best.scrollTop = 0;
  const r = best.getBoundingClientRect();
  // area isi kotak (tanpa border), dalam koordinat layar; dibatasi supaya tidak keluar layar
  const top = Math.max(0, r.top + best.clientTop);
  const left = Math.max(0, r.left + best.clientLeft);
  const bottom = Math.min(vh, r.top + best.clientTop + best.clientHeight);
  const right = Math.min(vw, r.left + best.clientLeft + best.clientWidth);
  return {
    mode: 'element',
    height: best.scrollHeight,
    viewH: bottom - top,
    viewW: vw,
    winH: vh,
    box: { top, left, width: right - left, height: bottom - top },
  };
}

function scrollToY(y, hideFixed) {
  const s = window.__ssin;
  if (hideFixed && s && !s.hiddenDone) {
    for (const el of document.querySelectorAll('body *')) {
      // jangan sembunyikan pembungkus kotak yang sedang di-scroll (layout web app sering fixed)
      if (s.el && el.contains(s.el)) continue;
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
  if (s && s.el) {
    s.el.scrollTop = y;
    return s.el.scrollTop;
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
  if (s.el) s.el.scrollTop = s.elY;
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
