/* Cerebrox Learning Academy — storage (Excel file via server.js, or browser localStorage) + backup + sample data. */
(function (root) {
  'use strict';
  const C = root.Calc;
  const KEY = 'cerebrox-academy-v1';

  function defaultState() {
    return {
      version: 1,
      settings: {
        academyName: 'Cerebrox Learning Academy',
        address: '',
        phone: '',
        currency: 'Rs',
        teacherShare: 70,
        payoutBasis: 'collected', // 'collected' = teacher earns 70% of tuition actually received; 'billed' = of tuition billed
        billingStart: C.thisMonth(),
      },
      counters: { student: 0, receipt: 0 },
      teachers: [],
      subjects: [],
      students: [],
      invoices: [],
      payouts: [],
    };
  }

  function normalize(data) {
    const base = defaultState();
    const s = Object.assign(base, data || {});
    s.settings = Object.assign(defaultState().settings, (data && data.settings) || {});
    s.counters = Object.assign({ student: 0, receipt: 0 }, (data && data.counters) || {});
    for (const k of ['teachers', 'subjects', 'students', 'invoices', 'payouts']) if (!Array.isArray(s[k])) s[k] = [];
    return s;
  }

  function readLocal() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : null;
    } catch (e) {
      console.error('Could not read browser data', e);
      return null;
    }
  }

  /*
   * Two modes:
   *  - "server": the app was opened through server.js → data lives in the Excel file on the server.
   *  - "local":  the app was opened directly (index.html) → data lives in this browser only.
   */
  const Store = {
    KEY,
    defaultState,
    normalize,
    mode: 'local',
    file: '',
    version: null,
    status: 'idle', // idle | saving | saved | error | conflict
    lastError: '',
    onStatus: null, // (status) => void
    onConflict: null, // () => void
    _pending: null,
    _inflight: false,

    async load() {
      let r = null;
      try { r = await fetch('api/data', { cache: 'no-store' }); } catch (_) { r = null; } // opened as a file: no server
      const isJson = r && (r.headers.get('content-type') || '').includes('application/json');
      if (r && r.ok && isJson) {
        const j = await r.json();
        this.mode = 'server';
        this.version = j.version;
        this.file = j.file;
        this._setStatus('saved');
        return j.state ? normalize(j.state) : defaultState();
      }
      if (r && isJson) {
        // The server is there but could not read the Excel file: never fall back silently.
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || 'Server error ' + r.status);
      }
      this.mode = 'local';
      return readLocal() || defaultState();
    },

    /** Browser-only data that could be moved into the Excel file. */
    localData() { return readLocal(); },
    clearLocal() { try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ } },

    save(state) {
      state.savedAt = new Date().toISOString();
      if (this.mode !== 'server') {
        localStorage.setItem(KEY, JSON.stringify(state));
        return;
      }
      this._pending = JSON.stringify(state);
      this._flush();
    },

    hasUnsaved() { return this.mode === 'server' && (this._inflight || this._pending !== null); },

    async _flush() {
      if (this._inflight || this._pending === null) return;
      const body = this._pending;
      this._pending = null;
      this._inflight = true;
      this._setStatus('saving');
      try {
        const r = await fetch('api/data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"version":' + JSON.stringify(this.version) + ',"state":' + body + '}',
        });
        const j = await r.json().catch(() => ({}));
        if (r.status === 409) {
          this._pending = null;
          this._inflight = false;
          this._setStatus('conflict', j.error);
          if (this.onConflict) this.onConflict(j.error);
          return;
        }
        if (!r.ok) throw new Error(j.error || 'Save failed (' + r.status + ')');
        this.version = j.version;
        this._inflight = false;
        if (this._pending !== null) return this._flush();
        this._setStatus('saved');
      } catch (e) {
        this._inflight = false;
        if (this._pending === null) this._pending = body; // keep the latest data and retry
        this._setStatus('error', e.message || 'Could not reach the server');
        clearTimeout(this._retry);
        this._retry = setTimeout(() => this._flush(), 5000);
      }
    },

    async uploadExcel(file) {
      const r = await fetch('api/import-excel', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Upload failed (' + r.status + ')');
      return j;
    },

    _setStatus(s, msg) {
      this.status = s;
      this.lastError = msg || '';
      if (this.onStatus) this.onStatus(s, msg);
    },
    validate(data) {
      if (!data || typeof data !== 'object') throw new Error('File is not a valid backup.');
      for (const k of ['teachers', 'subjects', 'students']) if (!Array.isArray(data[k])) throw new Error('Backup is missing "' + k + '".');
      return normalize(data);
    },

    sampleData() {
      const s = defaultState();
      const now = C.thisMonth();
      const m2 = C.addMonths(now, -2), m1 = C.addMonths(now, -1);
      s.settings.billingStart = m2;
      s.settings.address = 'Main Boulevard, City';
      s.settings.phone = '0300-0000000';
      const t = (name, phone) => { const x = { id: C.uid(), name, phone, sharePct: '', notes: '' }; s.teachers.push(x); return x; };
      const tA = t('Sir Ahmed Raza', '0301-1111111');
      const tB = t('Miss Sana Iqbal', '0302-2222222');
      const tC = t('Sir Bilal Khan', '0303-3333333');
      const tD = t('Miss Hina Tariq', '0304-4444444');
      const sub = (name, teacher, tuition, stationery, extra) => {
        const x = { id: C.uid(), name, teacherId: teacher.id, feeHistory: [{ from: m2, tuition, stationery }].concat(extra || []) };
        s.subjects.push(x); return x;
      };
      const math = sub('Mathematics', tA, 3000, 500, [{ from: now, tuition: 3500, stationery: 500 }]);
      const phy = sub('Physics', tC, 2500, 400);
      const chem = sub('Chemistry', tC, 2500, 400);
      const eng = sub('English', tB, 2000, 300);
      const bio = sub('Biology', tD, 2500, 400);
      const people = [
        ['Ali Hassan', 'Hassan Ali', '9th', [math, phy, chem], m2, 0],
        ['Fatima Noor', 'Noor Ahmed', '10th', [math, eng, bio], m2, 0],
        ['Usman Tariq', 'Tariq Mehmood', '9th', [math, phy], m2, 500],
        ['Ayesha Khan', 'Imran Khan', '11th', [phy, chem, bio], m1, 0],
        ['Hamza Iqbal', 'Iqbal Hussain', '10th', [math, eng], m1, 0],
        ['Zainab Ali', 'Ali Raza', '12th', [chem, bio, eng], m1, 0],
        ['Saad Ahmed', 'Ahmed Saeed', '11th', [math, phy, eng], now, 0],
        ['Maryam Javed', 'Javed Akhtar', '9th', [eng, bio], now, 0],
      ];
      for (const [name, father, cls, subs, from, concession] of people) {
        s.counters.student += 1;
        s.students.push({
          id: C.uid(), rollNo: 'CLA-' + String(s.counters.student).padStart(4, '0'), name, fatherName: father,
          phone: '03' + String(Math.floor(100000000 + Math.random() * 899999999)), className: cls, address: '',
          admissionDate: from + '-05', status: 'active', leftDate: '', concession,
          enrollments: subs.map((x) => ({ subjectId: x.id, from, to: null })),
        });
      }
      C.syncAll(s, now);
      // Pay all bills of the first past month, most of the second, a few of the current one.
      const pay = (inv, frac, date) => {
        const due = C.invoiceTotals(inv).due;
        if (due > 0) C.allocatePayment(s, inv.studentId, C.round2(due * frac), { date, mode: 'Cash', onlyMonth: inv.month });
      };
      C.invoicesOf(s, m2).forEach((i) => pay(i, 1, m2 + '-08'));
      C.invoicesOf(s, m1).forEach((i, n) => pay(i, n === 1 ? 0.5 : n === 4 ? 0 : 1, m1 + '-09'));
      C.invoicesOf(s, now).forEach((i, n) => { if (n % 3 === 0) pay(i, 1, now + '-06'); });
      s.payouts.push({ id: C.uid(), teacherId: tA.id, month: m2, amount: C.teacherReport(s, m2).find((r) => r.teacher.id === tA.id).payable, date: m2 + '-28', note: 'Full payment' });
      return s;
    },
  };

  root.Store = Store;
})(window);
