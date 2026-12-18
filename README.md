# Cerebrox Learning Academy: Academy Manager

A web app for running **Cerebrox Learning Academy**: student enrollment, monthly fees per subject (tuition + stationery), fee collection with receipts, and automatic teacher payments (70% of tuition).

All data is saved in an **Excel file** (`data/cerebrox-academy.xlsx`) by a small server program that runs on your laptop. It needs no internet after the first install.

## Install (one time)

1. **Install Node.js.** Download the **LTS** version from https://nodejs.org and install it with the default options (Next → Next → Install).
2. **Download this app.** On GitHub click **Code → Download ZIP**, then right-click the ZIP and choose **Extract All**. Move the folder somewhere permanent, e.g. `Documents\Cerebrox Academy`.

## Start the app (every day)

- **Windows:** double-click **`start.bat`**.
- **Mac:** double-click **`start.command`**. The first time, right-click it and choose **Open**.

A black window opens and your browser opens **http://localhost:3000**. The first start takes a minute because it installs the Excel library; this needs internet once.

**Keep the black window open while you use the app.** Close it (or press Ctrl+C) when you're done for the day.

Tip: right-click `start.bat` → **Send to → Desktop (create shortcut)**.

> First time? Go to **Settings & Backup → Load sample data** to see the app filled with example students, then **Erase all data** when you're ready to enter your own.

## The Excel data file

Everything is saved automatically, after every change, in **`data/cerebrox-academy.xlsx`** inside the app folder. The top bar shows **✓ Saved to Excel** after each save.

| Sheet | What it holds |
|---|---|
| Read Me | Notes about the file |
| Report - Monthly | Month-by-month billed, collected, outstanding, teacher payable/paid, academy share (calculated) |
| Report - Teacher Pay | Each teacher's payable, paid and balance per month (calculated) |
| Report - Dues | Every student who owes money, with unpaid months (calculated) |
| Students | Roll no, name, father, phone, class, address, admission, status, concession |
| Enrollments | Which subjects each student takes, from which month, until which month |
| Teachers | Name, phone, share % |
| Subjects | Subject and its teacher |
| Subject Fees | Monthly tuition and stationery fee for each subject, with the month each fee starts |
| Bills | One row per student per month: tuition, stationery, concession, net, paid, due, status |
| Bill Lines | Each subject on each bill, with the teacher's share |
| Payments | Every fee payment: receipt no, date, month, student, amount, mode |
| Teacher Payments | Every payment made to a teacher |
| Settings, Meta | App settings and counters |

Rules for the Excel file:

- **Keep it closed in Excel while the app is running.** Windows locks open files and the app then can't save; the top bar shows **⚠ Not saved** and it retries every few seconds until you close Excel.
- To **look at** the data at any time, use **Settings & Backup → Download Excel copy**. That opens a copy, so the real file stays free.
- You *can* edit the real file by hand, for example to correct a phone number. Save it in Excel, close it, then click **Reload from Excel** in Settings, or reload the page. Don't change the ID columns. Report sheets are rebuilt on every save, so edits to them are ignored.
- If you edit the file while the app is open, the app notices and reloads instead of overwriting your edit.
- **Backups:** a copy of the file is kept every day in `data/backups/`, for the last 60 days. To go back to one, use **Settings → Replace data from an Excel file…** and pick that backup.
- To move to another laptop, copy the whole app folder (including `data`), or copy just `data/cerebrox-academy.xlsx` into the `data` folder there.

### Using it from more than one computer (optional)

One laptop runs the server; others on the **same Wi-Fi** can use it in their browser. On that laptop, start the app with **`start-network.bat`** instead of `start.bat`.

The black window then shows an address like `http://192.168.1.5:3000` to open on the other computers. Windows may ask to allow access through the firewall; allow it for **Private networks** only. There is no password, so do this only on your academy's own network.

### Without the server

If you just double-click `index.html`, the app still works, but the top bar shows **Browser only**: data is then saved in that browser, not in Excel. Data entered this way is offered for import into Excel the first time you start the server.

