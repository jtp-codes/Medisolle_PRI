// ============================================================================
// Medisolle ERP — i18n.js
// One-tap language switch (EN / मराठी) — Rentipa-style, but for Maharashtra.
// Dictionary-based with English fallback: any key missing from the active
// language renders the English string, so partial coverage never breaks UI.
// Preference lives in localStorage (UI-only, never customer data).
// ============================================================================

const STRINGS = {
  en: {
    // --- chrome / nav ---
    'section.operations': 'Operations',
    'section.admin': 'Admin',
    'nav.dashboard': 'Dashboard',
    'nav.equipment': 'Equipment',
    'nav.customers': 'Customers',
    'nav.rentals': 'Rental Desk',
    'nav.alerts': 'Alert Center',
    'nav.maintenance': 'Maintenance',
    'nav.vendors': 'Vendor Hub',
    'nav.reports': 'Reports & Audit',
    'nav.users': 'Staff',
    'nav.settings': 'Settings & Backup',
    'top.logout': 'Logout',
    'top.backup': 'Backup & Exit',
    'top.theme': 'Toggle theme',
    'top.lang': 'Switch language',

    // --- auth ---
    'auth.welcome': 'Welcome to Medisolle ERP',
    'auth.tagline': 'Local-first · Zero cloud · Create the owner Admin account to begin.',
    'auth.ownerName': 'Owner Name',
    'auth.adminUser': 'Admin Username',
    'auth.password': 'Password',
    'auth.confirmPw': 'Confirm Password',
    'auth.createAdmin': 'Create Admin & Enter',
    'auth.setupNote': 'After setup you can import a legacy Excel register from Settings ▸ Legacy Importer. Nothing is sent to any server.',
    'auth.loginTitle': 'Medisolle ERP Login',
    'auth.username': 'Username',
    'auth.signIn': 'Sign In',
    'auth.loginNote': 'Your credentials are verified locally (SHA-256). Data never leaves this device.',

    // --- dashboard ---
    'dash.adminTitle': 'Executive Dashboard',
    'dash.staffTitle': 'Counter Overview',
    'dash.refresh': 'Refresh',
    'kpi.activeRentals': 'Active Rentals',
    'kpi.availableStock': 'Available Stock',
    'kpi.nearingDue': 'Nearing Due (72h)',
    'kpi.overdue': 'Critical Overdue',
    'kpi.deposits': 'Refundable Deposits Held',
    'kpi.revenue': 'Monthly Revenue',
    'kpi.serviceDue': 'Service Due (90d)',
    'dash.newRental': '+ New Rental',
    'dash.alertCenter': 'Alert Center',
    'dash.equipment': 'Equipment',
    'dash.customers': 'Customers',
    'dash.quickActions': 'Quick Actions',

    // --- module heads ---
    'head.equipment': 'Equipment & Categories',
    'head.customers': 'Customer CRM & KYC Vault',
    'head.rentals': 'Rental Desk',
    'head.alerts': 'Operations Alert Center',
    'head.maintenance': 'Maintenance & Sanitization',
    'head.vendors': 'Vendor Hub',
    'head.reports': 'Reports, GST & Audit',
    'head.settings': 'Settings & Backup',
    'head.staff': 'Staff & User Management',

    // --- common actions ---
    'act.addCustomer': '+ Add Customer',
    'act.addEquipment': '+ Add Equipment',
    'act.addVendor': '+ Add Vendor',
    'act.newRental': '+ New Rental',
    'act.save': 'Save',
    'act.cancel': 'Cancel',
    'act.close': 'Close',
    'act.delete': 'Delete',
    'act.edit': 'Edit',
    'act.view': 'View',
    'act.refresh': 'Refresh',
    'act.addStaff': '+ Add Staff',
    'act.search': 'Search',
    'act.open': 'Open',
    'act.return': 'Return',
    'act.docs': 'Documents',

    // --- misc ---
    'msg.loading': 'Loading…',
    'msg.noOverdue': 'No overdue rentals.',
    'msg.noDue72': 'Nothing due in the next 72 hours.',
    'lang.en': 'English',
    'lang.mr': 'मराठी'
  },

  mr: {
    // --- chrome / nav ---
    'section.operations': 'कामकाज',
    'section.admin': 'प्रशासन',
    'nav.dashboard': 'डॅशबोर्ड',
    'nav.equipment': 'उपकरणे',
    'nav.customers': 'ग्राहक',
    'nav.rentals': 'रेंटल डेस्क',
    'nav.alerts': 'सूचना केंद्र',
    'nav.maintenance': 'देखभाल',
    'nav.vendors': 'विक्रेता हब',
    'nav.reports': 'अहवाल व ऑडिट',
    'nav.users': 'कर्मचारी',
    'nav.settings': 'सेटिंग्ज व बॅकअप',
    'top.logout': 'लॉगआउट',
    'top.backup': 'बॅकअप करून बाहेर',
    'top.theme': 'थीम बदला',
    'top.lang': 'भाषा बदला',

    // --- auth ---
    'auth.welcome': 'मेडिसॉल ERP मध्ये आपले स्वागत',
    'auth.tagline': 'स्थानिक-प्रथम · शून्य क्लाउड · सुरुवातीसाठी मालक ऍडमिन खाते तयार करा.',
    'auth.ownerName': 'मालकाचे नाव',
    'auth.adminUser': 'ऍडमिन वापरकर्ता नाव',
    'auth.password': 'पासवर्ड',
    'auth.confirmPw': 'पासवर्ड पुष्टी करा',
    'auth.createAdmin': 'ऍडमिन तयार करा आणि प्रवेश करा',
    'auth.setupNote': 'सेटअपनंतर तुम्ही सेटिंग्ज ▸ लेगेसी इम्पोर्टरमधून जुने एक्सेल रजिस्टर इम्पोर्ट करू शकता. कोणताही डेटा सर्व्हरवर पाठवला जात नाही.',
    'auth.loginTitle': 'मेडिसॉल ERP लॉगिन',
    'auth.username': 'वापरकर्ता नाव',
    'auth.signIn': 'प्रवेश करा',
    'auth.loginNote': 'तुम्ही क्रेडेन्शियल स्थानिकरित्या (SHA-256) पडताळले जातात. डेटा या डिव्हाइसमधून बाहेर जात नाही.',

    // --- dashboard ---
    'dash.adminTitle': 'कार्यकारी डॅशबोर्ड',
    'dash.staffTitle': 'काउंटर आढावा',
    'dash.refresh': 'रिफ्रेश',
    'kpi.activeRentals': 'सक्रिय भाडे',
    'kpi.availableStock': 'उपलब्ध साठा',
    'kpi.nearingDue': 'लवकरच देय (72 तास)',
    'kpi.overdue': 'गंभीर उशिरा',
    'kpi.deposits': 'परतावणीय डिपॉझिट',
    'kpi.revenue': 'मासिक उत्पन्न',
    'kpi.serviceDue': 'सेवेसाठी देय (90 दिवस)',
    'dash.newRental': '+ नवीन भाडे',
    'dash.alertCenter': 'सूचना केंद्र',
    'dash.equipment': 'उपकरणे',
    'dash.customers': 'ग्राहक',
    'dash.quickActions': 'जलद क्रिया',

    // --- module heads ---
    'head.equipment': 'उपकरणे व श्रेण्या',
    'head.customers': 'ग्राहक CRM व KYC खानी',
    'head.rentals': 'रेंटल डेस्क',
    'head.alerts': 'ऑपरेशन्स सूचना केंद्र',
    'head.maintenance': 'देखभाल व सॅनिटायझेशन',
    'head.vendors': 'विक्रेता हब',
    'head.reports': 'अहवाल, GST व ऑडिट',
    'head.settings': 'सेटिंग्ज व बॅकअप',
    'head.staff': 'कर्मचारी व वापरकर्ता व्यवस्थापन',

    // --- common actions ---
    'act.addCustomer': '+ ग्राहक जोडा',
    'act.addEquipment': '+ उपकरण जोडा',
    'act.addVendor': '+ विक्रेता जोडा',
    'act.newRental': '+ नवीन भाडे',
    'act.save': 'जतन करा',
    'act.cancel': 'रद्द करा',
    'act.close': 'बंद करा',
    'act.delete': 'हटवा',
    'act.edit': 'संपादित करा',
    'act.view': 'पहा',
    'act.refresh': 'रिफ्रेश',
    'act.addStaff': '+ कर्मचारी जोडा',
    'act.search': 'शोधा',
    'act.open': 'उघडा',
    'act.return': 'परत',
    'act.docs': 'कागदपत्रे',

    // --- misc ---
    'msg.loading': 'लोड होत आहे…',
    'msg.noOverdue': 'कोणतेही उशिरा भाडे नाही.',
    'msg.noDue72': 'पुढील 72 तासांत काहीही देय नाही.',
    'lang.en': 'English',
    'lang.mr': 'मराठी'
  }
};

let lang = 'en';
try {
  const saved = localStorage.getItem('medisolle_lang');
  if (saved && STRINGS[saved]) lang = saved;
} catch (e) { /* private mode — default EN */ }

/** Translate a key; falls back to English, then to the key itself. */
export function t(key) {
  return (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
}

export function getLang() { return lang; }

export function setLang(l) {
  if (!STRINGS[l]) return;
  lang = l;
  try { localStorage.setItem('medisolle_lang', l); } catch (e) { /* ignore */ }
}

/** Toggle EN ↔ MR and return the new language. */
export function toggleLang() {
  const next = lang === 'en' ? 'mr' : 'en';
  setLang(next);
  return next;
}

export default { t, getLang, setLang, toggleLang };
