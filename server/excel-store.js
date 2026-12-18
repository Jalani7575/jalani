/*
 * Cerebrox Learning Academy: Excel storage.
 * Converts the app data to an .xlsx workbook (one sheet per table, plus
 * auto-calculated report sheets) and reads it back.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const C = require('../js/calc.js');

const FORMAT = 'cerebrox-academy';
const FORMAT_VERSION = 1;
const MONEY = '#,##0.00';

/* ---------- table sheets (read + write) ---------- */
// type: str | num | money | month | date | bool | optnum (empty allowed) | optmonth (empty = null)
const TABLES = [
  {
    name: 'Students', key: 'students',
    cols: [['ID', 'id', 16], ['Roll No', 'rollNo', 11], ['Name', 'name', 24], ['Father / Guardian', 'fatherName', 24], ['Phone', 'phone', 15],
      ['Class', 'className', 9], ['Address', 'address', 28], ['Admission Date', 'admissionDate', 14, 'date'], ['Status', 'status', 9],
      ['Leaving Date', 'leftDate', 13, 'date'], ['Monthly Concession', 'concession', 12, 'money']],
    rows: (s) => s.students,
  },
  {
    name: 'Enrollments', key: 'enrollments',
    cols: [['Student ID', 'studentId', 16], ['Roll No', 'rollNo', 11], ['Student', 'student', 24], ['Subject ID', 'subjectId', 16], ['Subject', 'subject', 18],
      ['From Month', 'from', 11, 'month'], ['Until Month', 'to', 11, 'optmonth']],
    rows: (s, ix) => s.students.flatMap((st) => (st.enrollments || []).map((e) => ({ studentId: st.id, rollNo: st.rollNo, student: st.name, subjectId: e.subjectId, subject: ix.subjectName(e.subjectId), from: e.from, to: e.to || '' }))),
  },
  {
    name: 'Teachers', key: 'teachers',
    cols: [['ID', 'id', 16], ['Name', 'name', 24], ['Phone', 'phone', 15], ['Share % (blank = default)', 'sharePct', 14, 'optnum'], ['Notes', 'notes', 30]],
    rows: (s) => s.teachers,
  },
  {
    name: 'Subjects', key: 'subjects',
    cols: [['ID', 'id', 16], ['Subject', 'name', 20], ['Teacher ID', 'teacherId', 16], ['Teacher', 'teacher', 24]],
    rows: (s, ix) => s.subjects.map((x) => ({ id: x.id, name: x.name, teacherId: x.teacherId || '', teacher: ix.teacherName(x.teacherId) })),
  },
  {
    name: 'Subject Fees', key: 'fees',
    cols: [['Subject ID', 'subjectId', 16], ['Subject', 'subject', 20], ['From Month', 'from', 11, 'month'], ['Monthly Tuition', 'tuition', 14, 'money'], ['Monthly Stationery', 'stationery', 14, 'money'], ['Total', 'total', 12, 'money']],
    rows: (s) => s.subjects.flatMap((x) => (x.feeHistory || []).map((f) => ({ subjectId: x.id, subject: x.name, from: f.from, tuition: C.num(f.tuition), stationery: C.num(f.stationery), total: C.num(f.tuition) + C.num(f.stationery) }))),
  },
  {
    name: 'Bills', key: 'bills',
    cols: [['Bill ID', 'id', 16], ['Month', 'month', 10, 'month'], ['Student ID', 'studentId', 16], ['Roll No', 'rollNo', 11], ['Student', 'student', 24],
      ['Tuition', 'tuition', 12, 'money'], ['Stationery', 'stationery', 12, 'money'], ['Concession', 'discount', 12, 'money'], ['Concession Set Manually', 'discountManual', 12, 'bool'],
      ['Net Fee', 'net', 12, 'money'], ['Paid', 'paid', 12, 'money'], ['Due', 'due', 12, 'money'], ['Status', 'status', 9]],
    rows: (s, ix) => sortedInvoices(s).map((i) => { const t = C.invoiceTotals(i); const st = ix.student(i.studentId); return { id: i.id, month: i.month, studentId: i.studentId, rollNo: st.rollNo, student: st.name, tuition: t.tuition, stationery: t.stationery, discount: C.num(i.discount), discountManual: !!i.discountManual, net: t.net, paid: t.paid, due: t.due, status: t.status }; }),
  },
  {
    name: 'Bill Lines', key: 'lines',
    cols: [['Bill ID', 'billId', 16], ['Month', 'month', 10, 'month'], ['Student', 'student', 24], ['Subject ID', 'subjectId', 16], ['Subject', 'subjectName', 18],
      ['Teacher ID', 'teacherId', 16], ['Teacher', 'teacher', 22], ['Teacher Share %', 'sharePct', 10, 'num'], ['Tuition', 'tuition', 12, 'money'], ['Stationery', 'stationery', 12, 'money'], ['Teacher Amount (if fully paid)', 'teacherAmount', 14, 'money']],
    rows: (s, ix) => sortedInvoices(s).flatMap((i) => C.lineShares(i).map((l) => ({ billId: i.id, month: i.month, student: ix.student(i.studentId).name, subjectId: l.subjectId, subjectName: l.subjectName, teacherId: l.teacherId, teacher: ix.teacherName(l.teacherId), sharePct: C.num(l.sharePct), tuition: C.num(l.tuition), stationery: C.num(l.stationery), teacherAmount: C.round2(l.payableBilled) }))),
  },
  {
    name: 'Payments', key: 'payments',
    cols: [['Payment ID', 'id', 16], ['Receipt No', 'receiptNo', 11], ['Date', 'date', 12, 'date'], ['Bill ID', 'billId', 16], ['Fee Month', 'month', 10, 'month'],
      ['Student', 'student', 24], ['Roll No', 'rollNo', 11], ['Amount', 'amount', 12, 'money'], ['Mode', 'mode', 14], ['Note', 'note', 28]],
    rows: (s, ix) => sortedInvoices(s).flatMap((i) => (i.payments || []).map((p) => ({ id: p.id, receiptNo: p.receiptNo, date: p.date, billId: i.id, month: i.month, student: ix.student(i.studentId).name, rollNo: ix.student(i.studentId).rollNo, amount: C.num(p.amount), mode: p.mode, note: p.note || '' })))
      .sort((a, b) => (a.date + a.receiptNo).localeCompare(b.date + b.receiptNo)),
  },
  {
    name: 'Teacher Payments', key: 'payouts',
    cols: [['ID', 'id', 16], ['Teacher ID', 'teacherId', 16], ['Teacher', 'teacher', 24], ['For Month', 'month', 10, 'month'], ['Date Paid', 'date', 12, 'date'], ['Amount', 'amount', 12, 'money'], ['Note', 'note', 28]],
    rows: (s, ix) => s.payouts.map((p) => ({ id: p.id, teacherId: p.teacherId, teacher: ix.teacherName(p.teacherId), month: p.month, date: p.date, amount: C.num(p.amount), note: p.note || '' }))
      .sort((a, b) => (a.month + a.date).localeCompare(b.month + b.date)),
  },
];

