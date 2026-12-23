// ============================================================================
// Medisolle ERP — auth.js
// SHA-256 salted authentication, Role-Based Access Control (RBAC), and
// Admin Staff User Management.
// ============================================================================

import { getAll, get, put, del } from '../db/indexeddb.js';
import { hashPassword, verifyPassword, genSalt } from '../utils/crypto.js';
import { genCustId, escapeHtml, fmtDateTime } from '../utils/formatters.js';
import { t } from '../ui/i18n.js';

// Permission matrix: which roles may perform each action.
export const PERMS = {
  dashboard: ['admin', 'staff'],
  equipment: ['admin', 'staff'],
  customers: ['admin', 'staff'],
  rentals: ['admin', 'staff'],
  alerts: ['admin', 'staff'],
  maintenance: ['admin', 'staff'],
  reports: ['admin'],
  users: ['admin'],
  settings: ['admin'],

  // granular (enforced inside modules)
  manageUsers: ['admin'],
  viewFinancials: ['admin'],
  editBasePrice: ['admin'],
  deleteRecords: ['admin'],
  wipeDb: ['admin'],
  gstExports: ['admin'],
  auditLog: ['admin']
};

/** Does a role satisfy a permission? */
export function hasPerm(role, perm) {
  const allowed = PERMS[perm];
  return Array.isArray(allowed) && allowed.includes(role);
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------
export async function countUsers() {
  return (await getAll('users')).length;
}

export async function login(username, password) {
  const users = await getAll('users');
  const user = users.find(u => u.username.toLowerCase() === String(username).toLowerCase());
  if (!user) return null;
  if (!user.active) return null;
  if (!verifyPassword(password, user.salt, user.hash)) return null;
  return { id: user.id, username: user.username, name: user.name, role: user.role };
}

export async function createFirstAdmin({ username, name, password }) {
  const id = 'USR-' + genCustId().slice(5);
  const { salt, hash } = hashPassword(password);
  const user = {
    id, username, name: name || username, role: 'admin',
    salt, hash, active: true,
    createdAt: new Date().toISOString(), createdBy: 'system'
  };
  await put('users', user);
  return user;
}

export async function listUsers() {
  const users = await getAll('users');
  return users.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function addStaff(app, { username, name, password, role }) {
  const existing = (await getAll('users')).find(u => u.username.toLowerCase() === username.toLowerCase());
  if (existing) throw new Error('Username already exists.');
  const { salt, hash } = hashPassword(password);
  const user = {
    id: 'USR-' + genCustId().slice(5),
    username, name, role: role === 'admin' ? 'admin' : 'staff',
    salt, hash, active: true,
    createdAt: new Date().toISOString(), createdBy: app.user.username
  };
  await put('users', user);
  app.audit('user.create', user.id, `Created ${role} "${username}"`);
  return user;
}

export async function deleteUser(app, id) {
  if (app.user.id === id) throw new Error('You cannot delete your own account.');
  await del('users', id);
  app.audit('user.delete', id, 'Removed staff account');
}

export async function setUserActive(app, id, active) {
  const u = await get('users', id);
  if (!u) throw new Error('User not found.');
  u.active = active;
  await put('users', u);
  app.audit('user.update', id, `Set active=${active}`);
}

export async function changePassword(app, id, newPassword) {
  const u = await get('users', id);
  if (!u) throw new Error('User not found.');
  const { salt, hash } = hashPassword(newPassword);
  u.salt = salt; u.hash = hash;
  await put('users', u);
  app.audit('user.password', id, 'Password changed');
}

// ---------------------------------------------------------------------------
// Staff management UI (Admin)
// ---------------------------------------------------------------------------
export async function renderUsers(root, app) {
  const users = await listUsers();
  const me = app.user.id;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1>${t('head.staff')}</h1>
        <div class="sub">Admin-only · manage counter staff accounts and roles</div>
      </div>
      <div class="spacer"></div>
      <button class="btn-med" data-act="addUser">${t('act.addStaff')}</button>
    </div>
    <div class="table-wrap">
      <table class="table">
        <thead><tr>
          <th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Created</th><th></th>
        </tr></thead>
        <tbody>
          ${users.map(u => `
            <tr>
              <td>${escapeHtml(u.name)} ${u.id === me ? '<span class="badge-muted badge-status">you</span>' : ''}</td>
              <td>${escapeHtml(u.username)}</td>
              <td><span class="badge-status ${u.role === 'admin' ? 'badge-available' : 'badge-muted'}">${u.role.toUpperCase()}</span></td>
              <td><span class="badge-status ${u.active ? 'badge-ok' : 'badge-danger'}">${u.active ? 'ACTIVE' : 'DISABLED'}</span></td>
              <td class="text-soft">${fmtDateTime(u.createdAt)}</td>
              <td>
                <div class="btn-row">
                  <button class="btn-ghost" data-act="toggleUser" data-id="${u.id}" data-active="${u.active}">${u.active ? 'Disable' : 'Enable'}</button>
                  <button class="btn-ghost" data-act="pwUser" data-id="${u.id}">Reset PW</button>
                  ${u.id !== me ? `<button class="btn-danger-soft" data-act="delUser" data-id="${u.id}">Delete</button>` : ''}
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  app.bind({
    addUser: async () => openUserModal(app),
    toggleUser: async (el) => {
      const id = el.dataset.id; const active = el.dataset.active !== 'true';
      try { await setUserActive(app, id, active); app.toast('User updated', 'ok'); app.refresh(); }
      catch (e) { app.toast(e.message, 'err'); }
    },
    pwUser: async (el) => {
      const id = el.dataset.id;
      const pw = await app.prompt({ title: 'Reset Password', message: 'Enter a new password (min 4 chars):', inputType: 'password' });
      if (!pw || pw.length < 4) return;
      try { await changePassword(app, id, pw); app.toast('Password updated', 'ok'); }
      catch (e) { app.toast(e.message, 'err'); }
    },
    delUser: async (el) => {
      const id = el.dataset.id;
      const ok = await app.confirm({ title: 'Delete Staff', message: 'Permanently remove this user? This cannot be undone.', danger: true });
      if (!ok) return;
      try { await deleteUser(app, id); app.toast('User deleted', 'ok'); app.refresh(); }
      catch (e) { app.toast(e.message, 'err'); }
    }
  });
}

function openUserModal(app) {
  app.modal({
    title: 'Add Staff Account',
    body: `
      <div class="form-grid">
        <div class="field"><label>Full Name</label><input id="u-name" placeholder="e.g. Ravi Deshmukh"></div>
        <div class="field"><label>Username (login)</label><input id="u-user" placeholder="e.g. ravi"></div>
        <div class="field"><label>Password</label><input id="u-pass" type="password" placeholder="min 4 characters"></div>
        <div class="field"><label>Role</label>
          <select id="u-role"><option value="staff">Staff (Employee)</option><option value="admin">Admin</option></select>
        </div>
      </div>
      <p class="text-soft mt-12" style="font-size:12.5px">Staff can operate the counter, rentals, returns, KYC and reminders — but cannot edit prices, delete records, or view financial P&amp;L.</p>`,
    footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button><button class="btn-med" data-act="saveUser">Create</button>`,
    onOpen: (el) => {
      el.querySelector('[data-act="saveUser"]').addEventListener('click', async () => {
        const name = el.querySelector('#u-name').value.trim();
        const username = el.querySelector('#u-user').value.trim();
        const password = el.querySelector('#u-pass').value;
        const role = el.querySelector('#u-role').value;
        if (!name || !username || password.length < 4) {
          app.toast('Please complete all fields (password ≥ 4 chars).', 'warn'); return;
        }
        try {
          await addStaff(app, { username, name, password, role });
          app.toast('Staff account created', 'ok');
          bootstrap.Modal.getInstance(el).hide();
          app.refresh();
        } catch (e) { app.toast(e.message, 'err'); }
      });
    }
  });
}
