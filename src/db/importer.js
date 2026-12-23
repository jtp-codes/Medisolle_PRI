// ============================================================================
// Medisolle ERP — importer.js
// Paper-register migration tool (SheetJS). Reads .xlsx / .csv with columns:
//   Customer_Name, Phone, Item_Name, Serial_No, Start_Date, Due_Date,
//   Deposit_Paid, Rate
// Validates mandatory 10-digit Indian mobile numbers and bulk-inserts
// historical customers / equipment / rentals straight into IndexedDB.
// ============================================================================

import { put, getAll, query } from './indexeddb.js';
import { encrypt } from '../utils/crypto.js';
import {
  genCustId, genEqId, genRntId, isValidIndianPhone, normalizePhone,
  parseDate, toISODate, ddMMYYhhmm
} from '../utils/formatters.js';

const REQUIRED = ['Customer_Name', 'Phone', 'Item_Name', 'Serial_No', 'Start_Date', 'Due_Date', 'Deposit_Paid', 'Rate'];

/** Convert an Excel serial date number to a JS Date. */
function excelDateSerial(serial) {
  // Excel epoch 1899-12-30
  return new Date((serial - 25569) * 86400000);
}

/** Parse many date shapes into a yyyy-mm-dd string (or null). */
function parseFlexDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    // Excel serial
    if (v > 10000 && v < 80000) return toISODate(excelDateSerial(v));
    // timestamp
    return toISODate(new Date(v));
  }
  const s = String(v).trim();
  // dd/mm/yyyy or dd-mm-yyyy
  let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    let [, dd, mm, yy] = m;
    if (yy.length === 2) yy = '20' + yy;
    const dt = parseDate(`${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`);
    return dt ? toISODate(dt) : null;
  }
  const dt = parseDate(s);
  return dt ? toISODate(dt) : null;
}

function num(v) {
  if (v == null || v === '') return 0;
  const n = parseFloat(String(v).replace(/[^\d.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

/** Read the workbook file into normalized row objects. */
export async function parseFile(file) {
  const buf = await file.arrayBuffer();
  const wb = window.XLSX.read(buf, { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = window.XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows.map((r, i) => ({
    _row: i + 2, // +1 header, +1 to 1-index
    Customer_Name: String(r.Customer_Name ?? '').trim(),
    Phone: String(r.Phone ?? '').trim(),
    Item_Name: String(r.Item_Name ?? '').trim(),
    Serial_No: String(r.Serial_No ?? '').trim(),
    Start_Date: parseFlexDate(r.Start_Date),
    Due_Date: parseFlexDate(r.Due_Date),
    Deposit_Paid: num(r.Deposit_Paid),
    Rate: num(r.Rate)
  }));
}

/** Validate rows; return { rows, errors }. */
export function validateRows(rows) {
  const errors = [];
  const clean = [];
  rows.forEach((r) => {
    const errs = [];
    if (!r.Customer_Name) errs.push('Missing Customer_Name');
    if (!isValidIndianPhone(r.Phone)) errs.push('Invalid 10-digit Indian Phone');
    if (!r.Item_Name) errs.push('Missing Item_Name');
    if (!r.Serial_No) errs.push('Missing Serial_No');
    if (!r.Start_Date) errs.push('Missing/invalid Start_Date');
    if (!r.Due_Date) errs.push('Missing/invalid Due_Date');
    if (errs.length) {
      errors.push({ row: r._row, messages: errs });
    } else {
      clean.push(r);
    }
  });
  return { rows: clean, errors };
}

/**
 * Bulk-insert historical records. Creates customers (encrypted PII) and
 * equipment (auto-created if serial unknown) and rentals.
 *
 * @param {Array} rows validated rows
 * @param {string} encKey current encryption passphrase
 * @param {Function} auditFn (action, target, details)
 * @returns {Promise<{customers, equipment, rentals, skipped}>}
 */
export async function importRows(rows, encKey, auditFn) {
  const existingCustomers = await query('customers', () => true);
  const existingEquipment = await query('equipment', () => true);
  const cats = await getAll('categories');

  const custByPhone = new Map();
  existingCustomers.forEach(c => custByPhone.set(c.phone, c));
  const eqBySerial = new Map();
  existingEquipment.forEach(e => eqBySerial.set(e.serialNo, e));

  let defaultCat = cats.find(c => /import/i.test(c.name));
  if (!defaultCat && cats.length) defaultCat = cats[0];

  const stats = { customers: 0, equipment: 0, rentals: 0, skipped: 0 };
  const now = new Date().toISOString();

  for (const r of rows) {
    // --- Customer (reuse if phone already known) ---
    let customer = custByPhone.get(normalizePhone(r.Phone));
    if (!customer) {
      const id = genCustId();
      customer = {
        id,
        name_enc: encrypt(r.Customer_Name, encKey),
        phone_enc: encrypt(normalizePhone(r.Phone), encKey),
        address_enc: encrypt('', encKey),
        altPhone_enc: encrypt('', encKey),
        idProofType: 'imported',
        idProof_enc: null,
        prescription_enc: null,
        imported: true,
        createdAt: now, updatedAt: now
      };
      await put('customers', customer);
      custByPhone.set(normalizePhone(r.Phone), customer);
      stats.customers++;
    }

    // --- Equipment (auto-create if unknown serial) ---
    let eq = eqBySerial.get(r.Serial_No);
    if (!eq) {
      const id = genEqId();
      eq = {
        id,
        name: r.Item_Name,
        categoryId: defaultCat ? defaultCat.id : null,
        serialNo: r.Serial_No,
        status: 'rented',
        rateDaily: r.Rate,
        rateWeekly: 0,
        rateMonthly: 0,
        acquisitionCost: 0,
        purchaseDate: '',
        hsnSac: '9018',
        gstRate: 18,
        notes: 'Imported from legacy register',
        imported: true,
        createdAt: now, updatedAt: now
      };
      await put('equipment', eq);
      eqBySerial.set(r.Serial_No, eq);
      stats.equipment++;
    }

    // --- Rental ---
    const start = parseDate(r.Start_Date);
    const due = parseDate(r.Due_Date);
    const id = genRntId();
    const rental = {
      id,
      customerId: customer.id,
      customerName_enc: customer.name_enc,
      items: [{
        equipmentId: eq.id,
        equipmentName: eq.name,
        serialNo: eq.serialNo,
        rateType: 'daily',
        rate: r.Rate,
        startDate: toISODate(start),
        endDate: toISODate(due),
        gstRate: 18,
        hsnSac: '9018'
      }],
      startDate: toISODate(start),
      endDate: toISODate(due),
      depositPaid: r.Deposit_Paid,
      gstEnabled: false,
      gstType: 'exclusive',
      place: 'intra',
      gstRate: 18,
      subtotal: r.Rate,
      cgst: 0, sgst: 0, igst: 0, tax: 0, total: r.Rate,
      status: due < new Date() ? 'overdue' : 'active',
      createdBy: 'import',
      createdAt: now,
      returnedAt: null,
      payments: [],
      notes: 'Imported from legacy Excel register',
      imported: true
    };
    await put('rentals', rental);
    // mark equipment as rented
    eq.status = 'rented';
    await put('equipment', eq);
    stats.rentals++;

    if (auditFn) auditFn('import', id, `Legacy import: ${r.Customer_Name} / ${r.Item_Name}`);
  }
  return stats;
}
