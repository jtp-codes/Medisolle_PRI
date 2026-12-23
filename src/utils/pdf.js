// ============================================================================
// Medisolle ERP — pdf.js
// Client-side branded PDF generator (jsPDF) for:
//   * Tax Invoice (GST breakdown, UPI QR)
//   * Pro-Forma Quotation
//   * Delivery Gate Pass / Challan
// Zero server involvement — everything rendered on-device.
// ============================================================================

const BLUE = [0x00, 0x52, 0xCC];
const DARKBLUE = [0x00, 0x3B, 0xA3];
const TEAL = [0x00, 0xA8, 0x96];
const GREY = [0x55, 0x55, 0x55];
const LIGHT = [0xE6, 0xF0, 0xFF];

// Default shop identity (overridable from settings at call time).
export const DEFAULT_SHOP = {
  name: 'MEDISOLLE',
  tagline: 'Keeping Hopes Alive',
  address: 'Shop No. 7, F Wing, Shree Mangal Murti Complex, Behind Karnataka Bank, Thakurli East, 421201',
  helpline: '+91 9820141131 / +91 9820101131',
  owners: 'Anil Joseph & Chacko Varghese',
  gstin: '27AAAAA0000A1Z5', // placeholder — configure in Admin ▸ Settings
  upiId: 'medisolle@upi',    // placeholder — configure in Admin ▸ Settings
  state: 'Maharashtra',
  stateCode: '27'
};

// ---------------------------------------------------------------------------
// Low-level helpers
// ---------------------------------------------------------------------------
function drawQR(doc, text, x, y, size) {
  const Q = window.qrcode;
  try {
    const qr = Q(0, 'M');
    qr.addData(String(text || ''));
    qr.make();
    const count = qr.getModuleCount();
    const cell = size / count;
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, size, size, 'F');
    doc.setFillColor(0, 0, 0);
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) doc.rect(x + c * cell, y + r * cell, cell, cell, 'F');
      }
    }
  } catch (e) { /* QR optional */ }
}

