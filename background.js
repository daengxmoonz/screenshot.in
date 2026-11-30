// Full Page Shot: klik ikon -> halaman di-scroll per layar sampai bawah,
// tiap layar difoto, lalu disatukan jadi satu PNG dan diunduh.

const CAPTURE_GAP_MS = 550;   // Chrome membatasi captureVisibleTab sekitar 2x per detik
const MAX_PAGE_CSS_PX = 60000; // batas tinggi halaman (supaya infinite scroll tidak jalan terus)
const MAX_PART_PX = 30000;    // batas tinggi satu gambar; lebih dari ini dipecah jadi beberapa file

let busy = false;

chrome.action.onClicked.addListener(async (tab) => {
  if (busy) return;
  busy = true;
  try {
    await capturePage(tab);
    await setBadge('', '');
  } catch (err) {
    console.error('Full Page Shot:', err);
    await setBadge('ERR', '#dc2626');
    setTimeout(() => setBadge('', ''), 4000);
  } finally {
    busy = false;
  }
});

async function capturePage(tab) {
  const target = { tabId: tab.id };
  const info = await run(target, preparePage);
  const pageH = Math.min(info.height, MAX_PAGE_CSS_PX);
  const steps = Math.max(1, Math.ceil(pageH / info.viewH));
  const shots = [];

  try {
    let y = 0;
    for (let i = 0; i < steps + 1; i++) {
      await setBadge(`${Math.min(99, Math.round((i / steps) * 100))}%`, '#16a34a');
      // Mulai foto kedua, elemen fixed/sticky (header, tombol chat) disembunyikan biar tidak dobel.
      const actualY = await run(target, scrollToY, [y, i > 0]);
      await sleep(CAPTURE_GAP_MS);
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      shots.push({ y: actualY, dataUrl });

      const reachedEnd = actualY + info.viewH >= pageH - 1;
      const stuck = i > 0 && actualY < y - 1; // halaman tidak bisa di-scroll lebih jauh
      if (reachedEnd || stuck) break;
      y += info.viewH;
    }
  } finally {
    await run(target, restorePage).catch(() => {});
  }

  await setBadge('...', '#16a34a');
  await stitchAndDownload(shots, info.viewW, pageH, tab.title);
}

async function stitchAndDownload(shots, viewW, pageH, title) {
  const frames = await Promise.all(
    shots.map(async (s) => ({
      y: s.y,
      bmp: await createImageBitmap(await (await fetch(s.dataUrl)).blob()),
    })),
  );

  const scale = frames[0].bmp.width / viewW; // devicePixelRatio + zoom
  const width = frames[0].bmp.width;
  const total = Math.min(
    Math.round(pageH * scale),
    Math.max(...frames.map((f) => Math.round(f.y * scale) + f.bmp.height)),
  );
  const parts = Math.ceil(total / MAX_PART_PX);
  const base = fileBase(title);

  for (let p = 0; p < parts; p++) {
    const offset = p * MAX_PART_PX;
    const h = Math.min(MAX_PART_PX, total - offset);
    const canvas = new OffscreenCanvas(width, h);
    const ctx = canvas.getContext('2d');
    for (const f of frames) {
      const top = Math.round(f.y * scale) - offset;
      if (top < h && top + f.bmp.height > 0) ctx.drawImage(f.bmp, 0, top);
    }
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    await chrome.downloads.download({
      url: await blobToDataUrl(blob),
      filename: parts > 1 ? `${base}-${p + 1}.png` : `${base}.png`,
    });
  }
  frames.forEach((f) => f.bmp.close());
}

// ---------- fungsi yang dijalankan di dalam halaman (harus berdiri sendiri) ----------

function preparePage() {
  const style = document.createElement('style');
  style.id = '__fps_style';
  style.textContent =
    'html,body{scroll-behavior:auto!important;scrollbar-width:none!important}' +
    '::-webkit-scrollbar{display:none!important}';
  (document.head || document.documentElement).appendChild(style);
  window.__fps = { x: window.scrollX, y: window.scrollY, hidden: [], hiddenDone: false };
  const root = document.documentElement;
  return {
    height: Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0),
    viewH: window.innerHeight,
    viewW: window.innerWidth,
  };
}

function scrollToY(y, hideFixed) {
  const s = window.__fps;
  if (hideFixed && s && !s.hiddenDone) {
    for (const el of document.querySelectorAll('body *')) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky') {
        s.hidden.push([
          el,
          el.style.getPropertyValue('visibility'),
          el.style.getPropertyPriority('visibility'),
        ]);
        el.style.setProperty('visibility', 'hidden', 'important');
      }
    }
    s.hiddenDone = true;
  }
  window.scrollTo(0, y);
  return window.scrollY;
}

function restorePage() {
  const s = window.__fps;
  if (!s) return;
  for (const [el, value, priority] of s.hidden) {
    if (value) el.style.setProperty('visibility', value, priority);
    else el.style.removeProperty('visibility');
  }
  window.scrollTo(s.x, s.y);
  const style = document.getElementById('__fps_style');
  if (style) style.remove();
  delete window.__fps;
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

function fileBase(title) {
  const clean = (title || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${clean || 'screenshot'}_${stamp}`;
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type};base64,${btoa(bin)}`;
}
