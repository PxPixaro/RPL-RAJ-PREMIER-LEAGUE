/* RPL Scorecard - Google Sheet backup
   Is poore code ko Google Sheet > Extensions > Apps Script me paste karein.
   Neeche CHANGE-ME ki jagah apna password likhein, phir Deploy > New deployment > Web app. */

const PASSWORD = 'akki-2006';

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const req = JSON.parse(e.postData.contents);
    if (PASSWORD === 'CHANGE-ME') return reply({ ok: false, error: 'set-password' });
    if (req.password !== PASSWORD) return reply({ ok: false, error: 'password' });

    const book = SpreadsheetApp.getActiveSpreadsheet();
    const store = book.getSheetByName('AppData') || book.insertSheet('AppData');
    const rev = Number(store.getRange('B1').getValue()) || 0;

    if (req.action === 'load') return reply({ ok: true, rev: rev, data: readData(store) });

    if (req.action === 'save') {
      /* don't let an old phone overwrite newer data without asking */
      if (!req.force && req.rev !== rev) return reply({ ok: false, error: 'conflict', rev: rev });
      writeData(store, JSON.stringify(req.data));
      store.getRange('B1').setValue(rev + 1);
      store.getRange('C1').setValue(new Date());
      if (req.rows) {
        writeReport(book, req.rows);
        store.hideSheet(); /* raw data for the app; the Scorecard tab is the one to look at */
      }
      return reply({ ok: true, rev: rev + 1 });
    }
    return reply({ ok: false, error: 'action' });
  } finally {
    lock.releaseLock();
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* One cell holds at most 50,000 characters, so the data is split over several rows. */
function writeData(sheet, text) {
  const parts = [];
  for (let i = 0; i < text.length; i += 40000) parts.push(['~' + text.slice(i, i + 40000)]);
  sheet.getRange('A:A').clearContent();
  sheet.getRange(1, 1, parts.length, 1).setValues(parts);
}

function readData(sheet) {
  const last = sheet.getLastRow();
  if (!last) return null;
  const text = sheet.getRange(1, 1, last, 1).getValues()
    .map(function (r) { return String(r[0]); })
    .filter(function (v) { return v.charAt(0) === '~'; })
    .map(function (v) { return v.slice(1); })
    .join('');
  return text ? JSON.parse(text) : null;
}

/* Colours matching the website. */
const LOOK = {
  title:  { bg: '#0b1730', fg: '#ffffff', size: 22, bold: true, height: 44 },
  sub:    { bg: '#0b1730', fg: '#ffc400', size: 13, bold: true, height: 26 },
  result: { bg: '#ffc400', fg: '#0b1730', size: 17, bold: true, height: 36 },
  team:   { bg: '#0066b3', fg: '#ffffff', size: 16, bold: true, height: 36 },
  bat:    { bg: '#0066b3', fg: '#ffffff', size: 12, bold: true, height: 26 },
  bowl:   { bg: '#b81d17', fg: '#ffffff', size: 12, bold: true, height: 26 },
  match:  { bg: '#0b1730', fg: '#ffffff', size: 12, bold: true, height: 26 },
  total:  { bg: '#fff4c7', fg: '#0b1730', size: 12, bold: true, height: 24 },
  row:    { bg: '#ffffff', fg: '#0b1730', size: 12, bold: false, height: 24 },
  blank:  { bg: '#ffffff', fg: '#0b1730', size: 8, bold: false, height: 12 }
};
const WIDTH = 7;

/* A readable, coloured copy of the score. Each row is [style, cells, team colour]. */
function writeReport(book, rows) {
  const sheet = book.getSheetByName('Scorecard') || book.insertSheet('Scorecard', 0);
  sheet.clear();
  if (!rows.length) return;

  const values = [], backgrounds = [], colors = [], weights = [], sizes = [];
  let stripe = 0;
  rows.forEach(function (r) {
    const style = r[0];
    const look = LOOK[style] || LOOK.row;
    const line = (r[1] || []).slice(0, WIDTH).map(function (v) {
      /* a player name must never be treated as a formula */
      return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
    });
    while (line.length < WIDTH) line.push('');
    stripe = style === 'row' ? stripe + 1 : 0;
    const bg = style === 'team' && r[2] ? r[2] : style === 'row' && stripe % 2 === 0 ? '#eef4ff' : look.bg;
    values.push(line);
    backgrounds.push(fill(bg));
    colors.push(fill(look.fg));
    weights.push(fill(look.bold ? 'bold' : 'normal'));
    sizes.push(fill(look.size));
  });

  const all = sheet.getRange(1, 1, values.length, WIDTH);
  all.setNumberFormat('@'); /* keeps "18/0" from turning into a date */
  all.setValues(values);
  all.setBackgrounds(backgrounds);
  all.setFontColors(colors);
  all.setFontWeights(weights);
  all.setFontSizes(sizes);
  all.setFontFamily('Rajdhani');
  all.setVerticalAlignment('middle');
  all.setHorizontalAlignment('center');
  sheet.getRange(1, 1, values.length, 1).setHorizontalAlignment('left');

  rows.forEach(function (r, i) {
    sheet.setRowHeight(i + 1, (LOOK[r[0]] || LOOK.row).height);
    if (r[0] === 'row' || r[0] === 'total') {
      sheet.getRange(i + 1, 1, 1, WIDTH).setBorder(false, false, true, false, false, false, '#c5d2e8', SpreadsheetApp.BorderStyle.SOLID);
    }
  });
  sheet.setColumnWidth(1, 230);
  for (let c = 2; c <= WIDTH; c++) sheet.setColumnWidth(c, c === WIDTH ? 170 : 105);
  sheet.setHiddenGridlines(true);
}

function fill(value) {
  const line = [];
  for (let i = 0; i < WIDTH; i++) line.push(value);
  return line;
}
