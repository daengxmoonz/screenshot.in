// Popup: begitu dibuka langsung mulai screenshot, lalu tampilkan progresnya.
// Popup tidak ikut terfoto karena berada di luar halaman.
//
// Background hanya melapor tiap satu layar selesai (kira-kira tiap 0,6 detik).
// Supaya bar tidak loncat-loncat, bar terus maju pelan menuju layar berikutnya
// dan tidak pernah melewatinya sebelum laporan berikutnya datang.

const STEP_MS = 650; // perkiraan waktu satu layar (jeda capture + scroll)

const fill = document.getElementById('fill');
const track = document.getElementById('track');
const label = document.getElementById('label');
const pct = document.getElementById('pct');

let shown = 0;   // persen yang sedang ditampilkan
let from = 0;    // persen saat laporan terakhir
let to = 0;      // batas sampai laporan berikutnya
let since = performance.now();
let finished = false;

function onProgress(done, total) {
  total = Math.max(1, total);
  from = Math.max(shown, (done / total) * 100);
  to = Math.min(100, ((done + 1) / total) * 100);
  since = performance.now();
  if (done >= total) finish();
}

function finish() {
  finished = true;
  track.classList.add('done');
  pct.textContent = '100%';
  label.textContent = 'Stitching it together…';
}

function tick(now) {
  if (!finished) {
    // maju dengan kecepatan rata menuju batas, tahan di 98% langkah sampai laporan berikutnya datang
    const t = Math.min(1, (now - since) / STEP_MS);
    const target = from + (to - from) * 0.98 * t;
    shown = Math.max(shown, target);
    fill.style.width = `${shown}%`;
    pct.textContent = `${Math.floor(shown)}%`;
    requestAnimationFrame(tick);
  }
}
requestAnimationFrame(tick);

function fail(message) {
  finished = true;
  document.getElementById('status').classList.add('error');
  label.textContent = message;
  pct.textContent = '';
  track.hidden = true;
}

// Selama capture berjalan, link di popup dibuka di tab belakang supaya tab yang sedang difoto tetap di depan.
document.querySelectorAll('footer a').forEach((a) => {
  a.addEventListener('click', (e) => {
    if (finished) return;
    e.preventDefault();
    chrome.tabs.create({ url: a.href, active: false });
  });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'progress') onProgress(msg.done, msg.total);
  if (msg.type === 'error') fail(msg.message);
});

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^(https?|file):/.test(tab.url || '')) {
    fail("Chrome doesn't allow extensions to capture this page.");
    return;
  }
  const job = await chrome.runtime.sendMessage({ type: 'start', tab });
  if (job) onProgress(job.done, job.total);
})();