const SETTINGS = [
  ['academyName', 'Academy name'], ['address', 'Address'], ['phone', 'Phone'], ['currency', 'Currency symbol'],
  ['teacherShare', 'Default teacher share of tuition (%)'], ['payoutBasis', 'Teacher pay based on: collected | billed'], ['billingStart', 'Start billing from month (YYYY-MM)'],
];

function sortedInvoices(s) {
  return s.invoices.slice().sort((a, b) => (a.month + a.studentId).localeCompare(b.month + b.studentId));
}

function indexes(s) {
  const st = new Map(s.students.map((x) => [x.id, x]));
  const te = new Map(s.teachers.map((x) => [x.id, x]));
  const su = new Map(s.subjects.map((x) => [x.id, x]));
  return {
    student: (id) => st.get(id) || { name: '(deleted student)', rollNo: '' },
    teacherName: (id) => (te.get(id) || {}).name || '',
    subjectName: (id) => (su.get(id) || {}).name || '',
  };
}

/* ---------- writing ---------- */
function styleHeader(ws) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4338CA' } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

function addTable(wb, name, cols, rows) {
  const ws = wb.addWorksheet(name);
  ws.columns = cols.map(([header, key, width, type]) => ({ header, key, width, style: type === 'money' ? { numFmt: MONEY } : undefined }));
  for (const r of rows) {
    const out = {};
    for (const [, key, , type] of cols) {
      let v = r[key];
      if (v === undefined || v === null) v = '';
      if (type === 'bool') v = v ? 'Yes' : 'No';
      out[key] = v;
    }
    ws.addRow(out);
  }
  // Keep text columns as text so Excel never turns "2026-11" or phone numbers into dates/numbers.
  cols.forEach(([, , , type], i) => {
    if (!type || ['str', 'month', 'optmonth', 'date'].includes(type)) ws.getColumn(i + 1).numFmt = '@';
  });
  styleHeader(ws);
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

function reportMonths(s) {
  const months = s.invoices.map((i) => i.month).filter(C.isMonth).sort();
  return months.length ? C.monthsBetween(months[0], months[months.length - 1]) : [];
}

function buildWorkbook(state, meta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cerebrox Academy Manager';
  wb.created = new Date();
  const ix = indexes(state);
  const cur = state.settings.currency || 'Rs';

  // Read Me
  const about = wb.addWorksheet('Read Me');
  about.columns = [{ width: 110 }];
  [
    [state.settings.academyName + ': data file', true],
    ['This Excel file IS the database of the Academy Manager app. The app reads and writes it automatically.', false],
    ['', false],
    ['• Sheets starting with "Report" are calculated automatically every time the app saves. Editing them has no effect.', false],
    ['• Do not change or delete the ID columns: they link the sheets together.', false],
    ['• Keep this file CLOSED in Excel while the app is running, otherwise the app cannot save (Windows locks open files).', false],
    ['• If you edit data here by hand: stop the app or make sure nobody is using it, save the file, then reload the app.', false],
    ['• Daily copies of this file are kept in the "backups" folder next to it.', false],
    ['', false],
    ['Saved: ' + new Date().toLocaleString() + '   ·   Currency: ' + cur, false],
  ].forEach(([t, b]) => { const r = about.addRow([t]); if (b) r.font = { bold: true, size: 16, color: { argb: 'FF4338CA' } }; });

  // Report: month by month
  const months = reportMonths(state);
  const sums = months.map((m) => C.monthSummary(state, m));
  const rep = addTable(wb, 'Report - Monthly', [
    ['Month', 'month', 10, 'month'], ['Students Billed', 'students', 10, 'num'], ['Tuition', 'tuition', 13, 'money'], ['Stationery', 'stationery', 13, 'money'], ['Concession', 'discount', 12, 'money'],
    ['Net Billed', 'billed', 13, 'money'], ['Collected', 'collected', 13, 'money'], ['Outstanding', 'outstanding', 13, 'money'], ['Teacher Payable', 'teacherPayable', 13, 'money'],
    ['Teacher Paid', 'teacherPaid', 13, 'money'], ['Academy Share', 'academyShare', 13, 'money'],
  ], sums);
  if (sums.length) {
    const totals = { month: 'TOTAL' };
    for (const k of ['tuition', 'stationery', 'discount', 'billed', 'collected', 'outstanding', 'teacherPayable', 'teacherPaid', 'academyShare']) totals[k] = C.round2(sums.reduce((a, x) => a + x[k], 0));
    rep.addRow(totals).font = { bold: true };
  }

  // Report: teachers by month
  addTable(wb, 'Report - Teacher Pay', [
    ['Month', 'month', 10, 'month'], ['Teacher', 'teacher', 24], ['Students', 'students', 10, 'num'], ['Share %', 'share', 9, 'num'], ['Tuition Billed', 'tuitionBilled', 14, 'money'],
    ['Tuition Collected', 'tuitionCollected', 14, 'money'], ['Payable', 'payable', 13, 'money'], ['Paid', 'paid', 13, 'money'], ['Balance', 'balance', 13, 'money'], ['Pay Based On', 'basis', 12],
  ], months.flatMap((m) => C.teacherReport(state, m).filter((r) => r.payable || r.paid).map((r) => ({
    month: m, teacher: r.teacher.name, students: r.students, share: C.sharePct(state, r.teacher.id), tuitionBilled: r.tuitionBilled,
    tuitionCollected: r.tuitionCollected, payable: r.payable, paid: r.paid, balance: r.balance, basis: r.basis,
  }))));

  // Report: student dues
  addTable(wb, 'Report - Dues', [
    ['Roll No', 'rollNo', 11], ['Student', 'name', 24], ['Class', 'className', 9], ['Phone', 'phone', 15], ['Unpaid Months', 'months', 40], ['Total Due', 'due', 13, 'money'],
  ], state.students.map((st) => {
    const open = C.studentInvoices(state, st.id).filter((i) => C.invoiceTotals(i).due > 0);
    return { rollNo: st.rollNo, name: st.name, className: st.className, phone: st.phone, months: open.map((i) => i.month).join(', '), due: C.round2(open.reduce((a, i) => a + C.invoiceTotals(i).due, 0)) };
  }).filter((x) => x.due > 0).sort((a, b) => b.due - a.due));

  // Data tables
  for (const t of TABLES) addTable(wb, t.name, t.cols, t.rows(state, ix));

  // Settings
  const set = wb.addWorksheet('Settings');
  set.columns = [{ header: 'Key', key: 'k', width: 16 }, { header: 'Value', key: 'v', width: 34 }, { header: 'Meaning', key: 'd', width: 46 }];
  for (const [k, d] of SETTINGS) set.addRow({ k, v: state.settings[k] === undefined ? '' : state.settings[k], d });
  set.getColumn(2).numFmt = '@';
  styleHeader(set);

  // Meta (app bookkeeping)
  const m = wb.addWorksheet('Meta');
  m.columns = [{ header: 'Key', key: 'k', width: 20 }, { header: 'Value', key: 'v', width: 30 }];
  m.addRows([
    { k: 'format', v: FORMAT }, { k: 'formatVersion', v: FORMAT_VERSION },
    { k: 'studentCounter', v: C.num(state.counters.student) }, { k: 'receiptCounter', v: C.num(state.counters.receipt) },
    { k: 'savedAt', v: (meta && meta.savedAt) || new Date().toISOString() },
  ]);
  styleHeader(m);
  return wb;
}

/* ---------- reading ---------- */
function plain(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return plain(v.result);
    if ('text' in v) return plain(v.text);
    if ('error' in v) return '';
  }
  return v;
}
const pad = (n) => String(n).padStart(2, '0');
// A real Excel date stored in a text-formatted cell is read back as a serial day number (days since 1899-12-30).
function serialToDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
  if (typeof v === 'string' && /^\d{5}(\.\d+)?$/.test(v.trim())) return serialToDate(Number(v));
  return v;
}
function toDate(v) {
  v = serialToDate(plain(v));
  if (v instanceof Date) return v.getUTCFullYear() + '-' + pad(v.getUTCMonth() + 1) + '-' + pad(v.getUTCDate());
  const s = String(v).trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  const d = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy
  if (d) return d[3] + '-' + pad(d[2]) + '-' + pad(d[1]);
  return s;
}
function toMonth(v) {
  v = serialToDate(plain(v));
  if (v instanceof Date) return v.getUTCFullYear() + '-' + pad(v.getUTCMonth() + 1);
  const s = String(v).trim();
  const m = s.match(/^(\d{4})-(\d{1,2})/);
  return m ? m[1] + '-' + pad(m[2]) : s;
}
function convert(v, type) {
  switch (type) {
    case 'num': case 'money': return C.num(plain(v));
    case 'optnum': { const p = plain(v); return p === '' ? '' : C.num(p); }
    case 'date': return toDate(v);
    case 'month': return toMonth(v);
    case 'optmonth': { const m = toMonth(v); return m || null; }
    case 'bool': { const p = String(plain(v)).trim().toLowerCase(); return ['yes', 'true', '1', 'y'].includes(p); }
    default: { const p = plain(v); return p instanceof Date ? toDate(p) : String(p).trim(); }
  }
}