function header(doc, shop) {
  doc.setFillColor(...BLUE);
  doc.rect(0, 0, 595, 92, 'F');
  doc.setFillColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text(shop.name, 40, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(shop.tagline, 40, 60);
  doc.setFontSize(8.5);
  doc.text(`Helpline: ${shop.helpline}`, 40, 74);
  doc.text(`Owners: ${shop.owners}`, 40, 84);
  // right-side address block (white on blue)
  doc.setFontSize(8.5);
  const lines = doc.splitTextToSize(`Address: ${shop.address}`, 200);
  doc.text(lines, 360, 40);
  doc.text(`GSTIN: ${shop.gstin}`, 360, 76);
  doc.text(`State: ${shop.state} (${shop.stateCode})`, 360, 86);
}

function footer(doc) {
  const y = 812;
  doc.setDrawColor(...BLUE);
  doc.line(40, y - 14, 555, y - 14);
  doc.setFontSize(7.5);
  doc.setTextColor(...GREY);
  doc.text('This is a computer-generated document. Medisolle — Surgical & Pharmaceutical Distributors.', 40, y - 4);
  doc.text('Keeping Hopes Alive  •  All disputed to be addressed at Thakurli East, Maharashtra.', 40, y + 4);
}

function inr(n) {
  const v = Number(n) || 0;
  return '₹' + new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

function ensureUtf8(doc) {
  // jsPDF core fonts are latin-1; ₹ may render as '?'. Replace with "Rs." fallback.
  return doc;
}

// ---------------------------------------------------------------------------
// Shared line-item table renderer
// ---------------------------------------------------------------------------
function renderItems(doc, items, startY) {
  let y = startY;
  // table header
  doc.setFillColor(...LIGHT);
  doc.rect(40, y, 515, 18, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(20, 20, 20);
  doc.text('#', 46, y + 12);
  doc.text('Description', 60, y + 12);
  doc.text('HSN/SAC', 250, y + 12);
  doc.text('Rate', 320, y + 12);
  doc.text('Days', 380, y + 12);
  doc.text('Taxable', 430, y + 12);
  doc.text('GST%', 500, y + 12);
  doc.text('Amount', 525, y + 12);
  doc.setFont('helvetica', 'normal');
  y += 18;

  items.forEach((it, i) => {
    const amt = Number(it.amount) || 0;
    doc.setFontSize(8.5);
    doc.setTextColor(30, 30, 30);
    doc.text(String(i + 1), 46, y + 10);
    doc.text(doc.splitTextToSize(String(it.desc || ''), 180), 60, y + 10);
    doc.text(String(it.hsn || '9018'), 250, y + 10);
    doc.text(inr(it.rate), 320, y + 10);
    doc.text(String(it.days ?? ''), 380, y + 10);
    doc.text(inr(it.taxable), 430, y + 10);
    doc.text(String(it.gstRate ?? ''), 500, y + 10);
    doc.text(inr(amt), 525, y + 10);
    doc.setDrawColor(220, 220, 220);
    doc.line(40, y + 15, 555, y + 15);
    y += 18;
  });
  return y;
}

function renderGSTSummary(doc, g, startY, deposit) {
  let y = startY + 6;
  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  const x1 = 360, x2 = 555;
  const row = (label, val, bold) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(label, x1, y);
    doc.text(inr(val), x2, y, { align: 'right' });
    y += 14;
  };
  row('Subtotal (Taxable)', g.base);
  if (g.cgst) row('CGST', g.cgst);
  if (g.sgst) row('SGST', g.sgst);
  if (g.igst) row('IGST', g.igst);
  row('Total Tax', g.tax);
  if (deposit) row('Security Deposit (refundable)', deposit);
  doc.setDrawColor(...BLUE);
  doc.line(x1, y - 6, x2, y - 6);
  row('Grand Total', g.grandTotal, true);
  return y;
}

// ---------------------------------------------------------------------------
// Public generators
// ---------------------------------------------------------------------------

/**
 * Generate a branded GST Tax Invoice.
 * @param {Object} p
 * @param {Object} p.shop
 * @param {Object} p.customer  { name, phone, address }
 * @param {Object} p.rental    computed rental (subtotal, cgst, sgst, igst, tax, total, deposit)
 * @param {Array}  p.items     line items for the table
 * @param {Object} p.gst       GST breakdown { base, cgst, sgst, igst, tax, grandTotal }
 * @param {string} p.invoiceNo
 * @param {string} p.date
 */
export function generateTaxInvoice(p) {
  const shop = { ...DEFAULT_SHOP, ...(p.shop || {}) };
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  ensureUtf8(doc);
  header(doc, shop);

  let y = 120;
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...DARKBLUE);
  doc.text('TAX INVOICE', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(`Invoice No: ${p.invoiceNo || '—'}`, 380, y - 4);
  doc.text(`Date: ${p.date || ''}`, 380, y + 8);
  doc.text(`Place of Supply: ${p.rental.place === 'inter' ? 'Inter-state' : 'Maharashtra (27)'}`, 380, y + 20);
  y += 24;

  // Bill-to box
  doc.setDrawColor(200, 200, 200);
  doc.rect(40, y, 270, 60, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('BILL TO', 48, y + 14);
  doc.setFont('helvetica', 'normal');
  const custLines = doc.splitTextToSize(`Name: ${p.customer.name}\nPhone: ${p.customer.phone}\nAddr: ${p.customer.address || '—'}`, 250);
  doc.text(custLines, 48, y + 28);

  // UPI box
  doc.rect(330, y, 225, 60, 'S');
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('PAY VIA UPI', 338, y + 14);
  drawQR(doc, `upi://pay?pa=${encodeURIComponent(shop.upiId)}&pn=${encodeURIComponent(shop.name)}&am=${encodeURIComponent((p.gst.grandTotal || 0).toFixed(2))}&cu=INR&tn=${encodeURIComponent(p.invoiceNo || 'Invoice')}`, 470, y + 18, 70);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(shop.upiId, 338, y + 50);
  y += 72;

  y = renderItems(doc, p.items, y);
  const endY = renderGSTSummary(doc, p.gst, y, p.rental.depositPaid || 0);
  y = endY + 20;

  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  const terms = [
    'Terms & Conditions:',
    '1. Security deposit is refundable on return of equipment in good condition.',
    '2. Rental period billed as per agreed rate; delay attracts standard continuation charges.',
    '3. Equipment remains property of Medisolle; customer liable for loss/damage.',
    '4. GST as applicable under CGST/SGST (intra) or IGST (inter) state rules.'
  ];
  terms.forEach(t => { doc.text(t, 40, y); y += 12; });

  footer(doc);
  return doc;
}

/** Generate a Pro-Forma Quotation (no GST paid; valid for acceptance). */
export function generateQuotation(p) {
  const shop = { ...DEFAULT_SHOP, ...(p.shop || {}) };
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  ensureUtf8(doc);
  header(doc, shop);

  let y = 120;
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...TEAL);
  doc.text('PRO-FORMA QUOTATION', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(`Quotation No: ${p.quoteNo || '—'}`, 380, y - 4);
  doc.text(`Date: ${p.date || ''}`, 380, y + 8);
  doc.text(`Valid Until: ${p.validUntil || '—'}`, 380, y + 20);
  y += 24;

  doc.setDrawColor(200, 200, 200);
  doc.rect(40, y, 515, 56, 'S');
  doc.setFontSize(8.5);
  doc.text(`Prepared for: ${p.customer.name}  |  Phone: ${p.customer.phone}`, 48, y + 16);
  doc.text(`Address: ${p.customer.address || '—'}`, 48, y + 32);
  y += 70;

  y = renderItems(doc, p.items, y);
  const g = p.gst;
  let yy = y + 6;
  const x1 = 360, x2 = 555;
  const row = (label, val, bold) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(label, x1, yy);
    doc.text(inr(val), x2, yy, { align: 'right' });
    yy += 14;
  };
  row('Estimated Subtotal', g.base);
  if (g.cgst) row('CGST', g.cgst);
  if (g.sgst) row('SGST', g.sgst);
  if (g.igst) row('IGST', g.igst);
  row('Estimated Tax', g.tax);
  if (g.deposit) row('Security Deposit', g.deposit);
  doc.setDrawColor(...TEAL);
  doc.line(x1, yy - 6, x2, yy - 6);
  row('Total Payable (est.)', g.grandTotal, true);
  yy += 18;
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text('This is a quotation only and is not a demand for payment. Prices valid for the stated period.', 40, yy + 6);
  footer(doc);
  return doc;
}

/** Generate a Delivery Gate Pass / Challan (no tax values, dispatch record). */
export function generateGatePass(p) {
  const shop = { ...DEFAULT_SHOP, ...(p.shop || {}) };
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  ensureUtf8(doc);
  header(doc, shop);

  let y = 120;
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...DARKBLUE);
  doc.text('DELIVERY GATE PASS / CHALLAN', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(`Gate Pass No: ${p.gateNo || '—'}`, 360, y - 4);
  doc.text(`Date: ${p.date || ''}`, 360, y + 8);
  doc.text(`Rental ID: ${p.rentalId || '—'}`, 360, y + 20);
  y += 26;

  doc.setDrawColor(200, 200, 200);
  doc.rect(40, y, 515, 50, 'S');
  doc.setFontSize(8.5);
  doc.text(`Customer: ${p.customer.name}  |  Phone: ${p.customer.phone}`, 48, y + 16);
  doc.text(`Delivery Address: ${p.customer.address || '—'}`, 48, y + 32);
  y += 62;

  // items table (compact)
  doc.setFillColor(...LIGHT);
  doc.rect(40, y, 515, 18, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Item', 48, y + 12);
  doc.text('Serial No', 260, y + 12);
  doc.text('Condition Out', 380, y + 12);
  doc.text('Expected Return', 490, y + 12);
  doc.setFont('helvetica', 'normal');
  y += 18;
  (p.items || []).forEach((it) => {
    doc.setFontSize(8.5);
    doc.text(String(it.desc || ''), 48, y + 10);
    doc.text(String(it.serial || ''), 260, y + 10);
    doc.text(String(it.condition || 'Good'), 380, y + 10);
    doc.text(String(it.due || ''), 490, y + 10);
    doc.setDrawColor(220, 220, 220);
    doc.line(40, y + 15, 555, y + 15);
    y += 18;
  });
  y += 20;

  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  doc.text('Received in good condition by:', 40, y + 10);
  doc.text('Signature: ____________________', 40, y + 40);
  doc.text('Medisolle Dispatch:', 330, y + 10);
  doc.text('Signature: ____________________', 330, y + 40);

  y += 70;
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text('This gate pass authorises temporary removal of Medisolle assets and is subject to the rental agreement.', 40, y);
  footer(doc);
  return doc;
}

/**
 * Generate a Rental Agreement (terms + parties + equipment + deposit + signatures).
 * A formal agreement is standard practice for medical-equipment rentals.
 */
export function generateAgreement(p) {
  const shop = { ...DEFAULT_SHOP, ...(p.shop || {}) };
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  ensureUtf8(doc);
  header(doc, shop);

  let y = 120;
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...DARKBLUE);
  doc.text('RENTAL AGREEMENT', 40, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text(`Agreement No: ${p.agreementNo || p.rentalId || '—'}`, 380, y - 4);
  doc.text(`Date: ${p.date || ''}`, 380, y + 8);
  y += 26;

  doc.setDrawColor(200, 200, 200);
  doc.rect(40, y, 515, 54, 'S');
  doc.setFontSize(8.5);
  doc.text(`Lessor: ${shop.name}, ${shop.address}`, 48, y + 14);
  doc.text(`Lessee: ${p.customer.name}  |  Phone: ${p.customer.phone}`, 48, y + 30);
  doc.text(`Address: ${p.customer.address || '—'}`, 48, y + 44);
  y += 66;

  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  doc.text('Equipment on rent:', 40, y); y += 14;
  (p.items || []).forEach((it) => {
    doc.setFontSize(8.5);
    doc.text(`• ${it.desc}  (S/N: ${it.serial || '—'})  —  ${it.days} ${it.basis || 'period'} @ ${inr(it.rate)}`, 48, y);
    y += 13;
  });
  y += 6;
  doc.setFontSize(9);
  doc.text(`Rental period: ${p.startDate || ''}  to  ${p.endDate || ''}`, 40, y); y += 14;
  doc.text(`Security Deposit (refundable): ${inr(p.deposit || 0)}`, 40, y); y += 14;
  doc.text(`Total billed (incl. GST, ex-deposit): ${inr(p.total || 0)}`, 40, y);
  y += 20;

  doc.setFontSize(9);
  doc.setTextColor(20, 20, 20);
  doc.text('Terms & Conditions:', 40, y); y += 14;
  const terms = [
    '1. Equipment remains the property of the Lessor; Lessee is liable for loss/damage during the rental.',
    '2. Late returns attract a 1.5× daily rate charge for each day beyond the due date.',
    '3. Security deposit is refundable on return of equipment in good working condition.',
    '4. Equipment must be used only as medically intended and returned sanitised.',
    '5. This agreement is governed by the laws of Maharashtra, India.'
  ];
  doc.setFontSize(8.5);
  terms.forEach(t => { doc.text(t, 40, y); y += 13; });
  y += 16;

  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  doc.text('Lessor Signature: ______________________', 40, y + 20);
  doc.text('Lessee Signature: ______________________', 320, y + 20);
  footer(doc);
  return doc;
}
