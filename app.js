/* RPL screen code: saving, drawing the pages, buttons, PDF. Rules live in engine.js */
(function () {
  'use strict';
  const R = window.RPL;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- saved data ---------- */
  const GROUP_LOGO = 'assets/web/group.webp';
  const DEFAULT_TEAMS = [
    { name: 'RAJ KINGS XI', color: '#e5261f', logo: 'assets/web/kings.webp' },
    { name: 'RAJ ROYALS XI', color: '#12865c', logo: 'assets/web/royals.webp' },
    { name: 'RAJ STRIKERS XI', color: '#d99a00', logo: 'assets/web/strikers.webp' },
    { name: 'RAJ SUPER XI', color: '#0066b3', logo: 'assets/web/super.webp' },
    { name: 'RAJ LEGENDS XI', color: '#7c3aed', logo: GROUP_LOGO },
    { name: 'RAJ LEGENDS ELITE XI', color: '#0f172a', logo: GROUP_LOGO }
  ];
  const defaultPlayers = () => Array.from({ length: 11 }, (_, i) => 'Player ' + (i + 1));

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
    return { name: s.name || d.name, color: d.color, img: uploaded || d.logo, players: s.players?.length ? s.players : defaultPlayers() };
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
      date: at >= 0 ? series[at].date : new Date().toLocaleString(),
      teams: `${teamName(match.data[0].bat)} vs ${teamName(match.data[1].bat)}`,
      score: match.data.map(i => `${i.r}/${i.w}`).join(' & '),
      winner: R.resultText(match, teamName),
      mom: pom ? `${pom.name} (${pom.team})` : '-',
      data: JSON.parse(JSON.stringify(match.data))
    };
    if (at >= 0) series[at] = entry; else series.push(entry);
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
    const options = teams.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('');
    const a = match ? match.teamA : 0, b = match ? match.teamB : 1;
    $('teamA').innerHTML = options;
    $('teamB').innerHTML = options;
    $('teamA').value = a;
    $('teamB').value = b;
    $('season').innerHTML = Array.from({ length: 12 }, (_, i) => `<option>RPL-${i + 1}</option>`).join('');
    $('season').value = config.season;
    $('year').value = config.year;
    $('overs').value = match ? match.overs : 5;
    $('note').value = match?.note || '';
    fillBatFirst();
  }
  function fillBatFirst() {
    const ids = [$('teamA').value, $('teamB').value];
    $('batFirst').innerHTML = ids.map(i => `<option value="${i}">${esc(teamName(+i))}</option>`).join('');
  }

  function startMatch() {
    const a = +$('teamA').value, b = +$('teamB').value;
    if (a === b) return toast('दो अलग teams चुनें');
    const overs = Math.floor(+$('overs').value);
    if (!(overs >= 1 && overs <= 50)) return toast('Overs 1 से 50 के बीच लिखें');
    if (match && !match.complete && match.data[0].balls > 0 && !confirm('चालू मैच हट जाएगा। नया मैच शुरू करें?')) return;
    config = { season: $('season').value, year: $('year').value };
    const first = +$('batFirst').value, second = first === a ? b : a;
    match = {
      id: 'm' + Date.now(), teamA: a, teamB: b, overs, note: $('note').value.trim(), innings: 0, complete: false, history: [],
      data: [
        R.emptyInnings(first, second, teams[first].players, teams[second].players),
        R.emptyInnings(second, first, teams[second].players, teams[first].players)
      ]
    };
    save();
    showTab('score');
  }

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

    $('scoreHero').style.setProperty('--team', teams[i.bat].color);
    $('scoreHero').innerHTML = `
      <div class="hero-top">
        ${logo(i.bat, 'hero-logo')}
        <div class="hero-team"><b>${esc(teamName(i.bat))}</b><span>vs ${esc(teamName(i.bowl))}</span></div>
        <span class="badge ${match.complete ? 'done' : ''}">${match.complete ? 'RESULT' : '● LIVE'}</span>
      </div>
      <div class="hero-score">
        <strong>${i.r}<em>/${i.w}</em></strong>
        <span>${R.oversText(i.balls)} <small>/ ${match.overs} ov</small></span>
      </div>
      <p class="hero-line">${esc(line)}</p>
      ${second ? `<p class="muted">${esc(teamName(match.data[0].bat))}: ${match.data[0].r}/${match.data[0].w} (${R.oversText(match.data[0].balls)})</p>` : ''}
      <div class="stat-row">${stats.map(s => `<div><small>${s[0]}</small><b>${s[1]}</b></div>`).join('')}</div>`;
  }

  const ballClass = l => l.includes('W') && !l.startsWith('Wd') || l.endsWith('+W') ? 'w' : l === '4' ? 'four' : l === '6' ? 'six' : /Wd|Nb|B|Lb/.test(l) ? 'ex' : '';
  const balls = list => list.map(l => `<span class="ball ${ballClass(l)}">${l}</span>`).join('');

  function renderOver(i) {
    const o = i.overLog.at(-1);
    const live = o && !o.done ? o : null;
    const previous = i.overLog.filter(x => x.done).reverse(); /* every over, newest first */
    const box = (title, runs, list, cls) => `
      <div class="over-box ${cls}">
        <div class="over-box-head"><b>${title}</b><span>${runs}</span></div>
        <div class="balls">${list}</div>
      </div>`;
    $('thisOver').innerHTML =
      box(live ? `इस over • Over ${live.no} • ${esc(i.bowls[live.bowler].name)}` : 'इस over', live ? R.plural(live.runs, 'run') : '', live ? balls(live.balls) : '<span class="muted">नया over</span>', 'live') +
      previous.map(p => box(`Over ${p.no} • ${esc(i.bowls[p.bowler].name)}`, R.plural(p.runs, 'run'), balls(p.balls), 'old')).join('');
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
    $('extraBar').hidden = !e;
    if (!e) return;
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
        <div class="player-head"><h4><button class="name-btn" data-change="${onStrike ? 'striker' : 'non'}" title="Batsman बदलें">${esc(p.name)} ✎</button></h4><span>${onStrike ? '🏏 STRIKE पर' : 'दूसरे छोर पर'}</span></div>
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
          <div class="player-head"><h4><button class="name-btn" data-act="change-bowler" title="Bowler बदलें">${esc(bo.name)} ✎</button></h4></div>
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
    $('overSummary').innerHTML = o ? `<div class="over-summary"><b>Over ${o.no} • ${o.bowlers.map(x => esc(i.bowls[x].name)).join(', ')} • ${R.plural(o.runs, 'run')}</b><div class="balls">${balls(o.balls)}</div></div>` : '';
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
    renderExtraBar(i);
    renderCommentary(i);
    const can = R.canScore(match);
    document.querySelectorAll('.pad button, [data-act="swap"]').forEach(b => { b.disabled = !can; });
    $('autoBowler').checked = prefs.autoBowler;
    $('autoBatter').checked = prefs.autoBatter;
    renderTimeline(i);
  }

  /* ---------- full scorecard ---------- */
  function battingTable(i) {
    const batted = i.bats.map((p, x) => ({ p, x })).filter(o => o.p.order).sort((a, b) => a.p.order - b.p.order);
    const waiting = i.bats.filter(p => !p.order).map(p => p.name);
    const ex = i.ex;
    return `<div class="table-wrap"><table>
      <thead><tr><th>Batsman</th><th>R</th><th>B</th><th>0s</th><th>1s</th><th>2s</th><th>3s</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
      <tbody>${batted.map(({ p, x }) => `<tr class="${!p.out && !i.done && (x === i.striker || x === i.non) ? 'on' : ''}">
        <td class="who"><b>${esc(p.name)}${!p.out && !i.done && x === i.striker ? ' *' : ''}</b><small>${p.out ? esc(p.how) : 'not out'}</small></td>
        <td class="runs">${p.r}</td><td>${p.b}</td><td>${p.dot}</td><td>${p[1]}</td><td>${p[2]}</td><td>${p[3]}</td><td>${p[4]}</td><td>${p[6]}</td><td>${R.strikeRate(p)}</td></tr>`).join('') || '<tr><td colspan="10">अभी batting शुरू नहीं हुई</td></tr>'}
      </tbody></table></div>
      <p class="line"><b>Extras ${i.extras}</b> (Wd ${ex.wd}, Nb ${ex.nb}, B ${ex.b}, Lb ${ex.lb})</p>
      <p class="line"><b>Total ${i.r}/${i.w}</b> in ${R.oversText(i.balls)} overs • Run Rate ${R.runRate(i)}</p>
      ${waiting.length && batted.length ? `<p class="line muted">${i.done ? 'Did not bat' : 'Yet to bat'}: ${waiting.map(esc).join(', ')}</p>` : ''}
      ${i.fow.length ? `<p class="line muted">Fall of wickets: ${i.fow.map(f => `${f.r}/${f.w} (${esc(f.name)}, ${f.over})`).join(' • ')}</p>` : ''}`;
  }

  function bowlingTable(i) {
    const used = i.bowls.filter(p => p.b || p.r || p.w || p.wd || p.nb);
    return `<div class="table-wrap"><table>
      <thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>0s</th><th>Wd</th><th>Nb</th><th>Eco</th><th>Avg</th></tr></thead>
      <tbody>${used.map(p => `<tr><td class="who"><b>${esc(p.name)}</b></td><td>${R.oversText(p.b)}</td><td>${p.m}</td><td>${p.r}</td><td class="runs">${p.w}</td><td>${p.dot}</td><td>${p.wd}</td><td>${p.nb}</td><td>${R.economy(p)}</td><td>${p.w ? (p.r / p.w).toFixed(2) : '-'}</td></tr>`).join('') || '<tr><td colspan="10">अभी bowling शुरू नहीं हुई</td></tr>'}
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
      <div class="innings-head">${logo(i.bat, 'mid-logo')}<div><small>INNINGS ${n + 1}</small><h2>${esc(teamName(i.bat))}</h2></div><div class="innings-score">${i.r}/${i.w}<small>${R.oversText(i.balls)} ov</small></div></div>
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
    const side = i => `<div class="side">${logo(i.bat, 'big-logo')}<b>${esc(teamName(i.bat))}</b><span>${i.r}/${i.w} <small>(${R.oversText(i.balls)} ov)</small></span></div>`;
    return `<div class="card glass banner">
      <p class="muted">${esc(config.season)} ${esc(config.year)}${match.note ? ' • ' + esc(match.note) : ''}</p>
      <div class="versus">${side(a)}<em>VS</em>${side(b)}</div>
      <div class="winner">${match.complete ? '🏆 ' : ''}${esc(R.resultText(match, teamName))}</div>
      ${pom ? `<div class="mom"><small>${match.complete ? 'MAN OF THE MATCH' : 'अब तक सबसे अच्छा खेल'}</small><b>${esc(pom.name)}</b><span>${esc(pom.team)} • ${esc(R.performanceText(pom))}</span></div>` : ''}
    </div>`;
  }

  function renderResult() {
    if (!match) { $('resultBox').innerHTML = noMatchHtml; return; }
    $('resultBox').innerHTML = resultBanner() + '<div class="savebar glass"><button class="btn primary big" data-act="result-pdf">⬇ पूरा Result PDF Download करें</button></div>';
  }

  function renderSeries() {
    const bat = {}, bowl = {}, table = {};
    const row = t => (table[t] = table[t] || { p: 0, w: 0, l: 0, t: 0, pts: 0 });
    series.forEach(m => {
      const names = m.data.map(i => teamName(i.bat));
      names.forEach(n => row(n).p++);
      const winner = names.find(n => m.winner.startsWith(n + ' won'));
      names.forEach(n => {
        if (!winner) { row(n).t++; row(n).pts += 1; }
        else if (n === winner) { row(n).w++; row(n).pts += 2; }
        else row(n).l++;
      });
      m.data.forEach(inn => {
        inn.bats.forEach(p => {
          if (!p.b && !p.r) return;
          const k = p.name + '|' + teamName(inn.bat);
          bat[k] = bat[k] || { name: p.name, team: teamName(inn.bat), r: 0, b: 0 };
          bat[k].r += p.r; bat[k].b += p.b;
        });
        inn.bowls.forEach(p => {
          if (!p.b && !p.r) return;
          const k = p.name + '|' + teamName(inn.bowl);
          bowl[k] = bowl[k] || { name: p.name, team: teamName(inn.bowl), r: 0, b: 0, w: 0 };
          bowl[k].r += p.r; bowl[k].b += p.b; bowl[k].w += p.w;
        });
      });
    });
    if (!series.length) {
      $('seriesBox').innerHTML = '<div class="card glass empty"><h2>अभी कोई मैच पूरा नहीं हुआ</h2><p class="muted">मैच खत्म होते ही वह यहाँ अपने आप जुड़ जाएगा।</p></div>';
      return;
    }
    const topBat = Object.values(bat).sort((a, b) => b.r - a.r || a.b - b.b)[0];
    const topBowl = Object.values(bowl).sort((a, b) => b.w - a.w || a.r - b.r)[0];
    const allRound = {};
    Object.entries(bat).forEach(([k, p]) => { allRound[k] = { name: p.name, team: p.team, s: p.r }; });
    Object.entries(bowl).forEach(([k, p]) => { allRound[k] = allRound[k] || { name: p.name, team: p.team, s: 0 }; allRound[k].s += p.w * 20; });
    const mos = Object.values(allRound).sort((a, b) => b.s - a.s)[0];
    const card = (label, who, text) => `<div><small>${label}</small><b>${who ? esc(who.name) : '-'}</b><span>${who ? esc(who.team) + ' • ' + text : ''}</span></div>`;
    $('seriesBox').innerHTML = `
      <div class="card glass"><h2>Series Awards</h2><div class="best">
        ${card('🏅 Man of the Series', mos, 'सबसे ज़्यादा असर')}
        ${card('🏏 Best Batsman', topBat, topBat ? `${topBat.r} runs, SR ${R.strikeRate(topBat)}` : '')}
        ${card('🎯 Best Bowler', topBowl, topBowl ? `${topBowl.w} wickets, Eco ${R.economy(topBowl)}` : '')}
      </div></div>
      <div class="card glass"><h2>Points Table</h2><div class="table-wrap"><table>
        <thead><tr><th>Team</th><th>P</th><th>W</th><th>L</th><th>T</th><th>Pts</th></tr></thead>
        <tbody>${Object.entries(table).sort((a, b) => b[1].pts - a[1].pts).map(([n, t]) => `<tr><td class="who"><b>${esc(n)}</b></td><td>${t.p}</td><td>${t.w}</td><td>${t.l}</td><td>${t.t}</td><td class="runs">${t.pts}</td></tr>`).join('')}</tbody>
      </table></div></div>
      <div class="card glass"><h2>Matches</h2><div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Teams</th><th>Score</th><th>Winner</th><th>MoM</th></tr></thead>
        <tbody>${series.map(m => `<tr><td>${esc(m.date)}</td><td>${esc(m.teams)}</td><td>${esc(m.score)}</td><td>${esc(m.winner)}</td><td>${esc(m.mom)}</td></tr>`).join('')}</tbody>
      </table></div><button class="btn danger" data-act="clear-series">Series मिटाएँ</button></div>`;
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
  function renderTeamEditor() {
    $('teamEditor').innerHTML = teams.map((t, i) => `
      <div class="card glass team-card" style="--team:${t.color}">
        <div class="team-card-head">${logo(i, 'mid-logo')}<b>${esc(t.name)}</b></div>
        <label>Team का नाम<input id="tn${i}" value="${esc(t.name)}"></label>
        <label>11 Players<textarea id="tp${i}" rows="11">${esc(t.players.join('\n'))}</textarea></label>
        <label>Logo बदलें<input id="tl${i}" type="file" accept="image/*"></label>
      </div>`).join('');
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
    for (let i = 0; i < teams.length; i++) {
      const name = $('tn' + i).value.trim();
      const list = $('tp' + i).value.split(/\r?\n/).map(x => x.trim()).slice(0, 11);
      while (list.length < 11) list.push('');
      teams[i].name = name || teams[i].name;
      teams[i].players = list.map((p, x) => p || 'Player ' + (x + 1));
      const file = $('tl' + i).files[0];
      if (file) {
        try { teams[i].img = await shrinkImage(file); }
        catch (e) { toast('यह image नहीं खुली'); }
      }
    }
    if (!write('rplTeams', teams)) return;
    if (match && !match.complete) {
      match.data.forEach(inn => {
        inn.bats.forEach((p, x) => { p.name = teams[inn.bat].players[x]; });
        inn.bowls.forEach((p, x) => { p.name = teams[inn.bowl].players[x]; });
      });
      match.history = [];
      save();
    }
    renderTeamEditor();
    toast('✔ Teams save हो गईं');
  }

  /* ---------- pop-up sheets ---------- */
  let manualSheet = null; /* a sheet the user opened: wicket, extra, bowler, batter */
  let dismissed = '';

  const closeSheet = () => { manualSheet = null; renderSheet(); };

  function playerOptions(list, indexes, selected) {
    return indexes.map(x => `<option value="${x}" ${x === selected ? 'selected' : ''}>${esc(list[x].name)}</option>`).join('');
  }

  function bowlerList(i, selected) {
    const blocked = i.balls % 6 === 0 ? i.lastBowler : -1;
    const order = i.bowls.map((p, x) => x).sort((a, b) => (i.bowls[b].b > 0) - (i.bowls[a].b > 0));
    return `<div class="pick-list">${order.map(x => {
      const p = i.bowls[x];
      const figures = p.b || p.r ? `${R.oversText(p.b)} ov • ${p.r} run • ${p.w} wkt` : 'अभी bowling नहीं की';
      return `<button class="pick ${x === selected ? 'selected' : ''}" data-bowler="${x}" ${x === blocked ? 'disabled' : ''}><b>${esc(p.name)}</b><small>${x === blocked ? 'पिछला over डाला' : figures}</small></button>`;
    }).join('')}</div>`;
  }

  function sheetContent() {
    if (!match || tabName !== 'score') return null;
    const i = R.cur(match);
    const all = i.bats.map((p, x) => x);

    if (!i.started && !i.done) {
      return { key: 'open' + match.innings, html: `
        <h2>${match.innings ? 'दूसरी' : 'पहली'} Innings — कौन खेलेगा?</h2>
        <p class="muted">${esc(teamName(i.bat))} batting${match.innings ? ` • Target ${R.target(match)}` : ''}</p>
        <label>Striker (पहली ball खेलेगा)<select id="oStriker">${playerOptions(i.bats, all, 0)}</select></label>
        <label>Non-Striker<select id="oNon">${playerOptions(i.bats, all, 1)}</select></label>
        <label>पहला Bowler — ${esc(teamName(i.bowl))}<select id="oBowler">${playerOptions(i.bowls, i.bowls.map((p, x) => x), 0)}</select></label>
        <button class="btn primary big" data-act="confirm-openers">खेल शुरू करें ▶</button>` };
    }
    if (i.askBatter) {
      const waiting = R.yetToBat(i).sort((a, b) => !!i.bats[a].order - !!i.bats[b].order);
      return { key: 'bat' + i.w, html: `
        <h2>नया Batsman चुनें</h2>
        <p class="muted">${esc(i.events[0] || '')}</p>
        <div class="pick-list">${waiting.map(x => `<button class="pick" data-newbat="${x}"><b>${esc(i.bats[x].name)}</b></button>`).join('')}</div>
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
        <div class="pick-list">${R.yetToBat(i).map(x => `<button class="pick" data-replace="${x}"><b>${esc(i.bats[x].name)}</b></button>`).join('')}</div>` };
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
      ${needsFielder ? `<label>${w.kind === 'stumped' ? 'Wicket keeper' : 'Fielder'}<select id="fielder"><option value="">— चुनें —</option>${i.bowls.map(p => `<option ${p.name === w.fielder ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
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
      <div><h1>${esc(config.season)} RAJ PREMIER LEAGUE ${esc(config.year)}</h1><p>${label}${match.note ? ' • ' + esc(match.note) : ''}</p></div>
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
      ${pom ? `<div class="pdf-mom"><small>⭐ ${match.complete ? 'MAN OF THE MATCH' : 'अब तक सबसे अच्छा खेल'} ⭐</small><b>${esc(pom.name)}</b><span>${esc(pom.team)} • ${esc(R.performanceText(pom))}</span></div>` : ''}
      ${stars(a, 0)}${stars(b, 1)}`;
  }

  /* One innings: score band, key numbers, batting, bowling, over by over. */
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
        <div class="pdf-box bat"><h3>🏏 BATTING — ${esc(teamName(i.bat))}</h3>${battingTable(i)}</div>
        <div class="pdf-box bowl"><h3>🎯 BOWLING — ${esc(teamName(i.bowl))}</h3>${bowlingTable(i)}</div>
        ${i.overLog.length ? `<h3 class="pdf-title">Over by Over</h3><div class="pdf-overs">${i.overLog.map(o => `
          <div class="pdf-over"><p><b>Over ${o.no} • ${esc(i.bowls[o.bowler].name)}</b><span>${R.plural(o.runs, 'run')}</span></p><div>${balls(o.balls)}</div></div>`).join('')}</div>` : ''}
      </section>`;
  }

  function inningsPdf(n) {
    if (!match) return;
    printPdf(pdfHead(`Innings ${n + 1} Summary`) + pdfInnings(n), `RPL Innings ${n + 1} - ${teamName(match.data[n].bat)}`);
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
      match.data.forEach((i, n) => {
        if (!i.started) return;
        add('blank');
        add('team', [`INNINGS ${n + 1} • ${teamName(i.bat)}`, '', '', '', '', `${i.r}/${i.w}`, `${R.oversText(i.balls)} ov`], teams[i.bat].color);
        add('bat', ['🏏 Batsman', 'Runs', 'Balls', '4s', '6s', 'Strike Rate', 'Status']);
        i.bats.filter(p => p.order).sort((a, b) => a.order - b.order).forEach(p => add('row', [p.name, p.r, p.b, p[4], p[6], R.strikeRate(p), p.out ? p.how : 'not out']));
        add('total', [`Total (Extras ${i.extras})`, i.r, i.balls, '', '', 'RR ' + R.runRate(i), `${i.w} wickets`]);
        add('bowl', ['🎯 Bowler', 'Overs', 'Runs', 'Wickets', 'Wide', 'No Ball', 'Economy']);
        i.bowls.filter(p => p.b || p.r).forEach(p => add('row', [p.name, R.oversText(p.b), p.r, p.w, p.wd, p.nb, R.economy(p)]));
      });
    }
    if (series.length) {
      add('blank');
      add('match', ['📊 Matches', 'Teams', '', 'Score', 'Winner', '', 'Man of the Match']);
      series.forEach(m => add('row', [m.date, m.teams, '', m.score, m.winner, '', m.mom]));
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
    'go-setup': () => showTab('setup'),
    'go-teams': () => showTab('teams'),
    'go-result': () => showTab('result'),
    'save-teams': saveTeams,
    undo() { if (match && !apply(R.undo(match))) toast('Undo करने को कुछ नहीं है'); },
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
      apply(R.wicket(match, w, opts()));
    },
    'second-innings'() { apply(R.startSecondInnings(match)); },
    'end-innings'() {
      if (!match || R.cur(match).done) return;
      if (confirm('यह innings अभी खत्म करें?')) apply(R.endInnings(match));
    },
    reset() {
      if (!match || !confirm('चालू मैच पूरा मिट जाएगा। पक्का?')) return;
      if (!match.complete) series = series.filter(s => s.id !== match.id);
      match = null;
      save();
      showTab('setup');
    },
    'innings-pdf'() { if (match) inningsPdf(match.innings); },
    'result-pdf': resultPdf,
    'first-pdf': () => inningsPdf(0),
    'clear-series'() {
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
    if (d.tab) { dismissed = ''; manualSheet = null; showTab(d.tab); }
    else if (d.act) actions[d.act]?.();
    else if (d.run !== undefined) apply(R.delivery(match, 'run', +d.run, opts()));
    else if (d.over !== undefined) { overFilter = +d.over; renderTimeline(R.cur(match)); }
    else if (d.quick) apply(R.delivery(match, d.quick, 0, opts()));
    else if (d.step) apply(R.changeExtraRuns(match, +d.step));
    else if (d.extra) { manualSheet = { type: 'extra', extra: d.extra }; renderSheet(); }
    else if (d.extrarun !== undefined) apply(R.delivery(match, manualSheet.extra, +d.extrarun, opts()));
    else if (d.bowler !== undefined) {
      if (R.setBowler(match, +d.bowler)) { R.cur(match).overJustEnded = false; manualSheet = null; save(); render(); }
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
    if (e.target.id === 'teamA' || e.target.id === 'teamB') fillBatFirst();
    if (e.target.id === 'autoBowler' || e.target.id === 'autoBatter') { prefs[e.target.id] = e.target.checked; write('rplPrefs', prefs); }
    if (e.target.id === 'fielder' && manualSheet) manualSheet.fielder = e.target.value;
  });

  showTab(match ? 'score' : 'setup');
})();
