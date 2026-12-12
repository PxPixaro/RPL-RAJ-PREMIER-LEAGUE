/* RPL scoring engine: cricket rules only, no screen code.
   `m` is the match object: {innings, overs, data:[inn, inn], complete, history} */
(function (root) {
  'use strict';

  const MAX_WICKETS = 10;
  const num = v => Number(v) || 0;

  /* Fewer than 11 players? The innings ends when only one batsman is left. */
  const maxWickets = inn => Math.max(1, Math.min(MAX_WICKETS, inn.bats.filter(p => !p.absent).length - 1));
  const batPlayed = p => !!(p.order || p.b || p.r || p.out);
  const bowlPlayed = p => !!(p.b || p.r || p.w || p.wd || p.nb);

  /* A player is a plain name, or {name, role, post ('C' / 'VC'), sub (came in by swipe)}. */
  const who = x => (typeof x === 'string' ? { name: x } : x);
  const marks = o => ({ role: o.role || '', post: o.post || '', sub: !!o.sub, twelfth: !!o.twelfth, extra: !!o.extra });
  function newBatter(x) {
    const o = who(x);
    return { name: o.name, ...marks(o), absent: false, r: 0, b: 0, dot: 0, 1: 0, 2: 0, 3: 0, 4: 0, 6: 0, out: false, how: '', order: 0 };
  }
  function newBowlerStat(x) {
    const o = who(x);
    return { name: o.name, ...marks(o), absent: false, r: 0, b: 0, w: 0, wd: 0, nb: 0, m: 0, dot: 0 };
  }

  function emptyInnings(bat, bowl, batPlayers, bowlPlayers) {
    const inn = {
      bat, bowl, r: 0, w: 0, balls: 0, extras: 0,
      ex: { wd: 0, nb: 0, b: 0, lb: 0 },
      bats: batPlayers.map(newBatter),
      bowls: bowlPlayers.map(newBowlerStat),
      events: [], overLog: [], fow: [],
      partner: { r: 0, b: 0 },
      striker: 0, non: 1, bowler: 0, lastBowler: -1,
      started: false, askBatter: false, askBowler: false, overJustEnded: false, done: false
    };
    /* batting order is given when the openers are chosen (setOpeners) */
    return inn;
  }

  /* Fills in fields missing from matches saved by the older version of the app. */
  function upgradeInnings(inn) {
    const played = num(inn.balls) > 0 || num(inn.r) > 0;
    inn.ex = inn.ex || { wd: 0, nb: 0, b: 0, lb: 0 };
    inn.bats.forEach((p, i) => {
      ['r', 'b', 'dot', 1, 2, 3, 4, 6].forEach(k => { p[k] = num(p[k]); });
      p.how = p.how || (p.out ? 'out' : '');
      p.order = p.order || ((p.b || p.r || p.out || i === inn.striker || i === inn.non) ? i + 1 : 0);
    });
    inn.bowls.forEach(p => { ['r', 'b', 'w', 'wd', 'nb', 'm', 'dot'].forEach(k => { p[k] = num(p[k]); }); });
    inn.events = inn.events || [];
    inn.overLog = inn.overLog || [];
    inn.fow = inn.fow || [];
    inn.partner = inn.partner || { r: 0, b: 0 };
    if (inn.lastBowler === undefined) inn.lastBowler = -1;
    if (inn.started === undefined) inn.started = played;
    inn.askBatter = !!inn.askBatter;
    inn.askBowler = !!inn.askBowler;
    inn.overJustEnded = !!inn.overJustEnded;
    inn.done = !!inn.done;
    return inn;
  }

  const cur = m => m.data[m.innings];
  const oversText = balls => Math.floor(balls / 6) + '.' + (balls % 6);
  const runRate = i => i.balls ? (i.r * 6 / i.balls).toFixed(2) : '0.00';
  const strikeRate = p => p.b ? (p.r * 100 / p.b).toFixed(2) : '0.00';
  const economy = p => p.b ? (p.r * 6 / p.b).toFixed(2) : '0.00';
  const target = m => m.data[0].r + 1;
  const ballsLeft = m => Math.max(0, m.overs * 6 - cur(m).balls);

  function snapshot(m) {
    m.history = m.history || [];
    m.history.push(JSON.stringify({ innings: m.innings, data: m.data, complete: !!m.complete }));
    if (m.history.length > 60) m.history.shift();
    /* any new change closes the +/- control of the previous wide or no ball */
    if (cur(m)) cur(m).lastExtra = null;
  }

  function undo(m) {
    if (!m.history || !m.history.length) return false;
    const s = JSON.parse(m.history.pop());
    /* history saved by the old version was just the data array */
    if (Array.isArray(s)) { m.data = s.map(upgradeInnings); m.complete = false; }
    else { m.innings = s.innings; m.data = s.data; m.complete = s.complete; }
    return true;
  }

  function canScore(m) {
    const i = cur(m);
    return !!i && i.started && !i.done && !m.complete && !i.askBatter && !i.askBowler;
  }

  /* Bowling limit: nobody bowls more than 3 overs, and only TWO bowlers may bowl a 3rd over.
     An over counts for every bowler who bowled any ball of it. */
  const MAX_OVERS = 3, FULL_QUOTA_BOWLERS = 2;
  const oversOf = (inn, x) => inn.overLog.filter(o => (o.bowlers || [o.bowler]).includes(x)).length;

  /* '' = may bowl now; 'max' = has bowled 3; 'third' = two others already have their 3rd over */
  function bowlerLimit(inn, x) {
    const running = inn.overLog[inn.overLog.length - 1];
    if (running && !running.done && running.bowlers.includes(x)) return ''; /* already bowling this over */
    const used = oversOf(inn, x);
    if (used >= MAX_OVERS) return 'max';
    if (used === MAX_OVERS - 1 && inn.bowls.filter((p, y) => y !== x && oversOf(inn, y) >= MAX_OVERS).length >= FULL_QUOTA_BOWLERS) return 'third';
    return '';
  }

  const inARow = (inn, x) => inn.balls % 6 === 0 && x === inn.lastBowler;
  /* false only when the limit would leave nobody at all to bowl */
  const someoneCanBowl = inn => inn.bowls.some((p, x) => !p.absent && !inARow(inn, x) && !bowlerLimit(inn, x));

  /* The bowler who bowled the over before last comes back; otherwise the next one in the list. */
  function suggestBowler(inn) {
    const last = inn.lastBowler;
    const prev = inn.overLog.length >= 2 ? inn.overLog[inn.overLog.length - 2].bowler : -1;
    const may = x => x !== last && !inn.bowls[x].absent && !inn.bowls[x].twelfth && !bowlerLimit(inn, x);
    if (prev >= 0 && may(prev)) return prev;
    const n = inn.bowls.length;
    const order = Array.from({ length: n - 1 }, (_, k) => (last + 1 + k) % n);
    const fresh = order.find(x => may(x) && !inn.bowls[x].b);
    if (fresh !== undefined) return fresh;
    const any = order.find(may);
    if (any !== undefined) return any;
    const spare = order.find(x => !inn.bowls[x].absent);
    return spare !== undefined ? spare : (last + 1) % n;
  }

  /* Wickets and extra runs of one over, read from its ball labels. */
  function overStats(o) {
    let wickets = 0, extras = 0;
    o.balls.forEach(label => {
      if (label === 'W' || label.endsWith('+W')) wickets++;
      const wide = /^Wd(?:\+(\d+))?/.exec(label);
      const bye = /^(\d+)(B|Lb)$/.exec(label);
      if (wide) extras += 1 + Number(wide[1] || 0);
      else if (label.startsWith('Nb')) extras += 1;
      else if (bye) extras += Number(bye[1]);
    });
    return { wickets, extras };
  }

  function currentOver(inn) {
    let o = inn.overLog[inn.overLog.length - 1];
    if (!o || o.done) {
      o = { no: Math.floor(inn.balls / 6) + 1, bowler: inn.bowler, balls: [], runs: 0, conceded: 0, bowlers: [], done: false };
      inn.overLog.push(o);
    }
    o.bowler = inn.bowler;
    if (!o.bowlers.includes(inn.bowler)) o.bowlers.push(inn.bowler);
    return o;
  }

  function swapEnds(inn) {
    [inn.striker, inn.non] = [inn.non, inn.striker];
  }

  function addToOver(inn, label, total, conceded) {
    const o = currentOver(inn);
    o.balls.push(label);
    o.runs += total;
    o.conceded += conceded;
    return o;
  }

  function endOverIfComplete(inn, legal) {
    if (!legal || inn.balls % 6 !== 0) return false;
    const o = inn.overLog[inn.overLog.length - 1];
    if (o) {
      o.done = true;
      if (o.conceded === 0 && o.bowlers.length === 1 && o.balls.length >= 6) inn.bowls[o.bowler].m++;
    }
    swapEnds(inn);
    return true;
  }

  function checkInningsEnd(m) {
    const i = cur(m);
    const chased = m.innings === 1 && i.r >= target(m);
    if (i.w >= maxWickets(i) || i.balls >= m.overs * 6 || chased) {
      i.done = true;
      i.askBatter = false;
      i.askBowler = false;
      i.overJustEnded = false;
      if (m.innings === 1) m.complete = true;
    }
  }

  function afterBall(m, legal, autoBowler) {
    const i = cur(m);
    i.overJustEnded = false;
    i.autoIn = -1;
    const over = endOverIfComplete(i, legal);
    if (over) {
      i.lastBowler = i.bowler;
      i.overJustEnded = true;
      i.bowler = suggestBowler(i);
      if (!autoBowler) i.askBowler = true;
    }
    checkInningsEnd(m);
  }

  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  /* type: 'run' (off the bat), 'wd', 'nb', 'bye', 'lb'.
     runs: for wd/nb it is the runs IN ADDITION to the 1 penalty run. */
  function delivery(m, type, runs, opts) {
    if (!canScore(m)) return false;
    runs = num(runs);
    snapshot(m);
    const i = cur(m);
    const bat = i.bats[i.striker];
    const bo = i.bowls[i.bowler];
    const legal = type !== 'wd' && type !== 'nb';
    const total = legal ? runs : runs + 1;
    let conceded = 0, label, text;

    if (type === 'run') {
      bat.r += runs; bat.b++; conceded = runs;
      if (runs === 0) { bat.dot++; bo.dot++; }
      else if (bat[runs] !== undefined) bat[runs]++;
      label = String(runs);
      text = runs === 4 ? 'FOUR!' : runs === 6 ? 'SIX!' : runs === 0 ? 'no run' : plural(runs, 'run');
    } else if (type === 'wd') {
      conceded = total; bo.wd++; i.ex.wd += total; i.extras += total;
      label = runs ? 'Wd+' + runs : 'Wd';
      text = 'Wide, ' + plural(total, 'run');
    } else if (type === 'nb') {
      conceded = total; bo.nb++; i.ex.nb += 1; i.extras += 1;
      bat.r += runs; bat.b++;
      if (runs && bat[runs] !== undefined) bat[runs]++;
      label = runs ? 'Nb+' + runs : 'Nb';
      text = 'No ball' + (runs ? ', ' + plural(runs, 'run') + ' off the bat' : '');
    } else {
      bat.b++; i.ex[type] += runs; i.extras += runs; bo.dot++;
      label = runs + (type === 'bye' ? 'B' : 'Lb');
      text = plural(runs, type === 'bye' ? 'bye' : 'leg bye');
    }

    i.r += total;
    bo.r += conceded;
    if (legal) { i.balls++; bo.b++; }
    i.partner.r += total;
    if (type !== 'wd') i.partner.b++;
    addToOver(i, label, total, conceded);

    const at = legal ? oversText(i.balls) : oversText(i.balls) + '+';
    i.events.unshift(`${at}  ${bo.name} to ${bat.name}: ${text}`);

    if (runs % 2 === 1) swapEnds(i);
    afterBall(m, legal, !opts || opts.autoBowler !== false);
    if (!legal) i.lastExtra = { type, runs };
    return true;
  }

  /* Add (+1) or remove (-1) a run on the wide / no ball just bowled. */
  function changeExtraRuns(m, step) {
    const last = cur(m) && cur(m).lastExtra;
    if (!last || cur(m).done) return false;
    const runs = last.runs + step;
    if (runs < 0 || runs > 6) return false;
    undo(m);
    return delivery(m, last.type, runs);
  }

  const BOWLER_WICKETS = ['bowled', 'caught', 'lbw', 'stumped', 'hitwicket'];

  function howText(kind, fielder, bowler) {
    const f = fielder || '';
    if (kind === 'bowled') return 'b ' + bowler;
    if (kind === 'caught') return !f ? 'caught b ' + bowler : (f === bowler ? 'c & b ' : 'c ' + f + ' b ') + bowler;
    if (kind === 'lbw') return 'lbw b ' + bowler;
    if (kind === 'stumped') return 'st ' + (f ? f + ' ' : '') + 'b ' + bowler;
    if (kind === 'hitwicket') return 'hit wicket b ' + bowler;
    return 'run out' + (f ? ' (' + f + ')' : '');
  }

  /* w: {kind, ball:'legal'|'wd'|'nb', who:'striker'|'non' (run out only), runs (run out only), fielder} */
  function wicket(m, w, opts) {
    if (!canScore(m)) return false;
    const ball = w.ball || 'legal';
    if (ball === 'wd' && !['runout', 'stumped', 'hitwicket'].includes(w.kind)) return false;
    if (ball === 'nb' && w.kind !== 'runout') return false;
    snapshot(m);
    const i = cur(m);
    const runOut = w.kind === 'runout';
    const runs = runOut ? num(w.runs) : 0;
    const legal = ball === 'legal';
    const bo = i.bowls[i.bowler];
    const facing = i.bats[i.striker];
    const outIndex = runOut && w.who === 'non' ? i.non : i.striker;
    const outBat = i.bats[outIndex];
    const total = runs + (legal ? 0 : 1);
    let conceded = legal ? runs : total;

    if (ball !== 'wd') {
      facing.b++;
      facing.r += runs;
      if (runs && facing[runs] !== undefined) facing[runs]++;
      if (!runs && legal) facing.dot++;
    }
    if (ball === 'wd') { bo.wd++; i.ex.wd += total; i.extras += total; }
    if (ball === 'nb') { bo.nb++; i.ex.nb += 1; i.extras += 1; }

    i.r += total;
    bo.r += conceded;
    if (legal) { i.balls++; bo.b++; if (!runs) bo.dot++; }
    i.w++;
    if (BOWLER_WICKETS.includes(w.kind)) bo.w++;

    outBat.out = true;
    outBat.how = howText(w.kind, w.fielder, bo.name);
    i.partner.r += total;
    if (ball !== 'wd') i.partner.b++;
    i.fow.push({ w: i.w, r: i.r, over: oversText(i.balls), name: outBat.name, x: outIndex });

    const prefix = ball === 'wd' ? 'Wd+' : ball === 'nb' ? 'Nb+' : '';
    addToOver(i, prefix + (runs ? runs + '+W' : 'W'), total, conceded);
    i.events.unshift(`${oversText(i.balls)}${legal ? '' : '+'}  WICKET! ${outBat.name} ${outBat.how} — ${outBat.r} (${outBat.b})`);

    if (runs % 2 === 1) swapEnds(i);
    /* mark the empty end; the over change may move it to the other end */
    if (i.striker === outIndex) i.striker = -1; else i.non = -1;
    i.partner = { r: 0, b: 0 };
    afterBall(m, legal, !opts || opts.autoBowler !== false);
    if (!i.done) {
      i.askBatter = true;
      if (!opts || opts.autoBatter !== false) {
        const next = nextBatter(i);
        if (sendBatter(m, next)) i.autoIn = next;
      }
    }
    return true;
  }

  const yetToBat = inn => inn.bats
    .map((p, x) => x)
    .filter(x => !inn.bats[x].out && !inn.bats[x].absent && x !== inn.striker && x !== inn.non);

  /* Next in the batting list who has not been in yet; otherwise anyone still not out. */
  function nextBatter(inn) {
    const waiting = yetToBat(inn);
    const fresh = waiting.find(x => !inn.bats[x].order);
    return fresh !== undefined ? fresh : waiting[0];
  }

  function sendBatter(m, index) {
    const i = cur(m);
    if (!i.askBatter || !yetToBat(i).includes(index)) return false;
    if (i.striker === -1) i.striker = index; else i.non = index;
    if (!i.bats[index].order) i.bats[index].order = Math.max(0, ...i.bats.map(p => p.order)) + 1;
    i.askBatter = false;
    return true;
  }

  function setOpeners(m, striker, non, bowler) {
    const i = cur(m);
    if (striker === non || i.bats[striker].absent || i.bats[non].absent || i.bowls[bowler].absent) return false;
    i.bats.forEach(p => { p.order = 0; });
    i.striker = striker; i.non = non; i.bowler = bowler;
    i.bats[striker].order = 1;
    i.bats[non].order = 2;
    i.started = true;
    return true;
  }

  function setBowler(m, index) {
    const i = cur(m);
    if (!i.bowls[index]) return false;
    /* the same bowler cannot bowl two overs in a row, and the over limit applies */
    if (inARow(i, index)) return false;
    if (bowlerLimit(i, index) && someoneCanBowl(i)) return false;
    i.bowler = index;
    i.askBowler = false;
    i.lastExtra = null;
    return true;
  }

  /* Change who is at one end (for a wrong selection or a retired batter). */
  function replaceBatter(m, end, index) {
    const i = cur(m);
    if (!yetToBat(i).includes(index)) return false;
    snapshot(m);
    const leaving = i[end];
    const old = i.bats[leaving];
    /* someone sent in by mistake, before facing a ball, goes back to "yet to bat" */
    if (old && !old.b && !old.r && !old.out) {
      if (!i.bats[index].order) i.bats[index].order = old.order;
      old.order = 0;
    }
    i[end] = index;
    if (!i.bats[index].order) i.bats[index].order = Math.max(0, ...i.bats.map(p => p.order)) + 1;
    if (i.autoIn === leaving) i.autoIn = index;
    return true;
  }

  function manualSwap(m) {
    if (!canScore(m)) return false;
    snapshot(m);
    swapEnds(cur(m));
    return true;
  }

  function endInnings(m) {
    const i = cur(m);
    if (m.complete || i.done) return false;
    snapshot(m);
    i.done = true;
    i.askBatter = false;
    i.askBowler = false;
    if (m.innings === 1) m.complete = true;
    return true;
  }

  function startSecondInnings(m) {
    if (m.innings !== 0 || !m.data[0].done) return false;
    snapshot(m);
    m.innings = 1;
    return true;
  }

  function resultText(m, teamName) {
    if (!m.data.length) return 'Match not started';
    const [a, b] = m.data;
    if (!m.complete) {
      if (m.innings === 0) return a.done ? 'Innings break' : '1st innings in progress';
      return `${teamName(b.bat)} need ${Math.max(0, target(m) - b.r)} runs in ${ballsLeft(m)} balls`;
    }
    if (b.r > a.r) return `${teamName(b.bat)} won by ${plural(maxWickets(b) - b.w, 'wicket')}`;
    if (a.r > b.r) return `${teamName(a.bat)} won by ${plural(a.r - b.r, 'run')}`;
    return 'Match Tied';
  }

  /* ---- players of one team inside a running match ----
     A team's batting list and bowling list sit in different innings but share the same positions. */
  const teamSides = (m, team) => ({
    bats: m.data.filter(inn => inn.bat === team),
    bowls: m.data.filter(inn => inn.bowl === team)
  });

  function slotPlayed(m, team, slot) {
    const s = teamSides(m, team);
    return s.bats.some(inn => (inn.bats[slot] && batPlayed(inn.bats[slot])) || (inn.started && (inn.striker === slot || inn.non === slot))) ||
      s.bowls.some(inn => (inn.bowls[slot] && bowlPlayed(inn.bowls[slot])) || (inn.started && !inn.done && inn.bowler === slot));
  }

  /* An extra person who was not in the squad list. */
  function addPlayer(m, team, player) {
    const o = typeof player === 'string' ? { name: player } : player;
    const name = String(o.name || '').trim();
    if (!name) return -1;
    const s = teamSides(m, team);
    let index = -1;
    s.bats.forEach(inn => { inn.bats.push(newBatter({ ...o, name })); index = inn.bats.length - 1; });
    s.bowls.forEach(inn => { inn.bowls.push(newBowlerStat({ ...o, name })); index = inn.bowls.length - 1; });
    return index;
  }

  /* Someone who did not turn up: kept out of every list. Only possible before they have played. */
  function setAbsent(m, team, slot, absent) {
    if (absent && slotPlayed(m, team, slot)) return false;
    const s = teamSides(m, team);
    s.bats.forEach(inn => { if (inn.bats[slot]) inn.bats[slot].absent = !!absent; });
    s.bowls.forEach(inn => { if (inn.bowls[slot]) inn.bowls[slot].absent = !!absent; });
    return true;
  }

  function renamePlayer(m, team, slot, name) {
    name = String(name || '').trim();
    if (!name || slotPlayed(m, team, slot)) return false;
    const s = teamSides(m, team);
    s.bats.forEach(inn => { if (inn.bats[slot]) inn.bats[slot].name = name; });
    s.bowls.forEach(inn => { if (inn.bowls[slot]) inn.bowls[slot].name = name; });
    return true;
  }

  /* Would going back one step change an innings that is already finished (and so locked)? */
  function undoTouchesLocked(m) {
    const last = m.history && m.history[m.history.length - 1];
    if (!last) return false;
    const s = JSON.parse(last);
    if (Array.isArray(s)) return m.data.some(i => i.done);
    return m.data.some((inn, k) => inn.done && JSON.stringify(inn) !== JSON.stringify(s.data[k]));
  }

  /* Reads "c Ravi b Amit", "b Amit", "run out (Ravi)" back into its parts. */
  function dismissal(how) {
    const text = String(how || '');
    const at = text.lastIndexOf(' b ');
    const bowler = at >= 0 ? text.slice(at + 3) : '';
    let m;
    if (text.startsWith('run out')) return { type: 'Run Out', bowler: '', fielder: ((m = /\((.*)\)$/.exec(text)) ? m[1] : '') };
    if (text.startsWith('b ')) return { type: 'Bowled', bowler: text.slice(2), fielder: '' };
    if (text.startsWith('c & b ')) return { type: 'Caught', bowler: text.slice(6), fielder: text.slice(6) };
    if (text.startsWith('caught b ')) return { type: 'Caught', bowler, fielder: '' };
    if (text.startsWith('c ')) return { type: 'Caught', bowler, fielder: text.slice(2, at) };
    if (text.startsWith('lbw b ')) return { type: 'LBW', bowler, fielder: '' };
    if (text.startsWith('st ')) return { type: 'Stumped', bowler, fielder: at > 3 ? text.slice(3, at) : '' };
    if (text.startsWith('hit wicket b ')) return { type: 'Hit Wicket', bowler, fielder: '' };
    return { type: 'Out', bowler: '', fielder: '' };
  }

  /* ---- series ---- */
  /* Team number that won a finished match; a tie uses the winner picked by the organiser. */
  function matchWinner(entry) {
    const [a, b] = entry.data || [];
    if (!a || !b) return null;
    if (a.r > b.r) return a.bat;
    if (b.r > a.r) return b.bat;
    return entry.tieWinner === a.bat || entry.tieWinner === b.bat ? entry.tieWinner : null;
  }

  /* Totals of every player over all matches, best first.
     Batsmen: most runs, then higher strike rate, then more fours + sixes.
     Bowlers: most wickets, then lower economy, then more batsmen bowled. */
  function seriesStats(series) {
    const bat = {}, bowl = {};
    series.forEach(entry => (entry.data || []).forEach(inn => {
      inn.bats.forEach(p => {
        if (!p.b && !p.r && !p.out) return;
        const k = inn.bat + '|' + p.name;
        const t = bat[k] || (bat[k] = { name: p.name, team: inn.bat, inns: 0, r: 0, b: 0, fours: 0, sixes: 0, hs: 0 });
        t.inns++; t.r += num(p.r); t.b += num(p.b); t.fours += num(p[4]); t.sixes += num(p[6]); t.hs = Math.max(t.hs, num(p.r));
      });
      inn.bowls.forEach(p => {
        if (!p.b && !p.r && !p.w && !p.wd && !p.nb) return;
        const k = inn.bowl + '|' + p.name;
        const t = bowl[k] || (bowl[k] = { name: p.name, team: inn.bowl, b: 0, r: 0, w: 0, bowled: 0 });
        t.b += num(p.b); t.r += num(p.r); t.w += num(p.w);
        t.bowled += inn.bats.filter(x => x.how === 'b ' + p.name).length;
      });
    }));
    const rate = t => (t.b ? t.r / t.b : 0);
    const econ = t => (t.b ? t.r / t.b : Infinity);
    return {
      bat: Object.values(bat).sort((x, y) => y.r - x.r || rate(y) - rate(x) || (y.fours + y.sixes) - (x.fours + x.sixes)),
      bowl: Object.values(bowl).sort((x, y) => y.w - x.w || (econ(x) === econ(y) ? 0 : econ(x) - econ(y)) || y.bowled - x.bowled)
    };
  }

  /* Best all-round performance across both innings, or null before any ball. */
  function playerOfMatch(m, teamName) {
    const all = {};
    const get = (team, x, name) => {
      const key = team + ':' + x;
      all[key] = all[key] || { name, team: teamName(team), points: 0, bat: null, bowl: null };
      return all[key];
    };
    m.data.forEach(inn => {
      inn.bats.forEach((p, x) => {
        if (!p.b && !p.r) return;
        const e = get(inn.bat, x, p.name);
        e.bat = p;
        e.points += p.r + p[4] + 2 * p[6] + (p.b >= 6 ? (p.r * 100 / p.b) / 20 : 0);
      });
      inn.bowls.forEach((p, x) => {
        if (!p.b && !p.r) return;
        const e = get(inn.bowl, x, p.name);
        e.bowl = p;
        e.points += 20 * p.w + p.dot + 8 * (p.m || 0) + (p.b >= 6 ? Math.max(0, 10 - p.r * 6 / p.b) : 0);
      });
    });
    return Object.values(all).sort((a, b) => b.points - a.points)[0] || null;
  }

  function performanceText(e) {
    if (!e) return '-';
    const bits = [];
    if (e.bat) bits.push(`${e.bat.r} runs (${e.bat.b} balls, SR ${strikeRate(e.bat)})`);
    if (e.bowl && e.bowl.b) bits.push(`${e.bowl.w}/${e.bowl.r} in ${oversText(e.bowl.b)} ov`);
    return bits.join(' & ');
  }

  /* Which over a ball-by-ball line belongs to. "0.6" is written "1.0"; a "+" marks a wide or no ball. */
  function eventOver(text) {
    const found = /^(\d+)\.(\d)(\+?)/.exec(text);
    if (!found) return 0;
    const [, overs, balls, extra] = found;
    return Number(overs) + (extra || balls !== '0' ? 1 : 0);
  }

  /* Splits a ball-by-ball line into its ball number (1-6, or Wd / Nb) and the description. */
  function eventBall(text) {
    const found = /^\d+\.(\d)(\+?)\s+(.*)$/.exec(text);
    if (!found) return { no: '•', text };
    const [, ball, extra, rest] = found;
    let no = ball === '0' ? '6' : ball;
    if (extra) no = rest.includes(': No ball') ? 'Nb' : rest.includes(': Wide') ? 'Wd' : 'W';
    return { no, text: rest };
  }

  const api = {
    eventBall, eventOver,
    dismissal, bowlerLimit, someoneCanBowl, oversOf, overStats, matchWinner, seriesStats, MAX_WICKETS, maxWickets, addPlayer, setAbsent, renamePlayer, slotPlayed, undoTouchesLocked, emptyInnings, upgradeInnings, cur, oversText, runRate, strikeRate, economy, target, ballsLeft,
    undo, canScore, suggestBowler, delivery, wicket, yetToBat, sendBatter, setOpeners, setBowler,
    replaceBatter, manualSwap, changeExtraRuns, endInnings, startSecondInnings, resultText, playerOfMatch,
    performanceText, plural
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.RPL = api;
})(this);
