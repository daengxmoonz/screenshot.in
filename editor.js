// Editor: kotak, oval, garis, panah, teks, blur (pixelate), crop, undo/redo, zoom,
// plus menu Format: bingkai browser dengan URL, tanggal, padding, dan background.

const $ = (id) => document.getElementById(id);
const id = decodeURIComponent(location.hash.slice(1));
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#18181b', '#ffffff'];
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2];
const TEXT_SIZES = { 2: 18, 4: 26, 8: 40 };

let entry;
let base;          // ImageBitmap dasar (berubah saat crop)
let shapes = [];
let undoStack = [];
let redoStack = [];
let tool = 'rect';
let color = COLORS[0];
let size = 4;
let zoom = 1;
let k = 1;         // piksel gambar per piksel CSS (skala layar saat screenshot)
let drag = null;
let dirty = false;
let raf = 0;
let pending = null;
let textInput = null;

// Bingkai (menu Format): jendela browser dengan URL, tanggal, padding, background.
const NO_FRAME = { browser: 'none', date: 'none', pad: 0, bg: '#e5e7eb', round: true };
let frame = { ...NO_FRAME };

// ---------- tampilan ----------

// Ukuran kanvas dan posisi gambar setelah ditambah bingkai.
function geom() {
  const P = frame.pad * k;
  const windowed = frame.browser === 'mac' || frame.browser === 'windows';
  const headerH = windowed ? 78 * k : frame.browser === 'top' ? 36 * k : 0;
  const footerH = frame.browser === 'bottom' || (frame.browser === 'none' && frame.date !== 'none') ? 36 * k : 0;
  const winW = base.width;
  const winH = headerH + base.height + footerH;
  return {
    W: Math.round(winW + 2 * P),
    H: Math.round(winH + 2 * P),
    P, winW, winH, headerH, footerH,
    ox: P,
    oy: P + headerH,
  };
}

function resize() {
  const g = geom();
  if (canvas.width !== g.W || canvas.height !== g.H) {
    canvas.width = g.W;
    canvas.height = g.H;
  }
  applyZoom();
}

function setBase(b) {
  base = b;
  resize();
}

function applyZoom() {
  canvas.style.width = `${(canvas.width / k) * zoom}px`;
  canvas.style.height = `${(canvas.height / k) * zoom}px`;
  $('zoomVal').textContent = `${Math.round(zoom * 100)}%`;
}

function fitZoom() {
  const avail = $('wrap').clientWidth - 80;
  zoom = Math.min(1, avail / (canvas.width / k));
  applyZoom();
}

function stampText() {
  const d = new Date(entry.created);
  if (frame.date === 'date') return d.toLocaleDateString(undefined, { dateStyle: 'long' });
  if (frame.date === 'datetime') return d.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
  if (frame.date === 'iso') return d.toISOString();
  return '';
}

