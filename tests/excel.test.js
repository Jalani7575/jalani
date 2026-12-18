// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../js/calc.js');
const excel = require('../server/excel-store');

function sampleState() {
  const s = {
    version: 1,
    settings: { academyName: 'Cerebrox Learning Academy', address: 'Main Road', phone: '0300', currency: 'Rs', teacherShare: 70, payoutBasis: 'collected', billingStart: '2026-01' },
    counters: { student: 2, receipt: 0 },
    teachers: [{ id: 't1', name: 'Sir Ahmed', phone: '0301', sharePct: '', notes: '' }, { id: 't2', name: 'Miss Sana', phone: '0302', sharePct: 60, notes: 'part time' }],
    subjects: [
      { id: 'math', name: 'Math', teacherId: 't1', feeHistory: [{ from: '2026-01', tuition: 3000, stationery: 500 }, { from: '2026-03', tuition: 3500, stationery: 500 }] },
      { id: 'eng', name: 'English', teacherId: 't2', feeHistory: [{ from: '2026-01', tuition: 2000, stationery: 300 }] },
    ],
    students: [
      { id: 's1', rollNo: 'CLA-0001', name: 'Ali', fatherName: 'Hassan', phone: '03001234567', className: '9th', address: 'Street 1', admissionDate: '2026-01-10', status: 'active', leftDate: '', concession: 0,
        enrollments: [{ subjectId: 'math', from: '2026-01', to: null }, { subjectId: 'eng', from: '2026-02', to: '2026-03' }] },
      { id: 's2', rollNo: 'CLA-0002', name: 'Fatima', fatherName: 'Noor', phone: '03007654321', className: '10th', address: '', admissionDate: '2026-02-01', status: 'left', leftDate: '2026-04-20', concession: 500,
        enrollments: [{ subjectId: 'eng', from: '2026-02', to: null }] },
    ],
    invoices: [],
    payouts: [{ id: 'p1', teacherId: 't1', month: '2026-01', amount: 2100, date: '2026-01-31', note: 'January' }],
  };
  C.syncAll(s, '2026-05');
  C.allocatePayment(s, 's1', 5000, { date: '2026-02-05', mode: 'Cash', note: 'first' });
  C.allocatePayment(s, 's2', 1000, { date: '2026-02-06', mode: 'Bank transfer' });
  const feb = s.invoices.find((i) => i.studentId === 's2' && i.month === '2026-03');
  feb.discount = 800; feb.discountManual = true;
  return s;
}

test('Excel file round-trip keeps every record and every total', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cla-'));
  const file = path.join(dir, 'academy.xlsx');
  const s = sampleState();
  await excel.writeFile(file, s);
  const back = await excel.readFile(file);

  assert.deepEqual(back.settings, s.settings);
  assert.deepEqual(back.teachers, s.teachers);
  assert.deepEqual(back.subjects, s.subjects);
  assert.deepEqual(back.students, s.students);
  assert.deepEqual(back.payouts, s.payouts);
  assert.equal(back.counters.student, 2);
  assert.equal(back.counters.receipt, 2);

  const key = (i) => i.studentId + i.month;
  const a = s.invoices.slice().sort((x, y) => key(x).localeCompare(key(y)));
  const b = back.invoices.slice().sort((x, y) => key(x).localeCompare(key(y)));
  assert.deepEqual(b, a);

  // Re-syncing the loaded data changes nothing (no phantom edits after a reload).
  assert.equal(C.syncAll(back, '2026-05'), false);
  for (const m of ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']) {
    assert.deepEqual(C.monthSummary(back, m), C.monthSummary(s, m));
  }
});

test('Excel file has readable sheets, including reports', async () => {
  const ExcelJS = require('exceljs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cla-'));
  const file = path.join(dir, 'academy.xlsx');
  await excel.writeFile(file, sampleState());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const names = wb.worksheets.map((w) => w.name);
  for (const n of ['Read Me', 'Report - Monthly', 'Report - Teacher Pay', 'Report - Dues', 'Students', 'Enrollments', 'Teachers', 'Subjects', 'Subject Fees', 'Bills', 'Bill Lines', 'Payments', 'Teacher Payments', 'Settings', 'Meta']) {
    assert.ok(names.includes(n), 'missing sheet ' + n);
  }
  const st = wb.getWorksheet('Students');
  assert.equal(st.getRow(1).getCell(3).value, 'Name');
  assert.equal(st.getRow(2).getCell(3).value, 'Ali');
  assert.equal(st.getRow(2).getCell(5).value, '03001234567'); // phone stays text, leading zero kept
});

test('rows typed by hand in Excel are read (dates, months, missing IDs)', async () => {
  const ExcelJS = require('exceljs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cla-'));
  const file = path.join(dir, 'academy.xlsx');
  await excel.writeFile(file, sampleState());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  // A new teacher row without an ID, and an admission date entered as a real Excel date.
  wb.getWorksheet('Teachers').addRow(['', 'Sir New', '0399', 65, '']);
  wb.getWorksheet('Students').getRow(2).getCell(8).value = new Date(Date.UTC(2026, 0, 15));
  wb.getWorksheet('Subject Fees').getRow(2).getCell(3).value = new Date(Date.UTC(2026, 0, 1));
  await wb.xlsx.writeFile(file);
  const back = await excel.readFile(file);
  const t = back.teachers.find((x) => x.name === 'Sir New');
  assert.ok(t && t.id && t.sharePct === 65);
  assert.equal(back.students[0].admissionDate, '2026-01-15');
  assert.equal(back.subjects.find((x) => x.id === 'math').feeHistory[0].from, '2026-01');
});

test('a daily backup copy is kept when the file is overwritten', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cla-'));
  const file = path.join(dir, 'academy.xlsx');
  await excel.writeFile(file, sampleState());
  await excel.writeFile(file, sampleState());
  const backups = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(backups.length, 1);
  assert.match(backups[0], /^academy-\d{4}-\d{2}-\d{2}\.xlsx$/);
});

test('not an academy file is rejected', async () => {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Sheet1').addRow(['hello']);
  const buf = await wb.xlsx.writeBuffer();
  await assert.rejects(excel.readBuffer(buf), /not an Academy Manager data file/);
});
