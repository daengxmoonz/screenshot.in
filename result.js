// Halaman hasil: seluruh screenshot terlihat dari atas sampai bawah, klik untuk zoom.

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const id = decodeURIComponent(location.hash.slice(1));

let entry;
let imgs = [];
let partHeights = [];
let zoomed = false;

function layout() {
  const stage = $('stage');
  const cssScale = entry.scale || window.devicePixelRatio || 1;
  const naturalW = entry.width / cssScale; // ukuran asli di layar
  const maxW = stage.clientWidth - 32;

  if (zoomed) {
    const w = Math.min(naturalW, maxW);
    imgs.forEach((img) => {
      img.style.width = `${w}px`;
      img.style.height = 'auto';
    });
  } else {
    // seluruh tinggi screenshot muat dalam satu layar
    const availH = window.innerHeight - 60 - 24 - 56;
    const fullH = entry.height / cssScale;
    const k = Math.min(1, availH / fullH, maxW / naturalW);
    imgs.forEach((img, i) => {
      img.style.width = `${naturalW * k}px`;
      img.style.height = `${(partHeights[i] / cssScale) * k}px`;
    });
  }
}

function toggleZoom(e) {
  const box = $('shots').getBoundingClientRect();
  const ratio = (e.clientY - box.top) / box.height;
  zoomed = !zoomed;
  $('stage').className = `stage ${zoomed ? 'zoomed' : 'fit'}`;
  layout();
  if (zoomed) {
    const nb = $('shots').getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + nb.top + nb.height * ratio - e.clientY, behavior: 'instant' });
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  $('hint').textContent = zoomed ? 'Click to see the whole page' : 'Click the image to zoom in';
}

(async () => {
  entry = id ? await shotGet(id).catch(() => null) : null;
  if (!entry) {
    $('title').textContent = 'Screenshot not found';
    $('shots').outerHTML = '<p class="empty">This screenshot was deleted. Open <a href="history.html">all screenshots</a> or take a new one.</p>';
    $('hint').hidden = true;
    return;
  }

  const settings = await getSettings();
  let host = '';
  try { host = new URL(entry.url).host; } catch {}

  document.title = `${entry.title || 'Screenshot'} · screenshot.in`;
  $('title').textContent = entry.title || 'Screenshot';
  $('info').textContent = [host, `${entry.width} × ${entry.height} px`, fmtSize(entrySize(entry)), fmtDate(entry.created)]
    .filter(Boolean)
    .join(' · ');

  for (const part of entry.parts) {
    const bmp = await createImageBitmap(part);
    partHeights.push(bmp.height);
    bmp.close();
    const img = document.createElement('img');
    img.src = URL.createObjectURL(part);
    img.alt = entry.title || 'Screenshot';
    img.draggable = false;
    $('shots').appendChild(img);
    imgs.push(img);
  }
  layout();
  window.addEventListener('resize', layout);
  $('shots').addEventListener('click', toggleZoom);
  setTimeout(() => $('hint').classList.add('hide'), 4000);

  const ext = settings.format === 'jpg' ? 'JPG' : 'PNG';
  const download = $('download');
  download.title = `Download ${ext} (Ctrl+S)`;
  download.disabled = false;
  download.addEventListener('click', () => downloadImages(entry, settings.format));

  $('pdf').disabled = false;
  $('pdf').addEventListener('click', async () => {
    toast('Making PDF…');
    await downloadPdf(entry, settings.pdfPage);
  });

  const edit = $('edit');
  if (entry.parts.length === 1) {
    edit.disabled = false;
    edit.addEventListener('click', () => (location.href = `editor.html#${encodeURIComponent(id)}`));
  } else {
    edit.title = 'This page is too long to edit as one image';
  }

  const copy = $('copy');
  if (entry.parts.length === 1 && window.ClipboardItem) {
    copy.disabled = false;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': entry.parts[0] })]);
        toast('Copied to clipboard');
      } catch (err) {
        console.error(err);
        toast('Copy failed, use Download instead');
      }
    });
  } else {
    copy.title = 'Too long to copy as one image. Use Download.';
  }

  $('delete').disabled = false;
  $('delete').addEventListener('click', async () => {
    if (!confirm('Delete this screenshot? This cannot be undone.')) return;
    await shotDelete(id);
    location.href = 'history.html';
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      download.click();
    }
  });

  if (params.get('download') === '1') {
    history.replaceState(null, '', `result.html#${id}`);
    downloadImages(entry, settings.format);
  }
})();
