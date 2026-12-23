// ============================================================================
// Medisolle ERP — alerts.js
// Operations Alert Center: auto-filtered 72h-due (0..3 days) and overdue
// tables, with 1-click WhatsApp (wa.me) reminder dispatch — zero SMS cost.
// ============================================================================

import { getAll } from '../db/indexeddb.js';
import { decrypt } from '../utils/crypto.js';
import { escapeHtml, fmtDate, daysUntil, formatINR } from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

export default {
  id: 'alerts',
  title: 'Alert Center',
  icon: 'bell',
  roles: ['admin', 'staff'],

  async render(root, app) {
    const [rentals, customers, equipment] = await Promise.all([
      getAll('rentals'), getAll('customers'), getAll('equipment')
    ]);
    const key = app.encKey();
    const custMap = new Map(customers.map(c => [c.id, c]));
    const eqMap = new Map(equipment.map(e => [e.id, e]));

    const nameOf = (c) => { try { return decrypt(c.name_enc, key) || '—'; } catch { return '—'; } };
    const phoneOf = (c) => { try { return decrypt(c.phone_enc, key) || ''; } catch { return ''; } };

    const active = rentals.filter(r => r.status === 'active' || r.status === 'overdue');
    const now = new Date();
    const due72 = active.filter(r => { const d = daysUntil(r.endDate); return d >= 0 && d <= 3; })
      .sort((a, b) => daysUntil(a.endDate) - daysUntil(b.endDate));
    const overdue = active.filter(r => daysUntil(r.endDate) < 0)
      .sort((a, b) => daysUntil(a.endDate) - daysUntil(b.endDate));

    const itemsText = (r) => (r.items || []).map(i =>
      `${i.equipmentName}${i.serialNo ? ' (' + i.serialNo + ')' : ''}`).join(', ');

    const waLink = (r) => {
      const c = custMap.get(r.customerId);
      const name = c ? nameOf(c) : 'Customer';
      const phone = c ? phoneOf(c) : '';
      const msg = `Dear ${name}, reminder from Medisolle: your rental (${itemsText(r)}) is due on ${fmtDate(r.endDate)}. Kindly arrange return/renewal. Helpline +91 9820141131. Thank you!`;
      const digits = (phone || '').replace(/\D/g, '').slice(-10);
      return `https://wa.me/91${digits}?text=${encodeURIComponent(msg)}`;
    };

    const rowHtml = (r) => {
      const c = custMap.get(r.customerId);
      const phone = c ? phoneOf(c) : '';
      const d = daysUntil(r.endDate);
      const badge = d < 0
        ? `<span class="badge-status badge-overdue">${Math.abs(d)}d overdue</span>`
        : `<span class="badge-status badge-warn">due in ${d}d</span>`;
      return `<tr>
        <td><b>${r.id}</b></td>
        <td>${escapeHtml(c ? nameOf(c) : 'Unknown')}</td>
        <td class="text-soft">${escapeHtml(itemsText(r))}</td>
        <td>${fmtDate(r.endDate)}</td>
        <td>${badge}</td>
        <td>
          <div class="btn-row">
            ${phone ? `<a class="btn-teal" href="${waLink(r)}" target="_blank" rel="noopener">${icon('message-circle', 15)} WhatsApp</a>` : '<span class="text-soft">no phone</span>'}
            <button class="btn-ghost" data-act="gotoRental" data-id="${r.id}">Open</button>
          </div>
        </td>
      </tr>`;
    };

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${t('head.alerts')}</h1>
          <div class="sub">72-hour due window &amp; overdue rentals · free wa.me reminders</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-ghost" data-act="refreshAlerts">${icon('refresh', 15)} Refresh</button>
        <button class="btn-teal" data-act="bulkWa">${icon('send', 15)} Bulk Reminders (${due72.length + overdue.length})</button>
      </div>

      <div class="card" style="border-left:5px solid var(--warn)">
        <h3 style="margin:0 0 8px">${icon('clock', 16)} Due within 72 hours (${due72.length})</h3>
        ${due72.length ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>Rental</th><th>Customer</th><th>Items</th><th>Due</th><th>Window</th><th></th></tr></thead>
          <tbody>${due72.map(rowHtml).join('')}</tbody></table></div>`
          : `<p class="text-soft">Nothing due in the next 72 hours.</p>`}
      </div>

      <div class="card mt-16" style="border-left:5px solid var(--danger)">
        <h3 style="margin:0 0 8px">${icon('alert-triangle', 16)} Critical Overdue (${overdue.length})</h3>
        ${overdue.length ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>Rental</th><th>Customer</th><th>Items</th><th>Due</th><th>Status</th><th></th></tr></thead>
          <tbody>${overdue.map(rowHtml).join('')}</tbody></table></div>`
          : `<p class="text-soft">No overdue rentals.</p>`}
      </div>`;

    app.bind({
      refreshAlerts: () => app.refresh(),
      gotoRental: (el) => app.toast('Open the Rental Desk and locate ' + el.dataset.id, 'ok'),
      bulkWa: () => openBulkModal(app, [...due72, ...overdue], waLink, (r) => {
        const c = custMap.get(r.customerId);
        return c ? nameOf(c) : 'Customer';
      }, (r) => itemsText(r))
    });
  }
};

// ---------------------------------------------------------------------------
// Bulk WhatsApp reminder modal — zero-cost alternative to paid bulk SMS.
// Walks the due/overdue list one customer at a time via wa.me deep links.
// ---------------------------------------------------------------------------
function openBulkModal(app, list, waLink, nameOf, itemsText) {
  if (!list.length) { app.toast('Nothing due or overdue right now.', 'info'); return; }
  let idx = 0;

  const renderBody = (el) => {
    const r = list[idx];
    const name = nameOf(r);
    el.querySelector('#bulk-count').textContent = `Reminder ${idx + 1} of ${list.length}`;
    el.querySelector('#bulk-name').textContent = name;
    el.querySelector('#bulk-items').textContent = itemsText(r);
    el.querySelector('#bulk-due').textContent = fmtDate(r.endDate);
    const a = el.querySelector('#bulk-open');
    a.href = waLink(r);
    el.querySelector('#bulk-prev').disabled = idx === 0;
    el.querySelector('#bulk-next').disabled = idx === list.length - 1;
  };

  app.modal({
    title: 'Bulk WhatsApp Reminders',
    body: `
      <p class="text-soft" style="font-size:13px">Free <b>wa.me</b> deep-links — no SMS gateway, no cost. Open each chat, paste is pre-filled, hit send, then move to the next.</p>
      <div class="summary-line"><span>Progress</span><span id="bulk-count" class="tabular"></span></div>
      <div class="summary-line"><span>Customer</span><span id="bulk-name"></span></div>
      <div class="summary-line"><span>Items</span><span id="bulk-items" class="text-soft"></span></div>
      <div class="summary-line"><span>Due</span><span id="bulk-due" class="tabular"></span></div>
      <div class="btn-row mt-12">
        <button class="btn-ghost" id="bulk-prev">← Prev</button>
        <a class="btn-teal" id="bulk-open" target="_blank" rel="noopener">${icon('message-circle', 15)} Open WhatsApp</a>
        <button class="btn-ghost" id="bulk-next">Next →</button>
      </div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Close</button>`,
    onOpen: (el) => {
      renderBody(el);
      el.querySelector('#bulk-prev').addEventListener('click', () => { if (idx > 0) { idx--; renderBody(el); } });
      el.querySelector('#bulk-next').addEventListener('click', () => { if (idx < list.length - 1) { idx++; renderBody(el); } });
    }
  });
}
