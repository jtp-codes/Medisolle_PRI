// ============================================================================
// Medisolle ERP — app.js  (Lead orchestrator)
// PWA entry: registers the Service Worker, opens the encrypted IndexedDB,
// runs first-time setup / login, enforces RBAC, and routes between modules.
// Provides shared UI + data helpers consumed by every module.
// ============================================================================

import { openDB, getSetting, setSetting, getAll, put } from './db/indexeddb.js';
import * as Auth from './modules/auth.js';
import dashboard from './modules/dashboard.js';
import equipment from './modules/equipment.js';
import customers from './modules/customers.js';
import rentals from './modules/rentals.js';
import alerts from './modules/alerts.js';
import maintenance from './modules/maintenance.js';
import reports from './modules/reports.js';
import settings from './modules/settings.js';
import vendors from './modules/vendors.js';
import { autoBackup, getBackupFolderHandle } from './db/backup.js';
import { icon } from './ui/icons.js';
import { t, toggleLang, getLang } from './ui/i18n.js';

const DEFAULT_SHOP = {
  name: 'MEDISOLLE', tagline: 'Keeping Hopes Alive',
  address: 'Shop No. 7, F Wing, Shree Mangal Murti Complex, Behind Karnataka Bank, Thakurli East, 421201',
  helpline: '+91 9820141131 / +91 9820101131', owners: 'Anil Joseph & Chacko Varghese',
  gstin: '27AAAAA0000A1Z5', upiId: 'medisolle@upi', state: 'Maharashtra', stateCode: '27'
};

// Module registry (id, title, icon, allowed roles, render fn)
const MODULES = {
  dashboard, equipment, customers, rentals, alerts, maintenance, vendors, reports, settings,
  users: { id: 'users', title: 'Staff', icon: 'user-check', roles: ['admin'], render: Auth.renderUsers }
};

const NAV = [
  { section: 'Operations', items: ['dashboard', 'equipment', 'customers', 'rentals', 'alerts', 'maintenance'] },
  { section: 'Admin', items: ['vendors', 'reports', 'users', 'settings'] }
];

