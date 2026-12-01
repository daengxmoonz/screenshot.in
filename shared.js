// Kode bersama: dipakai background.js (lewat importScripts) dan semua halaman ekstensi.

// ---------- penyimpanan hasil screenshot (IndexedDB milik ekstensi) ----------

const SHOT_DB = 'screenshot-in';
const SHOT_STORE = 'shots';

function shotDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHOT_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(SHOT_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function shotTx(mode, fn) {
  const db = await shotDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHOT_STORE, mode);
    const req = fn(tx.objectStore(SHOT_STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    tx.onerror = () => reject(tx.error);
  });
}

const shotPut = (id, value) => shotTx('readwrite', (s) => s.put(value, id));
const shotGet = (id) => shotTx('readonly', (s) => s.get(id));
const shotDelete = (id) => shotTx('readwrite', (s) => s.delete(id));

async function shotList() {
  const out = [];
  await shotTx('readonly', (s) => {
    const cur = s.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      out.push({ id: c.key, ...c.value });
      c.continue();
    };
    return null;
  });
  return out.sort((a, b) => b.created - a.created);
}

// ---------- pengaturan ----------

const DEFAULT_SETTINGS = {
  format: 'png',        // 'png' | 'jpg'
  autoDownload: false,  // langsung unduh setelah screenshot selesai
  hideFixed: true,      // sembunyikan header/tombol yang menempel mulai layar kedua
  pdfPage: 'a4',        // 'a4' | 'letter'
};

async function getSettings() {
  if (!globalThis.chrome || !chrome.storage) return { ...DEFAULT_SETTINGS }; // dibuka di luar ekstensi
  return chrome.storage.sync.get(DEFAULT_SETTINGS);
}

// ---------- gambar ----------

async function makeThumb(src) {
  const bmp = src instanceof Blob ? await createImageBitmap(src) : src;
  const W = 320;
  const H = 200;
  const k = W / bmp.width;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  const srcH = Math.min(bmp.height, H / k);
  ctx.drawImage(bmp, 0, 0, bmp.width, srcH, 0, 0, W, srcH * k);
  if (src instanceof Blob) bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}

async function toFormat(blob, format, quality = 0.92) {
  if (format !== 'jpg') return blob;
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality });
}

function fileBase(title, time = Date.now()) {
  const clean = (title || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80);
  const d = new Date(time);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `${clean || 'screenshot'}_${stamp}`;
}

// ---------- khusus halaman (pakai document) ----------

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function downloadImages(entry, format) {
  const ext = format === 'jpg' ? 'jpg' : 'png';
  for (let i = 0; i < entry.parts.length; i++) {
    const blob = await toFormat(entry.parts[i], format);
    saveBlob(blob, entry.parts.length > 1 ? `${entry.name}-${i + 1}.${ext}` : `${entry.name}.${ext}`);
  }
}

async function downloadPdf(entry, page) {
  const images = [];
  for (const part of entry.parts) {
    const bmp = await createImageBitmap(part);
    const w = bmp.width;
    const h = bmp.height;
    bmp.close();
    const jpg = await toFormat(part, 'jpg', 0.9);
    images.push({ bytes: new Uint8Array(await jpg.arrayBuffer()), w, h });
  }
  const size = page === 'letter' ? [612, 792] : [595.28, 841.89];
  saveBlob(buildPdf(images, size[0], size[1]), `${entry.name}.pdf`);
}

// PDF sederhana: tiap gambar dipasang selebar halaman, lalu "digeser" per halaman
// sehingga screenshot panjang terpotong rapi menjadi beberapa halaman.
function buildPdf(images, W, H) {
  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let len = 0;
  const push = (d) => {
    const b = typeof d === 'string' ? enc.encode(d) : d;
    chunks.push(b);
    len += b.length;
  };
  const f = (n) => (Math.round(n * 100) / 100).toString();

  let n = 2;
  const imgIds = images.map(() => ++n);
  const pages = [];
  images.forEach((img, i) => {
    const drawH = img.h * (W / img.w);
    const count = Math.max(1, Math.ceil(drawH / H - 0.001));
    for (let j = 0; j < count; j++) pages.push({ i, j, drawH, pageId: ++n, contId: ++n });
  });

  const obj = (id, body) => {
    offsets[id] = len;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pages.map((p) => `${p.pageId} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  images.forEach((img, i) => {
    obj(imgIds[i], () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      push(img.bytes);
      push('\nendstream');
    });
  });
  for (const p of pages) {
    const content = `q ${f(W)} 0 0 ${f(p.drawH)} 0 ${f(H - p.drawH + p.j * H)} cm /Im${p.i} Do Q`;
    obj(p.pageId, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Resources << /XObject << /Im${p.i} ${imgIds[p.i]} 0 R >> >> /Contents ${p.contId} 0 R >>`));
    obj(p.contId, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  }

  const xref = len;
  let table = `xref\n0 ${n + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= n; id++) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${n + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

function fmtSize(bytes) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function fmtDate(t) {
  return new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function entrySize(entry) {
  return entry.parts.reduce((n, b) => n + b.size, 0);
}
