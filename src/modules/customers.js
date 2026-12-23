// ============================================================================
// Medisolle ERP — customers.js
// Customer CRM & Local KYC Vault. 10-digit phone validation, PII encrypted at
// rest in IndexedDB (AES-256), and local ID-proof / prescription attachments
// stored as compressed Base64 inside IndexedDB — never uploaded to any cloud.
// ============================================================================

import { getAll, get, put, del } from '../db/indexeddb.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import {
  formatINR, escapeHtml, fmtDate, fmtDateTime, isValidIndianPhone,
  normalizePhone, genCustId, uid
} from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

const ID_TYPES = ['Aadhaar', 'Voter ID', 'PAN', 'Driving Licence', 'Passport', 'Other'];

export default {
  id: 'customers',
  title: 'Customers',
  icon: 'users',
  roles: ['admin', 'staff'],

  async render(root, app) {
    const isAdmin = app.hasPerm('deleteRecords');
    const [customers, rentals] = await Promise.all([getAll('customers'), getAll('rentals')]);
    const key = app.encKey();

    // decrypt PII for display/search
    const list = customers.map(c => {
      try {
        return {
          id: c.id,
          name: decrypt(c.name_enc, key) || '—',
          phone: decrypt(c.phone_enc, key) || '',
          address: decrypt(c.address_enc, key) || '',
          altPhone: decrypt(c.altPhone_enc, key) || '',
          idProofType: c.idProofType || '',
          hasId: !!c.idProof_enc,
          hasRx: !!c.prescription_enc,
          imported: !!c.imported,
          createdAt: c.createdAt
        };
      } catch (e) { return { id: c.id, name: '(decrypt error)', phone: '', address: '' }; }
    });

    const activeCustIds = new Set(
      rentals.filter(r => r.status === 'active' || r.status === 'overdue').map(r => r.customerId)
    );

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${t('head.customers')}</h1>
          <div class="sub">${list.length} customers · PII encrypted (AES-256) on this device</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-med" data-act="addCust">${t('act.addCustomer')}</button>
      </div>
      <div class="toolbar">
        <div class="search"><input id="cSearch" placeholder="Search name / phone…"></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Name</th><th>Phone</th><th>Address</th><th>KYC</th><th>Created</th><th></th></tr></thead>
          <tbody id="cBody"></tbody>
        </table>
      </div>`;

    const draw = () => {
      const q = root.querySelector('#cSearch').value.toLowerCase();
      const rows = list.filter(c =>
        !q || `${c.name} ${c.phone}`.toLowerCase().includes(q));
      root.querySelector('#cBody').innerHTML = rows.length ? rows.map(c => `
        <tr>
          <td><b>${escapeHtml(c.name)}</b>${c.imported ? ' <span class="badge-muted badge-status">legacy</span>' : ''}</td>
          <td>${escapeHtml(c.phone)}</td>
          <td class="text-soft">${escapeHtml(c.address || '—')}</td>
          <td>
            ${c.hasId ? `<span class="badge-status badge-ok" title="ID proof">${icon('credit-card', 12)} ID</span>` : '<span class="badge-muted badge-status">no ID</span>'}
            ${c.hasRx ? `<span class="badge-status badge-ok" title="Prescription">${icon('activity', 12)} Rx</span>` : ''}
          </td>
          <td class="text-soft">${fmtDate(c.createdAt)}</td>
          <td>
            <div class="btn-row">
              <button class="btn-ghost" data-act="viewCust" data-id="${c.id}">View</button>
              <button class="btn-ghost" data-act="editCust" data-id="${c.id}">Edit</button>
              ${isAdmin ? `<button class="btn-danger-soft" data-act="delCust" data-id="${c.id}" ${activeCustIds.has(c.id) ? 'disabled title="Has active contract"' : ''}>Delete</button>` : ''}
            </div>
          </td>
        </tr>`).join('') : `<tr><td colspan="6" class="empty-state">No customers yet. Add a customer or import a legacy Excel register.</td></tr>`;
    };
    draw();
    root.querySelector('#cSearch').addEventListener('input', draw);

    app.bind({
      addCust: () => openCustModal(app, null),
      editCust: (el) => openCustModal(app, el.dataset.id),
      viewCust: (el) => viewCustModal(app, el.dataset.id),
      delCust: async (el) => {
        const id = el.dataset.id;
        if (activeCustIds.has(id)) { app.toast('Cannot delete customer with an active rental.', 'err'); return; }
        const ok = await app.confirm({ title: 'Delete Customer', message: 'Permanently remove this customer and their KYC vault?', danger: true });
        if (!ok) return;
        await del('customers', id);
        app.audit('customer.delete', id, 'Deleted customer');
        app.toast('Customer deleted', 'ok'); app.refresh();
      }
    });
  }
};

// ---------------------------------------------------------------------------
// Compress an image file to JPEG data URL (max 1024px), else raw data URL.
async function fileToBase64(file) {
  if (!file) return null;
  if (!/^image\//.test(file.type)) {
    return await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => res(null);
      r.readAsDataURL(file);
    });
  }
  return await new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1024;
        let { width, height } = img;
        if (width > max || height > max) {
          const s = max / Math.max(width, height);
          width = Math.round(width * s); height = Math.round(height * s);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        res(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = () => res(fr.result);
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

async function openCustModal(app, id) {
  const key = app.encKey();
  const cur = id ? await get('customers', id) : null;
  const dec = (v) => cur ? (decrypt(v, key) || '') : '';

  app.modal({
    title: id ? 'Edit Customer' : 'Add Customer',
    scrollable: true,
    body: `
      <div class="form-grid">
        <div class="field"><label>Full Name *</label><input id="c-name" value="${escapeHtml(dec(cur?.name_enc))}"></div>
        <div class="field"><label>Mobile (10-digit IN) *</label><input id="c-phone" inputmode="numeric" maxlength="10" value="${escapeHtml(dec(cur?.phone_enc))}"><div class="err" id="c-phone-err"></div></div>
        <div class="field" style="grid-column:1/-1"><label>Address</label><textarea id="c-addr" rows="2">${escapeHtml(dec(cur?.address_enc))}</textarea></div>
        <div class="field"><label>Alternate Phone</label><input id="c-alt" value="${escapeHtml(dec(cur?.altPhone_enc))}"></div>
        <div class="field"><label>ID Proof Type</label>
          <select id="c-idtype">${ID_TYPES.map(t => `<option ${cur?.idProofType === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label>ID Proof Upload (image/PDF)</label><input id="c-idfile" type="file" accept="image/*,application/pdf"></div>
        <div class="field"><label>Doctor Prescription (image/PDF)</label><input id="c-rxfile" type="file" accept="image/*,application/pdf"></div>
        <div class="field" style="grid-column:1/-1"><label>Notes</label><textarea id="c-notes" rows="2">${escapeHtml(dec(cur?.notes_enc))}</textarea></div>
      </div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-med" data-act="saveCust">Save</button>`,
    onOpen: (el) => {
      el.querySelector('[data-act="saveCust"]').addEventListener('click', async () => {
        const name = el.querySelector('#c-name').value.trim();
        const phone = normalizePhone(el.querySelector('#c-phone').value);
        const phoneErr = el.querySelector('#c-phone-err');
        if (!name) { app.toast('Name is required.', 'warn'); return; }
        if (!isValidIndianPhone(phone)) { phoneErr.textContent = 'Enter a valid 10-digit Indian mobile.'; return; }
        phoneErr.textContent = '';

        const idFile = el.querySelector('#c-idfile').files[0];
        const rxFile = el.querySelector('#c-rxfile').files[0];
        const idB64 = idFile ? await fileToBase64(idFile) : (cur ? cur.idProof_enc : null);
        const rxB64 = rxFile ? await fileToBase64(rxFile) : (cur ? cur.prescription_enc : null);

        const rec = {
          id: id || genCustId(),
          name_enc: encrypt(name, key),
          phone_enc: encrypt(phone, key),
          address_enc: encrypt(el.querySelector('#c-addr').value.trim(), key),
          altPhone_enc: encrypt(normalizePhone(el.querySelector('#c-alt').value), key),
          idProofType: el.querySelector('#c-idtype').value,
          idProof_enc: encrypt(idB64 || '', key),
          prescription_enc: encrypt(rxB64 || '', key),
          notes_enc: encrypt(el.querySelector('#c-notes').value.trim(), key),
          updatedAt: new Date().toISOString()
        };
        if (!id) rec.createdAt = new Date().toISOString();
        await put('customers', rec);
        app.audit(id ? 'customer.update' : 'customer.create', rec.id, name);
        app.toast('Customer saved', 'ok');
        bootstrap.Modal.getInstance(el).hide();
        app.refresh();
      });
    }
  });
}

async function viewCustModal(app, id) {
  const key = app.encKey();
  const c = await get('customers', id);
  if (!c) return;
  const name = decrypt(c.name_enc, key) || '—';
  const phone = decrypt(c.phone_enc, key) || '';
  const address = decrypt(c.address_enc, key) || '';
  const alt = decrypt(c.altPhone_enc, key) || '';
  const notes = decrypt(c.notes_enc, key) || '';
  const idB64 = decrypt(c.idProof_enc, key);
  const rxB64 = decrypt(c.prescription_enc, key);

  const attach = (label, b64) => {
    if (!b64) return `<p class="text-soft">No ${label} on file.</p>`;
    const isImg = b64.startsWith('data:image');
    return `<div class="mt-8"><b>${label}</b><br>${isImg
      ? `<img src="${b64}" style="max-width:100%;max-height:240px;border:1px solid var(--border);border-radius:8px">`
      : `<a class="btn-ghost" href="${b64}" download="${label}.pdf">${icon('download', 15)} Download PDF</a>`}</div>`;
  };

  app.modal({
    title: `Customer · ${name}`,
    scrollable: true,
    body: `
      <div class="summary-line"><span>Phone</span><span class="tabular">${escapeHtml(phone)}</span></div>
      <div class="summary-line"><span>Alternate</span><span class="tabular">${escapeHtml(alt || '—')}</span></div>
      <div class="summary-line"><span>Address</span><span>${escapeHtml(address || '—')}</span></div>
      <div class="summary-line"><span>ID Type</span><span>${escapeHtml(c.idProofType || '—')}</span></div>
      <div class="summary-line"><span>Created</span><span>${fmtDateTime(c.createdAt)}</span></div>
      ${notes ? `<div class="divider"></div><p>${escapeHtml(notes)}</p>` : ''}
      <div class="divider"></div>
      ${attach('ID Proof', idB64)}
      ${attach('Prescription', rxB64)}`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Close</button>`
  });
}