// ---------------------------------------------------------------------------
// App namespace
// ---------------------------------------------------------------------------
const App = {
  user: null,
  _encKey: null,
  shop: { ...DEFAULT_SHOP },
  _handlers: {},
  _scanner: null,

  hasPerm(perm) { return Auth.hasPerm(this.user ? this.user.role : null, perm); },
  encKey() { return this._encKey; },
  navigate(route) { location.hash = '#/' + route; },
  refresh() { route(); },

  // --- toast ---
  toast(msg, type = 'info') {
    let host = document.getElementById('toast-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toast-host';
      host.id = 'toast-host';
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = `toast-item ${type}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 3200);
    setTimeout(() => el.remove(), 3600);
  },

  // --- generic modal ---
  modal({ title = '', body = '', footer = '', size = '', scrollable = false, onOpen } = {}) {
    const root = document.getElementById('modal-root');
    const id = 'modal-' + Math.random().toString(36).slice(2);
    const el = document.createElement('div');
    el.className = 'modal fade';
    el.id = id;
    el.tabIndex = -1;
    el.innerHTML = `
      <div class="modal-dialog ${size ? 'modal-' + size : ''} ${scrollable ? 'modal-dialog-scrollable' : ''}">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">${title}</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body ${scrollable ? 'modal-scroll' : ''}">${typeof body === 'string' ? body : ''}</div>
          <div class="modal-footer">${footer}</div>
        </div>
      </div>`;
    root.appendChild(el);
    if (typeof body !== 'string' && body) el.querySelector('.modal-body').appendChild(body);
    const inst = new bootstrap.Modal(el, { backdrop: true, keyboard: true });
    el.addEventListener('hidden.bs.modal', () => { try { inst.dispose(); } catch (e) {} el.remove(); }, { once: true });
    inst.show();
    if (onOpen) setTimeout(() => onOpen(el), 30);
    return { el, close: () => inst.hide() };
  },

  // --- confirm ---
  confirm({ title = 'Confirm', message = '', danger = false } = {}) {
    return new Promise((resolve) => {
      let done = false;
      const m = this.modal({
        title, scrollable: true,
        body: `<p>${message}</p>`,
        footer: `<button class="btn-ghost" data-act="c-cancel">Cancel</button>
                 <button class="${danger ? 'btn-danger-soft' : 'btn-med'}" data-act="c-ok">Confirm</button>`,
        onOpen: (el) => {
          el.querySelector('[data-act="c-ok"]').addEventListener('click', () => { if (!done) { done = true; m.close(); resolve(true); } });
          el.querySelector('[data-act="c-cancel"]').addEventListener('click', () => { if (!done) { done = true; m.close(); resolve(false); } });
        }
      });
    });
  },

  // --- prompt ---
  prompt({ title = 'Input', message = '', inputType = 'text', placeholder = '', value = '' } = {}) {
    return new Promise((resolve) => {
      let done = false;
      const m = this.modal({
        title, scrollable: true,
        body: `<p class="text-soft">${message}</p><input id="p-input" type="${inputType}" class="form-control" placeholder="${placeholder}" value="${value}">`,
        footer: `<button class="btn-ghost" data-act="p-cancel">Cancel</button><button class="btn-med" data-act="p-ok">OK</button>`,
        onOpen: (el) => {
          el.querySelector('#p-input').focus();
          const submit = () => { if (done) return; done = true; const v = el.querySelector('#p-input').value; m.close(); resolve(v); };
          el.querySelector('[data-act="p-ok"]').addEventListener('click', submit);
          el.querySelector('[data-act="p-cancel"]').addEventListener('click', () => { if (!done) { done = true; m.close(); resolve(null); } });
          el.querySelector('#p-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
        }
      });
    });
  },

  // --- action delegation (modules register handlers via app.bind) ---
  bind(map) { Object.assign(this._handlers, map); },

  // --- QR scanner (camera) ---
  scanQR({ title = 'Scan QR', onResult } = {}) {
    const id = 'qr-' + Math.random().toString(36).slice(2);
    const m = this.modal({
      title, scrollable: true, size: 'lg',
      body: `<div id="${id}"></div>`,
      footer: `<button class="btn-ghost" data-bs-dismiss="modal">Cancel</button>`,
      onOpen: (el) => {
        const mount = el.querySelector('#' + id);
        let scanner = null;
        try {
          if (!window.Html5QrcodeScanner) throw new Error('scanner lib missing');
          scanner = new window.Html5QrcodeScanner(id, { fps: 10, qrbox: 260, aspectRatio: 1 }, false);
          this._scanner = scanner;
          scanner.render((text) => {
            try { scanner.clear(); } catch (e) {}
            m.close();
            onResult(text);
          }, () => {});
        } catch (e) {
          mount.innerHTML = `<p class="text-soft">Camera/QR scanner unavailable in this browser. You can still look up assets manually.</p>`;
        }
        el.addEventListener('hidden.bs.modal', () => { try { scanner && scanner.clear(); } catch (e) {} }, { once: true });
      }
    });
  },

  // --- audit log ---
  async audit(action, target, details) {
    if (!this.user) return;
    try {
      await put('audit_logs', {
        id: 'AUD-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        ts: new Date().toISOString(), actor: this.user.username,
        action, target: target || '', details: details || ''
      });
    } catch (e) { /* best effort */ }
  },

  // --- document numbering ---
  async nextDocNo(prefix) {
    const year = new Date().getFullYear();
    const key = 'seq_' + prefix;
    const cur = await getSetting(key, { year, n: 0 });
    const useYear = (cur && cur.year === year) ? cur.n + 1 : 1;
    await setSetting(key, { year, n: useYear });
    return `${prefix}-${year}-${String(useYear).padStart(4, '0')}`;
  },

  // --- WhatsApp deep-link builder (zero-cost, no server) ---
  waLink({ phone = '', message = '' } = {}) {
    const digits = String(phone || '').replace(/\D/g, '').slice(-10);
    const base = 'https://wa.me/91' + digits;
    return message ? base + '?text=' + encodeURIComponent(message) : base;
  },

  // --- auto-backup on critical write (silent only if folder linked) ---
  async autoBackupOnWrite() {
    try {
      const on = await getSetting('autoBackupOnWrite', false);
      if (!on) return;
      const folder = await getBackupFolderHandle();
      if (!folder) return;
      await autoBackup({ silent: true });
      await setSetting('lastBackupAt', new Date().toISOString());
    } catch (e) { /* best effort */ }
  }
};

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
async function boot() {
  // 1. Service worker (offline PWA)
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('./sw.js'); } catch (e) { /* ignore */ }
  }
  // 2. Database
  await openDB();

  // 3. Settings: encryption key (generate if missing), shop, theme
  let key = await getSetting('encKey', null);
  if (!key) { key = window.CryptoJS.lib.WordArray.random(24).toString(); await setSetting('encKey', key); }
  App._encKey = key;
  App.shop = { ...DEFAULT_SHOP, ...(await getSetting('shop', {})) };
  const theme = await getSetting('theme', 'light');
  document.documentElement.setAttribute('data-theme', theme);

  // 4. Startup auto-backup (silent) if a folder is linked
  try {
    const folder = await getBackupFolderHandle();
    if (folder) { await autoBackup({ silent: true }); await setSetting('lastBackupAt', new Date().toISOString()); }
  } catch (e) { /* best effort */ }

  // 5. First-run setup vs login
  const userCount = (await getAll('users')).length;
  if (userCount === 0) showFirstRun();
  else showLogin();

  // global click delegation for [data-act]
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const fn = App._handlers[t.dataset.act];
    if (fn) fn(t, e);
  });

  // best-effort backup on tab hide / unload
  const exitBackup = () => { getBackupFolderHandle().then(f => { if (f) autoBackup({ silent: true }); }).catch(() => {}); };
  window.addEventListener('pagehide', exitBackup);
  window.addEventListener('beforeunload', exitBackup);
}

// ---------------------------------------------------------------------------
// First-run admin setup
// ---------------------------------------------------------------------------
function showFirstRun() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <img src="./assets/img/logo.svg" class="logo" alt="Medisolle">
        <h2>${t('auth.welcome')}</h2>
        <div class="tag">${t('auth.tagline')}</div>
        <div class="form-grid">
          <div class="field"><label>${t('auth.ownerName')}</label><input id="su-name" placeholder="Anil Joseph / Chacko Varghese"></div>
          <div class="field"><label>${t('auth.adminUser')}</label><input id="su-user" placeholder="admin"></div>
          <div class="field"><label>${t('auth.password')}</label><input id="su-pass" type="password" placeholder="min 4 characters"></div>
          <div class="field"><label>${t('auth.confirmPw')}</label><input id="su-pass2" type="password"></div>
        </div>
        <button class="btn-med" id="su-create" style="width:100%;margin-top:16px">${t('auth.createAdmin')}</button>
        <p class="text-soft mt-12" style="font-size:12px">${t('auth.setupNote')}</p>
        <button class="btn-ghost" id="su-lang" style="width:100%;margin-top:8px">${icon('globe', 15)} ${getLang() === 'en' ? 'मराठी' : 'English'}</button>
      </div>
    </div>`;
  document.getElementById('su-create').addEventListener('click', async () => {
    const name = document.getElementById('su-name').value.trim();
    const username = document.getElementById('su-user').value.trim();
    const pw = document.getElementById('su-pass').value;
    const pw2 = document.getElementById('su-pass2').value;
    if (!name || !username) { App.toast('Name and username are required.', 'warn'); return; }
    if (pw.length < 4) { App.toast('Password must be at least 4 characters.', 'warn'); return; }
    if (pw !== pw2) { App.toast('Passwords do not match.', 'warn'); return; }
    await Auth.createFirstAdmin({ username, name, password: pw });
    App.audit('setup', 'system', `First admin created: ${username}`);
    App.toast('Admin account created', 'ok');
    // auto-login
    App.user = { id: 'admin', username, name, role: 'admin' };
    enterApp();
  });
  document.getElementById('su-lang').addEventListener('click', () => { toggleLang(); showFirstRun(); });
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------
function showLogin() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <img src="./assets/img/logo.svg" class="logo" alt="Medisolle">
        <h2>${t('auth.loginTitle')}</h2>
        <div class="tag">${App.shop.name} · ${App.shop.address.split(',').pop().trim()}</div>
        <div class="field" style="margin-top:12px"><label>${t('auth.username')}</label><input id="li-user" placeholder="username"></div>
        <div class="field"><label>${t('auth.password')}</label><input id="li-pass" type="password" placeholder="password"></div>
        <button class="btn-med" id="li-go" style="width:100%;margin-top:14px">${t('auth.signIn')}</button>
        <p class="text-soft mt-12" style="font-size:12px">${t('auth.loginNote')}</p>
        <button class="btn-ghost" id="li-lang" style="width:100%;margin-top:8px">${icon('globe', 15)} ${getLang() === 'en' ? 'मराठी' : 'English'}</button>
      </div>
    </div>`;
  const submit = async () => {
    const username = document.getElementById('li-user').value.trim();
    const pw = document.getElementById('li-pass').value;
    const user = await Auth.login(username, pw);
    if (!user) { App.toast('Invalid username or password.', 'err'); return; }
    App.user = user;
    App.audit('login', user.username, 'Signed in');
    enterApp();
  };
  document.getElementById('li-go').addEventListener('click', submit);
  document.getElementById('li-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  document.getElementById('li-lang').addEventListener('click', () => { toggleLang(); showLogin(); });
}

// ---------------------------------------------------------------------------
// App shell + router
// ---------------------------------------------------------------------------
function enterApp() {
  renderShell();
  if (!location.hash) location.hash = '#/dashboard';
  route();
  window.addEventListener('hashchange', route);
}

function renderShell() {
  const app = document.getElementById('app');
  const user = App.user;
  const roleBadge = user.role === 'admin' ? 'ADMIN' : 'STAFF';
  app.innerHTML = `
    <div class="topbar">
      <div class="brand">
        <img src="./assets/img/icon.svg" alt="Medisolle">
        <div><div class="name">MEDISOLLE</div><div class="tag">${App.shop.tagline}</div></div>
      </div>
      <div class="spacer"></div>
      <button class="icon-btn" id="btn-lang" title="${t('top.lang')}" style="font-size:12px;font-weight:700">${getLang() === 'en' ? 'EN' : 'मरा'}</button>
      <button class="icon-btn" id="btn-theme" title="${t('top.theme')}">${icon('moon', 18)}</button>
      <button class="icon-btn" id="btn-backup" title="${t('top.backup')}">${icon('database', 18)}</button>
      <div class="chip"><span class="role">${roleBadge}</span> ${escapeHtml(user.name)} · @${escapeHtml(user.username)}</div>
      <button class="icon-btn" id="btn-logout" title="${t('top.logout')}">${icon('power', 18)}</button>
    </div>
    <nav class="sidebar" id="sidebar"></nav>
    <main class="main" id="main"></main>
    <nav class="bottomnav" id="bottomnav"></nav>
    <div id="modal-root"></div>
    <div class="toast-host" id="toast-host"></div>`;

  // sidebar
  const sidebar = document.getElementById('sidebar');
  sidebar.innerHTML = NAV.map(group => `
    <div class="nav-section">${t('section.' + group.section.toLowerCase())}</div>
    ${group.items.filter(id => MODULES[id].roles.includes(user.role)).map(id => {
      const m = MODULES[id];
      return `<a class="nav-link" data-route="${id}"><span class="ico">${icon(m.icon, 18)}</span>${t('nav.' + id)}</a>`;
    }).join('')}
    <div class="nav-foot">Medisolle ERP · Local-First<br>v1.0 · 100% offline</div>`).join('');

  // bottom nav (top 5 operational)
  const bottom = document.getElementById('bottomnav');
  const mobileIds = ['dashboard', 'equipment', 'rentals', 'alerts', 'customers'].filter(id => MODULES[id].roles.includes(user.role));
  bottom.innerHTML = mobileIds.map(id => {
    const m = MODULES[id];
    return `<a data-route="${id}"><span class="ico">${icon(m.icon, 19)}</span>${t('nav.' + id).split(' ')[0]}</a>`;
  }).join('');

  // nav clicks
  document.querySelectorAll('[data-route]').forEach(a => {
    a.addEventListener('click', () => { location.hash = '#/' + a.dataset.route; });
  });

  // topbar actions
  document.getElementById('btn-lang').addEventListener('click', () => {
    const next = toggleLang();
    App.toast(next === 'mr' ? 'भाषा: मराठी' : 'Language: English', 'ok');
    if (App.user) enterApp(); else showLogin();
  });
  document.getElementById('btn-logout').addEventListener('click', async () => {
    const ok = await App.confirm({ title: 'Logout', message: 'Log out of the counter session? (Your data stays on this device.)' });
    if (!ok) return;
    App.audit('logout', user.username, 'Signed out');
    App.user = null;
    location.hash = '';
    showLogin();
  });
  document.getElementById('btn-theme').addEventListener('click', async () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    await setSetting('theme', next);
  });
  document.getElementById('btn-backup').addEventListener('click', async () => {
    const res = await autoBackup({ silent: false });
    await setSetting('lastBackupAt', new Date().toISOString());
    App.toast('Backup saved (' + (res.method || 'download') + ')', 'ok');
  });
}

async function route() {
  if (!App.user) return;
  const hash = location.hash.replace('#/', '') || 'dashboard';
  const mod = MODULES[hash] || MODULES.dashboard;
  // RBAC gate
  if (!mod.roles.includes(App.user.role)) { location.hash = '#/dashboard'; return; }

  // highlight nav
  document.querySelectorAll('.nav-link, .bottomnav a').forEach(a =>
    a.classList.toggle('active', a.dataset.route === mod.id));

  const main = document.getElementById('main');
  if (!main) return;
  main.innerHTML = `<div class="empty-state"><div class="big">${icon('clock', 44)}</div>Loading…</div>`;
  try {
    await mod.render(main, App);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="empty-state"><div class="big">${icon('alert-triangle', 44)}</div>Failed to load module.<br><small>${escapeHtml(e.message)}</small></div>`;
  }
}

// tiny local escape for shell strings
function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

boot();
