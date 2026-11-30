// Halaman hasil: tampilkan screenshot, tombol Download PNG dan Copy.

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2000);
}

function fmtSize(bytes) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

(async () => {
  const id = decodeURIComponent(location.hash.slice(1));
  const entry = id ? await shotGet(id).catch(() => null) : null;

  if (!entry) {
    $('title').textContent = 'Screenshot not found';
    $('shots').innerHTML = '<p class="empty">This screenshot has expired or was already cleaned up. Click the extension icon to take a new one.</p>';
    return;
  }

  const parts = entry.parts;
  const urls = parts.map((b) => URL.createObjectURL(b));
  let host = '';
  try { host = new URL(entry.url).host; } catch {}

  document.title = `${entry.title || 'Screenshot'} · screenshot.in`;
  $('title').textContent = entry.title || 'Screenshot';
  const size = parts.reduce((n, b) => n + b.size, 0);
  $('info').textContent = [host, `${entry.width} × ${entry.height} px`, fmtSize(size), parts.length > 1 ? `${parts.length} parts` : '']
    .filter(Boolean)
    .join(' · ');

  for (const url of urls) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = entry.title || 'Screenshot';
    $('shots').appendChild(img);
  }

  const download = $('download');
  download.disabled = false;
  download.textContent = parts.length > 1 ? `Download ${parts.length} PNGs` : 'Download PNG';
  download.addEventListener('click', () => {
    urls.forEach((url, i) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = parts.length > 1 ? `${entry.name}-${i + 1}.png` : `${entry.name}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
  });

  const copy = $('copy');
  if (parts.length === 1 && navigator.clipboard && window.ClipboardItem) {
    copy.disabled = false;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': parts[0] })]);
        toast('Copied to clipboard');
      } catch (err) {
        console.error(err);
        toast('Copy failed, use Download instead');
      }
    });
  } else if (parts.length > 1) {
    copy.title = 'Too long to copy as one image. Use Download.';
  }

  // Ctrl/Cmd+S = download
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      download.click();
    }
  });

  shotCleanup(id).catch(() => {});
})();
