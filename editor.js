// Editor screenshot.in
// - Objek (kotak, oval, garis, panah, teks, blur) bisa dipilih, digeser, di-resize, dihapus.
// - Panel Layers (kiri) dan panel properti (kanan): posisi, font, fill, outline, sudut, radius blur.
// - Teks diketik langsung di kotaknya.
// - Crop, undo/redo, zoom.
// - Format: bingkai browser dengan URL, tanggal, padding, background (tampil saat tidak ada yang dipilih).

const $ = (id) => document.getElementById(id);
const id = decodeURIComponent(location.hash.slice(1));
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#c026d3', '#18181b', '#ffffff'];
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2];
const FONTS = {
  Helvetica: 'Helvetica, Arial, sans-serif',
  System: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  Georgia: 'Georgia, "Times New Roman", serif',
  Courier: '"Courier New", Courier, monospace',
};
const NAMES = { rect: 'rectangle', oval: 'oval', line: 'line', arrow: 'arrow', text: 'text', blur: 'blur' };
const DRAW_TOOLS = ['rect', 'oval', 'line', 'arrow', 'blur'];
const isSegment = (s) => s.type === 'line' || s.type === 'arrow';

let entry;
let base;               // ImageBitmap screenshot (berubah saat crop)
let shapes = [];        // urutan = urutan gambar (terakhir = paling atas)
let undoStack = [];
let redoStack = [];
let tool = 'select';
let color = COLORS[0];
let zoom = 1;
let k = 1;              // piksel gambar per piksel CSS (skala layar saat screenshot)
let selected = null;
let action = null;      // aksi mouse yang sedang berjalan
let editing = null;     // edit teks yang sedang berjalan
let dirty = false;
let raf = 0;
let nextId = 1;

// ============================================================ bingkai (Format)

const NO_FRAME = { browser: 'none', date: 'none', pad: 0, bg: '#e5e7eb', round: true };
let frame = { ...NO_FRAME };

