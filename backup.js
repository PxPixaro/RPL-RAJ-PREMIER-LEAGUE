/* Local safety net, no internet needed: extra copies of the score inside the phone.
   1. a second copy in IndexedDB (separate from the page's main storage)
   2. snapshots at every over, wicket and innings, to go back to an earlier moment
   3. a backup file that can be downloaded and loaded on any phone */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const KEYS = ['rplTeams', 'rplState', 'rplSeries', 'rplConfig'];
  const MAX_SNAPSHOTS = 40;
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- the phone's second storage ---------- */
  let dbPromise;
  function db() {
    dbPromise = dbPromise || new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no indexedDB'));
      const open = indexedDB.open('rplBackup', 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore('snaps', { keyPath: 'id', autoIncrement: true });
        open.result.createObjectStore('meta');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    return dbPromise;
  }
  const run = (store, mode, work) => db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const out = work(t.objectStore(store));
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
  }));

  function collect() {
    const data = {};
    KEYS.forEach(k => { data[k] = read(k, null); });
    if (data.rplState) data.rplState = { ...data.rplState, history: [] }; /* undo history is large and not needed */
    return data;
  }
  const hasMatches = d => !!(d && ((d.rplState && d.rplState.data) || (d.rplSeries && d.rplSeries.length)));

  /* Refuses anything that is not RPL data, so a wrong file cannot break the app. */
  function valid(d) {
    if (!d || typeof d !== 'object') return false;
    if (d.rplState != null && !(Array.isArray(d.rplState.data) && d.rplState.data.length === 2)) return false;
    if (d.rplSeries != null && !Array.isArray(d.rplSeries)) return false;
    if (d.rplTeams != null && !Array.isArray(d.rplTeams)) return false;
    return true;
  }

  function apply(data) {
    KEYS.forEach(k => {
      if (data[k] === undefined || (k === 'rplTeams' && !data[k])) return;
      localStorage.setItem(k, JSON.stringify(data[k]));
    });
    /* if a Google Sheet is linked, the restored score should go there too */
    const link = read('rplSheet', null);
    if (link) { link.dirty = true; localStorage.setItem('rplSheet', JSON.stringify(link)); }
    location.reload();
  }

  /* ---------- snapshots ---------- */
  let lastKey = '';
  let lastAt = 0;
  let timer;

  async function snapshot(label, force) {
    const info = window.rplSummary ? window.rplSummary() : { label: '', key: '' };
    const data = collect();
    if (!hasMatches(data) && !force) return;
    await run('meta', 'readwrite', s => s.put({ at: Date.now(), label: info.label, data }, 'latest'));
    const now = Date.now();
    if (!force && info.key === lastKey && now - lastAt < 5 * 60 * 1000) return;
    lastKey = info.key;
    lastAt = now;
    await run('snaps', 'readwrite', s => s.add({ at: now, label: label || info.label, key: info.key, data }));
    await prune();
    renderList();
  }

  async function prune() {
    const all = await listSnapshots();
    const old = all.slice(MAX_SNAPSHOTS);
    if (old.length) await run('snaps', 'readwrite', s => { old.forEach(o => s.delete(o.id)); });
  }

  const listSnapshots = () => run('snaps', 'readonly', s => s.getAll()).then(all => (all || []).sort((a, b) => b.at - a.at));

  /* used by the Sheet merge, so nothing is lost if the merge picked the wrong side */
  window.rplSnapshotData = async (label, data) => {
    await run('snaps', 'readwrite', s => s.add({ at: Date.now(), label, key: 'merge', data }));
    await prune();
    renderList();
  };

  window.addEventListener('rpl-saved', () => {
    clearTimeout(timer);
    timer = setTimeout(() => snapshot().catch(() => {}), 1000);
  });

  /* every 10 seconds the second copy is refreshed, so it is never far behind */
  let lastCopy = '';
  async function keepCopy() {
    const data = collect();
    if (!hasMatches(data)) return;
    const text = JSON.stringify(data);
    if (text !== lastCopy) {
      await run('meta', 'readwrite', s => s.put({ at: Date.now(), label: window.rplSummary ? window.rplSummary().label : '', data }, 'latest'));
      lastCopy = text;
    }
    lastSaved = new Date().toLocaleTimeString();
    status();
  }
  let lastSaved = '';
  setInterval(() => keepCopy().catch(() => {}), 10000);

  /* ---------- screen ---------- */
  const when = t => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  async function renderList() {
    const box = $('backupList');
    if (!box) return;
    try {
      const snaps = (await listSnapshots()).slice(0, 12);
      box.innerHTML = snaps.length
        ? snaps.map(s => `<div class="snap"><span><b>${esc(s.label || 'Backup')}</b><small>${when(s.at)}</small></span><button type="button" class="btn" data-snap="${s.id}">Restore</button></div>`).join('')
        : '<p class="muted">Abhi koi session save nahi hua. Match shuru hote hi apne aap banne lagenge.</p>';
    } catch (e) {
      box.innerHTML = '<p class="muted">Is browser me extra backup nahi ban sakta (private mode?). Backup file download zaroor karein.</p>';
    }
  }

  function status() {
    const parts = ['Auto-save chalu ✓ (har 10 sec)'];
    if (lastSaved) parts.push('Last: ' + lastSaved);
    parts.push(navigator.onLine ? 'Internet: hai' : 'Internet: nahi (data phone me save ho raha hai)');
    if (navigator.serviceWorker && navigator.serviceWorker.controller) parts.push('Offline khulne ke liye taiyar ✓');
    $('backupStatus').textContent = parts.join(' • ');
    $('backupStatus').className = 'sheet-status ' + (navigator.onLine ? 'ok' : 'bad');
  }

  /* replacing the saved score can wipe finished innings, so it needs the password */
  const allowed = why => !window.rplNeedsPassword || !window.rplNeedsPassword() || window.rplAskPassword(why);

  async function restoreSnapshot(id) {
    const snaps = await listSnapshots();
    const snap = snaps.find(s => String(s.id) === String(id));
    if (!snap) return;
    if (!(await allowed('Purane session par wapas jane ke liye password daalein.'))) return;
    if (!confirm(`"${snap.label}" (${when(snap.at)}) par wapas jayein? Abhi wala score is se pehle save ho jayega.`)) return;
    await snapshot('Restore se pehle', true);
    apply(snap.data);
  }

  function download() {
    const body = JSON.stringify({ app: 'rpl', saved: new Date().toISOString(), data: collect() });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    const d = new Date(), p = n => String(n).padStart(2, '0');
    a.download = `RPL-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  async function importFile(file) {
    if (!file) return;
    let parsed;
    try { parsed = JSON.parse(await file.text()); } catch (e) { parsed = null; }
    if (!parsed || parsed.app !== 'rpl' || !valid(parsed.data)) return alert('Ye RPL ki backup file nahi lag rahi.');
    if (!(await allowed('File se restore karne ke liye password daalein.'))) return;
    if (!confirm('Is file ka data aa jayega. Abhi wala score pehle save ho jayega. Theek hai?')) return;
    await snapshot('File restore se pehle', true).catch(() => {});
    apply(parsed.data);
  }

  /* Browser data was wiped but the second copy survived: offer to bring everything back. */
  async function offerRecovery() {
    if (KEYS.some(k => localStorage.getItem(k) !== null)) return;
    const latest = await run('meta', 'readonly', s => s.get('latest'));
    if (!latest || !hasMatches(latest.data) || !valid(latest.data)) return;
    const bar = document.createElement('div');
    bar.className = 'notice glass recover';
    bar.innerHTML = `<span>Pichhla data mila: <b>${esc(latest.label || 'match')}</b> (${when(latest.at)})</span><button type="button" class="btn primary">Wapas laayein</button><button type="button" class="btn">Nahi</button>`;
    bar.querySelector('.primary').addEventListener('click', () => apply(latest.data));
    bar.lastElementChild.addEventListener('click', () => bar.remove());
    document.querySelector('main').prepend(bar);
  }

  document.addEventListener('click', e => {
    const snap = e.target.closest('[data-snap]');
    if (snap) restoreSnapshot(snap.dataset.snap);
    if (e.target.closest('[data-tab="setup"],[data-act="go-setup"]')) setTimeout(() => { renderList(); status(); }, 50);
  });
  $('backupDownload').addEventListener('click', download);
  $('backupFile').addEventListener('change', e => { importFile(e.target.files[0]); e.target.value = ''; });
  window.addEventListener('online', status);
  window.addEventListener('offline', status);

  /* asks the browser not to throw this data away when the phone is short of space */
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  status();
  renderList();
  listSnapshots().then(all => { if (all[0]) { lastKey = all[0].key || ''; lastAt = all[0].at; } }).catch(() => {});
  /* after a restore the page reopens without saving, so refresh the second copy right away */
  run('meta', 'readwrite', st => { const d = collect(); if (hasMatches(d)) st.put({ at: Date.now(), label: window.rplSummary ? window.rplSummary().label : '', data: d }, 'latest'); }).catch(() => {});
  offerRecovery().catch(() => {});
  if (navigator.serviceWorker) navigator.serviceWorker.ready.then(status).catch(() => {});
})();
