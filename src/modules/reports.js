// ============================================================================
// Medisolle ERP — reports.js
// Admin-only: GSTR-1 / CA-handoff Excel export (SheetJS) and the immutable
// local Audit Log viewer. Financial exports are restricted to Admin role.
// ============================================================================

import { getAll } from '../db/indexeddb.js';
import { decrypt } from '../utils/crypto.js';
import { escapeHtml, fmtDate, fmtDateTime, formatINR } from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

export default {
  id: 'reports',
  title: 'Reports & Audit',
  icon: 'trending-up',
  roles: ['admin'],

  async render(root, app) {
    const [rentals, audit, customers] = await Promise.all([
      getAll('rentals'), getAll('audit_logs'), getAll('customers')
    ]);
    const key = app.encKey();
    const custMap = new Map(customers.map(c => [c.id, c]));
    const nameOf = (c) => { try { return decrypt(c.name_enc, key) || '—'; } catch { return '—'; } };

    // quick financial summary
    const billed = rentals.reduce((s, r) => s + (Number(r.total) || 0), 0);
    const deposits = rentals.filter(r => r.status !== 'returned').reduce((s, r) => s + (Number(r.depositPaid) || 0), 0);
    const tax = rentals.reduce((s, r) => s + (Number(r.cgst) + Number(r.sgst) + Number(r.igst) || 0), 0);

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${t('head.reports')}</h1>
          <div class="sub">Admin-only · GSTR-1 export & immutable audit trail</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-med" data-act="exportGstr">${icon('download', 15)} Export GSTR-1 (.xlsx)</button>
        <button class="btn-ghost" data-act="exportAudit">${icon('download', 15)} Export Audit (.xlsx)</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi blue"><div class="bar"></div><div class="label">${icon('banknote', 15)} Total Billed (all-time)</div><div class="value tabular">${formatINR(billed)}</div></div>
        <div class="kpi teal"><div class="bar"></div><div class="label">${icon('receipt', 15)} GST Collected</div><div class="value tabular">${formatINR(tax)}</div></div>
        <div class="kpi ok"><div class="bar"></div><div class="label">${icon('lock', 15)} Deposits Held</div><div class="value tabular">${formatINR(deposits)}</div></div>
        <div class="kpi warn"><div class="bar"></div><div class="label">${icon('clipboard', 15)} Audit Events</div><div class="value tabular">${audit.length}</div></div>
      </div>

      <div class="card mt-20">
        <h3 style="margin:0 0 8px">Audit Log (immutable, local)</h3>
        <div class="table-wrap scroll-x">
          <table class="table">
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>${audit.length ? [...audit].reverse().map(a => `
              <tr>
                <td class="text-soft">${fmtDateTime(a.ts)}</td>
                <td>${escapeHtml(a.actor || 'system')}</td>
                <td><span class="badge-status badge-muted">${escapeHtml(a.action)}</span></td>
                <td class="text-soft">${escapeHtml(a.target || '')}</td>
                <td class="text-soft">${escapeHtml(a.details || '')}</td>
              </tr>`).join('') : `<tr><td colspan="5" class="empty-state">No audit events recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;

    app.bind({
      exportGstr: () => exportGstr(rentals, custMap, nameOf, app),
      exportAudit: () => exportAudit(audit)
    });
  }
};

// ---------------------------------------------------------------------------
function exportGstr(rentals, custMap, nameOf, app) {
  const rows = rentals.map(r => {
    const c = custMap.get(r.customerId);
    return {
      'Invoice No': r.id,
      'Invoice Date': fmtDate(r.createdAt),
      'Customer': c ? nameOf(c) : '—',
      'Place of Supply': r.place === 'inter' ? 'Inter-state' : 'Maharashtra',
      'GSTIN': app.shop.gstin || '',
      'Taxable Value': round2(Number(r.subtotal) || 0),
      'CGST': round2(Number(r.cgst) || 0),
      'SGST': round2(Number(r.sgst) || 0),
      'IGST': round2(Number(r.igst) || 0),
      'Total Tax': round2((Number(r.cgst) + Number(r.sgst) + Number(r.igst)) || 0),
      'Invoice Value': round2((Number(r.total) + Number(r.depositPaid)) || 0),
      'Security Deposit': round2(Number(r.depositPaid) || 0),
      'Status': r.status
    };
  });
  const ws = window.XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Invoice No': 'No data' }]);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, 'GSTR-1');
  window.XLSX.writeFile(wb, `Medisolle_GSTR1_${stamp()}.xlsx`);
  app.toast('GSTR-1 exported', 'ok');
}

function exportAudit(audit) {
  const rows = [...audit].reverse().map(a => ({
    'Timestamp': fmtDateTime(a.ts), 'Actor': a.actor || 'system',
    'Action': a.action, 'Target': a.target || '', 'Details': a.details || ''
  }));
  const ws = window.XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Action': 'No data' }]);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, 'Audit');
  window.XLSX.writeFile(wb, `Medisolle_Audit_${stamp()}.xlsx`);
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function stamp() {
  const d = new Date(); const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}