function geom() {
  const P = frame.pad * k;
  const windowed = frame.browser === 'mac' || frame.browser === 'windows';
  const headerH = windowed ? 78 * k : frame.browser === 'top' ? 36 * k : 0;
  const footerH = frame.browser === 'bottom' || (frame.browser === 'none' && frame.date !== 'none') ? 36 * k : 0;
  const winW = base.width;
  const winH = headerH + base.height + footerH;
  return { W: Math.round(winW + 2 * P), H: Math.round(winH + 2 * P), P, winW, winH, headerH, footerH, ox: P, oy: P + headerH };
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

const uiFont = (px, w = 400) => `${w} ${px * k}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

function drawStrip(c, y, h, g, withUrl) {
  c.fillStyle = '#f4f4f5';
  c.fillRect(g.P, y, g.winW, h);
  c.fillStyle = '#e4e4e7';
  c.fillRect(g.P, y === g.P ? y + h - k : y, g.winW, k);
  c.font = uiFont(13);
  c.textBaseline = 'middle';
  const date = stampText();
  const dateW = date ? c.measureText(date).width + 32 * k : 0;
  if (date) {
    c.fillStyle = '#71717a';
    c.textAlign = 'right';
    c.fillText(date, g.P + g.winW - 16 * k, y + h / 2);
  }
  if (withUrl) {
    c.fillStyle = '#3f3f46';
    c.textAlign = 'left';
    c.fillText(fitText(c, entry.url, g.winW - dateW - 32 * k), g.P + 16 * k, y + h / 2);
  }
  c.textAlign = 'left';
}

function drawChrome(c, g) {
  const x0 = g.P;
  const y0 = g.P;
  if (frame.browser === 'mac' || frame.browser === 'windows') {
    const mac = frame.browser === 'mac';
    c.fillStyle = mac ? '#e9e9eb' : '#dfe1e5';
    c.fillRect(x0, y0, g.winW, 40 * k);
    c.textBaseline = 'middle';
    let tabX = x0 + 10 * k;
    if (mac) {
      ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath();
        c.arc(x0 + (22 + i * 20) * k, y0 + 20 * k, 6 * k, 0, Math.PI * 2);
        c.fill();
      });
      tabX = x0 + 90 * k;
    }
    const tabW = Math.min(260 * k, g.winW * 0.4);
    c.fillStyle = '#f7f7f8';
    c.beginPath();
    c.roundRect(tabX, y0 + 7 * k, tabW, 33 * k, [8 * k, 8 * k, 0, 0]);
    c.fill();
    c.fillStyle = '#27272a';
    c.font = uiFont(12);
    c.fillText(fitText(c, entry.title || entry.url, tabW - 24 * k), tabX + 12 * k, y0 + 24 * k);
    if (!mac) {
      c.fillStyle = '#3f3f46';
      c.font = uiFont(14);
      c.textAlign = 'center';
      ['—', '☐', '✕'].forEach((ch, i) => c.fillText(ch, x0 + g.winW - (115 - i * 46) * k, y0 + 20 * k));
      c.textAlign = 'left';
    }
    const ay = y0 + 40 * k;
    c.fillStyle = '#f7f7f8';
    c.fillRect(x0, ay, g.winW, 38 * k);
    c.fillStyle = '#e4e4e7';
    c.fillRect(x0, ay + 38 * k - k, g.winW, k);
    c.fillStyle = '#71717a';
    c.font = uiFont(16);
    c.fillText('←   →   ↻', x0 + 16 * k, ay + 19 * k);
    c.font = uiFont(12);
    const date = stampText();
    const dateW = date ? c.measureText(date).width + 28 * k : 0;
    if (date) {
      c.textAlign = 'right';
      c.fillText(date, x0 + g.winW - 16 * k, ay + 19 * k);
      c.textAlign = 'left';
    }
    const fx = x0 + 100 * k;
    const fw = Math.max(80 * k, g.winW - 116 * k - dateW);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#e4e4e7';
    c.lineWidth = k;
    c.beginPath();
    c.roundRect(fx, ay + 6 * k, fw, 26 * k, 13 * k);
    c.fill();
    c.stroke();
    c.fillStyle = '#3f3f46';
    c.font = uiFont(13);
    c.fillText(fitText(c, entry.url, fw - 28 * k), fx + 14 * k, ay + 19 * k);
  } else if (frame.browser === 'top') {
    drawStrip(c, y0, g.headerH, g, true);
  }
  if (g.footerH) drawStrip(c, y0 + g.headerH + base.height, g.footerH, g, frame.browser === 'bottom');
}

// ============================================================ menggambar

function resize() {
  const g = geom();
  if (canvas.width !== g.W || canvas.height !== g.H) {
    canvas.width = g.W;
    canvas.height = g.H;
  }
  applyZoom();
}

function applyZoom() {
  canvas.style.width = `${(canvas.width / k) * zoom}px`;
  canvas.style.height = `${(canvas.height / k) * zoom}px`;
  $('zoomVal').textContent = `${Math.round(zoom * 100)}%`;
  if (editing) placeEditor();
}

function fitZoom() {
  const avail = $('wrap').clientWidth - 64;
  zoom = Math.min(1, avail / (canvas.width / k));
  applyZoom();
}

function stepZoom(dir) {
  const next = dir > 0 ? ZOOMS.find((z) => z > zoom + 0.001) : [...ZOOMS].reverse().find((z) => z < zoom - 0.001);
  if (next) {
    zoom = next;
    applyZoom();
    render();
  }
}

function paint(c, overlay) {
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
  if (overlay) {
    if (action && action.kind === 'draw') drawShape(c, action.shape);
    if (action && action.kind === 'crop') drawCrop(c, action.rect);
    if (selected) drawSelection(c, selected);
  }
  c.restore();
  c.restore();
}

function render() {
  paint(ctx, true);
}

function schedule() {
  if (!raf) {
    raf = requestAnimationFrame(() => {
      raf = 0;
      render();
    });
  }
}

function textLayout(c, s) {
  const px = s.size * k;
  c.font = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${px}px ${FONTS[s.font] || FONTS.Helvetica}`;
  const pad = 4 * k;
  const maxW = Math.max(px, s.w - 2 * pad);
  const lines = [];
  for (const para of s.text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (line && c.measureText(test.trimEnd()).width > maxW) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  const lh = px * 1.25;
  s.h = Math.max(lh, lines.length * lh) + 2 * pad; // tinggi teks mengikuti isinya
  return { lines, lh, pad, px };
}

function drawShape(c, s) {
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const lw = (s.strokeW || 0) * k;
  switch (s.type) {
    case 'rect':
    case 'oval': {
      c.beginPath();
      if (s.type === 'rect') c.roundRect(s.x, s.y, s.w, s.h, Math.min((s.radius || 0) * k, s.w / 2, s.h / 2));
      else c.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2);
      if (s.fill) {
        c.fillStyle = s.fill;
        c.fill();
      }
      if (s.stroke && lw > 0) {
        c.strokeStyle = s.stroke;
        c.lineWidth = lw;
        c.stroke();
      }
      break;
    }
    case 'line':
    case 'arrow': {
      c.strokeStyle = s.stroke;
      c.fillStyle = s.stroke;
      c.lineWidth = lw;
      const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      const hl = s.type === 'arrow' ? Math.max(14 * k, lw * 3.5) : 0;
      c.beginPath();
      c.moveTo(s.x1, s.y1);
      c.lineTo(s.x2 - hl * 0.6 * Math.cos(ang), s.y2 - hl * 0.6 * Math.sin(ang));
      c.stroke();
      if (hl) {
        c.beginPath();
        c.moveTo(s.x2, s.y2);
        c.lineTo(s.x2 - hl * Math.cos(ang - 0.45), s.y2 - hl * Math.sin(ang - 0.45));
        c.lineTo(s.x2 - hl * Math.cos(ang + 0.45), s.y2 - hl * Math.sin(ang + 0.45));
        c.closePath();
        c.fill();
      }
      break;
    }
    case 'text': {
      const { lines, lh, pad, px } = textLayout(c, s);
      if (s.editing) break; // sedang diketik di kotak edit
      c.textBaseline = 'top';
      c.textAlign = s.align;
      const tx = s.align === 'center' ? s.x + s.w / 2 : s.align === 'right' ? s.x + s.w - pad : s.x + pad;
      lines.forEach((line, i) => {
        const ty = s.y + pad + i * lh + (lh - px) / 2;
        if (s.stroke && lw > 0) {
          c.strokeStyle = s.stroke;
          c.lineWidth = lw * 2;
          c.strokeText(line, tx, ty);
        }
        if (s.fill) {
          c.fillStyle = s.fill;
          c.fillText(line, tx, ty);
        }
      });
      break;
    }
    case 'blur': {
      if (s.w < 2 || s.h < 2) break;
      const r = Math.max(1, s.radius) * k;
      const m = r * 3;
      const sx = Math.max(0, s.x - m);
      const sy = Math.max(0, s.y - m);
      const sw = Math.min(base.width, s.x + s.w + m) - sx;
      const sh = Math.min(base.height, s.y + s.h + m) - sy;
      c.beginPath();
      c.rect(s.x, s.y, s.w, s.h);
      c.clip();
      c.filter = `blur(${r}px)`;
      if (sw > 0 && sh > 0) c.drawImage(base, sx, sy, sw, sh, sx, sy, sw, sh);
      break;
    }
  }
  c.restore();
}