## Setup order

1. **Teachers**: add each teacher. The default share is 70% of tuition; you can set a different % for a specific teacher.
2. **Subjects & Fees**: add each subject with its teacher, **monthly tuition fee**, **monthly stationery fee**, and the month the fee starts from.
3. **Students**: enroll a student, tick their subjects, optionally set a monthly concession.
4. **Monthly Fees**: bills are already there. Click **Collect** to take payment and print a receipt.
5. **Teacher Payments**: shows how much each teacher must be paid. Click **Pay** to record it.

## What is calculated automatically

| Item | Rule |
|---|---|
| Subject fee | Tuition + stationery. Fees are kept **per month**: “Change fee” sets a new fee from a chosen month onward; earlier months keep the old fee (see *History*). |
| Student monthly bill | Sum of (tuition + stationery) of every subject the student is enrolled in **that month**, minus the concession (concession reduces tuition). |
| Monthly bills | Created automatically every month for every active student, from their admission month (or the *billing start* month in Settings). |
| Subject changes | Adding/removing a subject takes effect from a month you choose; earlier months are unchanged. |
| Payments | Applied to the **oldest unpaid month first**. Partial payments are allowed. Each payment gets a receipt number (R-00001…). |
| Previous dues / arrears | Unpaid amounts from earlier months are carried forward and shown on fee slips and receipts. |
| Teacher share | **70% (or the teacher’s own %) of tuition** for their subjects. Stationery is never shared. |
| Payout basis | Settings: *Tuition collected* (default: the teacher earns as students pay) or *Tuition billed* (teacher earns on the full bill, paid or not). |
| Academy share | Fee (collected or billed) − teacher share = 30% of tuition + all stationery. |
| Locking | A bill updates itself when fees/subjects change **until a payment is recorded on it**; after that it is locked 🔒 so history stays correct. To correct a paid bill, delete its receipt (student profile), and it recalculates. |
| Left students | Mark a student as *Left academy* with a leaving date; billing stops after that month and their history is kept. |

## Pages

- **Dashboard**: students, billed, collected, outstanding, previous arrears, teacher payable, academy share, subject-wise summary, highest dues, recent payments.
- **Students**: search and filter, enroll and edit, CSV export, student profile with enrollment history, all monthly bills, receipts.
- **Monthly Fees**: every bill for the selected month, per-month concession, collect payment, printable fee slips (single or all unpaid).
- **Subjects & Fees**: current fee per month, change fee from any month, fee history, teacher share per student.
- **Teachers**: subjects taught, share %, payable/paid/balance for the month.
- **Teacher Payments**: payable per teacher with subject breakdown, record payments.
- **Reports**: 12-month summary for the year, subject-wise report, fee defaulters, all exportable to CSV (opens in Excel).
- **Settings & Backup**: academy name/address/phone (printed on receipts), currency, default teacher %, payout basis, billing start month, backup/restore.

Use the month selector (top right) to move between months.

## Extra backups

Besides the daily Excel copies, **Settings → Download backup** saves a `.json` file you can keep on a USB drive or Google Drive and restore with **Restore from backup**.

## Project structure

```
start.bat / start.command   one-click start (Windows / Mac)
start-network.bat           same, but reachable from other computers on the Wi-Fi
server.js                   backend: serves the app, saves data to the Excel file
server/excel-store.js       converts app data to and from the Excel workbook
index.html                  app shell and navigation
css/styles.css              styling (including print layout for receipts / fee slips)
js/calc.js                  all fee / payment / teacher-share calculations (shared by browser and server)
js/store.js                 loading and saving (server or browser), sample data
js/app.js                   pages, forms and actions
tests/                      tests for calculations, Excel file and server
data/                       the Excel data file and backups (created on first save, not in git)
```

Settings (environment variables): `PORT` (default 3000), `HOST` (default `127.0.0.1`; `0.0.0.0` for network access), `DATA_FILE` (path of the Excel file).

Run the tests (Node 18+):

```bash
npm install
npm test
```
