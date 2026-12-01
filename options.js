// Pengaturan: tersimpan otomatis setiap kali diubah.

(async () => {
  const settings = await getSettings();
  for (const [key, value] of Object.entries(settings)) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = value;
    else el.value = value;
    el.addEventListener('change', async () => {
      await chrome.storage.sync.set({ [key]: el.type === 'checkbox' ? el.checked : el.value });
      toast('Saved');
    });
  }
})();