function drawCrop(c, r) {
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.5)';
  c.beginPath();
  c.rect(0, 0, base.width, base.height);
  c.rect(r.x, r.y, r.w, r.h);
  c.fill('evenodd');
  c.strokeStyle = '#fff';
  c.lineWidth = (2 * k) / zoom;
  c.setLineDash([(8 * k) / zoom, (6 * k) / zoom]);
  c.strokeRect(r.x, r.y, r.w, r.h);
  c.restore();
}

// ============================================================ seleksi & handle

const hs = () => (5 * k) / zoom; // setengah ukuran handle

function handlesOf(s) {
  if (isSegment(s)) return [{ name: 'p1', x: s.x1, y: s.y1 }, { name: 'p2', x: s.x2, y: s.y2 }];
  const { x, y, w, h } = s;
  const all = [
    { name: 'nw', x, y }, { name: 'n', x: x + w / 2, y }, { name: 'ne', x: x + w, y },
    { name: 'e', x: x + w, y: y + h / 2 }, { name: 'se', x: x + w, y: y + h },
    { name: 's', x: x + w / 2, y: y + h }, { name: 'sw', x, y: y + h }, { name: 'w', x, y: y + h / 2 },
  ];
  return s.type === 'text' ? all.filter((hd) => hd.name === 'e' || hd.name === 'w') : all;
}