function fitText(c, text, maxW) {
  if (c.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function drawStrip(c, y, h, g, withUrl) {
  const s = k;
  c.fillStyle = '#f4f4f5';
  c.fillRect(g.P, y, g.winW, h);
  c.fillStyle = '#e4e4e7';
  c.fillRect(g.P, y === g.P ? y + h - s : y, g.winW, s);
  c.font = `${13 * s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  c.textBaseline = 'middle';
  const date = stampText();
  const dateW = date ? c.measureText(date).width + 32 * s : 0;
  if (date) {
    c.fillStyle = '#71717a';
    c.textAlign = 'right';
    c.fillText(date, g.P + g.winW - 16 * s, y + h / 2);
  }
  if (withUrl) {
    c.fillStyle = '#3f3f46';
    c.textAlign = 'left';
    c.fillText(fitText(c, entry.url, g.winW - dateW - 32 * s), g.P + 16 * s, y + h / 2);
  }
  c.textAlign = 'left';
}

function drawChrome(c, g) {
  const s = k;
  const x0 = g.P;
  const y0 = g.P;
  const font = (px, w = 400) => `${w} ${px * s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

  if (frame.browser === 'mac' || frame.browser === 'windows') {
    const mac = frame.browser === 'mac';
    // baris judul / tab
    c.fillStyle = mac ? '#e9e9eb' : '#dfe1e5';
    c.fillRect(x0, y0, g.winW, 40 * s);
    c.textBaseline = 'middle';
    let tabX = x0 + 10 * s;
    if (mac) {
      ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath();
        c.arc(x0 + (22 + i * 20) * s, y0 + 20 * s, 6 * s, 0, Math.PI * 2);
        c.fill();
      });
      tabX = x0 + 90 * s;
    }
    const tabW = Math.min(260 * s, g.winW * 0.4);
    c.fillStyle = '#f7f7f8';
    c.beginPath();
    c.roundRect(tabX, y0 + 7 * s, tabW, 33 * s, [8 * s, 8 * s, 0, 0]);
    c.fill();
    c.fillStyle = '#27272a';
    c.font = font(12);
    c.fillText(fitText(c, entry.title || entry.url, tabW - 24 * s), tabX + 12 * s, y0 + 24 * s);
    if (!mac) {
      c.fillStyle = '#3f3f46';
      c.font = font(14);
      c.textAlign = 'center';
      ['—', '☐', '✕'].forEach((ch, i) => c.fillText(ch, x0 + g.winW - (115 - i * 46) * s, y0 + 20 * s));
      c.textAlign = 'left';
    }
    // baris alamat
    const ay = y0 + 40 * s;
    c.fillStyle = '#f7f7f8';
    c.fillRect(x0, ay, g.winW, 38 * s);
    c.fillStyle = '#e4e4e7';
    c.fillRect(x0, ay + 38 * s - s, g.winW, s);
    c.fillStyle = '#71717a';
    c.font = font(16);
    c.fillText('←   →   ↻', x0 + 16 * s, ay + 19 * s);
    c.font = font(12);
    const date = stampText();
    const dateW = date ? c.measureText(date).width + 28 * s : 0;
    if (date) {
      c.textAlign = 'right';
      c.fillText(date, x0 + g.winW - 16 * s, ay + 19 * s);
      c.textAlign = 'left';
    }
    const fx = x0 + 100 * s;
    const fw = Math.max(80 * s, g.winW - 100 * s - 16 * s - dateW);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#e4e4e7';
    c.lineWidth = s;
    c.beginPath();
    c.roundRect(fx, ay + 6 * s, fw, 26 * s, 13 * s);
    c.fill();
    c.stroke();
    c.fillStyle = '#3f3f46';
    c.font = font(13);
    c.fillText(fitText(c, entry.url, fw - 28 * s), fx + 14 * s, ay + 19 * s);
  } else if (frame.browser === 'top') {
    drawStrip(c, y0, g.headerH, g, true);
  }
  if (g.footerH) drawStrip(c, y0 + g.headerH + base.height, g.footerH, g, frame.browser === 'bottom');
}

// Gambar semuanya: background + bingkai + screenshot + coretan.
function paint(c, preview) {
  const g = geom();
  c.clearRect(0, 0, g.W, g.H);
  if (g.P > 0) {
    c.fillStyle = frame.bg;
    c.fillRect(0, 0, g.W, g.H);
  }
  c.save();
  if (g.P > 0 && frame.round) {
    const r = 12 * k;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.28)';
    c.shadowBlur = 28 * k;
    c.shadowOffsetY = 8 * k;
    c.fillStyle = '#fff';
    c.beginPath();
    c.roundRect(g.P, g.P, g.winW, g.winH, r);
    c.fill();
    c.restore();
    c.beginPath();
    c.roundRect(g.P, g.P, g.winW, g.winH, r);
    c.clip();
  }
  drawChrome(c, g);
  c.save();
  c.translate(g.ox, g.oy);
  c.drawImage(base, 0, 0);
  for (const s of shapes) drawShape(c, s);
  if (preview) drawShape(c, preview);
  c.restore();
  c.restore();
}

