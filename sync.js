/* Google Sheet backup. The score is always saved on the phone first; this copies it to the sheet.
   The sheet link and password are typed in by the owner and stay on this device only. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const DATA_KEYS = ['rplTeams', 'rplState', 'rplSeries', 'rplConfig'];

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  /* link: {url, password, rev (last sheet version seen), dirty (changes not sent yet)} */
  let link = read('rplSheet', null);
  let ready = false;      /* true once we know the sheet is not ahead of us */
  let conflict = false;
  let busy = false;
  let changes = 0;
  let timer;

  const keep = () => link ? localStorage.setItem('rplSheet', JSON.stringify(link)) : localStorage.removeItem('rplSheet');

  async function call(body, target) {
    const to = target || link;
    /* a plain-text body avoids a CORS pre-check that Apps Script cannot answer */
    const res = await fetch(to.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, password: to.password })
    });
    if (!res.ok) throw new Error('http');
    return res.json();
  }

  function localData() {
    const data = {};
    DATA_KEYS.forEach(k => { data[k] = read(k, null); });
    if (data.rplState) data.rplState = { ...data.rplState, history: [] }; /* undo history is too big to send */
    return data;
  }

  const hasMatches = d => !!(d && (d.rplState || (d.rplSeries && d.rplSeries.length)));

  /* Put the sheet's data on this device and reopen the app where it left off. */
  function applyRemote(remote) {
    DATA_KEYS.forEach(k => {
      if (remote.data[k] !== undefined && !(k === 'rplTeams' && !remote.data[k])) localStorage.setItem(k, JSON.stringify(remote.data[k]));
    });
    link.rev = remote.rev;
    link.dirty = false;
    keep();
    location.reload();
  }

  const MESSAGES = {
    password: 'Password galat hai',
    'set-password': 'Apps Script me CHANGE-ME ki jagah apna password likhein, phir dobara deploy karein'
  };

  function status(text, kind) {
    $('sheetStatus').textContent = text;
    $('sheetStatus').className = 'sheet-status ' + (kind || '');
    const badge = $('syncBadge');
    badge.hidden = !link;
    badge.textContent = kind === 'ok' ? '☁ Sheet ✓' : kind === 'bad' ? '☁ Sheet ⚠' : '☁ Sheet …';
    badge.className = 'sync-badge ' + (kind || '');
  }

  function draw() {
    $('sheetForm').hidden = !!link;
    $('sheetLinked').hidden = !link;
    $('sheetConflict').hidden = !conflict;
    if (!link) status('Abhi connected nahi hai', '');
  }

  /* How far a match has got: a finished match beats any unfinished one, then the number of balls. */
  const progress = s => (s.complete ? 1e6 : 0) + (s.data || []).reduce((t, i) => t + (i.balls || 0), 0);
  const stamp = s => Number(String(s.id || '').slice(1)) || 0;

  /* Chooses the live match: the same match -> the one that is further on; different matches -> the newer one. */
  function pickMatch(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.id && a.id === b.id) return progress(a) >= progress(b) ? a : b;
    return stamp(a) >= stamp(b) ? a : b;
  }

  /* Every finished match from both sides is kept (a match is the same match if its id matches). */
  function mergeSeries(remote, local) {
    const seen = new Set(), out = [];
    [...(remote || []), ...(local || [])].forEach(m => {
      const key = m.id || m.date + '|' + m.teams;
      if (!seen.has(key)) { seen.add(key); out.push(m); }
    });
    return out;
  }

  function merged(local, remote) {
    return {
      rplTeams: local.rplTeams || remote.rplTeams || null,
      rplConfig: local.rplConfig || remote.rplConfig || null,
      rplSeries: mergeSeries(remote.rplSeries, local.rplSeries),
      rplState: pickMatch(local.rplState, remote.rplState) || null
    };
  }

  /* Both this device and the sheet changed: combine them, keep a copy of each, and send the result. */
  async function showConflict() {
    conflict = true;
    draw();
    status('Dono jagah ka data mil raha hai (merge)…', '');
    try {
      const remote = await call({ action: 'load' });
      if (!remote.ok) throw new Error(remote.error);
      if (!remote.data) { conflict = false; link.rev = remote.rev; link.dirty = true; return push(true); }
      const local = localData();
      if (window.rplSnapshotData) {
        await window.rplSnapshotData('Merge se pehle (is phone ka)', local).catch(() => {});
        await window.rplSnapshotData('Merge se pehle (Sheet ka)', remote.data).catch(() => {});
      }
      const result = merged(local, remote.data);
      DATA_KEYS.forEach(k => localStorage.setItem(k, JSON.stringify(result[k])));
      link.rev = remote.rev;
      link.dirty = true;
      conflict = false;
      keep();
      await push(true);
      if (!link.dirty) location.reload(); /* reopen with the merged data */
    } catch (e) {
      conflict = true;
      draw();
      status('Merge nahi ho paya (internet?). Data phone me safe hai. Neeche se khud chunein.', 'bad');
    }
  }

  async function push(force) {
    if (!link || busy || (!force && (!ready || conflict || !link.dirty))) return;
    busy = true;
    const sent = changes;
    status('Sheet me save ho raha hai…', '');
    try {
      const out = await call({ action: 'save', rev: link.rev, force: !!force, data: localData(), rows: window.rplSheetRows ? window.rplSheetRows() : null });
      if (out.ok) {
        link.rev = out.rev;
        link.dirty = changes !== sent;
        conflict = false;
        ready = true;
        keep();
        draw();
        status('Sheet me save ho gaya • ' + new Date().toLocaleTimeString(), 'ok');
      } else if (out.error === 'conflict') { busy = false; return showConflict(); }
      else status(MESSAGES[out.error] || 'Sheet me save nahi hua', 'bad');
    } catch (e) {
      status('Internet / Sheet nahi mil raha. Data phone me safe hai, net aate hi bhej diya jayega.', 'bad');
    }
    busy = false;
    if (link && link.dirty && changes !== sent) later();
  }

  function later(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => (ready ? push() : check()), ms || 3000);
  }

  /* On opening the app: continue from the sheet if it is ahead of this device. */
  async function check() {
    if (!link) return;
    status('Sheet check ho rahi hai…', '');
    try {
      const remote = await call({ action: 'load' });
      if (!remote.ok) { status(MESSAGES[remote.error] || 'Sheet se data nahi mila', 'bad'); return; }
      if (remote.data && remote.rev !== link.rev) {
        if (link.dirty) showConflict(); else applyRemote(remote);
        return;
      }
      ready = true;
      if (!remote.data) link.dirty = true;
      if (link.dirty) push(); else status('Sheet se connected', 'ok');
    } catch (e) {
      status('Internet / Sheet nahi mil raha. Data phone me safe hai.', 'bad');
    }
  }

  async function connect() {
    const url = $('sheetUrl').value.trim();
    const password = $('sheetPassword').value;
    const valid = /^https:\/\/script\.google\.com\/.+\/exec$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url);
    if (!valid) return status('Web app ka link daalein. Wo /exec par khatam hota hai.', 'bad');
    if (!password) return status('Password daalein', 'bad');
    status('Connect ho raha hai…', '');
    try {
      const remote = await call({ action: 'load' }, { url, password });
      if (!remote.ok) return status(MESSAGES[remote.error] || 'Connect nahi hua', 'bad');
      link = { url, password, rev: remote.rev, dirty: false };
      $('sheetPassword').value = '';
      if (hasMatches(remote.data)) {
        /* an empty phone simply takes the sheet's data; otherwise the owner decides */
        if (!hasMatches(localData())) return applyRemote(remote);
        keep();
        link.dirty = true;
        return showConflict();
      }
      link.dirty = true;
      ready = true;
      keep();
      draw();
      push();
    } catch (e) {
      status('Connect nahi hua. Link sahi hai? Deploy me "Anyone" chuna tha?', 'bad');
    }
  }

  const allowed = why => !window.rplNeedsPassword || !window.rplNeedsPassword() || window.rplAskPassword(why);

  async function takeSheet() {
    if (!(await allowed('Sheet ka data lene ke liye password daalein.'))) return;
    if (!confirm('Is phone ka data hat kar Sheet wala data aa jayega. Theek hai?')) return;
    try {
      const remote = await call({ action: 'load' });
      if (remote.ok && remote.data) applyRemote(remote);
      else status(MESSAGES[remote.error] || 'Sheet khali hai', 'bad');
    } catch (e) { status('Sheet nahi mil raha', 'bad'); }
  }

  $('sheetConnect').addEventListener('click', connect);
  $('sheetTake').addEventListener('click', takeSheet);
  $('sheetSend').addEventListener('click', async () => {
    if (!(await allowed('Sheet me data bhejne ke liye password daalein.'))) return;
    if (confirm('Sheet ka data hat kar is phone wala data chala jayega. Theek hai?')) push(true);
  });
  $('sheetNow').addEventListener('click', () => { if (link) { link.dirty = true; ready ? push() : check(); } });
  $('sheetOff').addEventListener('click', () => {
    if (!confirm('Google Sheet se disconnect karein? Data phone aur Sheet dono me rahega.')) return;
    link = null;
    ready = conflict = false;
    keep();
    draw();
  });

  /* every 10 seconds: send anything not sent yet, or try to reconnect */
  setInterval(() => {
    if (!link || busy || conflict || !navigator.onLine) return;
    if (!ready) check();
    else if (link.dirty) push();
    else status('Sheet up to date ✓ (har 10 sec) • ' + new Date().toLocaleTimeString(), 'ok');
  }, 10000);

  window.addEventListener('rpl-saved', () => {
    if (!link) return;
    changes++;
    if (!link.dirty) { link.dirty = true; keep(); }
    later(); /* only starts a timer, so scoring never waits for the sheet */
  });
  window.addEventListener('online', () => later(100));
  document.addEventListener('visibilitychange', () => { if (document.hidden && ready) push(); });

  draw();
  check();
})();