function drawSelection(c, s) {
  if (s.editing) return;
  c.save();
  c.lineWidth = (1.5 * k) / zoom;
  c.strokeStyle = '#2563eb';
  if (!isSegment(s)) {
    c.setLineDash([(5 * k) / zoom, (4 * k) / zoom]);
    c.strokeRect(s.x, s.y, s.w, s.h);
    c.setLineDash([]);
  }
  const r = hs();
  for (const hd of handlesOf(s)) {
    c.fillStyle = '#fff';
    c.fillRect(hd.x - r, hd.y - r, r * 2, r * 2);
    c.strokeRect(hd.x - r, hd.y - r, r * 2, r * 2);
  }
  c.restore();
}

function hitHandle(p) {
  if (!selected || selected.editing) return null;
  const r = hs() * 1.6;
  const hd = handlesOf(selected).find((h) => Math.abs(p.x - h.x) <= r && Math.abs(p.y - h.y) <= r);
  return hd ? hd.name : null;
}

function distToSegment(p, s) {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const t = Math.max(0, Math.min(1, ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (s.x1 + t * dx), p.y - (s.y1 + t * dy));
}

function hitShape(p) {
  const tol = (6 * k) / zoom;
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (isSegment(s)) {
      if (distToSegment(p, s) <= Math.max((s.strokeW * k) / 2, tol)) return s;
    } else if (p.x >= s.x - tol && p.x <= s.x + s.w + tol && p.y >= s.y - tol && p.y <= s.y + s.h + tol) {
      return s;
    }
  }
  return null;
}

const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', p1: 'crosshair', p2: 'crosshair' };

function select(s) {
  if (editing && editing.s !== s) finishEdit();
  selected = s;
  render();
  updateLayers();
  buildProps();
}

// ============================================================ riwayat edit

function snapshot() {
  return { base, frame: { ...frame }, shapes: shapes.map((s) => ({ ...s, editing: false })) };
}

function updateUndo() {
  $('undo').disabled = !undoStack.length;
  $('redo').disabled = !redoStack.length;
}

function remember() {
  undoStack.push(snapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack = [];
  dirty = true;
  updateUndo();
}

function restore(from, to) {
  finishEdit();
  if (!from.length) return;
  to.push(snapshot());
  const st = from.pop();
  const selId = selected && selected.id;
  shapes = st.shapes;
  frame = st.frame;
  base = st.base;
  selected = shapes.find((s) => s.id === selId) || null;
  dirty = true;
  resize();
  render();
  updateUndo();
  updateLayers();
  buildProps();
  updateFormat();
}

const undo = () => restore(undoStack, redoStack);
const redo = () => restore(redoStack, undoStack);

// ============================================================ alat & mouse

function setTool(t) {
  finishEdit();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  canvas.style.cursor = t === 'select' ? 'default' : t === 'text' ? 'text' : 'crosshair';
}

function setColor(c) {
  color = c;
  document.querySelectorAll('.swatch[data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color === c));
  const s = selected;
  if (!s || s.type === 'blur') return;
  remember();
  if (s.type === 'text') s.fill = c;
  else s.stroke = c;
  if (editing) editing.ta.style.color = c;
  render();
  buildProps();
}

// Posisi pointer dalam koordinat screenshot (tanpa bingkai).
function pt(e) {
  const g = geom();
  const r = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) * canvas.width) / r.width - g.ox,
    y: ((e.clientY - r.top) * canvas.height) / r.height - g.oy,
  };
}

const clampX = (x) => Math.max(0, Math.min(base.width, x));
const clampY = (y) => Math.max(0, Math.min(base.height, y));

