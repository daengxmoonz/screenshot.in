// Riwayat: semua screenshot yang pernah diambil, bisa dipilih untuk diunduh atau dihapus.

const $ = (id) => document.getElementById(id);
let items = [];

function selected() {
  return [...document.querySelectorAll('.list input:checked')].map((c) => c.value);
}

function updateSelection() {
  const n = selected().length;
  $('count').textContent = `(${n} selected)`;
  $('dl').disabled = $('del').disabled = n === 0;
  $('all').checked = n > 0 && n === items.length;
  $('all').indeterminate = n > 0 && n < items.length;
}

function render() {
  const list = $('list');
  list.innerHTML = '';
  $('empty').hidden = items.length > 0;
  document.querySelector('.list-head').hidden = items.length === 0;
  const bytes = items.reduce((n, e) => n + entrySize(e), 0);
  $('total').textContent = items.length ? `${items.length} screenshot${items.length > 1 ? 's' : ''} · ${fmtSize(bytes)}` : '';

  for (const e of items) {
    const li = document.createElement('li');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = e.id;
    cb.addEventListener('change', updateSelection);

    const img = document.createElement('img');
    img.className = 'thumb';
    img.alt = '';
    img.loading = 'lazy';
    img.src = URL.createObjectURL(e.thumb || e.parts[0]);

    const main = document.createElement('div');
    main.className = 'item-main';
    const a = document.createElement('a');
    a.href = `result.html#${encodeURIComponent(e.id)}`;
    a.textContent = e.name;
    a.title = e.title || e.name;
    const url = document.createElement('div');
    url.className = 'url';
    url.textContent = e.url;
    main.append(a, url);

    const side = document.createElement('div');
    side.className = 'item-side';
    side.innerHTML = `<span>${fmtSize(entrySize(e))}</span><span>${fmtDate(e.created)}</span>`;

    li.append(cb, img, main, side);
    list.appendChild(li);
  }
  updateSelection();
}

(async () => {
  items = await shotList();
  render();

  $('all').addEventListener('change', (ev) => {
    document.querySelectorAll('.list input').forEach((c) => (c.checked = ev.target.checked));
    updateSelection();
  });

  $('dl').addEventListener('click', async () => {
    const settings = await getSettings();
    for (const id of selected()) {
      const e = items.find((x) => x.id === id);
      if (e) await downloadImages(e, settings.format);
    }
  });

  $('del').addEventListener('click', async () => {
    const ids = selected();
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} screenshot${ids.length > 1 ? 's' : ''}? This cannot be undone.`)) return;
    for (const id of ids) await shotDelete(id);
    items = items.filter((e) => !ids.includes(e.id));
    render();
    toast('Deleted');
  });
})();
