// Popup: begitu dibuka langsung mulai screenshot, lalu tampilkan progresnya.
// Popup tidak ikut terfoto karena berada di luar halaman.

const SEGMENTS = 16;
const bar = document.getElementById('bar');
const status = document.getElementById('status');

for (let i = 0; i < SEGMENTS; i++) bar.appendChild(document.createElement('span'));

function show(done, total) {
  const filled = Math.round((done / Math.max(1, total)) * SEGMENTS);
  [...bar.children].forEach((s, i) => {
    s.className = i < filled ? 'on' : i === filled ? 'next' : '';
  });
  if (done >= total) {
    bar.classList.add('done');
    status.textContent = 'Stitching it together…';
  }
}

function fail(message) {
  status.textContent = message;
  status.classList.add('error');
  bar.hidden = true;
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'progress') show(msg.done, msg.total);
  if (msg.type === 'error') fail(msg.message);
});

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^(https?|file):/.test(tab.url || '')) {
    fail("Chrome doesn't allow extensions to capture this page.");
    return;
  }
  const job = await chrome.runtime.sendMessage({ type: 'start', tab });
  if (job) show(job.done, job.total);
})();