function stepZoom(dir) {
  const next = dir > 0 ? ZOOMS.find((z) => z > zoom + 0.001) : [...ZOOMS].reverse().find((z) => z < zoom - 0.001);
  if (next) {
    zoom = next;
    applyZoom();
  }
}

function render(preview) {
  paint(ctx, preview);
}

function schedule(preview) {
  pending = preview;
  if (!raf) {
    raf = requestAnimationFrame(() => {
      raf = 0;
      render(pending);
    });
  }
}

function isDark(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

function drawShape(c, s) {
  const lw = s.size * k;
  const x = Math.min(s.x1, s.x2);
  const y = Math.min(s.y1, s.y2);
  const w = Math.abs(s.x2 - s.x1);
  const h = Math.abs(s.y2 - s.y1);
  c.save();
  c.strokeStyle = s.color;
  c.fillStyle = s.color;
  c.lineWidth = lw;
  c.lineCap = 'round';
  c.lineJoin = 'round';

  switch (s.type) {
    case 'rect':
      c.strokeRect(x, y, w, h);
      break;
    case 'oval':
      c.beginPath();
      c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      c.stroke();
      break;
    case 'line':
      c.beginPath();
      c.moveTo(s.x1, s.y1);
      c.lineTo(s.x2, s.y2);
      c.stroke();
      break;
    case 'arrow': {
      const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      const hl = Math.max(14 * k, lw * 3.5);
      c.beginPath();
      c.moveTo(s.x1, s.y1);
      c.lineTo(s.x2 - hl * 0.6 * Math.cos(ang), s.y2 - hl * 0.6 * Math.sin(ang));
      c.stroke();
      c.beginPath();
      c.moveTo(s.x2, s.y2);
      c.lineTo(s.x2 - hl * Math.cos(ang - 0.45), s.y2 - hl * Math.sin(ang - 0.45));
      c.lineTo(s.x2 - hl * Math.cos(ang + 0.45), s.y2 - hl * Math.sin(ang + 0.45));
      c.closePath();
      c.fill();
      break;
    }
    case 'text': {
      c.font = `600 ${s.font}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      c.textBaseline = 'top';
      c.lineWidth = Math.max(2, s.font / 7);
      c.strokeStyle = isDark(s.color) ? '#ffffff' : '#18181b';
      s.text.split('\n').forEach((line, i) => {
        const ty = s.y1 + i * s.font * 1.25;
        c.strokeText(line, s.x1, ty);
        c.fillText(line, s.x1, ty);
      });
      break;
    }
    case 'blur': {
      if (w < 2 || h < 2) break;
      const block = Math.max(8, Math.round(14 * k));
      const tw = Math.max(1, Math.ceil(w / block));
      const th = Math.max(1, Math.ceil(h / block));
      const tmp = new OffscreenCanvas(tw, th);
      tmp.getContext('2d').drawImage(base, x, y, w, h, 0, 0, tw, th);
      c.imageSmoothingEnabled = false;
      c.drawImage(tmp, 0, 0, tw, th, x, y, w, h);
      break;
    }
    case 'crop':
      c.fillStyle = 'rgba(0,0,0,0.5)';
      c.beginPath();
      c.rect(0, 0, base.width, base.height);
      c.rect(x, y, w, h);
      c.fill('evenodd');
      c.strokeStyle = '#fff';
      c.lineWidth = 2 * k;
      c.setLineDash([8 * k, 6 * k]);
      c.strokeRect(x, y, w, h);
      break;
  }
  c.restore();
}

// ---------- riwayat edit ----------

function updateUndo() {
  $('undo').disabled = !undoStack.length;
  $('redo').disabled = !redoStack.length;
}

function remember() {
  undoStack.push({ base, shapes: shapes.slice(), frame: { ...frame } });
  redoStack = [];
  dirty = true;
}

function restore(from, to) {
  if (!from.length) return;
  to.push({ base, shapes: shapes.slice(), frame: { ...frame } });
  const s = from.pop();
  shapes = s.shapes;
  frame = s.frame;
  base = s.base;
  resize();
  dirty = true;
  render();
  updateUndo();
  updatePanel();
}

const undo = () => restore(undoStack, redoStack);
const redo = () => restore(redoStack, undoStack);

// ---------- alat ----------

function setTool(t) {
  finishText(true);
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $('holder').classList.toggle('text-tool', t === 'text');
}

function setColor(c) {
  color = c;
  document.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('active', b.dataset.color === c));
  if (textInput) textInput.style.color = c;
}

// Posisi pointer dalam koordinat screenshot (tanpa bingkai).
function pt(e) {
  const g = geom();
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) * canvas.width) / r.width - g.ox;
  const y = ((e.clientY - r.top) * canvas.height) / r.height - g.oy;
  return { x: Math.max(0, Math.min(base.width, x)), y: Math.max(0, Math.min(base.height, y)) };
}

async function doCrop(d) {
  const x = Math.round(Math.min(d.x1, d.x2));
  const y = Math.round(Math.min(d.y1, d.y2));
  const w = Math.round(Math.abs(d.x2 - d.x1));
  const h = Math.round(Math.abs(d.y2 - d.y1));
  const full = new OffscreenCanvas(base.width, base.height);
  const fc = full.getContext('2d');
  fc.drawImage(base, 0, 0);
  shapes.forEach((s) => drawShape(fc, s));
  const nb = await createImageBitmap(full, x, y, w, h);
  remember();
  shapes = [];
  setBase(nb);
  render();
  updateUndo();
  setTool('rect');
}

function startText(p) {
  finishText(true);
  const font = TEXT_SIZES[size] * k;
  const input = document.createElement('input');
  input.className = 'text-input';
  input.type = 'text';
  input.placeholder = 'Type…';
  const g = geom();
  input.style.left = `${((p.x + g.ox) / canvas.width) * canvas.clientWidth}px`;
  input.style.top = `${((p.y + g.oy) / canvas.height) * canvas.clientHeight}px`;
  input.style.fontSize = `${(font / k) * zoom}px`;
  input.style.color = color;
  input.dataset.x = p.x;
  input.dataset.y = p.y;
  input.dataset.font = font;
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finishText(true);
    if (e.key === 'Escape') finishText(false);
  });
  input.addEventListener('blur', () => finishText(true));
  $('holder').appendChild(input);
  textInput = input;
  setTimeout(() => input.focus(), 0);
}

function finishText(keep) {
  const input = textInput;
  if (!input) return;
  textInput = null;
  const text = input.value.trim();
  input.remove();
  if (keep && text) {
    remember();
    shapes.push({
      type: 'text',
      x1: +input.dataset.x,
      y1: +input.dataset.y,
      x2: +input.dataset.x,
      y2: +input.dataset.y,
      text,
      color,
      font: +input.dataset.font,
      size,
    });
    render();
    updateUndo();
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !base) return;
  const p = pt(e);
  if (tool === 'text') {
    e.preventDefault();
    startText(p);
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drag = { type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, size };
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = pt(e);
  drag.x2 = p.x;
  drag.y2 = p.y;
  schedule(drag);
});

canvas.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  const tiny = Math.abs(d.x2 - d.x1) < 3 * k && Math.abs(d.y2 - d.y1) < 3 * k;
  if (tiny) {
    schedule(null);
    return;
  }
  if (d.type === 'crop') {
    doCrop(d);
    return;
  }
  remember();
  shapes.push(d);
  render();
  updateUndo();
});

// ---------- simpan / unduh ----------

async function flatten() {
  const g = geom();
  const out = new OffscreenCanvas(g.W, g.H);
  paint(out.getContext('2d'), null);
  return { out, blob: await out.convertToBlob({ type: 'image/png' }) };
}

// ---------- panel Format ----------

const FORMAT_OPTIONS = {
  browser: [['mac', 'Mac'], ['windows', 'Windows'], ['top', 'URL on top'], ['bottom', 'URL on bottom'], ['none', 'None']],
  date: [['date', 'Date'], ['datetime', 'Date & time'], ['iso', 'ISO'], ['none', 'None']],
  pad: [[0, 'None'], [24, 'Small'], [48, 'Medium'], [96, 'Large']],
};
const BACKGROUNDS = ['#e5e7eb', '#ffffff', '#18181b', '#16a34a', '#3b82f6', '#f59e0b', '#ec4899'];

function setFrame(key, value) {
  if (frame[key] === value) return;
  remember();
  frame = { ...frame, [key]: value };
  resize();
  render();
  updateUndo();
  updatePanel();
}

function buildPanel() {
  for (const [key, options] of Object.entries(FORMAT_OPTIONS)) {
    const list = $(`opt-${key}`);
    for (const [value, label] of options) {
      const b = document.createElement('button');
      b.className = 'opt';
      b.textContent = label;
      b.dataset.key = key;
      b.dataset.value = value;
      b.addEventListener('click', () => setFrame(key, value));
      list.appendChild(b);
    }
  }
  for (const c of BACKGROUNDS) {
    const b = document.createElement('button');
    b.className = 'swatch bgswatch';
    b.dataset.bg = c;
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => setFrame('bg', c));
    $('opt-bg').appendChild(b);
  }
  $('opt-round').addEventListener('change', (e) => setFrame('round', e.target.checked));
}

function updatePanel() {
  document.querySelectorAll('.opt').forEach((b) => {
    b.classList.toggle('active', String(frame[b.dataset.key]) === b.dataset.value);
  });
  document.querySelectorAll('.bgswatch').forEach((b) => b.classList.toggle('active', b.dataset.bg === frame.bg));
  $('opt-round').checked = frame.round;
  $('bg-row').classList.toggle('muted', frame.pad === 0);
}

function togglePanel(open = $('panel').hidden) {
  finishText(true);
  $('panel').hidden = !open;
  $('formatBtn').classList.toggle('active', open);
}

async function save() {
  finishText(true);
  const { out, blob } = await flatten();
  entry.parts = [blob];
  entry.width = out.width;
  entry.height = out.height;
  entry.thumb = await makeThumb(out);
  entry.edited = Date.now();
  await shotPut(id, entry);
  dirty = false;
  location.href = `result.html#${encodeURIComponent(id)}`;
}

async function download() {
  finishText(true);
  const settings = await getSettings();
  const { blob } = await flatten();
  await downloadImages({ ...entry, parts: [blob] }, settings.format);
}

// ---------- mulai ----------

(async () => {
  entry = id ? await shotGet(id).catch(() => null) : null;
  if (!entry || entry.parts.length !== 1) {
    $('wrap').innerHTML = '<p class="empty">This screenshot can\'t be edited. <a href="history.html">See all screenshots</a>.</p>';
    return;
  }
  k = entry.scale || 1;
  $('back').href = `result.html#${encodeURIComponent(id)}`;
  document.title = `Edit · ${entry.title || 'Screenshot'} · screenshot.in`;

  COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.dataset.color = c;
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => setColor(c));
    $('colors').appendChild(b);
  });

  setBase(await createImageBitmap(entry.parts[0]));
  fitZoom();
  render();
  setTool('rect');
  setColor(COLORS[0]);
  updateUndo();

  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('size').addEventListener('change', (e) => (size = +e.target.value));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('zoomIn').addEventListener('click', () => stepZoom(1));
  $('zoomOut').addEventListener('click', () => stepZoom(-1));
  $('save').addEventListener('click', save);
  $('download').addEventListener('click', download);
  buildPanel();
  updatePanel();
  $('formatBtn').addEventListener('click', () => togglePanel());
  $('panelClose').addEventListener('click', () => togglePanel(false));

  const keys ={ r: 'rect', o: 'oval', l: 'line', a: 'arrow', t: 'text', b: 'blur', c: 'crop' };
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && key === 's') { e.preventDefault(); save(); }
    else if (key === 'escape' && drag) { drag = null; render(); }
    else if (key === 'escape' && !$('panel').hidden) togglePanel(false);
    else if (!mod && !e.altKey && (key === 'u' || key === 'p')) togglePanel();
    else if (!mod && !e.altKey && keys[key]) setTool(keys[key]);
  });

  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
})();
