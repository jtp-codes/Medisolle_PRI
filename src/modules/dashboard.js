// ============================================================================
// Medisolle ERP — dashboard.js
// Executive Dashboard (Admin) / Counter Overview (Employee).
// Numerical KPIs + Chart.js analytics. Financials & profit are Admin-only;
// Employees see operational KPIs only (costs/margins hidden by RBAC).
// ============================================================================

import { getAll } from '../db/indexeddb.js';
import { formatINR, formatNum, daysUntil, fmtDate, escapeHtml } from '../utils/formatters.js';
import { icon } from '../ui/icons.js';
import { t } from '../ui/i18n.js';

let charts = [];
function clearCharts() {
  charts.forEach(c => { try { c.destroy(); } catch (e) {} });
  charts = [];
}

export default {
  id: 'dashboard',
  title: 'Dashboard',
  icon: 'chart',
  roles: ['admin', 'staff'],

  async render(root, app) {
    clearCharts();
    const isAdmin = app.hasPerm('viewFinancials');
    const [equipment, rentals, customers] = await Promise.all([
      getAll('equipment'), getAll('rentals'), getAll('customers')
    ]);

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const active = rentals.filter(r => r.status === 'active' || r.status === 'overdue');
    const available = equipment.filter(e => e.status === 'available').length;
    const rented = equipment.filter(e => e.status === 'rented').length;
    const maint = equipment.filter(e => e.status === 'maintenance').length;
    const nowTs = Date.now();
    const serviceDue = equipment.filter(e => {
      const d = e.lastServiced ? new Date(e.lastServiced).getTime() : 0;
      const age = d ? (nowTs - d) / 86400000 : Infinity;
      return age > 90;
    }).length;

    const nearing = active.filter(r => { const d = daysUntil(r.endDate); return d >= 0 && d <= 3; }).length;
    const overdue = active.filter(r => daysUntil(r.endDate) < 0).length;

    const depositsHeld = active.reduce((s, r) => s + (Number(r.depositPaid) || 0), 0);
    const monthlyRevenue = rentals
      .filter(r => new Date(r.createdAt) >= monthStart)
      .reduce((s, r) => s + (Number(r.total) || 0) - (Number(r.depositPaid) || 0), 0);

    // KPI cards
    const kpis = [
      { label: t('kpi.activeRentals'), value: formatNum(active.length), cls: 'blue', icon: 'receipt' },
      { label: t('kpi.availableStock'), value: formatNum(available), cls: 'teal', icon: 'package' },
      { label: t('kpi.nearingDue'), value: formatNum(nearing), cls: 'warn', icon: 'clock' },
      { label: t('kpi.overdue'), value: formatNum(overdue), cls: 'danger', icon: 'alert-triangle' },
      { label: t('kpi.deposits'), value: formatINR(depositsHeld), cls: 'ok', icon: 'lock' }
    ];
    if (isAdmin) {
      kpis.splice(2, 0, { label: t('kpi.revenue'), value: formatINR(monthlyRevenue), cls: 'blue', icon: 'banknote' });
      kpis.push({ label: t('kpi.serviceDue'), value: formatNum(serviceDue), cls: serviceDue ? 'warn' : 'ok', icon: 'wrench' });
    }

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${isAdmin ? t('dash.adminTitle') : t('dash.staffTitle')}</h1>
          <div class="sub">${escapeHtml(app.shop.name)} · ${fmtDate(now)} · ${isAdmin ? 'Full access' : 'Operational view (financials hidden)'}</div>
        </div>
        <div class="spacer"></div>
        <button class="btn-ghost" data-act="refreshDash">${icon('refresh', 15)} ${t('dash.refresh')}</button>
      </div>
      <div class="kpi-grid">
        ${kpis.map(k => `
          <div class="kpi ${k.cls}">
            <div class="bar"></div>
            <div class="label">${icon(k.icon, 15)} ${k.label}</div>
            <div class="value tabular">${k.value}</div>
          </div>`).join('')}
      </div>

      ${isAdmin ? adminChartsHtml(equipment, rentals) : staffChartsHtml(available, rented, maint)}

      <div class="card mt-20">
        <h3 style="margin:0 0 10px">${t('dash.quickActions')}</h3>
        <div class="btn-row">
          <button class="btn-med" data-act="goRentals">${t('dash.newRental')}</button>
          <button class="btn-ghost" data-act="goAlerts">${icon('bell', 15)} ${t('dash.alertCenter')} (${nearing + overdue})</button>
          <button class="btn-ghost" data-act="goEquipment">${icon('wrench', 15)} ${t('dash.equipment')}</button>
          <button class="btn-ghost" data-act="goCustomers">${icon('users', 15)} ${t('dash.customers')}</button>
        </div>
      </div>`;

    app.bind({
      refreshDash: () => app.refresh(),
      goRentals: () => app.navigate('rentals'),
      goAlerts: () => app.navigate('alerts'),
      goEquipment: () => app.navigate('equipment'),
      goCustomers: () => app.navigate('customers')
    });

    // Charts
    try {
      if (isAdmin) {
        renderRevenueByCategory(equipment, rentals);
        renderFleetDonut(available, rented, maint);
        renderRoi(equipment, rentals);
      } else {
        renderFleetDonut(available, rented, maint);
      }
    } catch (e) {
      console.error('Chart error', e);
    }
  }
};

// ---------------------------------------------------------------------------
function adminChartsHtml(equipment, rentals) {
  return `
    <div class="row-flex mt-20" style="align-items:stretch">
      <div class="card" style="flex:2; min-width:280px">
        <h3 style="margin:0 0 8px">Revenue by Category</h3>
        <div class="scroll-x"><canvas id="chartRevenue" height="120"></canvas></div>
      </div>
      <div class="card" style="flex:1; min-width:240px">
        <h3 style="margin:0 0 8px">Fleet Utilization</h3>
        <canvas id="chartFleet" height="200"></canvas>
      </div>
    </div>
    <div class="card mt-16">
      <h3 style="margin:0 0 8px">Asset ROI / Payback Tracker</h3>
      <div class="scroll-x"><canvas id="chartRoi" height="120"></canvas></div>
      <div id="roiNote" class="text-soft mt-8" style="font-size:12.5px"></div>
    </div>`;
}

function staffChartsHtml(available, rented, maint) {
  return `
    <div class="card mt-20">
      <h3 style="margin:0 0 8px">Fleet Utilization</h3>
      <div style="max-width:320px"><canvas id="chartFleet" height="220"></canvas></div>
      <p class="text-soft mt-8" style="font-size:12.5px">Available: ${available} · On Rent: ${rented} · Maintenance: ${maint}</p>
    </div>`;
}

// ---------------------------------------------------------------------------
function catMap(equipment) {
  const m = new Map();
  equipment.forEach(e => m.set(e.id, e));
  return m;
}
function catNameMap(equipment, categories) {
  const byId = new Map((categories || []).map(c => [c.id, c.name]));
  const m = new Map();
  equipment.forEach(e => m.set(e.id, e.categoryId ? (byId.get(e.categoryId) || 'Uncategorized') : 'Uncategorized'));
  return m;
}

async function renderRevenueByCategory(equipment, rentals) {
  const cats = await getAll('categories');
  const eqCat = catNameMap(equipment, cats);
  const rev = new Map();
  rentals.forEach(r => {
    (r.items || []).forEach(it => {
      const eq = equipment.find(e => e.id === it.equipmentId);
      const cat = eqCat.get(it.equipmentId) || 'Uncategorized';
      rev.set(cat, (rev.get(cat) || 0) + (Number(it.amount) || 0));
    });
  });
  const labels = [...rev.keys()];
  const data = labels.map(l => Math.round(rev.get(l)));
  const ctx = document.getElementById('chartRevenue');
  if (!ctx) return;
  charts.push(new window.Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Taxable Revenue (₹)', data, backgroundColor: '#0052CC', borderRadius: 6 }] },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { ticks: { callback: v => '₹' + formatNum(v) } } } }
  }));
}

function renderFleetDonut(available, rented, maint) {
  const ctx = document.getElementById('chartFleet');
  if (!ctx) return;
  charts.push(new window.Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Available', 'On Rent', 'Maintenance'],
      datasets: [{ data: [available, rented, maint], backgroundColor: ['#10B981', '#F59E0B', '#003BA3'], borderWidth: 2, borderColor: '#fff' }]
    },
    options: { responsive: true, cutout: '62%', plugins: { legend: { position: 'bottom' } } }
  }));
}

async function renderRoi(equipment, rentals) {
  const withCost = equipment.filter(e => Number(e.acquisitionCost) > 0);
  const note = document.getElementById('roiNote');
  if (!withCost.length) {
    if (note) note.textContent = 'Add acquisition costs to equipment records to unlock Asset ROI / Payback analytics.';
    return;
  }
  const earned = new Map();
  rentals.forEach(r => {
    const rev = (Number(r.total) || 0) - (Number(r.depositPaid) || 0);
    (r.items || []).forEach(it => {
      if (it.equipmentId) earned.set(it.equipmentId, (earned.get(it.equipmentId) || 0) + rev / (r.items.length || 1));
    });
  });
  const rows = withCost.map(e => ({
    name: e.name,
    roi: Math.round((earned.get(e.id) || 0) / Number(e.acquisitionCost) * 100)
  })).sort((a, b) => b.roi - a.roi).slice(0, 8);
  const ctx = document.getElementById('chartRoi');
  if (!ctx) return;
  charts.push(new window.Chart(ctx, {
    type: 'bar',
    data: { labels: rows.map(r => r.name), datasets: [{ label: 'ROI % (earned ÷ cost)', data: rows.map(r => r.roi), backgroundColor: '#00A896', borderRadius: 6 }] },
    options: { indexAxis: 'y', responsive: true, plugins: { legend: { display: false } } }
  }));
  if (note) note.textContent = `Based on ${withCost.length} assets with acquisition cost on record. ROI = cumulative billed revenue ÷ acquisition cost.`;
}