function newShape(type, p) {
  const common = { id: nextId++, type, stroke: color, strokeW: 4, fill: null };
  if (isSegment({ type })) return { ...common, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
  if (type === 'blur') return { id: common.id, type, x: p.x, y: p.y, w: 0, h: 0, radius: 8 };
  if (type === 'text') {
    return { ...common, x: p.x, y: p.y, w: 260 * k, h: 40 * k, text: 'Enter text here', size: 32, font: 'Helvetica', align: 'left', bold: false, italic: false, fill: color, stroke: null, strokeW: 1 };
  }
  return { ...common, x: p.x, y: p.y, w: 0, h: 0, radius: 0 };
}

function moveShape(s, o, dx, dy) {
  if (isSegment(s)) Object.assign(s, { x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy });
  else Object.assign(s, { x: o.x + dx, y: o.y + dy });
}

function resizeShape(s, o, handle, p) {
  if (handle === 'p1') return Object.assign(s, { x1: p.x, y1: p.y });
  if (handle === 'p2') return Object.assign(s, { x2: p.x, y2: p.y });
  const min = 8 * k;
  let x1 = o.x;
  let y1 = o.y;
  let x2 = o.x + o.w;
  let y2 = o.y + o.h;
  if (handle.includes('w')) x1 = Math.min(p.x, x2 - min);
  if (handle.includes('e')) x2 = Math.max(p.x, x1 + min);
  if (s.type !== 'text') {
    if (handle.includes('n')) y1 = Math.min(p.y, y2 - min);
    if (handle.includes('s')) y2 = Math.max(p.y, y1 + min);
  }
  Object.assign(s, { x: x1, y: y1, w: x2 - x1 });
  if (s.type !== 'text') s.h = y2 - y1;
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !base) return;
  if (editing) finishEdit();
  const p = pt(e);

  if (tool === 'crop') {
    action = { kind: 'crop', ax: clampX(p.x), ay: clampY(p.y), rect: { x: clampX(p.x), y: clampY(p.y), w: 0, h: 0 } };
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  const handle = hitHandle(p);
  if (handle) {
    action = { kind: 'resize', handle, orig: { ...selected }, moved: false };
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  const hit = hitShape(p);
  if (tool === 'select' || (hit && hit === selected) || (tool === 'text' && hit && hit.type === 'text')) {
    if (tool === 'text' && hit && hit.type === 'text') {
      select(hit);
      startEdit(hit, false);
      return;
    }
    select(hit);
    if (hit) {
      action = { kind: 'move', start: p, orig: { ...hit }, moved: false };
      canvas.setPointerCapture(e.pointerId);
    }
    return;
  }

  if (tool === 'text') {
    e.preventDefault();
    remember();
    const s = newShape('text', { x: clampX(p.x), y: clampY(p.y) });
    shapes.push(s);
    setTool('select');
    select(s);
    startEdit(s, true, true);
    return;
  }

  if (DRAW_TOOLS.includes(tool)) {
    const q = { x: clampX(p.x), y: clampY(p.y) };
    action = { kind: 'draw', ax: q.x, ay: q.y, shape: newShape(tool, q) };
    selected = null;
    canvas.setPointerCapture(e.pointerId);
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = pt(e);
  if (!action) {
    if (editing) return;
    const handle = hitHandle(p);
    if (handle) canvas.style.cursor = CURSORS[handle];
    else if (hitShape(p) && (tool === 'select' || hitShape(p) === selected)) canvas.style.cursor = 'move';
    else canvas.style.cursor = tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
    return;
  }
  const q = { x: clampX(p.x), y: clampY(p.y) };
  if (action.kind === 'draw') {
    const s = action.shape;
    if (isSegment(s)) Object.assign(s, { x2: q.x, y2: q.y });
    else Object.assign(s, { x: Math.min(action.ax, q.x), y: Math.min(action.ay, q.y), w: Math.abs(q.x - action.ax), h: Math.abs(q.y - action.ay) });
  } else if (action.kind === 'crop') {
    action.rect = { x: Math.min(action.ax, q.x), y: Math.min(action.ay, q.y), w: Math.abs(q.x - action.ax), h: Math.abs(q.y - action.ay) };
  } else {
    if (!action.moved) {
      remember();
      action.moved = true;
    }
    if (action.kind === 'move') moveShape(selected, action.orig, p.x - action.start.x, p.y - action.start.y);
    else resizeShape(selected, action.orig, action.handle, p);
    updatePropValues();
  }
  schedule();
});

canvas.addEventListener('pointerup', () => {
  if (!action) return;
  const a = action;
  action = null;
  if (a.kind === 'draw') {
    const s = a.shape;
    const big = isSegment(s) ? Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 4 * k : s.w > 4 * k && s.h > 4 * k;
    if (big) {
      remember();
      shapes.push(s);
      setTool('select'); // langsung bisa digeser / di-resize
      select(s);
      return;
    }
  } else if (a.kind === 'crop') {
    if (a.rect.w > 8 * k && a.rect.h > 8 * k) {
      doCrop(a.rect);
      return;
    }
  }
  render();
  updateLayers();
});

canvas.addEventListener('dblclick', (e) => {
  const hit = hitShape(pt(e));
  if (hit && hit.type === 'text') {
    select(hit);
    startEdit(hit, false);
  }
});

async function doCrop(r) {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  const w = Math.round(r.w);
  const h = Math.round(r.h);
  const nb = await createImageBitmap(base, x, y, w, h);
  remember();
  base = nb;
  shapes.forEach((s) => moveShape(s, { ...s }, -x, -y)); // coretan tetap bisa diedit
  resize();
  setTool('select');
  select(null);
}

// ============================================================ edit teks

function placeEditor() {
  const { s, ta } = editing;
  const g = geom();
  const f = canvas.clientWidth / canvas.width; // piksel layar per piksel kanvas
  ta.style.left = `${(s.x + g.ox) * f}px`;
  ta.style.top = `${(s.y + g.oy) * f}px`;
  ta.style.width = `${s.w * f}px`;
  ta.style.padding = `${4 * k * f}px`;
  ta.style.fontSize = `${s.size * k * f}px`;
  ta.style.fontFamily = FONTS[s.font] || FONTS.Helvetica;
  ta.style.fontWeight = s.bold ? 700 : 400;
  ta.style.fontStyle = s.italic ? 'italic' : 'normal';
  ta.style.textAlign = s.align;
  ta.style.color = s.fill || '#18181b';
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(ta.scrollHeight, s.h * f)}px`;
}

function startEdit(s, selectAll, isNew = false) {
  finishEdit();
  const ta = document.createElement('textarea');
  ta.className = 'text-edit';
  ta.value = s.text;
  ta.spellcheck = false;
  editing = { s, ta, snap: isNew ? null : snapshot(), before: s.text };
  s.editing = true;
  $('holder').appendChild(ta);
  placeEditor();
  ta.addEventListener('input', () => {
    s.text = ta.value;
    textLayout(ctx, s);
    placeEditor();
    schedule();
    updateLayers();
  });
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      finishEdit();
    }
  });
  ta.addEventListener('blur', () => finishEdit());
  render();
  setTimeout(() => {
    ta.focus();
    if (selectAll) ta.select();
    else ta.setSelectionRange(ta.value.length, ta.value.length);
  }, 0);
}

function finishEdit() {
  if (!editing) return;
  const { s, ta, snap, before } = editing;
  editing = null;
  s.editing = false;
  ta.remove();
  if (snap && s.text !== before) {
    undoStack.push(snap);
    redoStack = [];
    dirty = true;
    updateUndo();
  }
  if (!s.text.trim()) {
    shapes = shapes.filter((x) => x !== s);
    if (selected === s) selected = null;
  }
  render();
  updateLayers();
  buildProps();
}

// ============================================================ panel Layers

function layerName(s) {
  if (s.type === 'text') return s.text.trim().split('\n')[0] || 'text';
  return NAMES[s.type];
}

function deleteShape(s) {
  if (editing && editing.s === s) {
    editing.ta.remove();
    editing = null;
  }
  remember();
  shapes = shapes.filter((x) => x !== s);
  if (selected === s) selected = null;
  render();
  updateLayers();
  buildProps();
}

function updateLayers() {
  const ul = $('layers');
  ul.innerHTML = '';
  $('noLayers').hidden = shapes.length > 0;
  [...shapes].reverse().forEach((s) => {
    const li = document.createElement('li');
    li.classList.toggle('active', s === selected);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = layerName(s);
    const del = document.createElement('button');
    del.className = 'del';
    del.title = 'Delete';
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteShape(s);
    });
    li.append(name, del);
    li.addEventListener('click', () => select(s));
    li.addEventListener('dblclick', () => s.type === 'text' && startEdit(s, false));
    ul.appendChild(li);
  });
}

// ============================================================ panel properti

const cssPx = (v) => Math.round(v / k);

// Satu langkah undo untuk satu sesi mengubah field (mis. menggeser pemilih warna).
function bind(el, apply) {
  let started = false;
  const reset = () => (started = false);
  el.addEventListener('focus', reset);
  el.addEventListener('blur', reset);
  el.addEventListener('input', () => {
    if (!selected) return;
    if (!started) {
      remember();
      started = true;
    }
    apply(el);
    if (editing) placeEditor();
    render();
    updateLayers();
  });
}

function buildProps() {
  const s = selected;
  const props = $('props');
  $('format').hidden = !!s;
  props.hidden = !s;
  if (!s) return;

  let html = '';
  if (!isSegment(s)) {
    html += `<section><div class="grid2">
      <label>X</label><input type="number" id="p-x" />
      <label>Y</label><input type="number" id="p-y" />
      <label>W</label><input type="number" id="p-w" min="1" />
      <label>H</label><input type="number" id="p-h" min="1" ${s.type === 'text' ? 'disabled title="Height follows the text"' : ''} />
    </div></section>`;
  }
  if (s.type === 'text') {
    html += `<section><h3>Font</h3>
      <div class="field"><label>Size</label><input type="number" id="p-size" min="6" max="400" /></div>
      <div class="field"><label>Type</label><select id="p-font">${Object.keys(FONTS).map((f) => `<option>${f}</option>`).join('')}</select></div>
      <div class="field"><label>Align</label><select id="p-align"><option>left</option><option>center</option><option>right</option></select></div>
      <div class="field"><label>Bold</label><input type="checkbox" id="p-bold" /></div>
      <div class="field"><label>Italic</label><input type="checkbox" id="p-italic" /></div>
    </section>`;
  }
  if (s.type === 'rect' || s.type === 'oval' || s.type === 'text') {
    html += `<section><h3>Fill</h3>
      <div class="field"><label>Fill</label><div class="color-row"><input type="checkbox" id="p-fillOn" /><input type="color" id="p-fill" /></div></div>
    </section>`;
  }
  if (s.type !== 'blur') {
    const toggle = isSegment(s) ? '' : '<input type="checkbox" id="p-strokeOn" />';
    html += `<section><h3>Outline</h3>
      <div class="field"><label>Color</label><div class="color-row">${toggle}<input type="color" id="p-stroke" /></div></div>
      <div class="field"><label>Width</label><input type="number" id="p-strokeW" min="0" max="100" /></div>
    </section>`;
  }
  if (s.type === 'rect') {
    html += `<section><h3>Rounded corners</h3><div class="field"><label>Radius</label><input type="number" id="p-radius" min="0" max="500" /></div></section>`;
  }
  if (s.type === 'blur') {
    html += `<section><h3>Blur</h3><div class="field"><label>Radius</label><input type="number" id="p-blur" min="1" max="60" /></div></section>`;
  }
  html += '<button id="p-delete" class="btn danger del-layer" data-icon="trash">Delete layer</button>';
  props.innerHTML = html;
  props.querySelectorAll('[data-icon]').forEach((el) => {
    el.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[el.dataset.icon]}</svg>`);
  });

  const on = (pid, fn) => $(pid) && bind($(pid), fn);
  on('p-x', (el) => (s.x = +el.value * k));
  on('p-y', (el) => (s.y = +el.value * k));
  on('p-w', (el) => (s.w = Math.max(1, +el.value) * k));
  on('p-h', (el) => (s.h = Math.max(1, +el.value) * k));
  on('p-size', (el) => (s.size = Math.max(6, +el.value || 6)));
  on('p-font', (el) => (s.font = el.value));
  on('p-align', (el) => (s.align = el.value));
  on('p-bold', (el) => (s.bold = el.checked));
  on('p-italic', (el) => (s.italic = el.checked));
  on('p-fillOn', (el) => {
    s.fill = el.checked ? $('p-fill').value : null;
    $('p-fill').disabled = !el.checked;
  });
  on('p-fill', (el) => (s.fill = el.value));
  on('p-strokeOn', (el) => {
    s.stroke = el.checked ? $('p-stroke').value : null;
    $('p-stroke').disabled = !el.checked;
    if (el.checked && !s.strokeW) {
      s.strokeW = 2;
      $('p-strokeW').value = 2;
    }
  });
  on('p-stroke', (el) => (s.stroke = el.value));
  on('p-strokeW', (el) => (s.strokeW = Math.max(0, +el.value || 0)));
  on('p-radius', (el) => (s.radius = Math.max(0, +el.value || 0)));
  on('p-blur', (el) => (s.radius = Math.max(1, +el.value || 1)));
  $('p-delete').addEventListener('click', () => deleteShape(s));

  updatePropValues(true);
}

