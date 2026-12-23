// ============================================================================
// Medisolle ERP — maintenance.js
// BME (Biomedical Equipment) Maintenance & Field Logistics. Post-return
// sanitization checklist (filter clean, tubing disinfection, casing wipe)
// gating asset return to Available, plus repair logging.
// ============================================================================

import { getAll, get, put, del } from '../db/indexeddb.js';
import { escapeHtml, fmtDate, fmtDateTime, uid, toISODate } from '../utils/formatters.js';

export default {
  id: 'maintenance',
  title: 'Maintenance',
  icon: '🧼',
  roles: ['admin', 'staff'],

  async render(root, app) {
    const [logs, equipment] = await Promise.all([getAll('maintenance_logs'), getAll('equipment')]);
    const eqMap = new Map(equipment.map(e => [e.id, e]));

    const pending = logs.filter(l => l.status === 'pending' && l.type === 'sanitization')
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const completed = logs.filter(l => l.status === 'completed')
      .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>BME Maintenance & Sanitization</h1>
          <div class="sub">${pending.length} asset(s) awaiting sanitization sign-off</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-med" data-act="logRepair">+ Log Repair</button>
      </div>

      <h3 style="margin:4px 0 8px">🔧 Pending Sanitization (${pending.length})</h3>
      ${pending.length ? pending.map(l => sanitizationCard(l, eqMap)).join('') : `<div class="card text-soft">No assets awaiting sanitization. Returned equipment is routed here automatically.</div>`}

      <h3 style="margin:18px 0 8px">✅ Completed Logs</h3>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Asset</th><th>Type</th><th>Completed</th><th>Signed By</th><th>Notes</th></tr></thead>
          <tbody>${completed.length ? completed.map(l => `
            <tr>
              <td>${escapeHtml(l.equipmentName || eqMap.get(l.equipmentId)?.name || l.equipmentId)}</td>
              <td><span class="badge-status ${l.type === 'sanitization' ? 'badge-available' : 'badge-muted'}">${l.type}</span></td>
              <td class="text-soft">${fmtDateTime(l.completedAt)}</td>
              <td>${escapeHtml(l.signedBy || '—')}</td>
              <td class="text-soft">${escapeHtml((l.checklist?.notes) || (l.notes) || '—')}</td>
            </tr>`).join('') : `<tr><td colspan="5" class="empty-state">No completed logs yet.</td></tr>`}
          </tbody>
        </table>
      </div>`;

    // bind checklist + sign-off
    root.querySelectorAll('[data-act="signoff"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const card = btn.closest('.mcard');
        const checklist = {
          filterClean: card.querySelector('[data-chk="filterClean"]').checked,
          tubingDisinfect: card.querySelector('[data-chk="tubingDisinfect"]').checked,
          casingWipe: card.querySelector('[data-chk="casingWipe"]').checked,
          notes: card.querySelector('[data-chk="notes"]').value.trim()
        };
        const allDone = checklist.filterClean && checklist.tubingDisinfect && checklist.casingWipe;
        if (!allDone) {
          const ok = await app.confirm({ title: 'Incomplete Checklist', message: 'Some sanitization steps are unchecked. Sign off anyway?', danger: false });
          if (!ok) return;
        }
        const log = await get('maintenance_logs', id);
        log.checklist = checklist;
        log.status = 'completed';
        log.completedAt = new Date().toISOString();
        log.signedBy = app.user.name || app.user.username;
        await put('maintenance_logs', log);
        const e = equipment.find(x => x.id === log.equipmentId);
        if (e && e.status === 'maintenance') { e.status = 'available'; await put('equipment', e); }
        app.audit('maintenance.signoff', id, `${log.equipmentName || ''} sanitized`);
        app.toast('Sanitization signed off — asset Available', 'ok');
        await app.autoBackupOnWrite();
        app.refresh();
      });
    });

    app.bind({
      logRepair: () => openRepairModal(app, equipment)
    });
  }
};

function sanitizationCard(l, eqMap) {
  const eq = eqMap.get(l.equipmentId);
  return `
    <div class="card mcard mt-12" style="border-left:5px solid var(--med-blue)">
      <div class="row-flex" style="justify-content:space-between">
        <div><b>${escapeHtml(l.equipmentName || eq?.name || l.equipmentId)}</b>
          <div class="text-soft" style="font-size:12px">Rental ${l.rentalId || '—'} · logged ${fmtDateTime(l.createdAt)}</div></div>
        <span class="badge-status badge-pending">PENDING</span>
      </div>
      <div class="divider"></div>
      <label class="checklist-item"><input type="checkbox" data-chk="filterClean"> Filter cleaned &amp; replaced</label>
      <label class="checklist-item"><input type="checkbox" data-chk="tubingDisinfect"> Tubing disinfected</label>
      <label class="checklist-item"><input type="checkbox" data-chk="casingWipe"> Casing wiped &amp; sanitised</label>
      <div class="field mt-8"><label>Sanitization Notes</label><textarea data-chk="notes" rows="2" placeholder="LOT/batch of disinfectant, observations…"></textarea></div>
      <div class="btn-row mt-8">
        <button class="btn-teal" data-act="signoff" data-id="${l.id}">✓ Sign Off & Release</button>
      </div>
    </div>`;
}

function openRepairModal(app, equipment) {
  const opts = equipment.map(e => `<option value="${e.id}">${escapeHtml(e.name)} · ${escapeHtml(e.serialNo || '—')}</option>`).join('');
  app.modal({
    title: 'Log Repair / Service',
    body: `
      <div class="form-grid">
        <div class="field" style="grid-column:1/-1"><label>Equipment</label><select id="rp-eq" class="btn-ghost" style="width:100%">${opts}</select></div>
        <div class="field" style="grid-column:1/-1"><label>Issue / Service Notes</label><textarea id="rp-notes" rows="3" placeholder="Fault observed, parts replaced, calibration…"></textarea></div>
        <div class="field"><label>Set Status</label><select id="rp-status" class="btn-ghost">
          <option value="maintenance">Send to Maintenance</option><option value="available">Mark Available</option></select></div>
      </div>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-med" data-act="saveRepair">Log</button>`,
    onOpen: (el) => {
      el.querySelector('[data-act="saveRepair"]').addEventListener('click', async () => {
        const eqId = el.querySelector('#rp-eq').value;
        const eq = equipment.find(x => x.id === eqId);
        const notes = el.querySelector('#rp-notes').value.trim();
        const status = el.querySelector('#rp-status').value;
        await put('maintenance_logs', {
          id: 'MNT-' + uid('R').slice(0, 10),
          equipmentId: eqId, equipmentName: eq ? eq.name : eqId,
          rentalId: null, type: 'repair',
          checklist: { notes }, status: 'completed',
          createdBy: app.user.username, createdAt: new Date().toISOString(),
          completedAt: new Date().toISOString(), signedBy: app.user.name || app.user.username
        });
        if (eq) { eq.status = status; await put('equipment', eq); }
        app.audit('maintenance.repair', eqId, notes || 'Repair logged');
        app.toast('Repair logged', 'ok');
        bootstrap.Modal.getInstance(el).hide();
        app.refresh();
      });
    }
  });
}
