# Medisolle ERP & Rental Management PWA

**Local-first, zero-cloud medical-equipment rental & distribution ERP for Medisolle**
(Surgical & Pharmaceutical Distributors — Thakurli East, 421201).

> Tagline: **"Keeping Hopes Alive"** · Helpline: +91 9820141131 / +91 9820101131
> Owners: Anil Joseph & Chacko Varghese

---

## Why this exists

Medisolle rents and sells medical equipment (Oxygen Concentrators, BiPAP/CPAP,
Ventilators, Suction/VAC Machines, ICU Beds, Cardiac Monitors, Wheelchairs),
disposables/surgical supplies, and coordinates Sleep Study & Personal Nursing.

This is a **100% local-first PWA**:

- 🔒 **Zero cloud storage for customer data.** All customer details, KYC documents,
  prescriptions and rental ledgers live **only** on the device inside an encrypted
  browser **IndexedDB** database (AES‑256 for PII, SHA‑256 salted auth). Nothing is
  ever sent to a server.
- 📦 **GitHub‑ready static PWA.** No backend server required — push to GitHub and
  deploy via **GitHub Pages** (or run locally). Installable on desktop & mobile.
- 💸 **Zero running cost.** WhatsApp reminders use `wa.me` deep links; maps use
  native Google Maps deep links; no paid SMS / Maps / cloud APIs.
- 📥 **Real data only.** No fake customers or demo rentals on boot. First run
  creates the Admin password; a built‑in **Excel/CSV Legacy Importer** migrates
  existing paper‑register records.

---

## Feature set

| Area | Highlights |
|------|-----------|
| **Strict RBAC** | `Admin` (full access, pricing, P&L, GSTR‑1, staff, audit, wipe) vs `Staff` (counter rental desk, KYC intake, QR dispatch, returns, sanitization, 72h/overdue reminders). Wholesale costs & margins hidden from staff. |
| **Local‑first DB** | IndexedDB stores: `users, categories, equipment, customers, rentals, maintenance_logs, audit_logs, vendors, settings`. IDs: `EQ‑ddMMYYhhmm`, `CUST‑…`, `RNT‑YYYY‑…`. |
| **Legacy Importer** | SheetJS `.xlsx`/`.csv` → columns `Customer_Name, Phone, Item_Name, Serial_No, Start_Date, Due_Date, Deposit_Paid, Rate` with 10‑digit Indian‑mobile validation. |
| **Auto Backup** | File System Access API → link a folder (USB / `D:\Medisolle_Backups`); silent snapshot on startup, on critical writes (toggle), and on exit. Standard JSON download fallback. 1‑click restore with schema validation. |
| **Dashboard** | KPIs (₹ Indian comma formatting): Active Rentals, Available Stock, Monthly Revenue (Admin), Refundable Deposits Held, Nearing Due (72h), Critical Overdue. Chart.js: Revenue by Category, Fleet Utilization, Asset ROI / Payback. |
| **Equipment** | CRUD, dynamic categories, reference rates (daily/weekly/monthly), acquisition cost (Admin), PNG QR codes + camera QR scanner. |
| **Customers** | 10‑digit validation, encrypted PII, local KYC photo / prescription upload (compressed Base64 in IndexedDB — never uploaded). |
| **Rental Desk** | Multi‑item cart, per‑item rate override, auto end‑date by basis, **Indian GST engine** (12%/18%, Inclusive/Exclusive, CGST+SGST vs IGST), security deposit isolated as non‑taxable refundable liability, return reconciliation routing assets to sanitization. |
| **Alert Center** | Auto‑filtered 72h‑due & overdue tables + 1‑click `wa.me` WhatsApp reminder **and payment-receipt sharing** (zero SMS cost), plus a **Bulk Reminders** walker that opens each due/overdue chat pre-filled — the zero-cost analog to paid bulk SMS. |
| **Vendor Hub** | Supplier master (category, phone, GSTIN, address) with a **Reliability Index** (−10 per logged issue, +5 per praise, flagged under 60) and 1-click `wa.me` contact — restored from the owner's prototype. |
| **Language toggle** | One-tap **EN ↔ मराठी** switch (topbar + login screens), dictionary-based with English fallback — Rentipa-style, localized for Maharashtra. |
| **PDF Engine** | jsPDF branded Tax Invoice, Pro‑Forma Quotation, **Rental Agreement**, and Delivery Gate Pass with shop details, GST breakdown, T&C, embedded UPI QR. |
| **Late‑return rule** | Return workflow auto‑suggests a 1.5× daily late charge for overdue rentals (editable). |
| **Preventive maintenance** | 90‑day "Last Serviced" tracker flags assets due for service on the dashboard and in Maintenance. |
| **BME Maintenance** | Post‑return sanitization checklist (filter clean, tubing disinfection, casing wipe) gating return to Available; repair logs; Google Maps navigation deep link. |
| **Reports & Audit** | Immutable local audit log + 1‑click GSTR‑1 `.xlsx` export for CA handoff. |
| **Premium icon system** | Custom flat SVG icon set (`src/ui/icons.js`, 24px grid / 2px stroke / `currentColor`) — no emoji in UI chrome. |

