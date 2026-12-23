// ============================================================================
// Medisolle ERP — equipment.js
// Equipment & Dynamic Category Manager. Full CRUD (Admin), reference rates,
// acquisition cost (Admin-only), QR code generation, and camera QR scanning
// for instant asset lookup / dispatch. Staff have a read-only operational view.
// ============================================================================

import { getAll, get, put, del } from '../db/indexeddb.js';
import { formatINR, escapeHtml, fmtDate, qrDataURL, genEqId, uid } from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

const STATUS_BADGE = {
  available: 'badge-available', rented: 'badge-rented', maintenance: 'badge-maintenance'
};

export default {
  id: 'equipment',
  title: 'Equipment',
  icon: 'box',
  roles: ['admin', 'staff'],

  async render(root, app) {
    const isAdmin = app.hasPerm('editBasePrice');
    const [equipment, categories, rentals] = await Promise.all([
      getAll('equipment'), getAll('categories'), getAll('rentals')
    ]);
    const catName = new Map(categories.map(c => [c.id, c.name]));

    const rentedIds = new Set(
      rentals.filter(r => r.status === 'active' || r.status === 'overdue')
        .flatMap(r => (r.items || []).map(i => i.equipmentId))
    );

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${t('head.equipment')}</h1>
          <div class="sub">${equipment.length} assets · ${isAdmin ? 'Full management' : 'Operational view — prices & costs hidden'}</div>
        </div>
        <div class="spacer"></div>
        ${isAdmin ? `<button class="btn-ghost" data-act="manageCats">${icon('folder', 15)} Categories</button>
        <button class="btn-med" data-act="addEq">${t('act.addEquipment')}</button>` : ''}
      </div>
      <div class="toolbar">
        <div class="search"><input id="eqSearch" placeholder="Search name / serial / category…"></div>
        <select id="eqFilter" class="btn-ghost" style="padding:9px">
          <option value="">All statuses</option>
          <option value="available">Available</option>
          <option value="rented">Rented</option>
          <option value="maintenance">Maintenance</option>
        </select>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr>
            <th>Asset</th><th>Category</th><th>Serial</th><th>Status</th>
            <th class="num">Daily</th><th class="num">Weekly</th><th class="num">Monthly</th>
            ${isAdmin ? '<th class="num">Acq. Cost</th><th class="num">Margin</th>' : ''}
            <th></th>
          </tr></thead>
          <tbody id="eqBody"></tbody>
        </table>
      </div>`;

    const draw = () => {
      const q = root.querySelector('#eqSearch').value.toLowerCase();
      const f = root.querySelector('#eqFilter').value;
      const rows = equipment.filter(e => {
        if (f && e.status !== f) return false;
        if (q && !(`${e.name} ${e.serialNo} ${catName.get(e.categoryId) || ''}`.toLowerCase().includes(q))) return false;
        return true;
      });
      root.querySelector('#eqBody').innerHTML = rows.length ? rows.map(e => {
        const acq = Number(e.acquisitionCost) || 0;
        const daily = Number(e.rateDaily) || 0;
        const margin = acq > 0 ? Math.round((daily / acq) * 100) : null;
        return `<tr>
          <td><b>${escapeHtml(e.name)}</b><div class="text-soft" style="font-size:11px">${e.id}</div></td>
          <td>${escapeHtml(catName.get(e.categoryId) || 'Uncategorized')}</td>
          <td>${escapeHtml(e.serialNo || '—')}</td>
          <td><span class="badge-status ${STATUS_BADGE[e.status] || 'badge-muted'}">${e.status.toUpperCase()}</span></td>
          <td class="num">${formatINR(daily)}</td>
          <td class="num">${formatINR(Number(e.rateWeekly) || 0)}</td>
          <td class="num">${formatINR(Number(e.rateMonthly) || 0)}</td>
          ${isAdmin ? `<td class="num">${acq ? formatINR(acq) : '—'}</td>
                       <td class="num">${margin != null ? margin + '%' : '—'}</td>` : ''}
          <td>
            <div class="btn-row">
              <button class="btn-ghost" data-act="qrEq" data-id="${e.id}" title="QR code">${icon('qr-code', 15)}</button>
              <button class="btn-ghost" data-act="scanLookup" title="Scan to locate">${icon('camera', 15)}</button>
              ${isAdmin ? `<button class="btn-ghost" data-act="editEq" data-id="${e.id}">Edit</button>
                           <button class="btn-danger-soft" data-act="delEq" data-id="${e.id}">Delete</button>` : ''}
            </div>
          </td>
        </tr>`;
      }).join('') : `<tr><td colspan="11" class="empty-state">No equipment found. ${isAdmin ? 'Add your first asset to begin.' : ''}</td></tr>`;
    };
    draw();
    root.querySelector('#eqSearch').addEventListener('input', draw);
    root.querySelector('#eqFilter').addEventListener('change', draw);

    app.bind({
      addEq: () => openEqModal(app, null, categories, catName),
      editEq: (el) => openEqModal(app, el.dataset.id, categories, catName),
      delEq: async (el) => {
        const id = el.dataset.id;
        if (rentedIds.has(id)) { app.toast('Cannot delete equipment with an active rental contract.', 'err'); return; }
        const ok = await app.confirm({ title: 'Delete Equipment', message: 'Remove this asset record permanently?', danger: true });
        if (!ok) return;
        await del('equipment', id);
        app.audit('equipment.delete', id, 'Deleted equipment');
        app.toast('Equipment deleted', 'ok'); app.refresh();
      },
      manageCats: () => openCatModal(app, categories),
      qrEq: (el) => openQrModal(app, el.dataset.id, equipment, catName),
      scanLookup: () => app.scanQR({
        title: 'Scan Equipment QR',
        onResult: (text) => {
          const id = parseMedisolleQR(text, 'equipment');
          if (!id) { app.toast('Unrecognised QR code.', 'err'); return; }
          const eq = equipment.find(e => e.id === id);
          if (eq) app.toast(`${eq.name} — ${eq.status.toUpperCase()}`, 'ok');
          else app.toast('Equipment not found in this database.', 'warn');
        }
      })
    });
  }
};

// ---------------------------------------------------------------------------
function parseMedisolleQR(text, kind) {
  if (!text) return null;
  // expected: MEDISOLLE|<kind>|<id>|<extra>
  const parts = String(text).split('|');
  if (parts[0] === 'MEDISOLLE' && parts[1] === kind) return parts[2];
  return null;
}

function openQrModal(app, id, equipment, catName) {
  const eq = equipment.find(e => e.id === id);
  if (!eq) return;
  const payload = `MEDISOLLE|equipment|${eq.id}|${eq.serialNo || ''}`;
  const dataUrl = qrDataURL(payload, { cellSize: 8, margin: 4 });
  app.modal({
    title: `QR · ${eq.name}`,
    body: `
      <div style="text-align:center">
        <div class="qr-box"><img src="${dataUrl}" alt="QR" style="width:240px;height:240px"></div>
        <p class="text-soft mt-12" style="font-size:12.5px">Scan to identify this asset during dispatch / check-in.<br>Serial: <b>${escapeHtml(eq.serialNo || '—')}</b></p>
        <a class="btn-med" href="${dataUrl}" download="medisolle_${eq.id}.png">${icon('download', 15)} Download PNG</a>
      </div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Close</button>`
  });
}

function openCatModal(app, categories) {
  const list = () => categories.map(c => `
    <div class="checklist-item">
      <span style="flex:1">${escapeHtml(c.name)}</span>
      <button class="btn-danger-soft" data-act="delCat" data-id="${c.id}">Delete</button>
    </div>`).join('') || `<p class="text-soft">No categories yet.</p>`;

  app.modal({
    title: 'Equipment Categories',
    body: `<div id="catList">${list()}</div>
      <div class="form-grid mt-12"><div class="field"><label>New category</label>
        <input id="catName" placeholder="e.g. Oxygen Concentrators"></div></div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Close</button><button class="btn-med" data-act="addCat">+ Add</button>`,
    onOpen: (el) => {
      el.querySelector('[data-act="addCat"]').addEventListener('click', async () => {
        const name = el.querySelector('#catName').value.trim();
        if (!name) return;
        await put('categories', { id: uid('CAT'), name });
        app.audit('category.create', name, 'Added category');
        categories.push({ id: uid('CAT'), name });
        el.querySelector('#catList').innerHTML = list();
        el.querySelector('#catName').value = '';
        app.toast('Category added', 'ok');
      });
      el.querySelectorAll('[data-act="delCat"]').forEach(b => b.addEventListener('click', async () => {
        await del('categories', b.dataset.id);
        app.audit('category.delete', b.dataset.id, 'Deleted category');
        const i = categories.findIndex(c => c.id === b.dataset.id);
        if (i >= 0) categories.splice(i, 1);
        el.querySelector('#catList').innerHTML = list();
      }));
    }
  });
}

function openEqModal(app, id, categories, catName) {
  const isAdmin = app.hasPerm('editBasePrice');
  const eq = id ? null : null; // loaded async below
  app.modal({
    title: id ? 'Edit Equipment' : 'Add Equipment',
    scrollable: true,
    body: `<div class="form-grid">
      <div class="field"><label>Asset Name *</label><input id="eq-name" placeholder="Oxygen Concentrator 5L"></div>
      <div class="field"><label>Category</label><select id="eq-cat">
        <option value="">Uncategorized</option>${categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
      </select></div>
      <div class="field"><label>Serial No *</label><input id="eq-serial" placeholder="SN-0001"></div>
      <div class="field"><label>Status</label><select id="eq-status">
        <option value="available">Available</option><option value="rented">Rented</option><option value="maintenance">Maintenance</option>
      </select></div>
      <div class="field"><label>Rate · Daily (₹)</label><input id="eq-daily" type="number" min="0" step="1"></div>
      <div class="field"><label>Rate · Weekly (₹)</label><input id="eq-weekly" type="number" min="0" step="1"></div>
      <div class="field"><label>Rate · Monthly (₹)</label><input id="eq-monthly" type="number" min="0" step="1"></div>
      <div class="field"><label>HSN / SAC</label><input id="eq-hsn" value="9018"></div>
      <div class="field"><label>GST Rate (%)</label><select id="eq-gst">
        <option value="12">12%</option><option value="18" selected>18%</option></select></div>
      ${isAdmin ? `
      <div class="field"><label>Acquisition Cost (₹)</label><input id="eq-cost" type="number" min="0" step="1"></div>
      <div class="field"><label>Purchase Date</label><input id="eq-pdate" type="date"></div>
      <div class="field"><label>Last Serviced</label><input id="eq-serviced" type="date" title="Preventive maintenance date (90-day service rule)"></div>` : `<div class="field"><label>Notes</label><input id="eq-notes" placeholder="Optional"></div>`}
      <div class="field" style="grid-column:1/-1"><label>Notes</label><textarea id="eq-notes" rows="2" placeholder="Condition, accessories…"></textarea></div>
    </div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-med" data-act="saveEq">Save</button>`,
    onOpen: async (el) => {
      if (id) {
        const cur = await get('equipment', id);
        el.querySelector('#eq-name').value = cur.name || '';
        el.querySelector('#eq-cat').value = cur.categoryId || '';
        el.querySelector('#eq-serial').value = cur.serialNo || '';
        el.querySelector('#eq-status').value = cur.status || 'available';
        el.querySelector('#eq-daily').value = cur.rateDaily || '';
        el.querySelector('#eq-weekly').value = cur.rateWeekly || '';
        el.querySelector('#eq-monthly').value = cur.rateMonthly || '';
        el.querySelector('#eq-hsn').value = cur.hsnSac || '9018';
        el.querySelector('#eq-gst').value = cur.gstRate || 18;
        if (isAdmin) {
          el.querySelector('#eq-cost').value = cur.acquisitionCost || '';
          el.querySelector('#eq-pdate').value = cur.purchaseDate || '';
          el.querySelector('#eq-serviced').value = cur.lastServiced || '';
        }
        el.querySelector('#eq-notes').value = cur.notes || '';
      }
      el.querySelector('[data-act="saveEq"]').addEventListener('click', async () => {
        const name = el.querySelector('#eq-name').value.trim();
        const serial = el.querySelector('#eq-serial').value.trim();
        if (!name || !serial) { app.toast('Name and Serial are required.', 'warn'); return; }
        const rec = {
          id: id || genEqId(),
          name, categoryId: el.querySelector('#eq-cat').value || null,
          serialNo: serial, status: el.querySelector('#eq-status').value,
          rateDaily: Number(el.querySelector('#eq-daily').value) || 0,
          rateWeekly: Number(el.querySelector('#eq-weekly').value) || 0,
          rateMonthly: Number(el.querySelector('#eq-monthly').value) || 0,
          hsnSac: el.querySelector('#eq-hsn').value || '9018',
          gstRate: Number(el.querySelector('#eq-gst').value) || 18,
          notes: el.querySelector('#eq-notes').value.trim(),
          updatedAt: new Date().toISOString()
        };
        if (isAdmin) {
          rec.acquisitionCost = Number(el.querySelector('#eq-cost').value) || 0;
          rec.purchaseDate = el.querySelector('#eq-pdate').value || '';
          rec.lastServiced = el.querySelector('#eq-serviced').value || '';
        }
        if (!id) rec.createdAt = new Date().toISOString();
        await put('equipment', rec);
        app.audit(id ? 'equipment.update' : 'equipment.create', rec.id, `${name} (${serial})`);
        app.toast('Equipment saved', 'ok');
        bootstrap.Modal.getInstance(el).hide();
        app.refresh();
      });
    }
  });
}