function readTable(wb, name, cols) {
  const ws = wb.getWorksheet(name);
  if (!ws) return null;
  const byHeader = new Map(cols.map((c) => [c[0].toLowerCase(), c]));
  const colMap = [];
  ws.getRow(1).eachCell((cell, n) => { const c = byHeader.get(String(plain(cell.value)).trim().toLowerCase()); if (c) colMap.push([n, c]); });
  const out = [];
  ws.eachRow((row, rn) => {
    if (rn === 1) return;
    const obj = {};
    let any = false;
    for (const [n, [, key, , type]] of colMap) {
      const raw = plain(row.getCell(n).value);
      if (raw !== '') any = true;
      obj[key] = convert(raw, type);
    }
    if (any) out.push(obj);
  });
  return out;
}

function readKeyValue(wb, name) {
  const ws = wb.getWorksheet(name);
  const kv = {};
  if (!ws) return kv;
  ws.eachRow((row, rn) => { if (rn > 1) { const k = String(plain(row.getCell(1).value)).trim(); if (k) kv[k] = plain(row.getCell(2).value); } });
  return kv;
}

function parseWorkbook(wb) {
  const t = {};
  for (const tb of TABLES) t[tb.key] = readTable(wb, tb.name, tb.cols);
  if (!t.students || !t.subjects || !t.teachers) throw new Error('This Excel file is not an Academy Manager data file (sheets Students / Subjects / Teachers are missing).');
  const id = (v) => v || C.uid();
  const meta = readKeyValue(wb, 'Meta');
  const set = readKeyValue(wb, 'Settings');

  const settings = {};
  for (const [k] of SETTINGS) if (set[k] !== undefined && set[k] !== '') settings[k] = k === 'teacherShare' ? C.num(set[k]) : (k === 'billingStart' ? toMonth(set[k]) : String(plain(set[k])).trim());

  const teachers = t.teachers.map((r) => ({ id: id(r.id), name: r.name, phone: r.phone, sharePct: r.sharePct, notes: r.notes || '' }));

  const fees = new Map();
  for (const f of t.fees || []) {
    if (!f.subjectId || !C.isMonth(f.from)) continue;
    if (!fees.has(f.subjectId)) fees.set(f.subjectId, []);
    fees.get(f.subjectId).push({ from: f.from, tuition: f.tuition, stationery: f.stationery });
  }
  const subjects = t.subjects.map((r) => {
    const sid = id(r.id);
    return { id: sid, name: r.name, teacherId: r.teacherId || '', feeHistory: (fees.get(sid) || []).sort((a, b) => a.from.localeCompare(b.from)) };
  });

  const enr = new Map();
  for (const e of t.enrollments || []) {
    if (!e.studentId || !e.subjectId || !C.isMonth(e.from)) continue;
    if (!enr.has(e.studentId)) enr.set(e.studentId, []);
    enr.get(e.studentId).push({ subjectId: e.subjectId, from: e.from, to: C.isMonth(e.to) ? e.to : null });
  }
  const students = t.students.map((r) => {
    const sid = id(r.id);
    return {
      id: sid, rollNo: r.rollNo, name: r.name, fatherName: r.fatherName, phone: r.phone, className: r.className, address: r.address,
      admissionDate: r.admissionDate, status: String(r.status).toLowerCase() === 'left' ? 'left' : 'active', leftDate: r.leftDate || '',
      concession: C.num(r.concession), enrollments: enr.get(sid) || [],
    };
  });

  const linesBy = new Map();
  for (const l of t.lines || []) {
    if (!linesBy.has(l.billId)) linesBy.set(l.billId, []);
    linesBy.get(l.billId).push({ subjectId: l.subjectId, subjectName: l.subjectName, teacherId: l.teacherId || '', sharePct: l.teacherId ? C.num(l.sharePct) : 0, tuition: C.num(l.tuition), stationery: C.num(l.stationery) });
  }
  const paysBy = new Map();
  for (const p of t.payments || []) {
    if (!paysBy.has(p.billId)) paysBy.set(p.billId, []);
    paysBy.get(p.billId).push({ id: id(p.id), receiptNo: p.receiptNo, date: p.date, amount: C.num(p.amount), mode: p.mode || 'Cash', note: p.note || '' });
  }
  const invoices = (t.bills || []).filter((b) => b.id && b.studentId && C.isMonth(b.month)).map((b) => ({
    id: b.id, studentId: b.studentId, month: b.month,
    lines: (linesBy.get(b.id) || []).sort((a, c) => a.subjectName.localeCompare(c.subjectName)),
    discount: C.num(b.discount), discountManual: !!b.discountManual, payments: paysBy.get(b.id) || [],
  }));

  const payouts = (t.payouts || []).map((p) => ({ id: id(p.id), teacherId: p.teacherId, month: p.month, amount: C.num(p.amount), date: p.date, note: p.note || '' }));

  // Counters never go below what already exists.
  const maxNum = (arr, re) => arr.reduce((a, v) => { const m = String(v || '').match(re); return m ? Math.max(a, Number(m[1])) : a; }, 0);
  const counters = {
    student: Math.max(C.num(meta.studentCounter), maxNum(students.map((x) => x.rollNo), /(\d+)\s*$/)),
    receipt: Math.max(C.num(meta.receiptCounter), maxNum(invoices.flatMap((i) => i.payments.map((p) => p.receiptNo)), /(\d+)\s*$/)),
  };

  return { version: 1, settings, counters, teachers, subjects, students, invoices, payouts, savedAt: String(meta.savedAt || '') };
}