function updatePropValues(all = false) {
  const s = selected;
  if (!s) return;
  const set = (pid, v) => {
    const el = $(pid);
    if (!el || (!all && el === document.activeElement)) return;
    if (el.type === 'checkbox') el.checked = !!v;
    else el.value = v;
  };
  if (!isSegment(s)) {
    set('p-x', cssPx(s.x));
    set('p-y', cssPx(s.y));
    set('p-w', cssPx(s.w));
    set('p-h', cssPx(s.h));
  }
  if (!all) return;
  set('p-size', s.size);
  set('p-font', s.font);
  set('p-align', s.align);
  set('p-bold', s.bold);
  set('p-italic', s.italic);
  set('p-fillOn', !!s.fill);
  set('p-fill', s.fill || color);
  if ($('p-fill')) $('p-fill').disabled = !s.fill;
  set('p-strokeOn', !!s.stroke);
  set('p-stroke', s.stroke || '#000000');
  if ($('p-stroke') && $('p-strokeOn')) $('p-stroke').disabled = !s.stroke;
  set('p-strokeW', s.strokeW);
  set('p-radius', s.radius);
  set('p-blur', s.radius);
}

// ============================================================ panel Format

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
  updateFormat();
}

function buildFormat() {
  for (const [key, options] of Object.entries(FORMAT_OPTIONS)) {
    for (const [value, label] of options) {
      const b = document.createElement('button');
      b.className = 'opt';
      b.textContent = label;
      b.dataset.key = key;
      b.dataset.value = value;
      b.addEventListener('click', () => setFrame(key, value));
      $(`opt-${key}`).appendChild(b);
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

function updateFormat() {
  document.querySelectorAll('.opt').forEach((b) => b.classList.toggle('active', String(frame[b.dataset.key]) === b.dataset.value));
  document.querySelectorAll('.bgswatch').forEach((b) => b.classList.toggle('active', b.dataset.bg === frame.bg));
  $('opt-round').checked = frame.round;
  $('bg-row').classList.toggle('muted', frame.pad === 0);
}

// ============================================================ simpan / unduh

async function flatten() {
  finishEdit();
  const g = geom();
  const out = new OffscreenCanvas(g.W, g.H);
  paint(out.getContext('2d'), false);
  return { out, blob: await out.convertToBlob({ type: 'image/png' }) };
}

async function save() {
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
  const settings = await getSettings();
  const { blob } = await flatten();
  await downloadImages({ ...entry, parts: [blob] }, settings.format);
}

// ============================================================ mulai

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

  base = await createImageBitmap(entry.parts[0]);
  resize();
  fitZoom();
  buildFormat();
  updateFormat();
  setTool('select');
  color = COLORS[0];
  document.querySelectorAll('.swatch[data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color === color));
  updateUndo();
  updateLayers();
  buildProps();
  render();

  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('zoomIn').addEventListener('click', () => stepZoom(1));
  $('zoomOut').addEventListener('click', () => stepZoom(-1));
  $('save').addEventListener('click', save);
  $('download').addEventListener('click', download);
  $('formatBtn').addEventListener('click', () => select(null));
  $('side').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') e.target.blur(); // kembali ke kanvas
  });

  const keys = { v: 'select', r: 'rect', o: 'oval', l: 'line', a: 'arrow', t: 'text', b: 'blur', c: 'crop' };
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && key === 's') { e.preventDefault(); save(); }
    else if (mod && key === 'd' && selected) {
      e.preventDefault();
      remember();
      const copy = { ...selected, id: nextId++ };
      moveShape(copy, { ...selected }, 16 * k, 16 * k);
      shapes.push(copy);
      select(copy);
    }
    else if ((key === 'delete' || key === 'backspace') && selected) { e.preventDefault(); deleteShape(selected); }
    else if (key === 'enter' && selected && selected.type === 'text') { e.preventDefault(); startEdit(selected, false); }
    else if (key.startsWith('arrow') && selected) {
      e.preventDefault();
      const d = (e.shiftKey ? 10 : 1) * k;
      const dx = key === 'arrowleft' ? -d : key === 'arrowright' ? d : 0;
      const dy = key === 'arrowup' ? -d : key === 'arrowdown' ? d : 0;
      remember();
      moveShape(selected, { ...selected }, dx, dy);
      render();
      updatePropValues();
    }
    else if (key === 'escape') {
      if (action) { action = null; render(); }
      else select(null);
    }
    else if (!mod && !e.altKey && key === 'u') select(null);
    else if (!mod && !e.altKey && keys[key]) setTool(keys[key]);
  });

  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
})();