---

## Quick start (local)

```bash
# from the repo root
python3 -m http.server 8080
# open http://localhost:8080
```

> A static HTTP server is required (ES modules + Service Worker do not work over
> `file://`). Any static server works: `npx serve`, `php -S`, nginx, etc.

**First run**

1. Create the **Admin** account (Anil / Chacko).
2. (Optional) Go to **Settings ▸ Legacy Excel Importer** to migrate paper records.
3. Add **Equipment** and **Customers**, then create a **Rental** from the counter.

---

## Deploy on GitHub Pages

1. Push this repository to GitHub.
2. **Settings ▸ Pages** → Source: *Deploy from a branch* → branch `main`, folder `/ (root)`.
3. Visit `https://<user>.github.io/<repo>/`.
4. Open in Chrome/Edge → install via *Add to Home screen / Install app*.

Because everything is static and the Service Worker precaches the app shell + vendored
libs, the ERP works **fully offline** after the first load.

---

## Project structure

```
medisolle-erp/
├── index.html              # PWA shell (desktop sidebar + mobile bottom nav)
├── manifest.json           # PWA manifest
├── sw.js                   # offline Service Worker
├── README.md
├── assets/
│   ├── css/styles.css      # brand tokens, responsive layout, light/dark
│   ├── img/                # SVG logo, PWA icons (PNG + maskable)
│   └── vendor/             # vendored libs (offline, no CDN)
│       ├── bootstrap.min.css / bootstrap.bundle.min.js
│       ├── crypto-js.js            (AES‑256 PII encryption)
│       ├── xlsx.full.min.js        (SheetJS importer / GSTR export)
│       ├── chart.umd.js            (analytics)
│       ├── jspdf.umd.min.js        (PDF invoices)
│       ├── qrcode-generator.js     (QR data URLs)
│       └── html5-qrcode.min.js     (camera scanner)
└── src/
    ├── app.js              # router, RBAC gatekeeper, session, shared UI helpers
    ├── db/
    │   ├── indexeddb.js    # encrypted IndexedDB wrapper + schema
    │   ├── backup.js       # File System Access API backup & JSON restore
    │   └── importer.js     # SheetJS paper‑register migration
    ├── modules/
    │   ├── auth.js         # SHA‑256 login, RBAC, staff management
    │   ├── dashboard.js     # KPIs + Chart.js
    │   ├── equipment.js     # asset CRUD, categories, QR + scanner
    │   ├── customers.js     # CRM, 10‑digit validation, KYC vault
    │   ├── rentals.js       # cart, GST engine, return reconciliation, PDF
    │   ├── alerts.js        # 72h/overdue + wa.me reminders
    │   ├── maintenance.js   # BME sanitization checklist + repair logs
    │   ├── reports.js       # GSTR‑1 export + audit viewer
    │   └── settings.js      # shop config, encryption key, backup, wipe, import
    └── utils/
        ├── crypto.js       # AES‑256 + SHA‑256
        ├── gst.js          # pure Indian GST / HSN·SAC calc
        ├── pdf.js          # jsPDF branded invoice / quotation / gate pass
        └── formatters.js   # INR (Intl en‑IN), IDs, dates, QR helper
```

---

## Excel / CSV import format

| Column | Required | Notes |
|--------|----------|-------|
| `Customer_Name` | ✅ | Free text |
| `Phone` | ✅ | **10‑digit Indian mobile** (starts 6–9) — rows failing this are rejected |
| `Item_Name` | ✅ | Equipment / asset name |
| `Serial_No` | ✅ | Unique serial; unknown serials auto‑create an asset (status *rented*) |
| `Start_Date` | ✅ | `dd/mm/yyyy`, `yyyy-mm-dd`, or Excel serial |
| `Due_Date` | ✅ | same formats |
| `Deposit_Paid` | ✅ | number |
| `Rate` | ✅ | rental charge |

Invalid rows are reported per‑row; only valid rows are inserted.

---

## Local backup & restore

- **Link a folder** (Settings ▸ Backup): uses the File System Access API so snapshots
  write silently to e.g. a USB drive.
- **Auto‑backup on startup / on critical write / on exit** when a folder is linked.
- **Backup Now / Restore from JSON** always available; restore validates the schema
  before overwriting.

---

## Security & privacy notes

- Customer PII and KYC attachments are **encrypted with AES‑256** (CryptoJS) using a
  device key stored in `settings`; the key can be rotated (auto re‑encrypts all PII).
- Authentication uses **SHA‑256 with a per‑user salt** — passwords never leave the device.
- The app requests **no network calls** for customer data; the only external navigations
  are user‑initiated `wa.me` and Google Maps deep links.

---

## License

Internal use for Medisolle. Vendored libraries retain their respective open‑source licenses
(Bootstrap MIT, CryptoJS MIT, SheetJS Apache‑2.0, Chart.js MIT, jsPDF MIT,
qrcode‑generator MIT, html5‑qrcode Apache‑2.0).