/* ---------- file helpers ---------- */
async function readFile(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  return parseWorkbook(wb);
}
async function readBuffer(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return parseWorkbook(wb);
}

function lockedError(err) {
  const e = new Error('The Excel file is open in another program (probably Excel). Close it and try again.');
  e.code = 'LOCKED';
  e.cause = err;
  return e;
}

/** Write atomically (temp file + rename) and keep one backup copy per day. */
async function writeFile(file, state, opts) {
  opts = opts || {};
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await buildWorkbook(state, { savedAt: state.savedAt }).xlsx.writeBuffer();

  if (fs.existsSync(file)) {
    const bdir = path.join(dir, 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const today = new Date().toISOString().slice(0, 10);
    const base = path.basename(file, '.xlsx');
    const daily = path.join(bdir, base + '-' + today + '.xlsx');
    try {
      if (!fs.existsSync(daily)) fs.copyFileSync(file, daily);
      const keep = opts.keepBackups || 60;
      const old = fs.readdirSync(bdir).filter((f) => f.startsWith(base + '-') && f.endsWith('.xlsx')).sort();
      for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.unlinkSync(path.join(bdir, f));
    } catch (e) { /* a failed backup copy must not block saving */ }
  }

  const tmp = path.join(dir, '.' + path.basename(file) + '.' + process.pid + '.tmp');
  fs.writeFileSync(tmp, Buffer.from(buf));
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
    if (['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw lockedError(err);
    throw err;
  }
}

module.exports = { buildWorkbook, parseWorkbook, readFile, readBuffer, writeFile, TABLES };
