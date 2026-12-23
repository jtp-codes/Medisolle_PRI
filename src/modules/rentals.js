// ============================================================================
// Medisolle ERP — rentals.js
// Rental Desk & Return Reconciliation. Multi-equipment cart with per-item rate
// override, Indian GST engine (CGST/SGST vs IGST, inclusive/exclusive, security
// deposit isolated as non-taxable refundable liability), and return workflow
// that routes assets to BME sanitization. Generates branded PDF Invoice,
// Quotation and Delivery Gate Pass.
// ============================================================================

import { getAll, get, put, del } from '../db/indexeddb.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import { calcInvoiceGST, round2 } from '../utils/gst.js';
import { generateTaxInvoice, generateQuotation, generateGatePass, generateAgreement } from '../utils/pdf.js';
import {
  formatINR, formatNum, escapeHtml, fmtDate, fmtDateTime, addDays, daysBetween,
  daysUntil, toISODate, parseDate, genRntId, isValidIndianPhone, normalizePhone
} from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

const BASIS_UNIT = { daily: 1, weekly: 7, monthly: 30, custom: 0 };

export default {
  id: 'rentals',
  title: 'Rental Desk',
  icon: 'receipt',
  roles: ['admin', 'staff'],

  async render(root, app) {
    const isAdmin = app.hasPerm('deleteRecords');
    const [rentals, customers, equipment] = await Promise.all([
      getAll('rentals'), getAll('customers'), getAll('equipment')
    ]);
    const key = app.encKey();
    const custMap = new Map(customers.map(c => [c.id, c]));
    const eqMap = new Map(equipment.map(e => [e.id, e]));

    const nameOf = (c) => { try { return decrypt(c.name_enc, key) || '—'; } catch { return '—'; } };
    const phoneOf = (c) => { try { return decrypt(c.phone_enc, key) || ''; } catch { return ''; } };

    const sorted = [...rentals].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${t('head.rentals')}</h1>
          <div class="sub">${rentals.length} rental records · GST-compliant billing</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-med" data-act="newRental">+ New Rental</button>
      </div>
      <div class="toolbar">
        <div class="search"><input id="rSearch" placeholder="Search rental / customer…"></div>
        <select id="rFilter" class="btn-ghost" style="padding:9px">
          <option value="">All</option><option value="active">Active</option>
          <option value="overdue">Overdue</option><option value="returned">Returned</option>
        </select>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr>
            <th>Rental</th><th>Customer</th><th>Items</th><th>Start</th><th>Due</th>
            <th class="num">Deposit</th><th class="num">Total</th><th>Status</th><th></th>
          </tr></thead>
          <tbody id="rBody"></tbody>
        </table>
      </div>`;

    const draw = () => {
      const q = root.querySelector('#rSearch').value.toLowerCase();
      const f = root.querySelector('#rFilter').value;
      const rows = sorted.filter(r => {
        if (f && r.status !== f) return false;
        const c = custMap.get(r.customerId);
        const cname = c ? nameOf(c).toLowerCase() : '';
        if (q && !(`${r.id} ${cname}`.toLowerCase().includes(q))) return false;
        return true;
      });
      root.querySelector('#rBody').innerHTML = rows.length ? rows.map(r => {
        const c = custMap.get(r.customerId);
        const cname = c ? nameOf(c) : 'Unknown';
        const items = (r.items || []).map(i => i.equipmentName).join(', ');
        const overdue = (r.status === 'active' || r.status === 'overdue') && daysUntil(r.endDate) < 0;
        const statusBadge = overdue ? 'badge-overdue'
          : r.status === 'active' ? 'badge-active'
          : r.status === 'returned' ? 'badge-ok' : 'badge-muted';
        return `<tr>
          <td><b>${r.id}</b></td>
          <td>${escapeHtml(cname)}</td>
          <td class="text-soft">${escapeHtml(items)}</td>
          <td>${fmtDate(r.startDate)}</td>
          <td>${fmtDate(r.endDate)}</td>
          <td class="num">${formatINR(r.depositPaid || 0)}</td>
          <td class="num">${formatINR(r.total || 0)}</td>
          <td><span class="badge-status ${statusBadge}">${overdue ? 'OVERDUE' : r.status.toUpperCase()}</span></td>
          <td>
            <div class="btn-row">
              <button class="btn-ghost" data-act="docs" data-id="${r.id}" title="PDF documents">${icon('file-text', 15)}</button>
              ${(r.status === 'active' || r.status === 'overdue') ? `<button class="btn-teal" data-act="returnR" data-id="${r.id}">${icon('corner-up-left', 14)} Return</button>` : ''}
              ${isAdmin ? `<button class="btn-danger-soft" data-act="delR" data-id="${r.id}">Delete</button>` : ''}
            </div>
          </td>
        </tr>`;
      }).join('') : `<tr><td colspan="9" class="empty-state">No rentals yet. Create your first rental from the counter.</td></tr>`;
    };
    draw();
    root.querySelector('#rSearch').addEventListener('input', draw);
    root.querySelector('#rFilter').addEventListener('change', draw);

    app.bind({
      newRental: () => openRentalModal(app, customers, equipment, key, nameOf, phoneOf),
      docs: (el) => openDocsMenu(app, el.dataset.id, rentals, custMap, key, nameOf, phoneOf),
      returnR: (el) => openReturnModal(app, el.dataset.id, rentals, equipment, custMap, key, nameOf, phoneOf),
      delR: async (el) => {
        const ok = await app.confirm({ title: 'Delete Rental', message: 'Permanently delete this rental record?', danger: true });
        if (!ok) return;
        const r = rentals.find(x => x.id === el.dataset.id);
        await del('rentals', el.dataset.id);
        app.audit('rental.delete', el.dataset.id, 'Deleted rental');
        app.toast('Rental deleted', 'ok'); app.refresh();
      }
    });
  }
};

// ---------------------------------------------------------------------------
// New Rental modal (cart + GST engine)
// ---------------------------------------------------------------------------
function openRentalModal(app, customers, equipment, key, nameOf, phoneOf) {
  const key2 = key;
  let cart = [];

  const custOptions = customers.map(c => `<option value="${c.id}">${escapeHtml(nameOf(c))} · ${escapeHtml(decrypt(c.phone_enc, key2) || '')}</option>`).join('');
  const availEq = equipment.filter(e => e.status === 'available');

  app.modal({
    title: 'New Rental — Counter Desk',
    scrollable: true,
    size: 'lg',
    body: `
      <div class="field" style="margin-bottom:14px">
        <label>Customer *</label>
        <select id="r-cust" class="btn-ghost" style="width:100%"><option value="">— Select customer —</option>${custOptions}</select>
        <div class="err" id="r-cust-err"></div>
      </div>
      <div class="row-flex" style="justify-content:space-between;align-items:center">
        <h3 style="margin:0">Equipment Cart</h3>
        <button class="btn-ghost" data-act="addItem">+ Add Item</button>
      </div>
      <div id="cartList" class="mt-8"></div>

      <div class="divider"></div>
      <h3 style="margin:0 0 8px">GST & Deposit</h3>
      <div class="form-grid">
        <div class="field"><label><input type="checkbox" id="r-gst" checked> Enable GST</label></div>
        <div class="field"><label>GST Type</label><select id="r-gsttype"><option value="exclusive">Exclusive (added on top)</option><option value="inclusive">Inclusive (within amount)</option></select></div>
        <div class="field"><label>Place of Supply</label><select id="r-place"><option value="intra">Intra-state (CGST+SGST)</option><option value="inter">Inter-state (IGST)</option></select></div>
        <div class="field"><label>GST Rate</label><select id="r-rate"><option value="12">12%</option><option value="18" selected>18%</option></select></div>
        <div class="field"><label>Security Deposit (₹)</label><input id="r-deposit" type="number" min="0" value="0"></div>
      </div>
      <div id="totals" class="mt-12"></div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-med" data-act="saveRental">Create Rental</button>`,
    onOpen: (el) => {
      const eqOptions = (sel) => availEq.map(e => `<option value="${e.id}">${escapeHtml(e.name)} · ${escapeHtml(e.serialNo || '—')}</option>`).join('');

      const recompute = () => {
        const gstEnabled = el.querySelector('#r-gst').checked;
        const taxable = round2(cart.reduce((s, it) => s + (Number(it.amount) || 0), 0));
        const deposit = Number(el.querySelector('#r-deposit').value) || 0;
        let g = { base: taxable, cgst: 0, sgst: 0, igst: 0, tax: 0, total: taxable, grandTotal: taxable + deposit };
        if (gstEnabled) {
          g = calcInvoiceGST({
            taxable, deposit,
            gstRate: Number(el.querySelector('#r-rate').value),
            type: el.querySelector('#r-gsttype').value,
            place: el.querySelector('#r-place').value
          });
        }
        el.querySelector('#totals').innerHTML = `
          <div class="summary-line"><span>Taxable Amount</span><span class="tabular">${formatINR(g.base)}</span></div>
          ${g.cgst ? `<div class="summary-line"><span>CGST</span><span class="tabular">${formatINR(g.cgst)}</span></div>` : ''}
          ${g.sgst ? `<div class="summary-line"><span>SGST</span><span class="tabular">${formatINR(g.sgst)}</span></div>` : ''}
          ${g.igst ? `<div class="summary-line"><span>IGST</span><span class="tabular">${formatINR(g.igst)}</span></div>` : ''}
          <div class="summary-line"><span>Security Deposit (refundable)</span><span class="tabular">${formatINR(deposit)}</span></div>
          <div class="summary-line total"><span>Grand Total</span><span class="tabular">${formatINR(g.grandTotal)}</span></div>`;
        return g;
      };

      const renderCart = () => {
        const list = el.querySelector('#cartList');
        if (!cart.length) { list.innerHTML = `<p class="text-soft">No items added yet.</p>`; recompute(); return; }
        list.innerHTML = cart.map((it, idx) => `
          <div class="cart-item" data-idx="${idx}">
            <div style="flex:2">
              <select class="ci-eq btn-ghost" style="width:100%">
                <option value="${it.equipmentId}">${escapeHtml(it.equipmentName)}</option>${availEq.filter(e => e.id !== it.equipmentId).map(e => `<option value="${e.id}">${escapeHtml(e.name)} · ${escapeHtml(e.serialNo || '—')}</option>`).join('')}
              </select>
            </div>
            <div><select class="ci-basis btn-ghost">
              <option value="daily" ${it.basis==='daily'?'selected':''}>Daily</option>
              <option value="weekly" ${it.basis==='weekly'?'selected':''}>Weekly</option>
              <option value="monthly" ${it.basis==='monthly'?'selected':''}>Monthly</option>
              <option value="custom" ${it.basis==='custom'?'selected':''}>Custom</option>
            </select></div>
            <div><input class="ci-qty" type="number" min="1" value="${it.qty}" style="width:64px" placeholder="qty"></div>
            <div><input class="ci-rate" type="number" min="0" value="${it.rate}" style="width:90px" placeholder="₹/unit"></div>
            <div><input class="ci-start" type="date" value="${it.startDate}" style="width:140px"></div>
            <div><input class="ci-end" type="date" value="${it.endDate}" style="width:140px" ${it.basis!=='custom'?'readonly':''}></div>
            <button class="btn-danger-soft ci-del">${icon('x', 14)}</button>
          </div>`).join('');
        recompute();
      };

      el.querySelector('[data-act="addItem"]').addEventListener('click', () => {
        if (!availEq.length) { app.toast('No available equipment to rent.', 'warn'); return; }
        const e = availEq[0];
        const start = toISODate(new Date());
        cart.push({
          equipmentId: e.id, equipmentName: e.name, serialNo: e.serialNo,
          basis: 'daily', qty: 1, rate: Number(e.rateDaily) || 0,
          startDate: start, endDate: toISODate(addDays(start, 1)),
          gstRate: Number(e.gstRate) || 18, hsnSac: e.hsnSac || '9018', amount: 0
        });
        renderCart();
      });

      // delegated cart edits
      el.querySelector('#cartList').addEventListener('change', (ev) => {
        const row = ev.target.closest('.cart-item'); if (!row) return;
        const idx = Number(row.dataset.idx); const it = cart[idx];
        const start = parseDate(it.startDate);
        if (ev.target.classList.contains('ci-eq')) {
          const e = availEq.find(x => x.id === ev.target.value) || equipment.find(x => x.id === ev.target.value);
          it.equipmentId = e.id; it.equipmentName = e.name; it.serialNo = e.serialNo; it.gstRate = Number(e.gstRate) || 18; it.hsnSac = e.hsnSac || '9018';
        } else if (ev.target.classList.contains('ci-basis')) {
          it.basis = ev.target.value;
          if (it.basis !== 'custom') {
            const u = BASIS_UNIT[it.basis];
            it.endDate = toISODate(addDays(start, it.qty * u));
            row.querySelector('.ci-end').value = it.endDate;
            row.querySelector('.ci-end').setAttribute('readonly', 'true');
          } else { row.querySelector('.ci-end').removeAttribute('readonly'); }
        } else if (ev.target.classList.contains('ci-qty')) {
          it.qty = Math.max(1, Number(ev.target.value) || 1);
          if (it.basis !== 'custom') { it.endDate = toISODate(addDays(start, it.qty * BASIS_UNIT[it.basis])); row.querySelector('.ci-end').value = it.endDate; }
        } else if (ev.target.classList.contains('ci-rate')) { it.rate = Number(ev.target.value) || 0; }
        else if (ev.target.classList.contains('ci-start')) { it.startDate = ev.target.value; if (it.basis !== 'custom') { it.endDate = toISODate(addDays(parseDate(it.startDate), it.qty * BASIS_UNIT[it.basis])); row.querySelector('.ci-end').value = it.endDate; } }
        else if (ev.target.classList.contains('ci-end')) { it.endDate = ev.target.value; }
        it.amount = round2(Number(it.rate) * Number(it.qty));
        recompute();
      });
      el.querySelector('#cartList').addEventListener('click', (ev) => {
        if (ev.target.classList.contains('ci-del')) {
          const row = ev.target.closest('.cart-item'); cart.splice(Number(row.dataset.idx), 1); renderCart();
        }
      });
      ['#r-gst', '#r-gsttype', '#r-place', '#r-rate', '#r-deposit'].forEach(sel =>
        el.querySelector(sel).addEventListener('change', recompute));

      renderCart();

      el.querySelector('[data-act="saveRental"]').addEventListener('click', async () => {
        const custId = el.querySelector('#r-cust').value;
        if (!custId) { el.querySelector('#r-cust-err').textContent = 'Select a customer.'; return; }
        if (!cart.length) { app.toast('Add at least one equipment item.', 'warn'); return; }
        cart.forEach(it => it.amount = round2(Number(it.rate) * Number(it.qty)));
        const g = recompute();
        const c = customers.find(x => x.id === custId);
        const rental = {
          id: genRntId(),
          customerId: custId,
          customerName_enc: c.name_enc,
          customerPhone_enc: c.phone_enc,
          items: cart.map(it => ({
            equipmentId: it.equipmentId, equipmentName: it.equipmentName, serialNo: it.serialNo,
            basis: it.basis, qty: it.qty, rate: it.rate,
            startDate: it.startDate, endDate: it.endDate,
            gstRate: it.gstRate, hsnSac: it.hsnSac, amount: it.amount
          })),
          startDate: cart.reduce((m, it) => m < it.startDate ? m : it.startDate, cart[0].startDate),
          endDate: cart.reduce((m, it) => m > it.endDate ? m : it.endDate, cart[0].endDate),
          depositPaid: g.deposit,
          gstEnabled: el.querySelector('#r-gst').checked,
          gstType: el.querySelector('#r-gsttype').value,
          place: el.querySelector('#r-place').value,
          gstRate: Number(el.querySelector('#r-rate').value),
          subtotal: g.base, cgst: g.cgst, sgst: g.sgst, igst: g.igst, tax: g.tax, total: g.total,
          status: 'active',
          createdBy: app.user.username,
          createdAt: new Date().toISOString(),
          returnedAt: null, payments: [], extraCharges: 0, depositRefund: 0, finalBalance: 0,
          conditionNotes: '', notes: ''
        };
        await put('rentals', rental);
        // mark equipment rented
        for (const it of cart) {
          const e = equipment.find(x => x.id === it.equipmentId);
          if (e) { e.status = 'rented'; await put('equipment', e); }
        }
        app.audit('rental.create', rental.id, `${nameOf(c)} · ${cart.length} item(s) · ${formatINR(g.grandTotal)}`);
        app.toast('Rental created', 'ok');
        bootstrap.Modal.getInstance(el).hide();
        await app.autoBackupOnWrite();
        app.refresh();
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Documents (Invoice / Quotation / Gate Pass)
// ---------------------------------------------------------------------------
function openDocsMenu(app, id, rentals, custMap, key, nameOf, phoneOf) {
  const r = rentals.find(x => x.id === id); if (!r) return;
  const c = custMap.get(r.customerId);
  const cname = c ? nameOf(c) : 'Customer';
  const cphone = c ? phoneOf(c) : '';
  const caddr = c ? (() => { try { return decrypt(c.address_enc, key) || ''; } catch { return ''; } })() : '';

  app.modal({
    title: `Documents · ${r.id}`,
    body: `
      <p class="text-soft">Generate branded, GST-compliant PDFs for this rental, or share a receipt on WhatsApp.</p>
      <div class="btn-row mt-8">
        <button class="btn-med" data-act="doInvoice">${icon('receipt', 15)} Tax Invoice</button>
        <button class="btn-ghost" data-act="doQuote">${icon('edit', 15)} Quotation</button>
        <button class="btn-ghost" data-act="doGate">${icon('door', 15)} Delivery Gate Pass</button>
        <button class="btn-ghost" id="doAgreement">${icon('clipboard', 15)} Rental Agreement</button>
        <a class="btn-teal" id="doReceipt" target="_blank" rel="noopener">${icon('message-circle', 15)} WhatsApp Receipt</a>
      </div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Close</button>`,
    onOpen: (el) => {
      const shop = app.shop;
      const items = (r.items || []).map(it => ({
        desc: `${it.equipmentName} (${it.serialNo || '—'})`, hsn: it.hsnSac,
        rate: it.rate, days: it.qty, taxable: it.amount, gstRate: it.gstRate, amount: it.amount
      }));
      const g = {
        base: r.subtotal, cgst: r.cgst, sgst: r.sgst, igst: r.igst, tax: r.tax,
        grandTotal: (Number(r.total) || 0) + (Number(r.depositPaid) || 0)
      };
      const cust = { name: cname, phone: cphone, address: caddr };
      const invoiceNo = app.nextDocNo('INV');

      el.querySelector('[data-act="doInvoice"]').addEventListener('click', () => {
        const doc = generateTaxInvoice({
          shop, customer: cust, rental: r, items, gst: g,
          invoiceNo, date: fmtDate(new Date())
        });
        doc.save(`Medisolle_Invoice_${invoiceNo}.pdf`);
        app.toast('Invoice downloaded', 'ok');
      });
      el.querySelector('[data-act="doQuote"]').addEventListener('click', () => {
        const doc = generateQuotation({
          shop, customer: cust, items, gst: g,
          quoteNo: app.nextDocNo('QUOTE'), date: fmtDate(new Date()), validUntil: fmtDate(addDays(new Date(), 7))
        });
        doc.save(`Medisolle_Quotation_${app.nextDocNo('QUOTE')}.pdf`);
        app.toast('Quotation downloaded', 'ok');
      });
      el.querySelector('[data-act="doGate"]').addEventListener('click', () => {
        const doc = generateGatePass({
          shop, customer: cust, rentalId: r.id,
          gateNo: app.nextDocNo('GATE'), date: fmtDate(new Date()),
          items: (r.items || []).map(it => ({ desc: it.equipmentName, serial: it.serialNo, condition: 'Good', due: fmtDate(it.endDate) }))
        });
        doc.save(`Medisolle_GatePass_${app.nextDocNo('GATE')}.pdf`);
        app.toast('Gate pass downloaded', 'ok');
      });
      el.querySelector('#doAgreement').addEventListener('click', () => {
        const doc = generateAgreement({
          shop, customer: cust, rentalId: r.id,
          agreementNo: app.nextDocNo('AGREE'), date: fmtDate(new Date()),
          startDate: fmtDate(r.startDate), endDate: fmtDate(r.endDate),
          deposit: Number(r.depositPaid) || 0, total: Number(r.total) || 0,
          items: (r.items || []).map(it => ({ desc: it.equipmentName, serial: it.serialNo, days: it.qty, basis: it.basis, rate: it.rate }))
        });
        doc.save(`Medisolle_Agreement_${r.id}.pdf`);
        app.toast('Agreement downloaded', 'ok');
      });
      // WhatsApp receipt link (zero-cost analog to auto-receipts)
      const receiptItems = (r.items || []).map(i => `${i.equipmentName} (${i.serialNo || '—'})`).join(', ');
      const receiptMsg = `Medisolle Rental Receipt\nRental: ${r.id}\nCustomer: ${cname}\nItems: ${receiptItems}\nPeriod: ${fmtDate(r.startDate)} to ${fmtDate(r.endDate)}\nBilled: ${formatINR(r.total)} (incl. GST)\nDeposit Held: ${formatINR(r.depositPaid)}\nPay UPI: ${shop.upiId}\nHelpline: ${shop.helpline}`;
      el.querySelector('#doReceipt').href = app.waLink({ phone: cphone, message: receiptMsg });
    }
  });
}

// ---------------------------------------------------------------------------
// Return & reconciliation workflow
// ---------------------------------------------------------------------------
function openReturnModal(app, id, rentals, equipment, custMap, key, nameOf, phoneOf) {
  const r = rentals.find(x => x.id === id); if (!r) return;
  const c = custMap.get(r.customerId);
  const cname = c ? nameOf(c) : 'Customer';
  const paidSoFar = (r.payments || []).reduce((s, p) => s + Number(p.amount), 0);
  const billed = Number(r.total) || 0;

  app.modal({
    title: `Return & Reconcile · ${r.id}`,
    scrollable: true,
    body: `
      <div class="summary-line"><span>Customer</span><span>${escapeHtml(cname)}</span></div>
      <div class="summary-line"><span>Billed (incl. tax, ex-deposit)</span><span class="tabular">${formatINR(billed)}</span></div>
      <div class="summary-line"><span>Paid so far</span><span class="tabular">${formatINR(paidSoFar)}</span></div>
      <div class="summary-line"><span>Security Deposit Held</span><span class="tabular">${formatINR(Number(r.depositPaid) || 0)}</span></div>
      <div class="divider"></div>
      <div class="form-grid">
        <div class="field"><label>Extra / Damage Charges (₹)</label><input id="rt-extra" type="number" min="0" value="0"></div>
        <div class="field"><label>Deposit Refund (₹)</label><input id="rt-refund" type="number" min="0" value="${r.depositPaid || 0}"></div>
        <div class="field"><label>Additional Payment Now (₹)</label><input id="rt-pay" type="number" min="0" value="0"></div>
        <div class="field"><label>Return Date</label><input id="rt-date" type="date" value="${toISODate(new Date())}"></div>
      </div>
      <div class="field mt-8"><label>Condition Notes</label><textarea id="rt-notes" rows="2" placeholder="e.g. minor scratch on casing, tubing OK"></textarea></div>
      <div id="rt-summary" class="mt-12"></div>
      <div class="divider"></div>
      <p class="text-soft" style="font-size:12.5px">On return, each asset is routed to <b>BME Sanitization</b> and must pass the checklist before becoming Available again.</p>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-teal" data-act="confirmReturn">Confirm Return</button>`,
    onOpen: (el) => {
      // Suggest a late-return charge (1.5× daily rate) for overdue rentals
      const due = daysUntil(r.endDate);
      if (due < 0) {
        const rentedDays = Math.max(1, daysBetween(parseDate(r.startDate), parseDate(r.endDate)) + 1);
        const daily = ((Number(r.total) || 0) - (Number(r.depositPaid) || 0)) / rentedDays;
        el.querySelector('#rt-extra').value = round2(daily * Math.abs(due) * 1.5);
      }
      const summary = () => {
        const extra = Number(el.querySelector('#rt-extra').value) || 0;
        const refund = Math.min(Number(el.querySelector('#rt-refund').value) || 0, Number(r.depositPaid) || 0);
        const payNow = Number(el.querySelector('#rt-pay').value) || 0;
        const balanceDue = round2(Math.max(0, billed - paidSoFar - payNow + extra));
        el.querySelector('#rt-summary').innerHTML = `
          <div class="summary-line"><span>Balance Payable Now</span><span class="tabular">${formatINR(balanceDue)}</span></div>
          <div class="summary-line"><span>Deposit Refunded to Customer</span><span class="tabular">${formatINR(refund)}</span></div>`;
        return { extra, refund, payNow, balanceDue };
      };
      ['#rt-extra', '#rt-refund', '#rt-pay'].forEach(s => el.querySelector(s).addEventListener('input', summary));
      const s = summary();

      el.querySelector('[data-act="confirmReturn"]').addEventListener('click', async () => {
        const { extra, refund, payNow } = summary();
        const returnedAt = el.querySelector('#rt-date').value || toISODate(new Date());
        const notes = el.querySelector('#rt-notes').value.trim();

        const payments = [...(r.payments || [])];
        if (payNow > 0) payments.push({ amount: payNow, date: new Date().toISOString(), mode: 'counter' });

        const updated = {
          ...r,
          status: 'returned',
          returnedAt,
          extraCharges: extra,
          depositRefund: refund,
          finalBalance: round2(Math.max(0, billed - paidSoFar - payNow + extra)),
          conditionNotes: notes,
          payments
        };
        await put('rentals', updated);

        // route each asset to maintenance/sanitization
        for (const it of (r.items || [])) {
          const e = equipment.find(x => x.id === it.equipmentId);
          if (e) {
            e.status = 'maintenance';
            await put('equipment', e);
            await put('maintenance_logs', {
              id: 'MNT-' + r.id + '-' + it.equipmentId.slice(-6),
              equipmentId: it.equipmentId, equipmentName: it.equipmentName,
              rentalId: r.id, type: 'sanitization',
              checklist: { filterClean: false, tubingDisinfect: false, casingWipe: false, notes: '' },
              status: 'pending', createdBy: app.user.username, createdAt: new Date().toISOString(), completedAt: null, signedBy: null
            });
          }
        }
        app.audit('rental.return', r.id, `Returned · deposit refund ${formatINR(refund)} · extra ${formatINR(extra)}`);
        app.toast('Return recorded — assets routed to sanitization', 'ok');
        bootstrap.Modal.getInstance(el).hide();
        await app.autoBackupOnWrite();
        app.refresh();
      });
    }
  });
}
