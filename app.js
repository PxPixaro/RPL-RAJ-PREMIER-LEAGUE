/* RPL screen code: saving, drawing the pages, buttons, PDF. Rules live in engine.js */
(function () {
  'use strict';
  const R = window.RPL;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- saved data ---------- */
  const GROUP_LOGO = 'assets/web/group.webp';
  const DEFAULT_TEAMS = [
    { name: 'RAJ KINGS XI', color: '#e5261f', logo: 'assets/web/kings.webp?v=4' },
    { name: 'RAJ ROYALS XI', color: '#0e8f9c', logo: 'assets/web/royals.webp?v=4' },
    { name: 'RAJ STRIKERS XI', color: '#d99a00', logo: 'assets/web/strikers.webp?v=4' },
    { name: 'RAJ SUPER XI', color: '#0066b3', logo: 'assets/web/super.webp?v=4' },
    { name: 'RAJ LEGENDS XI', color: '#7c3aed', logo: 'assets/web/legends.webp?v=4' },
    { name: 'RAJ LEGENDS ELITE XI', color: '#16408f', logo: 'assets/web/elite.webp?v=4' }
  ];
  /* 16 per team: 1-11 play (green), 12th (orange), 13-16 bench (red) */
  const SQUAD = 16, XI = 11;
  const ROLES = ['Batsman', 'Bowler', 'All Rounder', 'Wicket Keeper'];
  const ROLE_HI = { Batsman: 'Batsman', Bowler: 'Bowler', 'All Rounder': 'All Rounder', 'Wicket Keeper': 'Wicket Keeper' };
  const defaultPlayers = () => Array.from({ length: SQUAD }, (_, i) => 'Player ' + (i + 1));
  const defaultMeta = () => Array.from({ length: SQUAD }, () => ({ role: 'Batsman', post: '', sub: false }));
  const zone = s => (s < XI ? 'g' : s === XI ? 'o' : 'r');

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; }
  }
  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      if (key !== 'rplPrefs') window.dispatchEvent(new Event('rpl-saved')); /* picked up by sync.js */
      return true;
    }
    catch (e) { toast('Browser की storage भर गई है, data save नहीं हुआ।'); return false; }
  }

  const savedTeams = read('rplTeams', []);
  const teams = DEFAULT_TEAMS.map((d, i) => {
    const s = savedTeams[i] || {};
    /* an uploaded logo is stored as a data: URL */
    const uploaded = typeof s.img === 'string' && s.img.startsWith('data:') ? s.img : null;
    /* data saved before the 16-player squad had only 11 names */
    const players = defaultPlayers().map((fallback, x) => (s.players && s.players[x]) || fallback);
    const meta = defaultMeta().map((fallback, x) => ({ ...fallback, ...((s.meta && s.meta[x]) || {}) }));
    return { name: s.name || d.name, color: d.color, img: uploaded || d.logo, players, meta };
  });
  let config = read('rplConfig', { season: 'RPL-7', year: String(new Date().getFullYear()) });
  let prefs = { autoBowler: true, autoBatter: true, ...read('rplPrefs', {}) };
  let series = read('rplSeries', []);

  let match = read('rplState', null);
  if (match && match.data && match.data.length === 2) {
    match.data.forEach(R.upgradeInnings);
    match.history = match.history || [];
    match.id = match.id || 'm' + Date.now();
    match.complete = !!match.complete;
    /* the old version created an empty match on first visit */
    if (!match.data.some(i => i.started)) match = null;
  } else match = null;

  const teamName = i => teams[i]?.name || 'Team';

  /* the eleven who play and the 12th player (shown in orange), with their roles and marks */
  const eleven = t => teams[t].players.slice(0, XI + 1).map((name, x) => ({ name, ...teams[t].meta[x], twelfth: x === XI }));

  /* a match that was already running before the 12th player was added to the lists */
  if (match && !match.complete) {
    [match.data[0].bat, match.data[0].bowl].forEach(team => {
      const list = match.data.find(i => i.bat === team).bats;
      const twelfth = eleven(team)[XI];
      if (!list.some(p => p.twelfth || p.name === twelfth.name)) R.addPlayer(match, team, twelfth);
    });
  }

  /* small badges: C, VC, WK and SUB (came in by swipe) */
  const tags = p => [
    p.post === 'C' ? '<span class="tag c">C</span>' : '',
    p.post === 'VC' ? '<span class="tag vc">VC</span>' : '',
    p.role === 'Wicket Keeper' ? '<span class="tag wk">WK</span>' : '',
    p.sub ? '<span class="tag sub">SUB</span>' : '',
    p.twelfth ? '<span class="tag sub">12th</span>' : ''
  ].join('');
  /* same marks as plain text, for drop-downs */
  const plain = p => p.name + (p.post === 'C' ? ' (C)' : p.post === 'VC' ? ' (VC)' : '') + (p.role === 'Wicket Keeper' ? ' †' : '') + (p.sub ? ' [SUB]' : '') + (p.twelfth ? ' (12th)' : '');

  function save() {
    write('rplState', match);
    write('rplSeries', series);
    write('rplConfig', config);
  }

  /* A finished match is kept in the series once; Undo takes it out again. */
  function syncSeries() {
    if (!match) return;
    const at = series.findIndex(s => s.id === match.id);
    if (!match.complete) { if (at >= 0) series.splice(at, 1); return; }
    const pom = R.playerOfMatch(match, teamName);
    const entry = {
      id: match.id,
      stage: match.stage || 'league',
      toss: match.toss,
      season: config.season,
      tieWinner: at >= 0 ? series[at].tieWinner : undefined,
      overs: match.overs,
      note: match.note,
      date: at >= 0 ? series[at].date : new Date().toLocaleString(),
      teams: `${teamName(match.data[0].bat)} vs ${teamName(match.data[1].bat)}`,
      score: match.data.map(i => `${i.r}/${i.w}`).join(' & '),
      winner: R.resultText(match, teamName),
      mom: pom ? `${pom.name} (${pom.team})` : '-',
      data: JSON.parse(JSON.stringify(match.data))
    };
    if (at >= 0) series[at] = entry; else series.push(entry);
  }

  /* ---------- password lock for finished innings ---------- */
  /* Only a fingerprint (SHA-256) of the password is kept in the code, never the password itself.
     This keeps honest mistakes out; anyone who knows web tools can still get around it. */
  const LOCK_HASH = 'c124b24bd584ee64c341c2d69d47859f14858ac10249ecade17a0c272050ea24';
  function sha256(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    const primes = [];
    for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n);
    const frac = x => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
    const K = primes.map(p => frac(Math.cbrt(p)));
    const H = primes.slice(0, 8).map(p => frac(Math.sqrt(p)));
    const bits = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let s = 56; s >= 0; s -= 8) bytes.push(s >= 32 ? Math.floor(bits / 4294967296) >>> (s - 32) & 255 : bits >>> s & 255);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      const w = [];
      for (let i = 0; i < 16; i++) w[i] = (bytes[o + 4 * i] << 24) | (bytes[o + 4 * i + 1] << 16) | (bytes[o + 4 * i + 2] << 8) | bytes[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
    }
    return H.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }

  let unlockedUntil = 0;
  /* Asks for the password. Once it is right, the next 2 minutes need no second question. */
  function askPassword(why) {
    if (Date.now() < unlockedUntil) return Promise.resolve(true);
    return new Promise(resolve => {
      const box = $('pwModal'), input = $('pwInput');
      $('pwWhy').textContent = why;
      $('pwError').hidden = true;
      input.value = '';
      box.hidden = false;
      input.focus();
      const done = ok => {
        box.hidden = true;
        $('pwOk').onclick = $('pwCancel').onclick = input.onkeydown = null;
        resolve(ok);
      };
      const check = () => {
        if (sha256(input.value) === LOCK_HASH) { unlockedUntil = Date.now() + 120000; done(true); }
        else { $('pwError').hidden = false; input.select(); }
      };
      $('pwOk').onclick = check;
      $('pwCancel').onclick = () => done(false);
      input.onkeydown = e => { if (e.key === 'Enter') check(); else if (e.key === 'Escape') done(false); };
    });
  }
  /* finished innings or saved matches exist -> changing them needs the password */
  window.rplAskPassword = askPassword;
  window.rplNeedsPassword = () => !!(match && match.data.some(i => i.done)) || series.length > 0;

  /* ---------- tournament stages ---------- */
  const STAGES = { league: 'League Match', sf1: 'Semi Final 1', sf2: 'Semi Final 2', final: 'Grand Final', legends: 'Legends Grand Final' };
  /* The two Legends teams play one direct Grand Final, kept apart from the four-team tournament. */
  const LEGENDS = [4, 5];
  const mainSeries = () => series.filter(m => m.stage !== 'legends');
  const stageMatch = stage => [...series].reverse().find(m => m.stage === stage);
  const winnerOf = stage => { const m = stageMatch(stage); return m ? R.matchWinner(m) : null; };
  const nextStage = () => (!stageMatch('sf1') ? 'sf1' : !stageMatch('sf2') ? 'sf2' : !stageMatch('final') ? 'final' : 'league');

  /* picks the teams that belong to the chosen stage */
  function fillStageTeams() {
    const stage = $('stage').value;
    let pair = null;
    if (stage === 'legends') pair = LEGENDS;
    else if (stage === 'sf1' && (LEGENDS.includes(+$('teamA').value) || LEGENDS.includes(+$('teamB').value))) pair = [0, 1];
    else if (stage === 'final') {
      const a = winnerOf('sf1'), b = winnerOf('sf2');
      if (a !== null && b !== null && a !== b) pair = [a, b];
    } else if (stage === 'sf2' && stageMatch('sf1')) {
      const used = stageMatch('sf1').data.map(i => i.bat);
      const rest = [0, 1, 2, 3].filter(t => !used.includes(t));
      if (rest.length === 2) pair = rest;
    }
    if (pair) { $('teamA').value = pair[0]; $('teamB').value = pair[1]; }
  }

  /* ---------- small UI helpers ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  let tabName = 'setup';
  function showTab(name) {
    tabName = name;
    document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== 'tab-' + name; });
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    if (name === 'teams') renderTeamEditor();
    if (name === 'setup') renderSetup();
    render();
    window.scrollTo(0, 0);
  }

  const logo = (t, cls) => `<img class="${cls}" src="${esc(teams[t].img)}" alt="" decoding="async">`;

  /* ---------- setup ---------- */
  function renderSetup() {
    renderPosters();
    const options = teams.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('');
    const a = match ? match.teamA : 0, b = match ? match.teamB : 1;
    $('teamA').innerHTML = options;
    $('teamB').innerHTML = options;
    $('teamA').value = a;
    $('teamB').value = b;
    $('season').innerHTML = Array.from({ length: 12 }, (_, i) => `<option>RPL-${i + 1}</option>`).join('');
    $('season').value = config.season;
    $('year').value = config.year;
    $('overs').value = match && !match.complete ? match.overs : 10;
    $('note').value = match?.note || '';
    $('stage').innerHTML = Object.entries(STAGES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    $('stage').value = match && !match.complete ? match.stage || 'league' : nextStage();
    if (!match || match.complete) fillStageTeams();
  }
  /* posters with names: the four tournament teams, and the two Legends teams apart */
  function renderPosters() {
    const card = i => `<figure class="team-poster shine" style="--team:${teams[i].color}; --d:${i * 0.45}s">
      <div><img src="${esc(teams[i].img.replace('assets/web/', 'assets/web/thumb-'))}" alt="${esc(teams[i].name)}" width="330" height="466" decoding="async"></div>
      <figcaption>${esc(teams[i].name)}</figcaption></figure>`;
    $('teamsTitle').textContent = `${config.season} Teams`;
    $('posterTeams').innerHTML = [0, 1, 2, 3].map(card).join('');
    $('posterLegends').innerHTML = LEGENDS.map(card).join('');
  }


  /* Start: first the toss, then the match is made. */
  let toss = null; /* {a, b, winner, choice} while the toss box is open */

  function startMatch() {
    const a = +$('teamA').value, b = +$('teamB').value;
    if (a === b) return toast('दो अलग teams चुनें');
    const overs = Math.floor(+$('overs').value);
    if (!(overs >= 1 && overs <= 50)) return toast('Overs 1 से 50 के बीच लिखें');
    if (match && !match.complete && match.data[0].balls > 0 && !confirm('चालू मैच हट जाएगा। नया मैच शुरू करें?')) return;
    toss = { a, b, overs, winner: null, choice: null };
    drawToss();
    $('tossModal').hidden = false;
  }

  function drawToss() {
    const option = (key, value, label) => `<button type="button" data-toss-${key}="${value}" class="${toss[key === 'team' ? 'winner' : 'choice'] === value ? 'selected' : ''}">${esc(label)}</button>`;
    $('tossTeams').innerHTML = option('team', toss.a, teamName(toss.a)) + option('team', toss.b, teamName(toss.b));
    $('tossChoice').innerHTML = option('choice', 'bat', '🏏 Batting') + option('choice', 'bowl', '🎯 Bowling');
    $('tossSummary').textContent = toss.winner !== null && toss.choice ? tossText({ winner: toss.winner, choice: toss.choice }) : '';
  }

  function createMatch() {
    if (!toss) return;
    if (toss.winner === null || !toss.choice) return toast('Toss जीतने वाली team और Batting / Bowling चुनें');
    const { a, b, overs, winner, choice } = toss;
    const other = winner === a ? b : a;
    const first = choice === 'bat' ? winner : other, second = first === a ? b : a;
    config = { ...config, season: $('season').value, year: $('year').value };
    match = {
      id: 'm' + Date.now(), teamA: a, teamB: b, overs, note: $('note').value.trim(), stage: $('stage').value, toss: { winner, choice }, innings: 0, complete: false, history: [],
      data: [
        R.emptyInnings(first, second, eleven(first), eleven(second)),
        R.emptyInnings(second, first, eleven(second), eleven(first))
      ]
    };
    closeToss();
    save();
    showTab('score');
  }

  function closeToss() {
    toss = null;
    $('tossModal').hidden = true;
  }

  const tossText = t => (t ? `${teamName(t.winner)} ने toss जीता और पहले ${t.choice === 'bat' ? 'Batting' : 'Bowling'} चुनी` : '');

  /* who batted and who bowled, innings by innings */
  const inningsOrder = () => `<div class="order">${match.data.map((i, n) => `<div><small>${n ? '2nd' : '1st'} Innings</small><b>🏏 ${esc(teamName(i.bat))}</b><span>🎯 Bowling: ${esc(teamName(i.bowl))}</span></div>`).join('')}</div>`;

  /* ---------- live page ---------- */
  function renderHeader() {
    $('brandSub').textContent = `${config.season} • ${config.year} • Live Cricket Scorecard`;
  }

  function renderHero(i) {
    const second = match.innings === 1;
    const need = second ? Math.max(0, R.target(match) - i.r) : 0;
    const left = R.ballsLeft(match);
    const stats = [['CRR', R.runRate(i)]];
    if (second) stats.push(['Target', R.target(match)], ['RRR', left ? (need * 6 / left).toFixed(2) : '-']);
    else stats.push(['Projected', i.balls ? Math.round(i.r * match.overs * 6 / i.balls) : '-']);
    stats.push(['Extras', i.extras]);
    let line;
    if (match.complete) line = R.resultText(match, teamName);
    else if (second) line = `जीत के लिए ${need} run, ${left} ball बाकी`;
    else line = i.done ? 'पहली innings पूरी' : `पहली innings • ${R.plural(match.overs, 'over')} का मैच`;
    if (match.stage && match.stage !== 'league') line = STAGES[match.stage].toUpperCase() + ' • ' + line;

    $('scoreHero').style.setProperty('--team', teams[i.bat].color);
    $('scoreHero').innerHTML = `
      <div class="hero-top">
        ${logo(i.bat, 'hero-logo')}
        <div class="hero-team"><b>${esc(teamName(i.bat))}</b><span>vs ${esc(teamName(i.bowl))}</span></div>
        <span class="badge ${match.complete ? 'done' : i.done ? 'locked' : ''}">${match.complete ? 'RESULT' : i.done ? '🔒 INNINGS LOCKED' : '● LIVE'}</span>
      </div>
      <div class="hero-score">
        <strong>${i.r}<em>/${i.w}</em></strong>
        <span>${R.oversText(i.balls)} <small>/ ${match.overs} ov</small></span>
      </div>
      <p class="hero-line">${esc(line)}</p>
      ${match.toss ? `<p class="muted">🪙 ${esc(tossText(match.toss))}</p>` : ''}
      ${second ? `<p class="muted">${esc(teamName(match.data[0].bat))}: ${match.data[0].r}/${match.data[0].w} (${R.oversText(match.data[0].balls)})</p>` : ''}
      <div class="stat-row">${stats.map(s => `<div><small>${s[0]}</small><b>${s[1]}</b></div>`).join('')}</div>`;
  }

  const ballClass = l => l.includes('W') && !l.startsWith('Wd') || l.endsWith('+W') ? 'w' : l === '4' ? 'four' : l === '6' ? 'six' : /Wd|Nb|B|Lb/.test(l) ? 'ex' : '';
  const balls = list => list.map(l => `<span class="ball ${ballClass(l)}">${l}</span>`).join('');

  /* wickets and extras of an over, shown beside its runs */
  const overBadges = o => {
    const s = R.overStats(o);
    return (s.wickets ? `<em class="ov-w">${R.plural(s.wickets, 'wicket')}</em>` : '') + (s.extras ? `<em class="ov-x">Extra ${s.extras}</em>` : '');
  };

  const ordinal = n => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

  /* every wicket in order: score and over at which it fell */
  const outBatter = (i, f) => i.bats[f.x] && i.bats[f.x].name === f.name ? i.bats[f.x] : i.bats.find(p => p.out && p.name === f.name);

  function renderWicketLine(i) {
    $('wicketLine').innerHTML = i.fow.length ? `<div class="wicket-line"><h3>Wickets Timeline</h3><ol>${i.fow.map(f => {
      const p = outBatter(i, f);
      return `<li><em>${ordinal(f.w)} wicket</em><b>${f.r} run</b><span>पर • ${f.over} ov</span><p>${esc(f.name)}${p ? ` — <strong>${p.r} run</strong> (${p.b} ball)` : ''}</p></li>`;
    }).join('')}</ol></div>` : '';
  }

  function renderOver(i) {
    const o = i.overLog.at(-1);
    const live = o && !o.done ? o : null;
    const previous = i.overLog.filter(x => x.done).reverse(); /* every over, newest first */
    const box = (title, runs, list, cls, o) => `
      <div class="over-box ${cls}">
        <div class="over-box-head"><b>${title}</b><span class="over-total">${runs}${o ? overBadges(o) : ''}</span></div>
        <div class="balls">${list}</div>
      </div>`;
    $('thisOver').innerHTML =
      box(live ? `इस over • Over ${live.no} • ${esc(i.bowls[live.bowler].name)}` : 'इस over', live ? R.plural(live.runs, 'run') : '', live ? balls(live.balls) : '<span class="muted">नया over</span>', 'live', live) +
      previous.map(p => box(`Over ${p.no} • ${esc(i.bowls[p.bowler].name)}`, R.plural(p.runs, 'run'), balls(p.balls), 'old', p)).join('');
    fitOvers();
  }

  /* Show 3 overs (2 on a phone); the older ones are reached by scrolling inside this area. */
  function fitOvers() {
    const area = $('thisOver');
    const visible = window.matchMedia('(max-width: 820px)').matches ? 2 : 3;
    const last = area.children[visible - 1];
    const more = area.children.length > visible;
    area.classList.toggle('scrolls', more);
    area.style.maxHeight = more ? (last.offsetTop + last.offsetHeight + 8) + 'px' : '';
    area.scrollTop = 0;
  }

  /* Shown right after a wide / no ball: each tap on + adds one more run. */
  function renderExtraBar(i) {
    const e = i.lastExtra;
    $('extraBar').hidden = !e || i.done;
    if (!e || i.done) return;
    const name = e.type === 'wd' ? 'Wide' : 'No Ball';
    $('extraBar').innerHTML = `
      <span><b>${name}: ${e.runs + 1} run</b><small>और run मिले तो + दबाएँ</small></span>
      <button class="step" data-step="-1" aria-label="1 run कम करें" ${e.runs ? '' : 'disabled'}>−</button>
      <button class="step plus" data-step="1" aria-label="1 run जोड़ें" ${e.runs < 6 ? '' : 'disabled'}>＋</button>`;
  }

  /* Big, easy-to-read panel for whoever is doing commentary. */
  function renderCommentary(i) {
    const second = match.innings === 1;
    const left = R.ballsLeft(match);
    const need = second ? Math.max(0, R.target(match) - i.r) : 0;
    const tiles = [['Current Run Rate', R.runRate(i)]];
    if (second) tiles.push(['जीत के लिए', `${need} <small>(${left} ball)</small>`], ['Required RR', left ? (need * 6 / left).toFixed(2) : '-']);
    else tiles.push(['Projected Score', i.balls ? Math.round(i.r * match.overs * 6 / i.balls) : '-']);
    tiles.push(['Extras', i.extras]);

    const figure = (label, value) => `<div><b>${value}</b><small>${label}</small></div>`;
    const batter = x => {
      const p = i.bats[x], onStrike = x === i.striker;
      return `
      <div class="player ${onStrike ? 'striker' : ''}">
        <div class="player-head"><h4><button class="name-btn" data-change="${onStrike ? 'striker' : 'non'}" title="Batsman बदलें">${esc(p.name)} ✎</button>${tags(p)}</h4><span>${onStrike ? '🏏 STRIKE पर' : 'दूसरे छोर पर'}</span></div>
        <div class="figures">${figure('Runs', p.r)}${figure('Balls', p.b)}${figure('चौके', p[4])}${figure('छक्के', p[6])}${figure('Strike Rate', R.strikeRate(p))}</div>
      </div>`;
    };
    const bo = i.bowls[i.bowler];
    const atCrease = [i.striker, i.non].filter(x => x >= 0); /* striker first */
    const out = i.fow.at(-1);

    $('commentary').innerHTML = `
      <h2>🎙 Commentary Box</h2>
      <div class="tiles">${tiles.map(t => `<div><small>${t[0]}</small><b>${t[1]}</b></div>`).join('')}</div>
      <div class="zone bat-zone">
        <h3>🏏 BATTING — ${esc(teamName(i.bat))}</h3>
        ${atCrease.map(batter).join('')}
        <p class="partner">Partnership: <b>${i.partner.r}</b> (${i.partner.b} balls)${out ? ` • Last wicket: ${esc(out.name)} ${out.r}/${out.w}` : ''}</p>
      </div>
      <div class="zone bowl-zone">
        <h3>🎯 BOWLING — ${esc(teamName(i.bowl))}</h3>
        <div class="player">
          <div class="player-head"><h4><button class="name-btn" data-act="change-bowler" title="Bowler बदलें">${esc(bo.name)} ✎</button>${tags(bo)}</h4>${bo.role ? `<span>${esc(bo.role)}</span>` : ''}</div>
          <div class="figures">${figure('Overs', R.oversText(bo.b))}${figure('Runs दिए', bo.r)}${figure('Wickets', bo.w)}${figure('Economy', R.economy(bo))}${figure('Wd / Nb', bo.wd + ' / ' + bo.nb)}</div>
        </div>
      </div>`;
  }

  /* Ball by ball, either everything or one chosen over. */
  let overFilter = 0, overFilterFor = '';
  function renderTimeline(i) {
    const key = match.id + ':' + match.innings;
    if (key !== overFilterFor) { overFilterFor = key; overFilter = 0; }
    const overs = [...new Set(i.events.map(R.eventOver).filter(Boolean))].sort((a, b) => a - b);
    if (!overs.includes(overFilter)) overFilter = 0;
    const chip = (n, label) => `<button class="over-chip ${overFilter === n ? 'selected' : ''}" data-over="${n}" aria-pressed="${overFilter === n}">${label}</button>`;
    $('overFilter').innerHTML = overs.length ? chip(0, 'सभी') + overs.map(n => chip(n, 'Over ' + n)).join('') : '';
    const o = overFilter && i.overLog.find(x => x.no === overFilter);
    $('overSummary').innerHTML = o ? `<div class="over-summary"><b>Over ${o.no} • ${o.bowlers.map(x => esc(i.bowls[x].name)).join(', ')} • ${R.plural(o.runs, 'run')}${overBadges(o)}</b><div class="balls">${balls(o.balls)}</div></div>` : '';
    const row = e => {
      const b = R.eventBall(e);
      const cls = e.includes('WICKET') ? 'w' : e.endsWith('FOUR!') ? 'four' : e.endsWith('SIX!') ? 'six' : /^(Wd|Nb)$/.test(b.no) ? 'ex' : '';
      return `<div class="event ${cls}"><span class="ball ${cls}">${b.no}</span><span>${esc(b.text)}</span></div>`;
    };
    /* newest over first; inside an over the balls read 1, 2, 3 ... 6 */
    const oldestFirst = i.events.slice().reverse();
    $('timeline').innerHTML = (overFilter ? [overFilter] : overs.slice().reverse()).map(n =>
      (overFilter ? '' : `<h4 class="over-head">Over ${n}</h4>`) + oldestFirst.filter(e => R.eventOver(e) === n).map(row).join('')
    ).join('') || '<p class="muted">अभी कोई ball नहीं</p>';
  }

  function renderNotice(i) {
    let html = '';
    if (match.complete) {
      html = `<div class="notice glass"><span>🏆 ${esc(R.resultText(match, teamName))}</span><button class="btn primary" data-act="go-result">Result देखें</button></div>`;
    } else if (!i.started && !i.done) {
      html = `<div class="notice glass"><span>Opening batsman और bowler चुनें</span><button class="btn primary" data-act="openers">चुनें</button></div>`;
    } else if (i.done) {
      html = `<div class="notice glass"><span>पहली innings पूरी। Target <b>${R.target(match)}</b></span><button class="btn" data-act="first-pdf">⬇ Innings PDF</button><button class="btn primary" data-act="second-innings">दूसरी innings शुरू करें ▶</button></div>`;
    } else {
      if (i.autoIn >= 0 && (i.autoIn === i.striker || i.autoIn === i.non)) {
        const end = i.autoIn === i.striker ? 'striker' : 'non';
        html += `<div class="notice glass"><span>Wicket! नया batsman <b>${esc(i.bats[i.autoIn].name)}</b> आ गया</span><button class="btn" data-change="${end}">बदलें</button></div>`;
      }
      if (i.overJustEnded && !i.askBowler) {
        html += `<div class="notice glass"><span>Over पूरा ✔ अब <b>${esc(i.bowls[i.bowler].name)}</b> bowling करेंगे</span><button class="btn" data-act="change-bowler">बदलें</button></div>`;
      }
    }
    $('notice').innerHTML = html;
  }

  function renderLive() {
    $('noMatch').hidden = !!match;
    $('live').hidden = !match;
    if (!match) return;
    const i = R.cur(match);
    renderHero(i);
    renderNotice(i);
    renderOver(i);
    renderWicketLine(i);
    renderExtraBar(i);
    renderCommentary(i);
    const can = R.canScore(match);
    document.querySelectorAll('.pad button, [data-act="swap"]').forEach(b => { b.disabled = !can; });
    $('autoBowler').checked = prefs.autoBowler;
    $('autoBatter').checked = prefs.autoBatter;
    renderTimeline(i);
  }

  /* ---------- full scorecard ---------- */
  function battingTable(i, remark) {
    const batted = i.bats.map((p, x) => ({ p, x })).filter(o => o.p.order).sort((a, b) => a.p.order - b.p.order);
    const waiting = i.bats.filter(p => !p.order && !p.absent).map(p => p.name);
    const absent = i.bats.filter(p => p.absent && !p.order).map(p => p.name);
    const ex = i.ex;
    const rm = remark ? '<th class="remark">Remark</th>' : '';
    const rmCell = remark ? '<td class="remark"></td>' : '';
    return `<div class="table-wrap"><table>
      <thead><tr><th>Batsman</th><th>R</th><th>B</th><th>0s</th><th>1s</th><th>2s</th><th>3s</th><th>4s</th><th>6s</th><th>SR</th>${rm}</tr></thead>
      <tbody>${batted.map(({ p, x }) => `<tr class="${!p.out && !i.done && (x === i.striker || x === i.non) ? 'on' : ''}">
        <td class="who"><b>${esc(p.name)}${!p.out && !i.done && x === i.striker ? ' *' : ''}${tags(p)}</b><small>${p.out ? esc(p.how) : 'not out'}</small></td>
        <td class="runs">${p.r}</td><td>${p.b}</td><td>${p.dot}</td><td>${p[1]}</td><td>${p[2]}</td><td>${p[3]}</td><td>${p[4]}</td><td>${p[6]}</td><td>${R.strikeRate(p)}</td>${rmCell}</tr>`).join('') || '<tr><td colspan="11">अभी batting शुरू नहीं हुई</td></tr>'}
      </tbody></table></div>
      <p class="line"><b>Extras ${i.extras}</b> (Wd ${ex.wd}, Nb ${ex.nb}, B ${ex.b}, Lb ${ex.lb})</p>
      <p class="line"><b>Total ${i.r}/${i.w}</b> in ${R.oversText(i.balls)} overs • Run Rate ${R.runRate(i)}</p>
      ${waiting.length && batted.length ? `<p class="line muted">${i.done ? 'Did not bat' : 'Yet to bat'}: ${waiting.map(esc).join(', ')}</p>` : ''}
      ${absent.length ? `<p class="line muted">Absent: ${absent.map(esc).join(', ')}</p>` : ''}
      ${i.fow.length ? `<p class="line muted">Fall of wickets: ${i.fow.map(f => { const p = outBatter(i, f); return `${f.r}/${f.w} (${esc(f.name)} ${p ? p.r + ' off ' + p.b : ''}, ${f.over} ov)`; }).join(' • ')}</p>` : ''}`;
  }

  function bowlingTable(i, remark) {
    const used = i.bowls.filter(p => p.b || p.r || p.w || p.wd || p.nb);
    const rm = remark ? '<th class="remark">Remark</th>' : '';
    const rmCell = remark ? '<td class="remark"></td>' : '';
    return `<div class="table-wrap"><table>
      <thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>0s</th><th>Wd</th><th>Nb</th><th>Eco</th><th>Avg</th>${rm}</tr></thead>
      <tbody>${used.map(p => `<tr><td class="who"><b>${esc(p.name)}${tags(p)}</b></td><td>${R.oversText(p.b)}</td><td>${p.m}</td><td>${p.r}</td><td class="runs">${p.w}</td><td>${p.dot}</td><td>${p.wd}</td><td>${p.nb}</td><td>${R.economy(p)}</td><td>${p.w ? (p.r / p.w).toFixed(2) : '-'}</td>${rmCell}</tr>`).join('') || '<tr><td colspan="11">अभी bowling शुरू नहीं हुई</td></tr>'}
      </tbody></table></div>`;
  }

  const bestBatter = i => i.bats.filter(p => p.b || p.r).sort((a, b) => b.r - a.r || a.b - b.b)[0];
  const bestBowler = i => i.bowls.filter(p => p.b).sort((a, b) => b.w - a.w || a.r / a.b - b.r / b.b)[0];

  function bestOf(i) {
    const bat = bestBatter(i);
    const bowl = bestBowler(i);
    return `<div class="best">
      ${bat ? `<div><small>⭐ Best Batsman</small><b>${esc(bat.name)}</b><span>${bat.r} (${bat.b}) • 4s ${bat[4]} • 6s ${bat[6]} • SR ${R.strikeRate(bat)}</span></div>` : ''}
      ${bowl ? `<div><small>⭐ Best Bowler</small><b>${esc(bowl.name)}</b><span>${bowl.w}/${bowl.r} in ${R.oversText(bowl.b)} ov • Eco ${R.economy(bowl)}</span></div>` : ''}
    </div>`;
  }

  function inningsHtml(n) {
    const i = match.data[n];
    return `<section class="card glass innings">
      <div class="innings-head">${logo(i.bat, 'mid-logo')}<div><small>INNINGS ${n + 1}${i.done ? ' • 🔒 Locked' : ''}</small><h2>${esc(teamName(i.bat))}</h2></div><div class="innings-score">${i.r}/${i.w}<small>${R.oversText(i.balls)} ov</small></div></div>
      ${bestOf(i)}
      <h3>Batting</h3>${battingTable(i)}
      <h3>Bowling — ${esc(teamName(i.bowl))}</h3>${bowlingTable(i)}
    </section>`;
  }

  const noMatchHtml = '<div class="card glass empty"><h2>अभी कोई मैच नहीं है</h2><button class="btn primary big" data-act="go-setup">नया मैच शुरू करें</button></div>';

  function renderCards() {
    if (!match) { $('fullScore').innerHTML = noMatchHtml; return; }
    $('fullScore').innerHTML = inningsHtml(0) + (match.innings === 1 ? inningsHtml(1) : '<div class="card glass muted">दूसरी innings अभी बाकी है</div>');
  }

  function resultBanner() {
    const pom = R.playerOfMatch(match, teamName);
    const [a, b] = match.data;
    const tossLine = match.toss ? `<p class="toss-line">🪙 ${esc(tossText(match.toss))}</p>` : '';
    const side = i => `<div class="side">${logo(i.bat, 'big-logo')}<b>${esc(teamName(i.bat))}</b><span>${i.r}/${i.w} <small>(${R.oversText(i.balls)} ov)</small></span></div>`;
    return `<div class="card glass banner">
      <p class="muted">${esc(config.season)} ${esc(config.year)}${match.note ? ' • ' + esc(match.note) : ''}</p>
      <div class="versus">${side(a)}<em>VS</em>${side(b)}</div>
      <div class="winner">${match.complete ? '🏆 ' : ''}${esc(R.resultText(match, teamName))}</div>
      ${tossLine}
      ${inningsOrder()}
      ${pom ? `<div class="mom"><small>${match.complete ? 'MAN OF THE MATCH' : 'अब तक सबसे अच्छा खेल'}</small><b>${esc(pom.name)}</b><span>${esc(pom.team)} • ${esc(R.performanceText(pom))}</span></div>` : ''}
    </div>`;
  }

  function renderResult() {
    if (!match) { $('resultBox').innerHTML = noMatchHtml; return; }
    $('resultBox').innerHTML = resultBanner() + '<div class="savebar glass"><button class="btn primary big" data-act="result-pdf">⬇ पूरा Result PDF Download करें</button><div class="field-row"><button class="btn big" data-act="first-pdf">⬇ 1st Innings PDF</button>' + (match.innings === 1 ? '<button class="btn big" data-act="second-pdf">⬇ 2nd Innings PDF</button>' : '') + '</div></div>';
  }

  /* Winner, runners-up, best batsman, best bowler and man of the series. */
  function awards() {
    const stats = R.seriesStats(mainSeries());
    const final = stageMatch('final');
    const champion = final ? R.matchWinner(final) : null;
    const runner = champion === null ? null : final.data.map(i => i.bat).find(t => t !== champion);
    const bat = stats.bat[0] && stats.bat[0].r ? stats.bat[0] : null;
    const bowl = stats.bowl[0] && stats.bowl[0].w ? stats.bowl[0] : null;
    const pick = config.mos || 'auto';
    /* auto: a wicket counts like 20 runs */
    const auto = bat && bowl ? (bowl.w * 20 > bat.r ? bowl : bat) : bat || bowl;
    const mos = pick === 'bat' ? bat : pick === 'bowl' ? bowl : auto;
    return { stats, final, champion, runner, bat, bowl, mos, pick };
  }

  const batLine = p => `${p.r} runs • SR ${R.strikeRate(p)} • 4s ${p.fours} • 6s ${p.sixes}`;
  const bowlLine = p => `${p.w} wickets • Eco ${R.economy(p)} • Bowled ${p.bowled}`;
  const mosLine = (p, a) => (p === a.bowl ? bowlLine(p) : batLine(p));

  function stageCard(stage) {
    const m = stageMatch(stage);
    if (!m) return `<div class="stage-card"><small>${STAGES[stage]}</small><b>अभी बाकी है</b></div>`;
    const w = R.matchWinner(m);
    return `<div class="stage-card ${stage === 'final' ? 'final' : ''}"><small>${STAGES[stage]}</small>
      ${m.data.map(i => `<div class="stage-team ${w === i.bat ? 'won' : ''}"><span>${w === i.bat ? '🏆 ' : ''}${esc(teamName(i.bat))}</span><strong>${i.r}/${i.w}</strong></div>`).join('')}
      <b>${w === null ? 'Tie: नीचे Matches list में winner चुनें' : esc(teamName(w)) + (stage === 'final' ? ' Champion' : ' Final में')}</b></div>`;
  }

  /* Its own result box, with its own PDF. */
  function legendsCard() {
    const m = stageMatch('legends');
    if (!m) return `<div class="card glass legends-card"><h2>👑 Legends Grand Final</h2><p class="muted">${esc(teamName(LEGENDS[0]))} vs ${esc(teamName(LEGENDS[1]))} — एक ही मैच। नया मैच में Match Type "Legends Grand Final" चुनें।</p></div>`;
    const w = R.matchWinner(m);
    const stats = R.seriesStats([m]);
    const bat = stats.bat[0] && stats.bat[0].r ? stats.bat[0] : null;
    const bowl = stats.bowl[0] && stats.bowl[0].w ? stats.bowl[0] : null;
    const award = (cls, label, name, text) => `<div class="award ${cls}"><small>${label}</small><b>${name}</b><span>${text}</span></div>`;
    const other = w === null ? null : m.data.map(i => i.bat).find(t => t !== w);
    return `<div class="card glass legends-card"><h2>👑 Legends Grand Final</h2>
      <p class="muted">${esc(m.teams)} • ${esc(m.score)} • ${esc(m.winner)} • Man of the Match: ${esc(m.mom)}</p>
      <div class="awards">
        ${award('gold', '🏆 LEGENDS CHAMPION', w === null ? 'Tie' : esc(teamName(w)), w === null ? 'नीचे Matches list में winner चुनें' : '')}
        ${award('silver', '🥈 RUNNERS UP', other === null ? '-' : esc(teamName(other)), '')}
        ${award('', '🏏 BEST BATSMAN', bat ? esc(bat.name) : '-', bat ? esc(teamName(bat.team)) + ' • ' + batLine(bat) : '')}
        ${award('', '🎯 BEST BOWLER', bowl ? esc(bowl.name) : '-', bowl ? esc(teamName(bowl.team)) + ' • ' + bowlLine(bowl) : '')}
      </div>
      <button class="btn primary big" data-act="legends-pdf">⬇ Legends Grand Final का PDF</button></div>`;
  }

  /* Full result PDF of a saved match, even when another match is running now. */
  function savedMatchPdf(entry) {
    if (!entry) return;
    const running = match;
    match = { id: entry.id, data: entry.data, innings: 1, complete: true, overs: entry.overs || Math.ceil(Math.max(...entry.data.map(i => i.balls)) / 6), note: entry.note || '', stage: entry.stage, toss: entry.toss };
    try { resultPdf(); } finally { match = running; } /* the page is built at once, before printing */
  }

  function renderSeries() {
    if (!series.length) {
      $('seriesBox').innerHTML = '<div class="card glass empty"><h2>अभी कोई मैच पूरा नहीं हुआ</h2><p class="muted">पहले Semi Final 1, फिर Semi Final 2, फिर Grand Final खेलें। हर मैच खत्म होते ही यहाँ अपने आप जुड़ जाएगा।</p></div>';
      return;
    }
    const a = awards();
    const table = {};
    const row = t => (table[t] = table[t] || { p: 0, w: 0, l: 0, t: 0, pts: 0 });
    mainSeries().forEach(m => {
      const w = R.matchWinner(m);
      m.data.forEach(i => {
        const r = row(i.bat);
        r.p++;
        if (w === null) { r.t++; r.pts++; } else if (w === i.bat) { r.w++; r.pts += 2; } else r.l++;
      });
    });
    const scroll = inner => `<div class="table-wrap"><table>${inner}</table></div>`;
    const award = (cls, label, name, text) => `<div class="award ${cls}"><small>${label}</small><b>${name}</b><span>${text}</span></div>`;
    const teamAward = t => (t === null || t === undefined ? 'Grand Final के बाद' : esc(teamName(t)));
    const player = p => (p ? esc(p.name) : '-');
    const teamOf = p => (p ? esc(teamName(p.team)) + ' • ' : '');

    $('seriesBox').innerHTML = `
      <div class="card glass"><h2>🏆 ${esc(config.season)} Knockout</h2><div class="stages">${['sf1', 'sf2', 'final'].map(stageCard).join('')}</div></div>
      ${legendsCard()}
      <div class="card glass"><h2>Points Table</h2>${scroll(`
        <thead><tr><th>Team</th><th>P</th><th>W</th><th>L</th><th>T</th><th>Pts</th></tr></thead>
        <tbody>${Object.entries(table).sort((x, y) => y[1].pts - x[1].pts).map(([t, v]) => `<tr><td class="who"><b>${esc(teamName(+t))}</b></td><td>${v.p}</td><td>${v.w}</td><td>${v.l}</td><td>${v.t}</td><td class="runs">${v.pts}</td></tr>`).join('')}</tbody>`)}</div>
      <div class="card glass"><h2>🏏 सभी Batsmen का total</h2>${scroll(`
        <thead><tr><th>Batsman</th><th>Inns</th><th>Runs</th><th>Balls</th><th>HS</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
        <tbody>${a.stats.bat.map((p, n) => `<tr class="${n === 0 && a.bat ? 'on' : ''}"><td class="who"><b>${esc(p.name)}</b><small>${esc(teamName(p.team))}</small></td><td>${p.inns}</td><td class="runs">${p.r}</td><td>${p.b}</td><td>${p.hs}</td><td>${p.fours}</td><td>${p.sixes}</td><td>${R.strikeRate(p)}</td></tr>`).join('')}</tbody>`)}</div>
      <div class="card glass"><h2>🎯 सभी Bowlers का total</h2>${scroll(`
        <thead><tr><th>Bowler</th><th>Overs</th><th>Runs</th><th>Wkts</th><th>Bowled</th><th>Eco</th></tr></thead>
        <tbody>${a.stats.bowl.map((p, n) => `<tr class="${n === 0 && a.bowl ? 'on' : ''}"><td class="who"><b>${esc(p.name)}</b><small>${esc(teamName(p.team))}</small></td><td>${R.oversText(p.b)}</td><td>${p.r}</td><td class="runs">${p.w}</td><td>${p.bowled}</td><td>${R.economy(p)}</td></tr>`).join('')}</tbody>`)}</div>
      <div class="card glass"><h2>Matches</h2>${scroll(`
        <thead><tr><th>Stage</th><th>Teams</th><th>Score</th><th>Winner</th><th>MoM</th><th>Date</th></tr></thead>
        <tbody>${series.map((m, n) => `<tr>
          <td><select class="mini-select" data-stage-for="${n}" aria-label="Match type">${Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${(m.stage || 'league') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
          <td>${esc(m.teams)}</td><td>${esc(m.score)}</td>
          <td>${m.data[0].r === m.data[1].r ? `<select class="mini-select" data-tie-for="${n}" aria-label="Tie winner"><option value="">Tie</option>${m.data.map(i => `<option value="${i.bat}" ${m.tieWinner === i.bat ? 'selected' : ''}>${esc(teamName(i.bat))}</option>`).join('')}</select>` : esc(m.winner)}</td>
          <td>${esc(m.mom)}</td><td>${esc(m.date)}</td></tr>`).join('')}</tbody>`)}</div>
      <div class="card glass final-results"><h2>Series का Final Result</h2>
        <div class="awards">
          ${award('gold', '🏆 WINNER TEAM', teamAward(a.champion), a.champion === null ? '' : 'Grand Final विजेता')}
          ${award('silver', '🥈 RUNNERS UP', teamAward(a.runner), a.runner === null ? '' : 'Grand Final')}
          ${award('', '🏏 BEST BATSMAN', player(a.bat), a.bat ? teamOf(a.bat) + batLine(a.bat) : '')}
          ${award('', '🎯 BEST BOWLER', player(a.bowl), a.bowl ? teamOf(a.bowl) + bowlLine(a.bowl) : '')}
          ${award('gold wide', '⭐ MAN OF THE SERIES', player(a.mos), a.mos ? teamOf(a.mos) + mosLine(a.mos, a) : '')}
        </div>
        <label>Man of the Series किसे दें?<select id="mosPick">
          <option value="auto" ${a.pick === 'auto' ? 'selected' : ''}>Auto (1 wicket = 20 run)</option>
          <option value="bat" ${a.pick === 'bat' ? 'selected' : ''}>Best Batsman को</option>
          <option value="bowl" ${a.pick === 'bowl' ? 'selected' : ''}>Best Bowler को</option>
        </select></label>
        <button class="btn danger" data-act="clear-series">Series मिटाएँ</button>
      </div>`;
  }

  /* Correcting a saved match's stage or a tied winner is a change to a finished match. */
  async function editSeries(n, change) {
    if (await askPassword('Poore ho chuke match me badlav ke liye password daalein.')) {
      Object.assign(series[n], change);
      if (match && series[n].id === match.id && change.stage) match.stage = change.stage;
      save();
    }
    render();
  }

  /* Only the page on screen is redrawn, which keeps scoring fast. */
  function render() {
    renderHeader();
    if (tabName === 'score') renderLive();
    else if (tabName === 'cards') renderCards();
    else if (tabName === 'result') renderResult();
    else if (tabName === 'series') renderSeries();
    renderSheet();
  }

  /* ---------- teams ---------- */
  /* the slot being swiped: {t: team, s: slot} */
  let swapPick = null;
  const HEADINGS = { 0: '🟢 Playing XI (1–11)', 11: '🟠 12th Player', 12: '🔴 Bench (13–16)' };

  function slotRow(t, i, s) {
    const m = teams[i].meta[s];
    const picked = swapPick && swapPick.t === i && swapPick.s === s;
    return `${HEADINGS[s] ? `<h4 class="roster-head z-${zone(s)}">${HEADINGS[s]}</h4>` : ''}
      <div class="slot-row z-${zone(s)} ${picked ? 'picked' : ''}">
        <span class="slot-no">${s + 1}</span>
        <input class="slot-name" id="pn${i}_${s}" value="${esc(t.players[s])}" aria-label="Player ${s + 1} ka naam">
        <select id="pr${i}_${s}" aria-label="Role">${ROLES.map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${ROLE_HI[r]}</option>`).join('')}</select>
        <select id="pp${i}_${s}" class="post" data-post="${i}" aria-label="Captain / Vice Captain">
          <option value="">— Post —</option><option value="C" ${m.post === 'C' ? 'selected' : ''}>Captain</option><option value="VC" ${m.post === 'VC' ? 'selected' : ''}>Vice Captain</option>
        </select>
        <button type="button" class="swap-btn" data-swap="${i}:${s}">${picked ? '✕ Cancel' : '⇄ Swipe'}</button>
        ${m.sub ? '<span class="sub-note">SUB • swipe se aaya</span>' : ''}
      </div>`;
  }

  function renderTeamEditor() {
    $('teamEditor').innerHTML = teams.map((t, i) => `
      <div class="card glass team-card" style="--team:${t.color}">
        <div class="team-card-head">${logo(i, 'mid-logo')}<b>${esc(t.name)}</b></div>
        <label>Team का नाम<input id="tn${i}" value="${esc(t.name)}"></label>
        ${swapPick && swapPick.t === i ? `<p class="swap-hint">Player ${swapPick.s + 1} chuna hai. Ab ${swapPick.s < XI ? 'neeche 🟠 / 🔴 me se jis player ko laana hai uska' : 'upar 🟢 Playing XI me se jis player ki jagah laani hai uska'} <b>Swipe</b> dabayein.</p>` : ''}
        <div class="roster">${t.players.map((_, s) => slotRow(t, i, s)).join('')}</div>
        <label>Logo बदलें<input id="tl${i}" type="file" accept="image/*"></label>
        <button type="button" class="btn" data-team-pdf="${i}">⬇ इस team का PDF</button>
      </div>`).join('');
  }

  /* what is typed in the boxes goes into `teams` (kept in memory until saved) */
  function collectEditor() {
    teams.forEach((t, i) => {
      const box = $('tn' + i);
      if (!box) return;
      t.name = box.value.trim() || t.name;
      for (let s = 0; s < SQUAD; s++) {
        t.players[s] = $(`pn${i}_${s}`).value.trim() || 'Player ' + (s + 1);
        t.meta[s].role = $(`pr${i}_${s}`).value;
        t.meta[s].post = $(`pp${i}_${s}`).value;
      }
    });
  }

  /* One captain and one vice captain per team. */
  function onePost(select) {
    if (!select.value) return;
    const i = select.dataset.post;
    document.querySelectorAll(`select.post[data-post="${i}"]`).forEach(o => { if (o !== select && o.value === select.value) o.value = ''; });
  }

  function swipe(i, s) {
    collectEditor();
    if (!swapPick || swapPick.t !== i) swapPick = { t: i, s };
    else if (swapPick.s === s) swapPick = null;
    else if ((swapPick.s < XI) === (s < XI)) swapPick = { t: i, s }; /* same group: pick this one instead */
    else {
      const [inn, out] = swapPick.s < XI ? [s, swapPick.s] : [swapPick.s, s]; /* inn: bench slot, out: playing slot */
      const T = teams[i];
      [T.players[inn], T.players[out]] = [T.players[out], T.players[inn]];
      [T.meta[inn], T.meta[out]] = [T.meta[out], T.meta[inn]];
      T.meta[out].sub = true;   /* now playing, came from the bench */
      T.meta[inn].sub = false;  /* now on the bench */
      toast(`${T.players[out]} ab Playing XI me, ${T.players[inn]} bench par`);
      swapPick = null;
      applyRosterToMatch();
      write('rplTeams', teams);
    }
    renderTeamEditor();
  }

  /* A running match takes the new names only for players who have not batted or bowled yet. */
  function applyRosterToMatch() {
    if (!match || match.complete) return;
    match.data.forEach(inn => {
      if (inn.done) return; /* finished innings are locked */
      inn.bats.forEach((p, x) => {
        if (p.extra || x > XI) return;
        const played = p.order || p.b || p.r || p.out;
        if (!played) p.name = teams[inn.bat].players[x];
        Object.assign(p, { role: teams[inn.bat].meta[x].role, post: teams[inn.bat].meta[x].post, sub: teams[inn.bat].meta[x].sub });
      });
      inn.bowls.forEach((p, x) => {
        if (p.extra || x > XI) return;
        const played = p.b || p.r || p.w || p.wd || p.nb;
        if (!played) p.name = teams[inn.bowl].players[x];
        Object.assign(p, { role: teams[inn.bowl].meta[x].role, post: teams[inn.bowl].meta[x].post, sub: teams[inn.bowl].meta[x].sub });
      });
    });
    match.history = [];
    save();
  }

  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 320 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/webp', 0.85));
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  async function saveTeams() {
    collectEditor();
    for (let i = 0; i < teams.length; i++) {
      const file = $('tl' + i).files[0];
      if (file) {
        try { teams[i].img = await shrinkImage(file); }
        catch (e) { toast('यह image नहीं खुली'); }
      }
    }
    if (!write('rplTeams', teams)) return;
    swapPick = null;
    applyRosterToMatch();
    renderTeamEditor();
    toast('✔ Teams save हो गईं');
  }

  /* ---------- pop-up sheets ---------- */
  let manualSheet = null; /* a sheet the user opened: wicket, extra, bowler, batter */
  let dismissed = '';

  const closeSheet = () => { manualSheet = null; renderSheet(); };

  function playerOptions(list, indexes, selected) {
    return indexes.map(x => `<option value="${x}" ${x === selected ? 'selected' : ''}>${esc(plain(list[x]))}</option>`).join('');
  }

  const LIMIT_TEXT = {
    max: '3 over पूरे हो चुके',
    third: '2 over हो गए • 3 over दो bowler पहले ही डाल चुके'
  };

  function bowlerList(i, selected) {
    const blocked = i.balls % 6 === 0 ? i.lastBowler : -1;
    const strict = R.someoneCanBowl(i);
    const order = i.bowls.map((p, x) => x).filter(x => !i.bowls[x].absent).sort((a, b) => (i.bowls[b].b > 0) - (i.bowls[a].b > 0));
    const full = i.bowls.map((p, x) => x).filter(x => R.oversOf(i, x) >= 3);
    return `<p class="muted">3 over सिर्फ़ 2 bowler डाल सकते हैं (${full.length}/2${full.length ? ': ' + full.map(x => esc(i.bowls[x].name)).join(', ') : ''}), बाकी 2 over।</p>
    <div class="pick-list">${order.map(x => {
      const p = i.bowls[x];
      const limit = strict ? R.bowlerLimit(i, x) : '';
      const figures = p.b || p.r ? `${R.oversText(p.b)} ov • ${p.r} run • ${p.w} wkt` : 'अभी bowling नहीं की';
      const note = limit ? LIMIT_TEXT[limit] : x === blocked ? 'पिछला over डाला' : figures;
      return `<button class="pick ${x === selected ? 'selected' : ''} ${limit ? 'over-limit' : ''} ${p.twelfth ? 'twelfth' : ''}" data-bowler="${x}" ${x === blocked && !limit ? 'disabled' : ''}><b>${esc(plain(p))}</b><small>${note}</small></button>`;
    }).join('')}</div>
    <p id="limitError" class="limit-error" hidden></p>`;
  }

  /* Extra person, or someone who did not come, for one team of this match. */
  function playersSheet() {
    const section = team => {
      const inn = match.data.find(x => x.bat === team);
      const names = new Set(inn.bats.map(p => p.name));
      const bench = teams[team].players.slice(XI).map((name, k) => ({ name, k: XI + k })).filter(o => !names.has(o.name));
      return `<div class="mp-team">
        <h3>${esc(teamName(team))}</h3>
        ${inn.bats.map((p, x) => {
          const played = R.slotPlayed(match, team, x);
          return `<div class="mp-row ${p.absent ? 'absent' : ''} ${p.twelfth ? 'twelfth' : ''}">
            <input value="${esc(p.name)}" data-mp-name="${team}:${x}" ${played ? 'disabled' : ''} aria-label="Player ${x + 1}">
            ${played ? '<small>खेल चुका</small>' : `<label class="mp-abs"><input type="checkbox" data-mp-abs="${team}:${x}" ${p.absent ? 'checked' : ''}> नहीं आया</label>`}
          </div>`;
        }).join('')}
        <div class="mp-add">
          <input id="mpName${team}" placeholder="नया player का नाम" autocomplete="off">
          <select id="mpRole${team}">${ROLES.map(r => `<option>${r}</option>`).join('')}</select>
          <button type="button" class="btn primary" data-mp-add="${team}">➕ Add</button>
        </div>
        ${bench.length ? `<p class="muted">Bench से लाएँ:</p><div class="mp-bench">${bench.map(o => `<button type="button" class="chip-btn" data-mp-bench="${team}:${o.k}">+ ${esc(o.name)}</button>`).join('')}</div>` : ''}
      </div>`;
    };
    const t = [match.data[0].bat, match.data[0].bowl];
    return { key: 'm', close: true, html: `<h2>👥 Match ke Players</h2><p class="muted">जो खेल चुका है उसका नाम नहीं बदल सकते। जो नहीं आया उस पर ✔ लगाएँ, वह किसी list में नहीं आएगा।</p>${section(t[0])}${section(t[1])}` };
  }

  /* the fielding side's wicket keeper, if one is marked */
  const keeperOf = i => i.bowls.find(p => p.role === 'Wicket Keeper' && !p.absent)?.name || '';

  function sheetContent() {
    if (!match || tabName !== 'score') return null;
    if (manualSheet && manualSheet.type === 'players') return playersSheet();
    const i = R.cur(match);
    const all = i.bats.map((p, x) => x).filter(x => !i.bats[x].absent);
    const allBowlers = i.bowls.map((p, x) => x).filter(x => !i.bowls[x].absent);

    if (!i.started && !i.done) {
      return { key: 'open' + match.innings, html: `
        <h2>${match.innings ? 'दूसरी' : 'पहली'} Innings — कौन खेलेगा?</h2>
        <p class="muted">${esc(teamName(i.bat))} batting${match.innings ? ` • Target ${R.target(match)}` : ''}</p>
        <label>Striker (पहली ball खेलेगा)<select id="oStriker">${playerOptions(i.bats, all, all[0])}</select></label>
        <label>Non-Striker<select id="oNon">${playerOptions(i.bats, all, all[1])}</select></label>
        <label>पहला Bowler — ${esc(teamName(i.bowl))}<select id="oBowler">${playerOptions(i.bowls, allBowlers, allBowlers[0])}</select></label>
        <button class="btn" data-act="match-players">👥 Players badlein / extra add karein</button>
        <button class="btn primary big" data-act="confirm-openers">खेल शुरू करें ▶</button>` };
    }
    if (i.askBatter) {
      const waiting = R.yetToBat(i).sort((a, b) => !!i.bats[a].order - !!i.bats[b].order);
      return { key: 'bat' + i.w, html: `
        <h2>नया Batsman चुनें</h2>
        <p class="muted">${esc(i.events[0] || '')}</p>
        <div class="pick-list">${waiting.map(x => `<button class="pick ${i.bats[x].twelfth ? 'twelfth' : ''}" data-newbat="${x}"><b>${esc(plain(i.bats[x]))}</b></button>`).join('')}</div>
        <button class="btn" data-act="undo">↶ गलती हुई? Undo</button>` };
    }
    if (i.askBowler) {
      return { key: 'bowl' + i.balls, html: `
        <h2>Over पूरा — अगला Bowler</h2>
        ${bowlerList(i, i.bowler)}
        <button class="btn" data-act="undo">↶ Undo</button>` };
    }
    if (!manualSheet) return null;

    if (manualSheet.type === 'bowler') {
      return { key: 'm', close: true, html: `<h2>Bowler बदलें</h2>${bowlerList(i, i.bowler)}` };
    }
    if (manualSheet.type === 'batter') {
      const end = manualSheet.end;
      return { key: 'm', close: true, html: `
        <h2>${esc(i.bats[i[end]].name)} की जगह कौन?</h2>
        <p class="muted">गलत नाम चुना गया हो या batsman retire हुआ हो।</p>
        <div class="pick-list">${R.yetToBat(i).map(x => `<button class="pick ${i.bats[x].twelfth ? 'twelfth' : ''}" data-replace="${x}"><b>${esc(plain(i.bats[x]))}</b></button>`).join('')}</div>` };
    }
    if (manualSheet.type === 'extra') {
      const t = manualSheet.extra;
      const title = t === 'bye' ? 'Bye' : 'Leg Bye';
      return { key: 'm', close: true, html: `
        <h2>${title}</h2><p class="muted">कितने run भागे?</p>
        <div class="choice-grid">${[1, 2, 3, 4].map(n => `<button class="key" data-extrarun="${n}">${n}</button>`).join('')}</div>` };
    }
    /* wicket */
    const w = manualSheet;
    const kinds = [['bowled', 'Bowled'], ['caught', 'Catch'], ['lbw', 'LBW'], ['runout', 'Run Out'], ['stumped', 'Stumped'], ['hitwicket', 'Hit Wicket']];
    const allowed = k => w.ball === 'legal' || (w.ball === 'wd' ? ['runout', 'stumped', 'hitwicket'] : ['runout']).includes(k);
    const needsFielder = ['caught', 'runout', 'stumped'].includes(w.kind);
    const chosen = w.fielder || (w.kind === 'stumped' ? keeperOf(i) : '');
    const seg = (field, options) => `<div class="seg">${options.map(([v, label, off]) => `<button data-w="${field}" data-v="${v}" class="${String(w[field]) === String(v) ? 'selected' : ''}" ${off ? 'disabled' : ''}>${esc(label)}</button>`).join('')}</div>`;
    return { key: 'm', close: true, html: `
      <h2>Wicket कैसे गिरा?</h2>
      ${seg('kind', kinds.map(([v, l]) => [v, l, !allowed(v)]))}
      <p class="muted">Ball कैसी थी?</p>
      ${seg('ball', [['legal', 'सही ball'], ['wd', 'Wide'], ['nb', 'No Ball']])}
      ${w.kind === 'runout' ? `
        <p class="muted">कौन out हुआ?</p>
        ${seg('who', [['striker', i.bats[i.striker].name], ['non', i.bats[i.non].name]])}
        <p class="muted">Out होने से पहले कितने run पूरे हुए?</p>
        ${seg('runs', [[0, '0'], [1, '1'], [2, '2'], [3, '3']])}` : ''}
      ${needsFielder ? `<label>${w.kind === 'stumped' ? 'Wicket keeper' : 'Fielder'}<select id="fielder"><option value="">— चुनें —</option>${i.bowls.filter(p => !p.absent).map(p => `<option ${p.name === chosen ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
      <button class="btn danger big" data-act="confirm-wicket">OUT पक्का करें</button>` };
  }

  function renderSheet() {
    const c = sheetContent();
    if (!c || c.key === dismissed) { $('sheet').hidden = true; return; }
    const closable = c.close || c.key.startsWith('open');
    $('sheetBody').innerHTML = (closable ? '<button class="close" data-act="close-sheet" aria-label="बंद करें">✕</button>' : '') + c.html;
    $('sheetBody').dataset.key = c.key;
    $('sheet').hidden = false;
  }

  /* ---------- PDF ---------- */
  function printPdf(html, title) {
    const area = $('printArea');
    area.innerHTML = `<div class="pdf">${html}<p class="pdf-foot">Generated by RPL Scorecard • Raj Premier League</p></div>`;
    const oldTitle = document.title;
    document.title = title; /* becomes the PDF file name */
    const ready = [...area.querySelectorAll('img')].map(img => img.decode().catch(() => {}));
    if (document.fonts) ready.push(document.fonts.load('700 20px Rajdhani').catch(() => {}), document.fonts.ready);
    Promise.all(ready).then(() => {
      window.print();
      document.title = oldTitle;
    });
  }

  const pdfHead = label => `
    <header class="pdf-head">
      <img src="${GROUP_LOGO}" alt="">
      <div><h1>${esc(config.season)} RAJ PREMIER LEAGUE ${esc(config.year)}</h1><p>${label}${match.stage && match.stage !== 'league' ? ' • ' + STAGES[match.stage] : ''}${match.note ? ' • ' + esc(match.note) : ''}</p></div>
    </header>`;

  /* Page 1: who won, both scores, and the stars of the match. */
  function pdfSummary() {
    const pom = R.playerOfMatch(match, teamName);
    const [a, b] = match.data;
    const team = i => `
      <div class="pdf-team" style="--team:${teams[i.bat].color}">
        ${logo(i.bat, 'pdf-team-logo')}
        <b>${esc(teamName(i.bat))}</b>
        <strong>${i.r}/${i.w}</strong>
        <span>${R.oversText(i.balls)} / ${match.overs} overs</span>
      </div>`;
    const stars = (i, n) => {
      if (!i.balls) return '';
      return `<h3 class="pdf-title">Innings ${n + 1} के Star — ${esc(teamName(i.bat))}</h3>${bestOf(i)}`;
    };
    return `
      <div class="pdf-versus">${team(a)}<em>VS</em>${team(b)}</div>
      <div class="pdf-winner">${match.complete ? '🏆 ' : ''}${esc(R.resultText(match, teamName))}</div>
      ${match.toss ? `<p class="toss-line">🪙 ${esc(tossText(match.toss))}</p>` : ''}
      ${inningsOrder()}
      ${pdfNumbers(match.innings === 1 ? [0, 1] : [0])}
      ${pom ? `<div class="pdf-mom"><small>⭐ ${match.complete ? 'MAN OF THE MATCH' : 'अब तक सबसे अच्छा खेल'} ⭐</small><b>${esc(pom.name)}</b><span>${esc(pom.team)} • ${esc(R.performanceText(pom))}</span></div>` : ''}
      ${stars(a, 0)}${stars(b, 1)}`;
  }

  const WICKET_TYPES = ['Bowled', 'Caught', 'LBW', 'Run Out', 'Stumped', 'Hit Wicket'];
  const outList = i => i.fow.map(f => ({ f, p: outBatter(i, f) }));

  /* Every number of the innings side by side. */
  function pdfNumbers(list) {
    const innings = list.map(n => match.data[n]);
    const sum = (arr, key) => arr.reduce((t, p) => t + (p[key] || 0), 0);
    const count = (i, type) => outList(i).filter(o => o.p && R.dismissal(o.p.how).type === type).length;
    const rows = [
      ['Score', i => `<b>${i.r}/${i.w}</b>`],
      ['Overs', i => `${R.oversText(i.balls)} / ${match.overs}`],
      ['Run Rate', i => R.runRate(i)],
      ['चौके (4)', i => `${sum(i.bats, 4)} = ${sum(i.bats, 4) * 4} run`],
      ['छक्के (6)', i => `${sum(i.bats, 6)} = ${sum(i.bats, 6) * 6} run`],
      ['Dot balls', i => sum(i.bowls, 'dot')],
      ['Wide', i => `${sum(i.bowls, 'wd')} बार • ${i.ex.wd} run`],
      ['No Ball', i => `${sum(i.bowls, 'nb')} बार • ${i.ex.nb} run`],
      ['Bye / Leg Bye', i => `${i.ex.b} / ${i.ex.lb}`],
      ['Total Extras', i => `<b>${i.extras}</b>`],
      ...WICKET_TYPES.map(type => ['Wicket: ' + type, i => count(i, type)])
    ];
    return `<div class="pdf-box bat pdf-numbers"><h3>📊 MATCH SUMMARY</h3><table>
      <thead><tr><th>Detail</th>${innings.map(i => `<th>${esc(teamName(i.bat))}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, value]) => `<tr><td class="who">${label}</td>${innings.map(i => `<td>${value(i)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  /* who got out, how, to which bowler, and what the team had then */
  function pdfWickets(i) {
    if (!i.fow.length) return '<div class="pdf-box bowl"><h3>☝ WICKETS</h3><p class="line">कोई wicket नहीं गिरा</p></div>';
    let before = 0;
    return `<div class="pdf-box bowl"><h3>☝ WICKETS की पूरी detail</h3><table>
      <thead><tr><th>#</th><th>Batsman</th><th>Run (Ball)</th><th>कैसे out</th><th>Bowler</th><th>Fielder</th><th>Team score</th><th>Over</th><th>Partnership</th></tr></thead>
      <tbody>${outList(i).map(({ f, p }) => {
        const d = R.dismissal(p && p.how), partnership = f.r - before;
        before = f.r;
        return `<tr><td>${f.w}</td><td class="who"><b>${esc(f.name)}</b></td><td>${p ? `${p.r} (${p.b})` : '-'}</td><td><b>${d.type}</b></td><td>${esc(d.bowler || '-')}</td><td>${esc(d.fielder || '-')}</td><td>${f.r}/${f.w}</td><td>${f.over}</td><td>${partnership}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function pdfBallByBall(i) {
    const oldest = i.events.slice().reverse();
    const overs = [...new Set(oldest.map(R.eventOver).filter(Boolean))];
    if (!overs.length) return '';
    return `<h3 class="pdf-title">Ball by Ball</h3><div class="pdf-commentary">${overs.map(n => `<div class="pdf-bbb"><h4>Over ${n}</h4>${oldest.filter(e => R.eventOver(e) === n).map(e => {
      const ball = R.eventBall(e);
      return `<p class="${e.includes('WICKET') ? 'out' : ''}"><b>${ball.no}</b>${esc(ball.text)}</p>`;
    }).join('')}</div>`).join('')}</div>`;
  }

  /* One innings: score band, key numbers, batting, bowling, wickets, over by over, ball by ball. */
  function pdfInnings(n) {
    const i = match.data[n];
    const sum = key => i.bats.reduce((t, p) => t + p[key], 0);
    const tiles = [['Overs', R.oversText(i.balls)], ['Run Rate', R.runRate(i)], ['चौके', sum(4)], ['छक्के', sum(6)], ['Extras', i.extras]];
    return `
      <section class="pdf-innings" style="--team:${teams[i.bat].color}">
        <div class="pdf-band">
          ${logo(i.bat, 'pdf-band-logo')}
          <div><small>INNINGS ${n + 1}</small><h2>${esc(teamName(i.bat))}</h2></div>
          <strong>${i.r}/${i.w}</strong>
        </div>
        <div class="pdf-tiles">${tiles.map(t => `<div><small>${t[0]}</small><b>${t[1]}</b></div>`).join('')}</div>
        ${bestOf(i)}
        <div class="pdf-box bat"><h3>🏏 BATTING — ${esc(teamName(i.bat))}</h3>${battingTable(i, true)}</div>
        <div class="pdf-box bowl"><h3>🎯 BOWLING — ${esc(teamName(i.bowl))}</h3>${bowlingTable(i, true)}</div>
        ${pdfWickets(i)}
        ${i.overLog.length ? `<h3 class="pdf-title">Over by Over</h3><div class="pdf-overs">${i.overLog.map(o => `
          <div class="pdf-over"><p><b>Over ${o.no} • ${esc(i.bowls[o.bowler].name)}</b><span>${R.plural(o.runs, 'run')}${overBadges(o)}</span></p><div>${balls(o.balls)}</div></div>`).join('')}</div>` : ''}
        ${pdfBallByBall(i)}
      </section>`;
  }

  /* Squad sheets: every player with role, post and status, plus a blank Remark column. */
  function squadPdf(list) {
    collectEditor(); /* include names typed but not yet saved */
    const status = s => (s < XI ? 'Playing XI' : s === XI ? '12th Player' : 'Bench');
    const sheet = i => {
      const t = teams[i];
      const find = post => { const s = t.meta.findIndex(m => m.post === post); return s >= 0 ? t.players[s] : '—'; };
      const wk = t.players.filter((n, s) => t.meta[s].role === 'Wicket Keeper').join(', ') || '—';
      return `<section class="pdf-squad" style="--team:${t.color}">
        <div class="pdf-band">${logo(i, 'pdf-band-logo')}<div><small>SQUAD • ${esc(config.season)} ${esc(config.year)}</small><h2>${esc(t.name)}</h2></div></div>
        <p class="pdf-squad-line"><b>Captain:</b> ${esc(find('C'))} &nbsp;•&nbsp; <b>Vice Captain:</b> ${esc(find('VC'))} &nbsp;•&nbsp; <b>Wicket Keeper:</b> ${esc(wk)}</p>
        <div class="table-wrap"><table>
          <thead><tr><th>#</th><th>Player</th><th>Role</th><th>Post</th><th>Status</th><th class="remark">Remark</th></tr></thead>
          <tbody>${t.players.map((name, s) => `<tr class="z-${zone(s)}">
            <td class="runs">${s + 1}</td>
            <td class="who"><b>${esc(name)}</b></td>
            <td>${esc(t.meta[s].role)}</td>
            <td>${t.meta[s].post === 'C' ? 'Captain' : t.meta[s].post === 'VC' ? 'Vice Captain' : '—'}</td>
            <td>${status(s)}${t.meta[s].sub ? ' • <b class="sub-text">SUB (swipe)</b>' : ''}</td>
            <td class="remark"></td></tr>`).join('')}
          </tbody></table></div>
      </section>`;
    };
    const head = `<header class="pdf-head"><img src="${GROUP_LOGO}" alt=""><div><h1>${esc(config.season)} RAJ PREMIER LEAGUE ${esc(config.year)}</h1><p>Team Squads</p></div></header>`;
    printPdf(list.map(i => head + sheet(i)).join(''), list.length === 1 ? `RPL Squad - ${teams[list[0]].name}` : 'RPL Squads - All Teams');
  }

  function inningsPdf(n) {
    if (!match) return;
    const i = match.data[n];
    const target = n === 0 ? (i.done ? `${teamName(i.bowl)} को जीत के लिए ${i.r + 1} run चाहिए` : '') : `Target था ${R.target(match)} • ${R.resultText(match, teamName)}`;
    const top = `${match.toss ? `<p class="toss-line">🪙 ${esc(tossText(match.toss))}</p>` : ''}${target ? `<div class="pdf-winner">${esc(target)}</div>` : ''}${pdfNumbers([n])}`;
    printPdf(pdfHead(`Innings ${n + 1} Summary`) + `<div class="pdf-top">${top}</div>` + pdfInnings(n), `RPL Innings ${n + 1} - ${teamName(i.bat)}`);
  }
  function resultPdf() {
    if (!match) return;
    const innings = pdfInnings(0) + (match.innings === 1 ? pdfInnings(1) : '');
    printPdf(pdfHead('Match Result') + pdfSummary() + innings, `RPL Result - ${teamName(match.data[0].bat)} vs ${teamName(match.data[1].bat)}`);
  }

  /* ---------- short description of the match, used for the local snapshots ---------- */
  window.rplSummary = () => {
    if (!match) return { label: series.length ? `${series.length} match poore` : '', key: 'series' + series.length };
    const i = R.cur(match);
    const label = `${teamName(i.bat)} ${i.r}/${i.w} (${R.oversText(i.balls)} ov) • Innings ${match.innings + 1}${match.complete ? ' • Result' : ''}`;
    return { label, key: [match.id, match.innings, Math.floor(i.balls / 6), i.w, match.complete, i.done].join('|') };
  };

  /* ---------- readable copy for the Google Sheet ---------- */
  /* Each row is [style, cells, team colour]; the script paints it to match the site. */
  window.rplSheetRows = () => {
    const rows = [];
    const add = (style, cells, color) => rows.push([style, cells || [], color || '']);
    add('title', ['🏏 RAJ PREMIER LEAGUE']);
    add('sub', [`${config.season} • ${config.year}${match?.note ? ' • ' + match.note : ''}`]);
    add('blank');
    if (match) {
      add('result', [(match.complete ? '🏆 ' : '') + R.resultText(match, teamName)]);
      if (match.toss) add('total', ['🪙 ' + tossText(match.toss)]);
      match.data.forEach((i, n) => {
        if (!i.started) return;
        add('blank');
        add('team', [`INNINGS ${n + 1} • ${teamName(i.bat)}`, '', '', '', '', `${i.r}/${i.w}`, `${R.oversText(i.balls)} ov`], teams[i.bat].color);
        add('bat', ['🏏 Batsman', 'Runs', 'Balls', '4s', '6s', 'Strike Rate', 'Status']);
        i.bats.filter(p => p.order).sort((a, b) => a.order - b.order).forEach(p => add('row', [plain(p), p.r, p.b, p[4], p[6], R.strikeRate(p), p.out ? p.how : 'not out']));
        add('total', [`Total (Extras ${i.extras})`, i.r, i.balls, '', '', 'RR ' + R.runRate(i), R.plural(i.w, 'wicket')]);
        add('bowl', ['🎯 Bowler', 'Overs', 'Runs', 'Wickets', 'Wide', 'No Ball', 'Economy']);
        i.bowls.filter(p => p.b || p.r).forEach(p => add('row', [plain(p), R.oversText(p.b), p.r, p.w, p.wd, p.nb, R.economy(p)]));
      });
    }
    if (series.length) {
      add('blank');
      add('match', ['📊 Matches', 'Teams', '', 'Score', 'Winner', '', 'Man of the Match']);
      series.forEach(m => add('row', [m.date, m.teams, STAGES[m.stage] || '', m.score, m.winner, '', m.mom]));
      const legends = stageMatch('legends');
      if (legends) { add('blank'); add('match', ['👑 Legends Grand Final']); add('row', [legends.teams, legends.score, '', legends.winner, '', '', legends.mom]); }
      const a = awards();
      add('blank');
      add('result', ['🏆 Series Result']);
      if (a.champion !== null) {
        add('total', ['Winner Team', teamName(a.champion)]);
        add('total', ['Runners Up', teamName(a.runner)]);
      }
      if (a.bat) add('row', ['Best Batsman', a.bat.name, teamName(a.bat.team), batLine(a.bat)]);
      if (a.bowl) add('row', ['Best Bowler', a.bowl.name, teamName(a.bowl.team), bowlLine(a.bowl)]);
      if (a.mos) add('row', ['Man of the Series', a.mos.name, teamName(a.mos.team), mosLine(a.mos, a)]);
    }
    return rows;
  };

  /* ---------- actions ---------- */
  /* Runs one scoring change, then saves and redraws. */
  function apply(ok) {
    if (!ok) return false;
    manualSheet = null;
    dismissed = '';
    const wasComplete = series.some(s => s.id === match.id);
    syncSeries();
    save();
    render();
    if (match.complete && !wasComplete) showTab('result');
    if (navigator.vibrate) navigator.vibrate(15);
    return true;
  }
  const opts = () => ({ autoBowler: prefs.autoBowler, autoBatter: prefs.autoBatter });

  const actions = {
    'start-match': startMatch,
    'toss-done': createMatch,
    'toss-cancel': closeToss,
    'go-setup': () => showTab('setup'),
    'go-teams': () => showTab('teams'),
    'go-result': () => showTab('result'),
    'save-teams': saveTeams,
    async undo() {
      if (!match) return;
      if (R.undoTouchesLocked(match) && !(await askPassword('Finish ho chuki innings me badlav ke liye password daalein.'))) return;
      if (!apply(R.undo(match))) toast('Undo करने को कुछ नहीं है');
    },
    'legends-pdf'() { savedMatchPdf(stageMatch('legends')); },
    'teams-pdf'() { squadPdf(teams.map((t, i) => i)); },
    'match-players'() { manualSheet = { type: 'players' }; renderSheet(); },
    swap() { apply(R.manualSwap(match)); },
    wicket() { manualSheet = { type: 'wicket', kind: 'bowled', ball: 'legal', who: 'striker', runs: 0, fielder: '' }; renderSheet(); },
    'change-bowler'() {
      if (!match || R.cur(match).done) return;
      manualSheet = { type: 'bowler' };
      renderSheet();
    },
    'close-sheet'() {
      /* only the openers sheet needs remembering; sheets the user opened can be opened again */
      const key = $('sheetBody').dataset.key;
      if (key !== 'm') dismissed = key;
      closeSheet();
    },
    openers() { dismissed = ''; renderSheet(); },
    'confirm-openers'() {
      if (!R.setOpeners(match, +$('oStriker').value, +$('oNon').value, +$('oBowler').value)) return toast('Striker और Non-Striker अलग होने चाहिए');
      apply(true);
    },
    'confirm-wicket'() {
      const w = { ...manualSheet };
      if (w.kind === 'stumped' && !w.fielder) w.fielder = keeperOf(R.cur(match));
      apply(R.wicket(match, w, opts()));
    },
    'second-innings'() { apply(R.startSecondInnings(match)); },
    'end-innings'() {
      if (!match || R.cur(match).done) return;
      if (confirm('यह innings अभी खत्म करें?')) apply(R.endInnings(match));
    },
    async reset() {
      if (!match) return;
      if (match.data.some(i => i.done) && !(await askPassword('Match me finish ho chuki innings hai. Reset ke liye password daalein.'))) return;
      if (!confirm('चालू मैच पूरा मिट जाएगा। पक्का?')) return;
      if (!match.complete) series = series.filter(s => s.id !== match.id);
      match = null;
      save();
      showTab('setup');
    },
    'innings-pdf'() { if (match) inningsPdf(match.innings); },
    'result-pdf': resultPdf,
    'first-pdf': () => inningsPdf(0),
    'second-pdf': () => inningsPdf(1),
    async 'clear-series'() {
      if (series.length && !(await askPassword('Poore ho chuke matches mitane ke liye password daalein.'))) return;
      if (!confirm('Series का सारा record मिट जाएगा। पक्का?')) return;
      series = [];
      save();
      render();
    }
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.tab) { dismissed = ''; manualSheet = null; swapPick = null; showTab(d.tab); }
    else if (d.tossTeam !== undefined) { toss.winner = +d.tossTeam; drawToss(); }
    else if (d.tossChoice) { toss.choice = d.tossChoice; drawToss(); }
    else if (d.teamPdf !== undefined) squadPdf([+d.teamPdf]);
    else if (d.mpAdd !== undefined) {
      const t = +d.mpAdd, name = $('mpName' + t).value.trim();
      if (!name) return toast('Player ka naam likhein');
      R.addPlayer(match, t, { name, role: $('mpRole' + t).value, extra: true });
      save(); render(); toast(`${name} add ho gaya`);
    }
    else if (d.mpBench) {
      const [t, s] = d.mpBench.split(':').map(Number);
      R.addPlayer(match, t, { name: teams[t].players[s], ...teams[t].meta[s], sub: true, extra: true });
      save(); render();
    }
    else if (d.swap) { const [ti, si] = d.swap.split(':').map(Number); swipe(ti, si); }
    else if (d.act) actions[d.act]?.();
    else if (d.run !== undefined) apply(R.delivery(match, 'run', +d.run, opts()));
    else if (d.over !== undefined) { overFilter = +d.over; renderTimeline(R.cur(match)); }
    else if (d.quick) apply(R.delivery(match, d.quick, 0, opts()));
    else if (d.step) apply(R.changeExtraRuns(match, +d.step));
    else if (d.extra) { manualSheet = { type: 'extra', extra: d.extra }; renderSheet(); }
    else if (d.extrarun !== undefined) apply(R.delivery(match, manualSheet.extra, +d.extrarun, opts()));
    else if (d.bowler !== undefined) {
      const i = R.cur(match), x = +d.bowler;
      if (R.setBowler(match, x)) { i.overJustEnded = false; manualSheet = null; save(); render(); }
      else {
        const limit = R.bowlerLimit(i, x);
        if (limit) {
          const message = `⛔ ${i.bowls[x].name} bowling नहीं कर सकता: ${LIMIT_TEXT[limit]}`;
          $('limitError').textContent = message;
          $('limitError').hidden = false;
          toast(message);
        }
      }
    }
    else if (d.newbat !== undefined) { if (R.sendBatter(match, +d.newbat)) { save(); render(); } }
    else if (d.change) {
      if (R.canScore(match)) { manualSheet = { type: 'batter', end: d.change }; renderSheet(); }
    }
    else if (d.replace !== undefined) apply(R.replaceBatter(match, manualSheet.end, +d.replace));
    else if (d.w) {
      manualSheet[d.w] = d.w === 'runs' ? +d.v : d.v;
      if (d.w === 'ball' && d.v === 'nb') manualSheet.kind = 'runout';
      if (d.w === 'ball' && d.v === 'wd' && !['runout', 'stumped', 'hitwicket'].includes(manualSheet.kind)) manualSheet.kind = 'runout';
      renderSheet();
    }
  });

  document.addEventListener('change', e => {
    if (e.target.id === 'stage') fillStageTeams();
    if (e.target.id === 'mosPick') { config.mos = e.target.value; save(); render(); }
    if (e.target.dataset && e.target.dataset.stageFor !== undefined) editSeries(+e.target.dataset.stageFor, { stage: e.target.value });
    if (e.target.dataset && e.target.dataset.tieFor !== undefined) editSeries(+e.target.dataset.tieFor, { tieWinner: e.target.value === '' ? undefined : +e.target.value });
    if (e.target.id === 'autoBowler' || e.target.id === 'autoBatter') { prefs[e.target.id] = e.target.checked; write('rplPrefs', prefs); }
    if (e.target.id === 'fielder' && manualSheet) manualSheet.fielder = e.target.value;
    if (e.target.matches && e.target.matches('select.post')) onePost(e.target);
    const mpName = e.target.dataset && e.target.dataset.mpName, mpAbs = e.target.dataset && e.target.dataset.mpAbs;
    if (mpName) {
      const [t, x] = mpName.split(':').map(Number);
      if (R.renamePlayer(match, t, x, e.target.value)) { save(); render(); } else toast('Naam nahi badla');
    }
    if (mpAbs) {
      const [t, x] = mpAbs.split(':').map(Number);
      if (R.setAbsent(match, t, x, e.target.checked)) { save(); render(); } else { e.target.checked = false; toast('Ye player khel chuka hai'); }
    }
  });

  showTab(match ? 'score' : 'setup');
})();
