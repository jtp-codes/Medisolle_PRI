// ============================================================================
// Medisolle ERP — gst.js
// Pure Indian GST computation: CGST/SGST (intra-state) vs IGST (inter-state),
// Inclusive vs Exclusive, with HSN/SAC code constants.
// ============================================================================

// Standard Indian GST slabs used for medical equipment rentals & sales.
export const GST_RATES = [12, 18];

// HSN for medical/ surgical equipment & appliances (rental/sale of goods)
export const HSN_MEDICAL_EQUIPMENT = '9018';
// SAC for renting of transportable/medical equipment & support services
export const SAC_RENTAL_SERVICES = '9973';

/**
 * Compute GST for a single taxable amount.
 *
 * @param {Object} opts
 * @param {number} opts.taxable   Taxable value (exclude security deposit)
 * @param {number} opts.gstRate   Rate percent, e.g. 12 or 18
 * @param {'inclusive'|'exclusive'} opts.type
 *        'exclusive' => GST added on top of taxable
 *        'inclusive' => taxable already includes GST (back out base)
 * @param {'intra'|'inter'} opts.place
 *        'intra'  => CGST + SGST (each gstRate/2)
 *        'inter'  => IGST (full gstRate)
 * @returns {{ base:number, cgst:number, sgst:number, igst:number, tax:number, total:number }}
 */
export function calcGST({ taxable, gstRate = 18, type = 'exclusive', place = 'intra' }) {
  const rate = Number(gstRate) || 0;
  const amount = Number(taxable) || 0;
  let base, cgst = 0, sgst = 0, igst = 0;

  if (type === 'inclusive') {
    base = amount / (1 + rate / 100);
  } else {
    base = amount;
  }

  if (place === 'inter') {
    igst = base * (rate / 100);
  } else {
    cgst = base * (rate / 2 / 100);
    sgst = base * (rate / 2 / 100);
  }

  const tax = cgst + sgst + igst;
  const total = type === 'inclusive' ? amount : base + tax;

  return {
    base: round2(base),
    cgst: round2(cgst),
    sgst: round2(sgst),
    igst: round2(igst),
    tax: round2(tax),
    total: round2(total)
  };
}

/** Round to 2 decimals, avoiding float fuzz. */
export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Compute the full GST breakdown for a rental/quotation line set.
 * Security deposit is deliberately excluded (non-taxable refundable liability).
 *
 * @param {Object} opts
 * @param {number} opts.taxable    Sum of taxable rent/charges
 * @param {number} opts.deposit    Security deposit (untaxed, refundable)
 * @param {number} opts.gstRate
 * @param {'inclusive'|'exclusive'} opts.type
 * @param {'intra'|'inter'} opts.place
 * @returns consolidated breakdown incl. grandTotal (taxable total + deposit)
 */
export function calcInvoiceGST(opts) {
  const g = calcGST(opts);
  const deposit = round2(Number(opts.deposit) || 0);
  return {
    ...g,
    deposit,
    grandTotal: round2(g.total + deposit)
  };
}

export const GST_LABELS = {
  intra: 'CGST + SGST (Intra-state)',
  inter: 'IGST (Inter-state)'
};
