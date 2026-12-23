// ============================================================================
// Medisolle ERP — vendors.js (Vendor Hub)
// Supplier / vendor master with Reliability Index — restored from the owner's
// prototype (MEDISOLLE.py "Vendor Management" + "Strategic Vendor Analysis").
// Local-first: plain business records in IndexedDB (no customer PII involved).
// ============================================================================

import { getAll, get, put, del } from '../db/indexeddb.js';
import { escapeHtml, fmtDate, uid, isValidIndianPhone, normalizePhone } from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

const VENDOR_CATEGORIES = [
  'Oxygen Concentrator', 'CPAP / BiPAP', 'Ventilator', 'Hospital Bed',
  'Patient Monitor', 'Mobility Aid', 'Consumables', 'Spare Parts', 'Service / AMC', 'Other'
];

export default {
  id: 'vendors',
  title: 'Vendor Hub',
  icon: 'truck',
  roles: ['admin'],

  async render(root, app) {
    const vendors = await getAll('vendors');

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${t('head.vendors')}</h1>
          <div class="sub">${vendors.length} suppliers · Reliability Index · local-first</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-med" data-act="addVendor">${t('act.addVendor')}</button>
      </div>
      <div class="toolbar">
        <div class="search"><input id="vSearch" placeholder="Search vendor / category / phone…"></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr>
            <th>Vendor</th><th>Category</th><th>Phone</th><th>GSTIN</th>
            <th style="min-width:150px">Reliability</th><th>Added</th><th></th>
          </tr></thead>
          <tbody id="vBody"></tbody>
        </table>
      </div>
      <div class="card mt-20">
        <h3 style="margin:0 0 8px">${icon('trending-up', 16)} Reliability Index</h3>
        <p class="text-soft" style="font-size:12.5px;margin:0">Score starts at 100 and drops 10 points per logged issue; <b>Log Praise</b> adds 5 back (cap 100). Vendors under 60 are flagged for review.</p>
      </div>`;

    const draw = () => {
      const q = root.querySelector('#vSearch').value.toLowerCase();
      const rows = vendors.filter(v =>
        !q || `${v.name} ${v.category} ${v.phone} ${v.gstin || ''}`.toLowerCase().includes(q));
      root.querySelector('#vBody').innerHTML = rows.length ? rows.map(v => {
        const score = v.reliability ?? 100;
        const cls = score >= 80 ? 'ok' : score >= 60 ? 'warn' : 'danger';
        return `<tr>
          <td><b>${escapeHtml(v.name)}</b></td>
          <td class="text-soft">${escapeHtml(v.category || '—')}</td>
          <td class="tabular">${escapeHtml(v.phone || '—')}</td>
          <td class="text-soft tabular">${escapeHtml(v.gstin || '—')}</td>
          <td>
            <div style="display:flex;align-items:center;gap:8px">
              <div style="flex:1;height:7px;border-radius:99px;background:var(--surface-2);overflow:hidden">
                <div style="width:${score}%;height:100%;border-radius:99px;background:var(--${cls === 'ok' ? 'ok' : cls})"></div>
              </div>
              <span class="tabular" style="font-weight:700;font-size:12.5px">${score}</span>
            </div>
          </td>
          <td class="text-soft">${fmtDate(v.createdAt)}</td>
          <td>
            <div class="btn-row">
              ${v.phone ? `<a class="btn-teal" href="${app.waLink({ phone: v.phone, message: `Hello ${v.name}, from Medisolle.` })}" target="_blank" rel="noopener">${icon('message-circle', 14)}</a>` : ''}
              <button class="btn-ghost" data-act="issue" data-id="${v.id}" title="Log a delivery/quality issue">− Issue</button>
              <button class="btn-ghost" data-act="praise" data-id="${v.id}" title="Log on-time / quality praise">+ Praise</button>
              <button class="btn-ghost" data-act="editVendor" data-id="${v.id}">Edit</button>
              <button class="btn-danger-soft" data-act="delVendor" data-id="${v.id}">Delete</button>
            </div>
          </td>
        </tr>`;
      }).join('') : `<tr><td colspan="7" class="empty-state">No vendors yet. Add your suppliers to track reliability.</td></tr>`;
    };
    draw();
    root.querySelector('#vSearch').addEventListener('input', draw);

    const bump = async (id, delta, action) => {
      const v = await get('vendors', id);
      if (!v) return;
      v.reliability = Math.max(0, Math.min(100, (v.reliability ?? 100) + delta));
      v.updatedAt = new Date().toISOString();
      await put('vendors', v);
      app.audit(action, v.id, `${v.name} → reliability ${v.reliability}`);
      app.toast(`${v.name}: reliability now ${v.reliability}`, delta < 0 ? 'warn' : 'ok');
      app.refresh();
    };

    app.bind({
      addVendor: () => openVendorModal(app, null),
      editVendor: (el) => openVendorModal(app, el.dataset.id),
      issue: (el) => bump(el.dataset.id, -10, 'vendor.issue'),
      praise: (el) => bump(el.dataset.id, 5, 'vendor.praise'),
      delVendor: async (el) => {
        const id = el.dataset.id;
        const ok = await app.confirm({ title: 'Delete Vendor', message: 'Remove this supplier from the Vendor Hub?', danger: true });
        if (!ok) return;
        await del('vendors', id);
        app.audit('vendor.delete', id, 'Deleted vendor');
        app.toast('Vendor deleted', 'ok');
        app.refresh();
      }
    });
  }
};

function openVendorModal(app, id) {
  const isNew = !id;
  app.modal({
    title: isNew ? 'Add Vendor' : 'Edit Vendor',
    body: `
      <div class="form-grid">
        <div class="field"><label>Vendor Name *</label><input id="v-name" placeholder="e.g. Shree Balaji Medicals"></div>
        <div class="field"><label>Category</label>
          <select id="v-cat">${VENDOR_CATEGORIES.map(c => `<option>${c}</option>`).join('')}</select></div>
        <div class="field"><label>Phone (10-digit)</label><input id="v-phone" inputmode="numeric" placeholder="9820000000"></div>
        <div class="field"><label>GSTIN</label><input id="v-gstin" placeholder="27AAAAA0000A1Z5"></div>
        <div class="field" style="grid-column:1/-1"><label>Address</label><textarea id="v-addr" rows="2"></textarea></div>
        <div class="field" style="grid-column:1/-1"><label>Notes</label><input id="v-notes" placeholder="Lead time, payment terms…"></div>
      </div>
      <div class="err" id="v-err"></div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-med" data-act="saveVendor">Save</button>`,
    onOpen: async (el) => {
      if (!isNew) {
        const v = await get('vendors', id);
        if (!v) return;
        el.querySelector('#v-name').value = v.name || '';
        el.querySelector('#v-cat').value = v.category || VENDOR_CATEGORIES[0];
        el.querySelector('#v-phone').value = v.phone || '';
        el.querySelector('#v-gstin').value = v.gstin || '';
        el.querySelector('#v-addr').value = v.address || '';
        el.querySelector('#v-notes').value = v.notes || '';
      }
      el.querySelector('[data-act="saveVendor"]').addEventListener('click', async () => {
        const name = el.querySelector('#v-name').value.trim();
        const phoneRaw = el.querySelector('#v-phone').value.trim();
        const err = el.querySelector('#v-err');
        if (!name) { err.textContent = 'Vendor name is required.'; return; }
        if (phoneRaw && !isValidIndianPhone(phoneRaw)) { err.textContent = 'Enter a valid 10-digit Indian mobile.'; return; }
        const rec = isNew
          ? { id: `V-${uid()}`, createdAt: new Date().toISOString(), reliability: 100 }
          : await get('vendors', id);
        Object.assign(rec, {
          name,
          category: el.querySelector('#v-cat').value,
          phone: phoneRaw ? normalizePhone(phoneRaw) : '',
          gstin: el.querySelector('#v-gstin').value.trim(),
          address: el.querySelector('#v-addr').value.trim(),
          notes: el.querySelector('#v-notes').value.trim(),
          updatedAt: new Date().toISOString()
        });
        await put('vendors', rec);
        app.audit(isNew ? 'vendor.create' : 'vendor.update', rec.id, rec.name);
        app.toast(isNew ? 'Vendor added' : 'Vendor updated', 'ok');
        bootstrap.Modal.getInstance(el).hide();
        app.refresh();
      });
    }
  });
}
