// ============================================================================
// Medisolle ERP — settings.js (Admin)
// Shop configuration, AES-256 encryption passphrase management, local backup &
// restore (File System Access API + JSON fallback), database wipe, and the
// legacy Excel/CSV importer entry point.
// ============================================================================

import { getAll, put, getSetting, setSetting, wipeAll } from '../db/indexeddb.js';
import { decrypt, encrypt } from '../utils/crypto.js';
import {
  snapshotJSON, downloadBackup, linkBackupFolder, fsApiSupported,
  getBackupFolderHandle, autoBackup, restoreFromJSON, validateSnapshot
} from '../db/backup.js';
import { parseFile, validateRows, importRows } from '../db/importer.js';
import { escapeHtml, fmtDateTime } from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

const DEFAULT_SHOP = {
  name: 'MEDISOLLE', tagline: 'Keeping Hopes Alive',
  address: 'Shop No. 7, F Wing, Shree Mangal Murti Complex, Behind Karnataka Bank, Thakurli East, 421201',
  helpline: '+91 9820141131 / +91 9820101131', owners: 'Anil Joseph & Chacko Varghese',
  gstin: '27AAAAA0000A1Z5', upiId: 'medisolle@upi', state: 'Maharashtra', stateCode: '27'
};

export default {
  id: 'settings',
  title: 'Settings & Backup',
  icon: 'sliders',
  roles: ['admin'],

  async render(root, app) {
    const shop = { ...DEFAULT_SHOP, ...(await getSetting('shop', {})) };
    const encKey = app.encKey();
    const autoWrite = await getSetting('autoBackupOnWrite', false);
    const folder = await getBackupFolderHandle();
    const lastBackup = await getSetting('lastBackupAt', null);

    root.innerHTML = `
      <div class="page-head">
        <div><h1>${t('head.settings')}</h1>
          <div class="sub">Admin-only · local-first configuration & data safety</div></div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 8px">${icon('store', 16)} Shop & Invoicing Details</h3>
        <div class="form-grid">
          <div class="field"><label>Business Name</label><input id="s-name" value="${escapeHtml(shop.name)}"></div>
          <div class="field"><label>GSTIN</label><input id="s-gstin" value="${escapeHtml(shop.gstin)}"></div>
          <div class="field" style="grid-column:1/-1"><label>Address</label><textarea id="s-addr" rows="2">${escapeHtml(shop.address)}</textarea></div>
          <div class="field"><label>Helpline</label><input id="s-help" value="${escapeHtml(shop.helpline)}"></div>
          <div class="field"><label>Owners</label><input id="s-owners" value="${escapeHtml(shop.owners)}"></div>
          <div class="field"><label>UPI ID (for QR)</label><input id="s-upi" value="${escapeHtml(shop.upiId)}"></div>
          <div class="field"><label>State</label><input id="s-state" value="${escapeHtml(shop.state)}"></div>
        </div>
        <div class="btn-row mt-8"><button class="btn-med" data-act="saveShop">Save Shop Details</button></div>
      </div>

      <div class="card mt-16">
        <h3 style="margin:0 0 8px">${icon('lock', 16)} Encryption Passphrase (AES-256)</h3>
        <p class="text-soft" style="font-size:12.5px">All customer PII & KYC are encrypted at rest with this device key. Keep it safe — it cannot be recovered if lost.</p>
        <div class="row-flex gap-12">
          <code id="encView" style="background:var(--surface-2);padding:8px 12px;border-radius:8px;flex:1;overflow:auto">${escapeHtml(maskKey(encKey))}</code>
          <button class="btn-ghost" data-act="revealKey">${icon('eye', 15)} Reveal</button>
          <button class="btn-ghost" data-act="regenKey">${icon('refresh', 15)} Regenerate</button>
        </div>
        <p class="text-soft mt-8" style="font-size:12px">Regenerating re-encrypts all existing customer PII with the new key.</p>
      </div>

      <div class="card mt-16">
        <h3 style="margin:0 0 8px">${icon('database', 16)} Local Backup & Restore</h3>
        <p class="text-soft" style="font-size:12.5px">${fsApiSupported() ? 'File System Access API supported — link a folder (USB / D:\\Medisolle_Backups) for silent auto-backup.' : 'This browser lacks the File System Access API — manual download/restore fallback is used.'}</p>
        <p class="text-soft" style="font-size:12.5px">Linked folder: <b>${folder ? icon('check-circle', 14) + ' ' + escapeHtml(folder.name || 'connected') : icon('x-circle', 14) + ' not linked'}</b>${lastBackup ? ' · last backup ' + fmtDateTime(lastBackup) : ''}</p>
        <div class="btn-row">
          ${fsApiSupported() ? `<button class="btn-ghost" data-act="linkFolder">${icon('link', 15)} Link Backup Folder</button>` : ''}
          <button class="btn-med" data-act="backupNow">${icon('download', 15)} Backup Now</button>
          <label class="btn-ghost" style="cursor:pointer">${icon('upload', 15)} Restore from JSON<input id="restoreFile" type="file" accept=".json" hidden></label>
          <label class="checkline" style="display:flex;align-items:center;gap:8px;margin:0">
            <input type="checkbox" id="autoWrite" ${autoWrite ? 'checked' : ''}> Auto-backup on every critical write
          </label>
        </div>
      </div>

      <div class="card mt-16">
        <h3 style="margin:0 0 8px">${icon('inbox', 16)} Legacy Excel / CSV Importer</h3>
        <p class="text-soft" style="font-size:12.5px">Columns: <code>Customer_Name, Phone, Item_Name, Serial_No, Start_Date, Due_Date, Deposit_Paid, Rate</code>. 10-digit Indian mobile is mandatory.</p>
        <div class="btn-row">
          <label class="btn-med" style="cursor:pointer">${icon('folder-open', 15)} Choose .xlsx / .csv<input id="importFile" type="file" accept=".xlsx,.xls,.csv" hidden></label>
        </div>
        <div id="importResult"></div>
      </div>

      <div class="card mt-16" style="border-left:5px solid var(--danger)">
        <h3 style="margin:0 0 8px;color:var(--danger)">${icon('alert-triangle', 16)} Danger Zone</h3>
        <p class="text-soft" style="font-size:12.5px">Wiping clears ALL local data (including users — you will be taken to first-time setup). Always back up first.</p>
        <div class="btn-row">
          <button class="btn-danger-soft" data-act="wipe">${icon('trash', 15)} Wipe All Data & Reset</button>
        </div>
      </div>`;

    // ---- handlers ----
    app.bind({
      saveShop: async () => {
        const s = {
          name: root.querySelector('#s-name').value.trim(), gstin: root.querySelector('#s-gstin').value.trim(),
          address: root.querySelector('#s-addr').value.trim(), helpline: root.querySelector('#s-help').value.trim(),
          owners: root.querySelector('#s-owners').value.trim(), upiId: root.querySelector('#s-upi').value.trim(),
          state: root.querySelector('#s-state').value.trim(), stateCode: shop.stateCode
        };
        await setSetting('shop', s);
        app.shop = { ...DEFAULT_SHOP, ...s };
        app.audit('settings.shop', 'shop', 'Updated shop details');
        app.toast('Shop details saved', 'ok');
      },
      revealKey: () => {
        const v = root.querySelector('#encView');
        v.textContent = v.textContent.startsWith('•') ? encKey : maskKey(encKey);
      },
      regenKey: async () => {
        const ok = await app.confirm({ title: 'Regenerate Encryption Key', message: 'This re-encrypts all stored customer PII with a new key. Continue?', danger: true });
        if (!ok) return;
        const newKey = window.CryptoJS.lib.WordArray.random(24).toString();
        await rotateKey(app.encKey(), newKey);
        await setSetting('encKey', newKey);
        app._encKey = newKey;
        app.audit('settings.enckey', 'encKey', 'Regenerated encryption key & re-encrypted PII');
        app.toast('Encryption key rotated', 'ok');
        app.refresh();
      },
      linkFolder: async () => {
        try { await linkBackupFolder(); app.toast('Backup folder linked', 'ok'); app.refresh(); }
        catch (e) { app.toast('Could not link folder: ' + e.message, 'err'); }
      },
      backupNow: async () => {
        try {
          const json = await snapshotJSON();
          const res = await autoBackup({ silent: false });
          await setSetting('lastBackupAt', new Date().toISOString());
          app.toast('Backup saved (' + (res.method) + ')', 'ok');
        } catch (e) { app.toast('Backup failed: ' + e.message, 'err'); }
      },
      wipe: async () => {
        const ok = await app.confirm({ title: 'Wipe All Data', message: 'This permanently deletes EVERYTHING including users and backups index. You will be sent to first-time setup. Continue?', danger: true });
        if (!ok) return;
        await wipeAll();
        app.toast('Database wiped. Reloading…', 'warn');
        setTimeout(() => location.reload(), 800);
      },
      autoWrite: async () => {} // handled via change below
    });

    root.querySelector('#autoWrite').addEventListener('change', async (e) => {
      await setSetting('autoBackupOnWrite', e.target.checked);
      app.toast('Auto-backup on write ' + (e.target.checked ? 'enabled' : 'disabled'), 'ok');
    });

    // restore
    root.querySelector('#restoreFile').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const text = await file.text();
      const v = validateSnapshot(JSON.parse(text));
      if (!v.ok) { app.toast('Invalid backup: ' + v.error, 'err'); return; }
      const ok = await app.confirm({ title: 'Restore Backup', message: 'This will overwrite current data with the backup. Continue?', danger: true });
      if (!ok) return;
      const res = await restoreFromJSON(text, { wipe: true });
      if (res.ok) { app.toast('Restored ' + res.inserted + ' records', 'ok'); setTimeout(() => location.reload(), 600); }
      else app.toast('Restore failed: ' + res.error, 'err');
    });

    // import
    root.querySelector('#importFile').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const box = root.querySelector('#importResult');
      box.innerHTML = `<p class="text-soft">Parsing ${escapeHtml(file.name)}…</p>`;
      try {
        const rows = await parseFile(file);
        const { rows: clean, errors } = validateRows(rows);
        const total = rows.length;
        box.innerHTML = `
          <div class="divider"></div>
          <p><b>${clean.length}</b> valid row(s) · <b style="color:var(--danger)">${errors.length}</b> invalid</p>
          ${errors.length ? `<div class="table-wrap scroll-x mt-8"><table class="table"><thead><tr><th>Row</th><th>Issues</th></tr></thead><tbody>
            ${errors.map(er => `<tr><td>${er.row}</td><td class="text-soft">${escapeHtml(er.messages.join(', '))}</td></tr>`).join('')}
          </tbody></table></div>` : ''}
          <div class="btn-row mt-8"><button class="btn-med" data-act="doImport" ${clean.length ? '' : 'disabled'}>Import ${clean.length} Valid Row(s)</button></div>`;
        box.querySelector('[data-act="doImport"]').addEventListener('click', async () => {
          const stats = await importRows(clean, app.encKey(), (a, t, d) => app.audit(a, t, d));
          app.audit('import.batch', 'legacy', `Imported ${stats.rentals} rentals, ${stats.customers} customers, ${stats.equipment} equipment`);
          box.innerHTML = `<div class="divider"></div><p class="badge-status badge-ok">${icon('check-circle', 14)} Imported: ${stats.rentals} rentals · ${stats.customers} customers · ${stats.equipment} equipment</p>`;
          await app.autoBackupOnWrite();
          app.toast('Legacy register imported', 'ok');
        });
      } catch (err) {
        box.innerHTML = `<p style="color:var(--danger)">Failed to parse file: ${escapeHtml(err.message)}</p>`;
      }
    });
  }
};

function maskKey(k) { return '•'.repeat(Math.min(24, (k || '').length || 12)); }

/** Decrypt all PII with oldKey and re-encrypt with newKey (customers + rentals). */
async function rotateKey(oldKey, newKey) {
  const customers = await getAll('customers');
  for (const c of customers) {
    for (const f of ['name_enc', 'phone_enc', 'address_enc', 'altPhone_enc', 'notes_enc', 'idProof_enc', 'prescription_enc']) {
      if (c[f]) { const plain = decrypt(c[f], oldKey); if (plain !== null) c[f] = encrypt(plain, newKey); }
    }
    await put('customers', c);
  }
  const rentals = await getAll('rentals');
  for (const r of rentals) {
    if (r.customerName_enc) { const p = decrypt(r.customerName_enc, oldKey); if (p !== null) r.customerName_enc = encrypt(p, newKey); }
    if (r.customerPhone_enc) { const p = decrypt(r.customerPhone_enc, oldKey); if (p !== null) r.customerPhone_enc = encrypt(p, newKey); }
    await put('rentals', r);
  }
}
