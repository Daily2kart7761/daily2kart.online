/**
 * ============================================================================
 * js/api.js — SHARED 3s AUTO-SYNC ENGINE + CASHFREE PG SESSIONS + ACCOUNTING (V6.20.98v1 - DOUBLE LOCK)
 * ============================================================================
 */

(function () {
  const CFG = window.POS_CONFIG || {};
  const K = CFG.STORAGE_KEYS;

  let syncTimer = null;
  let isSyncing = false;
  let hasPulledFromCloud = false;
  let pulledRolesMap = {};
  let onStateUpdatedCallback = null;
  let onSyncStatusChangeCallback = null;
  let currentSyncRole = 'syncAll';

  function isCloudPullComplete(role) {
    if (!hasCloudEndpoint()) return true;
    const r = String(role || currentSyncRole || 'syncAll');
    return Boolean(hasPulledFromCloud && (pulledRolesMap[r] || pulledRolesMap.syncAdmin || pulledRolesMap.syncAll));
  }

  function resetPullLock() {
    hasPulledFromCloud = false;
    pulledRolesMap = {};
  }

  function getAuthTokenKeyForPortal(portal) {
    const p = String(portal || '').toLowerCase();
    if (p === 'admin' || p === 'syncadmin' || p === 'syncall') return K.AUTH_TOKEN_ADMIN || 'cc_erp_auth_token_admin_v6';
    if (p === 'delivery' || p === 'syncdelivery' || p === 'rider') return K.AUTH_TOKEN_DELIVERY || 'cc_erp_auth_token_delivery_v6';
    if (p === 'staff' || p === 'syncstaff') return K.AUTH_TOKEN_STAFF || 'cc_erp_auth_token_staff_v6';
    if (p === 'buyer' || p === 'syncbuyer') return K.AUTH_TOKEN_BUYER || 'cc_erp_auth_token_buyer_v6';
    return K.AUTH_TOKEN_ADMIN || 'cc_erp_auth_token_admin_v6';
  }

  function setAuthToken(portal, token) {
    const k = getAuthTokenKeyForPortal(portal);
    if (token) sessionStorage.setItem(k, String(token).trim());
    else sessionStorage.removeItem(k);
  }

  function getAuthToken(portal) {
    const k = getAuthTokenKeyForPortal(portal || currentSyncRole);
    return String(sessionStorage.getItem(k) || '').trim();
  }

  function clearAuthToken(portal) {
    sessionStorage.removeItem(getAuthTokenKeyForPortal(portal || currentSyncRole));
  }

  function getActiveAuthTokenForPost(action) {
    if (['adminLogin', 'riderLogin', 'staffLogin', 'buyerLogin', 'getLottieJson'].includes(action)) return '';
    // Priority: current portal token, falling back to admin token if present
    const curTok = getAuthToken(currentSyncRole);
    if (curTok) return curTok;
    return getAuthToken('admin') || getAuthToken('delivery') || getAuthToken('staff') || getAuthToken('buyer') || '';
  }

  function isDotLottiePath(rawUrl) {
    const clean = String(rawUrl || '').trim().split('?')[0].toLowerCase();
    return clean.endsWith('.lottie');
  }

  function isLocalAssetPath(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!clean) return false;
    if (/^(\.\/|\/)?assets\//i.test(clean)) return true;
    if (!/^https?:\/\//i.test(clean) && /\.(json|lottie)(\?.*)?$/i.test(clean)) return true;
    try {
      if (/^https?:\/\//i.test(clean) && window.location && clean.startsWith(window.location.origin)) return true;
    } catch (_) {}
    return false;
  }

  function buildEncodedAssetUrl(rawUrl, bustCache = true) {
    const clean = String(rawUrl || '').trim();
    if (!clean) return '';
    const encoded = encodeURI(clean);
    if (!bustCache) return encoded;
    const sep = encoded.includes('?') ? '&' : '?';
    return `${encoded}${sep}v=62098v1`;
  }

  async function probeLocalAssetExists(rawUrl) {
    const url = buildEncodedAssetUrl(rawUrl, true);
    if (!url) return false;
    try {
      const res = await fetch(url, { method: 'GET', cache: 'no-cache' });
      if (!res.ok) return false;
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      // Guard against Netlify SPA fallback returning index.html with 200 OK for missing files!
      if (ct.includes('text/html')) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  async function fetchLottieJson(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!clean) return { ok: false, error: 'Empty Lottie URL' };

    // 1. Direct .lottie (dotLottie) static asset path (instant load!)
    if (isDotLottiePath(clean)) {
      if (isLocalAssetPath(clean)) {
        const exists = await probeLocalAssetExists(clean);
        if (!exists) return { ok: false, error: `File not found in assets/: ${clean}` };
      }
      return { ok: true, format: 'dotlottie', src: buildEncodedAssetUrl(clean, true) };
    }

    // 2. Direct Local assets/*.json (instant ~30ms fetch, bypasses Apps Script proxy!)
    if (isLocalAssetPath(clean)) {
      try {
        const res = await fetch(buildEncodedAssetUrl(clean, true), { method: 'GET', cache: 'no-cache' });
        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || ct.includes('text/html')) {
          return { ok: false, error: `Local JSON not found: ${clean}` };
        }
        const parsed = await res.json();
        if (parsed && typeof parsed === 'object' && parsed.layers) {
          return { ok: true, format: 'json', lottie: parsed };
        }
        return { ok: false, error: 'Invalid Lottie JSON structure in ' + clean };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }

    // 3. Google Drive / External .json via 6-hour localStorage cache + Apps Script Proxy
    const cacheKey = (K.LOTTIE_CACHE || 'cc_erp_lottie_json_cache_v6') + '_' + clean.slice(-36);
    try {
      const cachedRaw = localStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cObj = JSON.parse(cachedRaw);
        if (cObj && cObj.lottie && (Date.now() - Number(cObj.savedAt || 0)) < 6 * 60 * 60 * 1000) {
          return { ok: true, format: 'json', lottie: cObj.lottie, cached: true };
        }
      }
    } catch (_) {}

    if (hasCloudEndpoint()) {
      try {
        const u = `${getGasUrl()}?action=getLottieJson&url=${encodeURIComponent(clean)}&_t=${Date.now()}`;
        const res = await fetch(u, { method: 'GET', cache: 'no-store' });
        const json = await res.json();
        if (json && json.ok && json.lottie) {
          try { localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), lottie: json.lottie })); } catch (_) {}
          return { ok: true, format: 'json', lottie: json.lottie };
        }
        return { ok: false, error: (json && json.error) || 'Could not load Drive Lottie JSON' };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    return { ok: false, error: 'Google Apps Script URL required for Drive Lottie proxy' };
  }

  function getGasUrl() {
    const defUrl = (CFG.DEFAULT_GAS_URL || '').trim();
    const saved = (localStorage.getItem(K.CUSTOM_GAS_URL) || '').trim();
    const lastDef = (localStorage.getItem('cc_erp_last_default_gas_v6') || '').trim();
    if (defUrl && defUrl !== lastDef) {
      localStorage.setItem('cc_erp_last_default_gas_v6', defUrl);
      if (saved && saved !== defUrl) {
        localStorage.setItem(K.CUSTOM_GAS_URL, defUrl);
        return defUrl;
      }
    }
    if (saved !== '') return saved;
    return defUrl;
  }

  function setGasUrl(url) {
    const cleanNext = String(url || '').trim();
    const prev = (localStorage.getItem(K.CUSTOM_GAS_URL) || '').trim();
    localStorage.setItem(K.CUSTOM_GAS_URL, cleanNext);
    if (cleanNext !== prev) {
      resetPullLock();
      saveOfflineOutbox([]);
    }
  }

  function getSheetUrl() {
    const saved = localStorage.getItem(K.CUSTOM_SHEET_URL);
    if (saved !== null && saved.trim() !== '') return saved.trim();
    return (CFG.DEFAULT_SHEET_URL || 'https://docs.google.com/spreadsheets').trim();
  }

  function setSheetUrl(url) {
    localStorage.setItem(K.CUSTOM_SHEET_URL, String(url || '').trim());
  }

  function ensureLocalDefaults() {
    const now = new Date().toISOString();
    const today = getLocalISODate(0);

    if (!localStorage.getItem(K.ADMINS)) {
      localStorage.setItem(K.ADMINS, JSON.stringify([
        { id: 'ADM-1', name: 'Main Owner', role: 'Owner', hasPin: true, active: true, updatedAt: now },
        { id: 'ADM-2', name: 'Counter Staff', role: 'Cashier', hasPin: true, active: true, updatedAt: now }
      ]));
    }

    if (!localStorage.getItem(K.CATEGORIES)) {
      localStorage.setItem(K.CATEGORIES, JSON.stringify([
        { id: 'cat-hot', name: 'Hot Beverages', emoji: '☕', order: 1, visible: true, updatedAt: now },
        { id: 'cat-cold', name: 'Cold Beverages', emoji: '🧊', order: 2, visible: true, updatedAt: now },
        { id: 'cat-snacks', name: 'Snacks & Momos', emoji: '🥟', order: 3, visible: true, updatedAt: now },
        { id: 'cat-bakery', name: 'Bakery & Sweets', emoji: '🥐', order: 4, visible: true, updatedAt: now }
      ]));
    }

    if (!localStorage.getItem(K.ITEMS)) {
      localStorage.setItem(K.ITEMS, JSON.stringify([
        { id: 'itm-1', name: 'Adrak Masala Chai', categoryId: 'cat-hot', price: 30, desc: 'Freshly brewed Assam tea with crushed ginger & cardamom', tag: 'Bestseller', stock: 'in_stock', icon: '☕', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-2', name: 'Filter Kaapi', categoryId: 'cat-hot', price: 45, desc: 'Traditional South Indian frothy decoction coffee', tag: 'Veg', stock: 'in_stock', icon: '🫖', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-3', name: 'Classic Cold Coffee', categoryId: 'cat-cold', price: 85, desc: 'Thick blended espresso with chilled milk & cocoa dust', tag: 'Bestseller', stock: 'in_stock', icon: '🥤', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-4', name: 'Nimbu Masala Soda', categoryId: 'cat-cold', price: 50, desc: 'Zesty lime fizz with roasted cumin & black salt', tag: 'Veg', stock: 'low_stock', icon: '🍋', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-5', name: 'Punjabi Aloo Samosa (2 pcs)', categoryId: 'cat-snacks', price: 40, desc: 'Crispy golden pastry stuffed with spiced potatoes & peas', tag: 'Bestseller', stock: 'in_stock', icon: '🥠', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-6', name: 'Veg Steamed Momos (6 pcs)', categoryId: 'cat-snacks', price: 75, desc: 'Delicate dumplings served with fiery red garlic chutney', tag: 'Spicy', stock: 'in_stock', icon: '🥟', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-7', name: 'Chicken Tikka Momos (6 pcs)', categoryId: 'cat-snacks', price: 95, desc: 'Juicy charred chicken filling with smoky tandoori dip', tag: 'Non-Veg', stock: 'in_stock', icon: '🍗', updatedAt: now, updatedBy: 'System' },
        { id: 'itm-8', name: 'Walnut Fudge Brownie', categoryId: 'cat-bakery', price: 75, desc: 'Warm dark chocolate brownie topped with roasted walnuts', tag: 'Bestseller', stock: 'in_stock', icon: '🍫', updatedAt: now, updatedBy: 'System' }
      ]));
    }

    if (!localStorage.getItem(K.LEDGERS)) {
      localStorage.setItem(K.LEDGERS, JSON.stringify([
        { id: 'LDG-1', name: 'Milk, Tea & Raw Materials', accountType: 'Expense', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-2', name: 'Shop Rent & Electricity', accountType: 'Expense', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-3', name: 'Packaging & Consumables', accountType: 'Expense', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-4', name: 'Counter & B2B Sales Income', accountType: 'Income', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-5', name: 'Cash & Bank Balance', accountType: 'Asset', openingBalance: 5000, createdAt: now, updatedAt: now },
        { id: 'LDG-6', name: 'Kitchen Equipment', accountType: 'Asset', openingBalance: 25000, createdAt: now, updatedAt: now },
        { id: 'LDG-7', name: 'Vendor Payables & Dues', accountType: 'Liability', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-8', name: 'Sundry Debtors (COD Receivable)', accountType: 'Asset', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-9', name: 'Staff Salary Paid', accountType: 'Expense', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-10', name: 'Others Income', accountType: 'Income', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-11', name: 'Others Expenses', accountType: 'Expense', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-12', name: 'Input GST (CGST/SGST/IGST)', accountType: 'Asset', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-13', name: 'Owner Capital A/c', accountType: 'Capital', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-14', name: 'Output GST Payable', accountType: 'Liability', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-15', name: 'Customer Wallet Liability', accountType: 'Liability', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-16', name: 'Promotional / Cashback Expense', accountType: 'Expense', openingBalance: 0, createdAt: now, updatedAt: now },
        { id: 'LDG-17', name: 'Customer Order Hold / Advance', accountType: 'Liability', openingBalance: 0, createdAt: now, updatedAt: now }
      ]));
    }

    if (!localStorage.getItem(K.ACCOUNTING_ENTRIES)) {
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify([
        {
          id: 'VCH-1001',
          date: today,
          voucherNo: 'JV-101',
          ledgerId: 'LDG-1',
          ledgerName: 'Milk, Tea & Raw Materials',
          accountType: 'Expense',
          entrySide: 'Dr',
          amount: 850,
          paymentMode: 'Cash',
          narration: 'Morning fresh milk & tea leaves purchase',
          createdBy: 'Main Owner',
          updatedAt: now
        }
      ]));
    }

    if (!localStorage.getItem(K.SUPPLIERS)) {
      localStorage.setItem(K.SUPPLIERS, JSON.stringify([
        { id: 'SUP-1', name: 'Nandini Fresh Dairy', phone: '9876500101', category: 'Milk & Dairy', balanceDue: 0, updatedAt: now },
        { id: 'SUP-2', name: 'Assam Gold Tea Traders', phone: '9876500102', category: 'Tea & Spices', balanceDue: 0, updatedAt: now },
        { id: 'SUP-3', name: 'Metro Eco Packaging', phone: '9876500103', category: 'Cups & Boxes', balanceDue: 0, updatedAt: now }
      ]));
    }

    if (!localStorage.getItem(K.INVENTORY)) {
      localStorage.setItem(K.INVENTORY, JSON.stringify([
        { id: 'INV-1', name: 'Full Cream Milk', unit: 'Liters', currentStock: 18, minStock: 10, unitCost: 62, supplierId: 'SUP-1', supplierName: 'Nandini Fresh Dairy', updatedAt: now },
        { id: 'INV-2', name: 'Assam CTC Tea Leaves', unit: 'Kg', currentStock: 6, minStock: 3, unitCost: 380, supplierId: 'SUP-2', supplierName: 'Assam Gold Tea Traders', updatedAt: now },
        { id: 'INV-3', name: 'Kulhad / Paper Cups (150ml)', unit: 'Pcs', currentStock: 140, minStock: 200, unitCost: 1.5, supplierId: 'SUP-3', supplierName: 'Metro Eco Packaging', updatedAt: now },
        { id: 'INV-4', name: 'Takeaway Food Boxes', unit: 'Pcs', currentStock: 85, minStock: 50, unitCost: 4.5, supplierId: 'SUP-3', supplierName: 'Metro Eco Packaging', updatedAt: now }
      ]));
    }

    if (!localStorage.getItem(K.CASH_CLOSINGS)) {
      localStorage.setItem(K.CASH_CLOSINGS, JSON.stringify([]));
    }

    if (K.SUPPORT_TICKETS && !localStorage.getItem(K.SUPPORT_TICKETS)) {
      localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify([]));
    }

    if (!localStorage.getItem(K.DELIVERY_RIDERS)) {
      localStorage.setItem(K.DELIVERY_RIDERS, JSON.stringify([
        { id: 'RDR-1', name: 'Deepak Delivery', phone: '9876511101', vehicle: 'Bike', active: true, updatedAt: now },
        { id: 'RDR-2', name: 'Suresh Rider', phone: '9876511102', vehicle: 'Scooter', active: true, updatedAt: now }
      ]));
    }

    if (!localStorage.getItem(K.SETTINGS)) {
      localStorage.setItem(K.SETTINGS, JSON.stringify({
        next_token_num: 103,
        wait_settings: { estimate: '10–15 mins', highRush: false },
        delivery_config: {
          feeAmount: 25,
          freeAboveAmount: 299,
          packagingAmount: 25,
          stages: ['Waiting for Pickup', 'Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'],
          etaPresets: ['5 min', '10 min', '15 min', 'Arriving Now']
        },
        buyer_payment_methods: {
          upi: true,
          cash: true
        },
        payment_gateway_config: {
          enabled: true,
          provider: 'Cashfree',
          mode: 'Live',
          merchantId: '890403b7b32bf08b6a35629cd9304098',
          checkoutUrl: 'https://cfpe.me/nirmalkumarparida',
          buttonLabel: 'PAY ONLINE',
          ...(CFG.PAYMENT_GATEWAY || {})
        },
        pinned_notice: { active: true, text: 'Fresh batch of hot samosas & steamed momos ready now! UPI & Cash accepted.', tone: 'Info' },
        upi_config: { upiId: 'daily2kart@upi', payeeName: 'DAILY2KART' },
        buyer_theme: { preset: 'fresh_emerald', headerColor: '#064e3b', primaryColor: '#059669', accentColor: '#f59e0b', bgColor: '#f8faf9' },
        report_email: { email: '', enabled: false },
        coupons: [
          { code: 'WELCOME10', type: 'percent', value: 10, active: true },
          { code: 'CHAI20', type: 'flat', value: 20, active: true }
        ],
        item_ratings: {},
        admin_header_cms: {
          erpTitle: 'DAILY2KART ERP',
          logoUrl: ''
        },
        signature_pairings: [
          {
            id: 'pair-1',
            title: '☕ + 🥠 Chai & Samosa',
            itemIds: ['itm-1', 'itm-5'],
            comboPrice: 65,
            active: true
          },
          {
            id: 'pair-2',
            title: '🥤 + 🍫 Cold Coffee & Brownie',
            itemIds: ['itm-3', 'itm-8'],
            comboPrice: 150,
            active: true
          }
        ],
        header_cms: {
          cafeName: 'DAILY2KART',
          tagline: 'Fresh Chai, Crisp Snacks & Warm Bakes',
          logoUrl: '',
          banners: [
            {
              id: 'bnr-1',
              title: 'Evening Chai & Samosa Combo @ ₹65',
              subtitle: 'Freshly brewed ginger cardamom chai with 2 crispy samosas',
              imageUrl: '',
              active: true
            }
          ]
        },
        buyer_home_feeds: [
          {
            id: 'feed-1',
            platform: 'YouTube Shorts',
            badge: '🔥 Evening Offer',
            title: 'Outlet Discount & Evening Combo Reel',
            caption: 'Freshly brewed tea & crispy snacks — special outlet discount live now!',
            posterUrl: '',
            reelUrl: 'https://www.youtube.com/shorts/',
            active: true
          },
          {
            id: 'feed-2',
            platform: 'Instagram Reel',
            badge: '⚡ Daily Deal',
            title: 'Behind the Counter • DAILY2KART',
            caption: 'Watch how your order is packed fresh & fast on DAILY2KART.',
            posterUrl: '',
            reelUrl: 'https://www.instagram.com/reels/',
            active: true
          }
        ],
        footer_cms: {
          locationText: 'Station Road, Main Market, Near City Square',
          mapLink: 'https://maps.google.com',
          phone: '+91 98765 43210',
          whatsapp: '+91 98765 43210',
          email: 'hello@daily2kart.online',
          hours: '8:00 AM – 10:30 PM (Daily)',
          returnPolicy: 'Freshly prepared food and beverages cannot be returned once served. If an item is damaged, spilled in transit, or incorrect, please notify our counter within 15 minutes for a free replacement or instant refund.',
          termsConditions: 'All prices are inclusive of applicable taxes. Takeaway orders carry a nominal 5% eco-packaging charge. Token numbers are called sequentially at the pickup counter.',
          deliveryPolicy: 'Local delivery is available within 3 km for orders above ₹149. Estimated delivery time is 25–40 minutes depending on kitchen rush and traffic.'
        }
      }));
    }

    if (!localStorage.getItem(K.ORDERS)) {
      localStorage.setItem(K.ORDERS, JSON.stringify([
        {
          id: 'ORD-1001',
          token: 101,
          source: 'Online',
          date: today,
          time: '10:15 AM',
          mode: 'Dine-In',
          items: [
            { itemId: 'itm-1', name: 'Adrak Masala Chai', price: 30, qty: 2 },
            { itemId: 'itm-5', name: 'Punjabi Aloo Samosa (2 pcs)', price: 40, qty: 1 }
          ],
          totalQty: 3,
          subtotal: 100,
          packagingFee: 0,
          deliveryFee: 0,
          discountAmount: 0,
          couponCode: '',
          totalAmount: 100,
          paymentMethod: 'UPI',
          status: 'Preparing',
          note: 'Less sugar in 1 chai',
          buyerName: 'Rahul',
          buyerPhone: '9876543210',
          accountType: 'Public',
          gstin: '',
          businessName: '',
          address: '',
          tableNo: 'Table 3',
          cancelReason: '',
          pinned: false,
          processedBy: '',
          updatedAt: now
        }
      ]));
    }

    if (K.STAFF_MEMBERS && !localStorage.getItem(K.STAFF_MEMBERS)) {
      localStorage.setItem(K.STAFF_MEMBERS, JSON.stringify([
        { id: 'STF-101', name: 'Nirmal Kumar Parida', phone: '7205417761', role: 'Accountant', pin: '2026', monthlySalary: 18000, pfEnabled: false, pfPercent: 12, esiEnabled: false, esiPercent: 0.75, ledgerId: 'LDG-9', active: true, joinedDate: today, updatedAt: now },
        { id: 'STF-102', name: 'Counter Helper', phone: '9876500201', role: 'Counter Staff', pin: '1234', monthlySalary: 12000, pfEnabled: false, pfPercent: 12, esiEnabled: false, esiPercent: 0.75, ledgerId: 'LDG-9', active: true, joinedDate: today, updatedAt: now }
      ]));
    }
    if (K.STAFF_ATTENDANCE && !localStorage.getItem(K.STAFF_ATTENDANCE)) {
      localStorage.setItem(K.STAFF_ATTENDANCE, JSON.stringify([]));
    }
    if (K.STAFF_PAYROLL && !localStorage.getItem(K.STAFF_PAYROLL)) {
      localStorage.setItem(K.STAFF_PAYROLL, JSON.stringify([]));
    }

    if (localStorage.getItem(K.AUTO_SYNC_ENABLED) === null) {
      localStorage.setItem(K.AUTO_SYNC_ENABLED, 'true');
    }
  }

  const AWAITING_PAYMENT_MAX_MS = 6 * 60 * 60 * 1000;
  const SUPPORT_AUTOCLOSE_MAX_MS = 12 * 60 * 60 * 1000;

  function expireStaleSupportTicketsLocal(ticketsList) {
    if (!Array.isArray(ticketsList) || !ticketsList.length) return [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let changed = false;
    const updated = ticketsList.map(t => {
      if (t && t.status === 'Replied' && t.lastReplyBy === 'Admin' && t.adminRepliedAt) {
        const dt = new Date(t.adminRepliedAt);
        if (!isNaN(dt.getTime()) && (nowMs - dt.getTime()) >= SUPPORT_AUTOCLOSE_MAX_MS) {
          changed = true;
          return { ...t, status: 'Closed', closedAt: t.closedAt || nowIso, updatedAt: nowIso };
        }
      }
      return t;
    });
    if (changed && K.SUPPORT_TICKETS) {
      try { localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(updated)); } catch (_) {}
    }
    return updated;
  }

  function expireStaleAwaitingOrdersLocal(ordersList) {
    if (!Array.isArray(ordersList) || !ordersList.length) return [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let changed = false;
    const updated = ordersList.map(o => {
      if (o && o.status === 'Awaiting Payment') {
        let ts = 0;
        if (o.updatedAt) {
          const d = new Date(o.updatedAt);
          if (!isNaN(d.getTime())) ts = d.getTime();
        }
        if (!ts && o.date) {
          const d2 = new Date(`${o.date} ${o.time || '00:00:00'}`);
          if (!isNaN(d2.getTime())) ts = d2.getTime();
        }
        if (ts > 0 && (nowMs - ts) >= AWAITING_PAYMENT_MAX_MS) {
          changed = true;
          return {
            ...o,
            status: 'Cancelled',
            cancelReason: o.cancelReason || 'Auto-cancelled: Payment not completed within 6 hours',
            updatedAt: nowIso
          };
        }
      }
      return o;
    });
    if (changed) {
      try { localStorage.setItem(K.ORDERS, JSON.stringify(updated)); } catch (_) {}
    }
    return updated;
  }

  function getState() {
    ensureLocalDefaults();
    const rawSettings = JSON.parse(localStorage.getItem(K.SETTINGS) || '{}');
    if (!Array.isArray(rawSettings.coupons)) {
      rawSettings.coupons = [
        { code: 'WELCOME10', type: 'percent', value: 10, active: true },
        { code: 'CHAI20', type: 'flat', value: 20, active: true }
      ];
    }
    if (!rawSettings.item_ratings || typeof rawSettings.item_ratings !== 'object') {
      rawSettings.item_ratings = {};
    }
    return {
      categories: JSON.parse(localStorage.getItem(K.CATEGORIES) || '[]'),
      items: JSON.parse(localStorage.getItem(K.ITEMS) || '[]'),
      orders: expireStaleAwaitingOrdersLocal(JSON.parse(localStorage.getItem(K.ORDERS) || '[]')),
      publicOrderStatus: JSON.parse(localStorage.getItem(K.PUBLIC_ORDER_STATUS || 'cc_erp_public_order_status_v6') || '[]'),
      admins: (() => {
        try {
          const parsed = JSON.parse(localStorage.getItem(K.ADMINS) || '[]');
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (_) {}
        return [{ id: 'ADM-1', name: 'Main Owner', role: 'Owner', hasPin: true, active: true }];
      })(),
      ledgers: (() => {
        const rawL = JSON.parse(localStorage.getItem(K.LEDGERS) || '[]');
        const rawE = JSON.parse(localStorage.getItem(K.ACCOUNTING_ENTRIES) || '[]');
        const tmp = { ledgers: rawL, accountingEntries: rawE };
        return recalculateAllLedgerClosingBalancesLocal(tmp);
      })(),
      accountingEntries: JSON.parse(localStorage.getItem(K.ACCOUNTING_ENTRIES) || '[]'),
      inventory: JSON.parse(localStorage.getItem(K.INVENTORY) || '[]'),
      suppliers: JSON.parse(localStorage.getItem(K.SUPPLIERS) || '[]'),
      cashClosings: JSON.parse(localStorage.getItem(K.CASH_CLOSINGS) || '[]'),
      deliveryRiders: JSON.parse(localStorage.getItem(K.DELIVERY_RIDERS) || '[]'),
      staffMembers: JSON.parse((K.STAFF_MEMBERS && localStorage.getItem(K.STAFF_MEMBERS)) || '[]'),
      staffAttendance: JSON.parse((K.STAFF_ATTENDANCE && localStorage.getItem(K.STAFF_ATTENDANCE)) || '[]'),
      staffPayroll: JSON.parse((K.STAFF_PAYROLL && localStorage.getItem(K.STAFF_PAYROLL)) || '[]'),
      supportTickets: expireStaleSupportTicketsLocal(JSON.parse((K.SUPPORT_TICKETS && localStorage.getItem(K.SUPPORT_TICKETS)) || '[]')),
      buyers: JSON.parse(localStorage.getItem('cc_erp_admin_buyers_list_v6') || '[]'),
      walletTransactions: JSON.parse(localStorage.getItem(K.WALLET_TRANSACTIONS || 'cc_erp_wallet_txns_v6') || '[]'),
      settings: {
        delivery_config: {
          feeAmount: 25,
          freeAboveAmount: 299,
          packagingAmount: 25,
          stages: ['Waiting for Pickup', 'Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'],
          etaPresets: ['5 min', '10 min', '15 min', 'Arriving Now']
        },
        ...rawSettings,
        payment_gateway_config: {
          enabled: true,
          provider: 'Cashfree',
          mode: 'Live',
          merchantId: '890403b7b32bf08b6a35629cd9304098',
          checkoutUrl: 'https://cfpe.me/nirmalkumarparida',
          buttonLabel: 'PAY ONLINE',
          ...(CFG.PAYMENT_GATEWAY || {}),
          ...(rawSettings.payment_gateway_config && typeof rawSettings.payment_gateway_config === 'object' ? rawSettings.payment_gateway_config : {})
        },
        buyer_payment_methods: {
          upi: true,
          cash: rawSettings.buyer_payment_methods ? rawSettings.buyer_payment_methods.cash !== false : true
        }
      }
    };
  }

  function saveLocalState(partial) {
    if (Array.isArray(partial.categories)) {
      localStorage.setItem(K.CATEGORIES, JSON.stringify(partial.categories.map(c => ({
        ...c, id: String(c.id).trim(), order: Number(c.order) || 1, visible: c.visible === true || String(c.visible).toLowerCase() === 'true'
      }))));
    }
    if (Array.isArray(partial.items)) {
      localStorage.setItem(K.ITEMS, JSON.stringify(partial.items.map(i => {
        let vars = [];
        if (Array.isArray(i.variants)) vars = i.variants;
        else if (typeof i.variants_json === 'string' && i.variants_json.trim()) {
          try { vars = JSON.parse(i.variants_json); } catch (_) { vars = []; }
        }
        return {
          ...i,
          id: String(i.id).trim(),
          categoryId: String(i.categoryId).trim(),
          price: Number(i.price) || 0,
          variants: Array.isArray(vars) ? vars : []
        };
      })));
    }
    if (Array.isArray(partial.publicOrderStatus)) {
      try { localStorage.setItem(K.PUBLIC_ORDER_STATUS || 'cc_erp_public_order_status_v6', JSON.stringify(partial.publicOrderStatus)); } catch (_) {}
    }
    if (partial.buyerProfile && typeof partial.buyerProfile === 'object') {
      try {
        const db = JSON.parse(localStorage.getItem(K.BUYERS_DB) || '{}');
        const p10 = String(partial.buyerProfile.phone || '').replace(/\D/g, '').slice(-10);
        if (p10) {
          db[p10] = Object.assign({}, db[p10] || {}, partial.buyerProfile);
          localStorage.setItem(K.BUYERS_DB, JSON.stringify(db));
        }
      } catch (_) {}
    }
    if (Array.isArray(partial.buyers)) {
      try { localStorage.setItem('cc_erp_admin_buyers_list_v6', JSON.stringify(partial.buyers)); } catch (_) {}
    }
    if (Array.isArray(partial.walletTransactions)) {
      try { localStorage.setItem(K.WALLET_TRANSACTIONS || 'cc_erp_wallet_txns_v6', JSON.stringify(partial.walletTransactions)); } catch (_) {}
    }
    if (Array.isArray(partial.orders)) {
      let existingLocalOrders = [];
      try {
        existingLocalOrders = JSON.parse(localStorage.getItem(K.ORDERS) || '[]');
      } catch (_) { existingLocalOrders = []; }
      const incomingById = new Map();
      partial.orders.forEach(o => {
        if (o && o.id) incomingById.set(String(o.id).trim(), o);
      });
      const nowMs = Date.now();
      (Array.isArray(existingLocalOrders) ? existingLocalOrders : []).forEach(lo => {
        if (!lo || !lo.id) return;
        const lid = String(lo.id).trim();
        if (!incomingById.has(lid)) {
          const ts = lo.updatedAt ? new Date(lo.updatedAt).getTime() : 0;
          // Preserve newly created local orders within the last 2 minutes if sheet row is still syncing
          if (ts > 0 && (nowMs - ts) < 120000) {
            incomingById.set(lid, lo);
          }
        }
      });
      const mergedOrders = Array.from(incomingById.values());
      localStorage.setItem(K.ORDERS, JSON.stringify(expireStaleAwaitingOrdersLocal(mergedOrders)));
    }
    if (Array.isArray(partial.admins) && partial.admins.length > 0) {
      const normAdmins = partial.admins.map((a, idx) => {
        const rawPin = a.pin !== undefined && a.pin !== null ? a.pin : (a.PIN !== undefined && a.PIN !== null ? a.PIN : '');
        const cleanPin = String(rawPin).replace(/\.0$/, '').trim();
        const actRaw = a.active !== undefined ? a.active : a.Active;
        const isAct = actRaw === true || actRaw === 1 || ['true', '1', 'yes', 'active'].includes(String(actRaw ?? '').trim().toLowerCase());
        return {
          id: String(a.id || a.id_admin || ('ADM-' + (idx + 1))).trim(),
          name: String(a.name || a.Name || 'Admin').trim(),
          role: String(a.role || a.Role || 'Owner').trim(),
          pin: cleanPin,
          active: isAct,
          updatedAt: a.updatedAt || a.date || new Date().toISOString()
        };
      });
      localStorage.setItem(K.ADMINS, JSON.stringify(normAdmins));
    }
    if (Array.isArray(partial.ledgers)) {
      localStorage.setItem(K.LEDGERS, JSON.stringify(partial.ledgers.map(l => ({
        ...l, id: String(l.id).trim(), name: String(l.name || '').trim(), accountType: l.accountType || 'Expense', openingBalance: Number(l.openingBalance) || 0
      }))));
    }
    if (Array.isArray(partial.accountingEntries)) {
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(partial.accountingEntries.map(e => ({
        ...e, id: String(e.id).trim(), ledgerId: String(e.ledgerId || '').trim(), amount: Number(e.amount) || 0, entrySide: e.entrySide === 'Cr' ? 'Cr' : 'Dr'
      }))));
    }
    if (Array.isArray(partial.inventory)) {
      localStorage.setItem(K.INVENTORY, JSON.stringify(partial.inventory.map(inv => ({
        ...inv,
        id: String(inv.id).trim(),
        name: String(inv.name || '').trim(),
        unit: String(inv.unit || 'Kg').trim(),
        currentStock: Number(inv.currentStock) || 0,
        minStock: Number(inv.minStock) || 0,
        unitCost: Number(inv.unitCost) || 0
      }))));
    }
    if (Array.isArray(partial.suppliers)) {
      localStorage.setItem(K.SUPPLIERS, JSON.stringify(partial.suppliers.map(sup => ({
        ...sup,
        id: String(sup.id).trim(),
        name: String(sup.name || '').trim(),
        phone: String(sup.phone || '').trim(),
        category: String(sup.category || 'General').trim(),
        balanceDue: Number(sup.balanceDue) || 0
      }))));
    }
    if (Array.isArray(partial.cashClosings)) {
      localStorage.setItem(K.CASH_CLOSINGS, JSON.stringify(partial.cashClosings));
    }
    if (Array.isArray(partial.supportTickets) && K.SUPPORT_TICKETS) {
      const existingLocal = JSON.parse(localStorage.getItem(K.SUPPORT_TICKETS) || '[]');
      const incoming = partial.supportTickets.map(t => ({
        ...t,
        id: String(t.id || '').trim(),
        messages: Array.isArray(t.messages) ? t.messages : (typeof t.messagesJson === 'string' ? (() => { try { return JSON.parse(t.messagesJson); } catch (_) { return []; } })() : [])
      }));
      const byId = new Map();
      existingLocal.forEach(t => { if (t && t.id) byId.set(String(t.id).trim(), t); });
      incoming.forEach(t => {
        if (!t || !t.id) return;
        const tid = String(t.id).trim();
        const prev = byId.get(tid);
        if (!prev || String(t.updatedAt || '') >= String(prev.updatedAt || '')) {
          byId.set(tid, t);
        }
      });
      localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(expireStaleSupportTicketsLocal(Array.from(byId.values()))));
    }
    if (Array.isArray(partial.staffMembers) && K.STAFF_MEMBERS) {
      localStorage.setItem(K.STAFF_MEMBERS, JSON.stringify(partial.staffMembers));
    }
    if (Array.isArray(partial.staffAttendance) && K.STAFF_ATTENDANCE) {
      localStorage.setItem(K.STAFF_ATTENDANCE, JSON.stringify(partial.staffAttendance));
    }
    if (Array.isArray(partial.staffPayroll) && K.STAFF_PAYROLL) {
      localStorage.setItem(K.STAFF_PAYROLL, JSON.stringify(partial.staffPayroll));
    }
    if (Array.isArray(partial.deliveryRiders)) {
      localStorage.setItem(K.DELIVERY_RIDERS, JSON.stringify(partial.deliveryRiders.map(r => ({
        ...r,
        id: String(r.id || '').trim(),
        name: String(r.name || '').trim(),
        phone: String(r.phone || '').trim(),
        vehicle: String(r.vehicle || 'Bike').trim(),
        active: r.active === true || String(r.active).toLowerCase() === 'true',
        codReceivable: Number(r.codReceivable || 0)
      }))));
    }
    if (partial.settings && typeof partial.settings === 'object' && Object.keys(partial.settings).length > 0) {
      const currentSettings = JSON.parse(localStorage.getItem(K.SETTINGS) || '{}');
      const mergedSettings = { ...currentSettings, ...partial.settings };
      if (Array.isArray(partial.cashBankAccounts) && partial.cashBankAccounts.length > 0) {
        mergedSettings.cash_bank_accounts = partial.cashBankAccounts;
      }
      localStorage.setItem(K.SETTINGS, JSON.stringify(mergedSettings));
      if (mergedSettings.buyer_theme) {
        try { localStorage.setItem(K.BUYER_THEME_CACHE || 'cc_erp_buyer_theme_cache_v6', JSON.stringify(mergedSettings.buyer_theme)); } catch (_) {}
      }
    } else if (Array.isArray(partial.cashBankAccounts) && partial.cashBankAccounts.length > 0) {
      const currentSettings = JSON.parse(localStorage.getItem(K.SETTINGS) || '{}');
      currentSettings.cash_bank_accounts = partial.cashBankAccounts;
      localStorage.setItem(K.SETTINGS, JSON.stringify(currentSettings));
    }
  }

  function resetDemoData() {
    [K.CATEGORIES, K.ITEMS, K.ORDERS, K.ADMINS, K.LEDGERS, K.ACCOUNTING_ENTRIES, K.INVENTORY, K.SUPPLIERS, K.CASH_CLOSINGS, K.DELIVERY_RIDERS, K.SUPPORT_TICKETS, K.SETTINGS].filter(Boolean).forEach(k => localStorage.removeItem(k));
    ensureLocalDefaults();
    if (typeof onStateUpdatedCallback === 'function') {
      onStateUpdatedCallback(getState(), { source: 'reset' });
    }
  }


  const OFFLINE_OUTBOX_KEY = 'cc_erp_offline_outbox_v6';

  function getOfflineOutbox() {
    try {
      const parsed = JSON.parse(localStorage.getItem(OFFLINE_OUTBOX_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }

  function saveOfflineOutbox(list) {
    try {
      localStorage.setItem(OFFLINE_OUTBOX_KEY, JSON.stringify((list || []).slice(-40)));
    } catch (_) {}
  }

  function enqueueOfflineMutation(action, payload) {
    if (!action || ['createPaymentSession', 'verifyPaymentSession', 'reconcileAwaitingPayments', 'testCashfreeConnection', 'sendBuyerResetOtp', 'verifyBuyerResetOtp', 'cleanupLegacyCodDuplicates', 'adminLogin', 'riderLogin', 'staffLogin', 'buyerLogin', 'getLottieJson', 'generateOrderBillPdf', 'testTelegramAlert', 'refundOrderToWallet', 'issueWalletCashback', 'toggleBuyerWalletStatus', 'expireWalletCashbackNow'].includes(action)) {
      return;
    }
    const q = getOfflineOutbox();
    q.push({
      id: 'OBX-' + Date.now() + '-' + Math.floor(Math.random() * 999),
      action,
      payload,
      queuedAt: new Date().toISOString()
    });
    saveOfflineOutbox(q);
  }

  let isFlushingOutbox = false;
  async function flushOfflineOutbox() {
    if (isFlushingOutbox || !hasCloudEndpoint()) return;
    if ((currentSyncRole === 'syncAdmin' || currentSyncRole === 'syncAll') && !hasPulledFromCloud) return;
    const q = getOfflineOutbox();
    if (!q.length) return;
    isFlushingOutbox = true;
    try {
      const remaining = [];
      for (let i = 0; i < q.length; i++) {
        const item = q[i];
        try {
          const res = await fetch(getGasUrl(), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: item.action, authToken: getActiveAuthTokenForPost(item.action), ...(item.payload || {}) })
          });
          const json = await res.json();
          if (!json || !json.ok) {
            remaining.push(item);
          }
        } catch (_) {
          remaining.push(item);
        }
      }
      saveOfflineOutbox(remaining);
    } finally {
      isFlushingOutbox = false;
    }
  }

  function getOfflineOutboxCount() {
    return getOfflineOutbox().length;
  }

  function hasCloudEndpoint() {
    const u = getGasUrl();
    return Boolean(u && u.startsWith('http'));
  }

  function emitSyncStatus(status, detail = '') {
    if (typeof onSyncStatusChangeCallback === 'function') {
      onSyncStatusChangeCallback(status, detail);
    }
  }

  async function pullFromCloud(role = 'syncAll') {
    if (!hasCloudEndpoint()) {
      const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      localStorage.setItem(K.LAST_SYNC_TIME, t);
      emitSyncStatus('local', 'Local Mode');
      if (typeof onStateUpdatedCallback === 'function') onStateUpdatedCallback(getState(), { source: 'local' });
      return getState();
    }

    if (isSyncing) return getState();
    isSyncing = true;
    try { await flushOfflineOutbox(); } catch (_) {}
    emitSyncStatus('syncing', 'Syncing...');

    try {
      const prevOrders = getState().orders;
      const tok = getAuthToken(role);
      if ((role === 'syncAdmin' || role === 'syncAll' || role === 'syncDelivery') && !tok) {
        emitSyncStatus('locked', 'Login Required');
        return getState();
      }
      const url = `${getGasUrl()}?action=${encodeURIComponent(role)}${tok ? '&token=' + encodeURIComponent(tok) : ''}&_t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET', cache: 'no-store' });
      const json = await res.json();

      if (json && json.authRequired) {
        clearAuthToken(role);
        emitSyncStatus('auth_required', 'Session Expired');
        if (typeof onStateUpdatedCallback === 'function') {
          onStateUpdatedCallback(getState(), { source: 'auth_required', role });
        }
        return getState();
      }
      if (!json.ok) throw new Error(json.error || 'Pull failed');

      const beforeSnap = JSON.stringify(getState());
      saveLocalState(json.data || {});
      hasPulledFromCloud = true;
      pulledRolesMap[String(role || currentSyncRole || 'syncAll')] = true;
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      localStorage.setItem(K.LAST_SYNC_TIME, timeStr);
      emitSyncStatus('synced', `Sheet Synced`);

      const newState = getState();
      const afterSnap = JSON.stringify(newState);
      const newPendingCount = newState.orders.filter(o => o.status === 'Pending').length;
      const oldPendingCount = prevOrders.filter(o => o.status === 'Pending').length;

      if (typeof onStateUpdatedCallback === 'function') {
        onStateUpdatedCallback(newState, {
          source: 'cloud',
          hasNewPendingOrder: newPendingCount > oldPendingCount
        });
      }
      return newState;
    } catch (err) {
      console.warn('[POS Sync Pull Warning]:', err.message);
      emitSyncStatus('offline', 'Offline Cache');
      return getState();
    } finally {
      isSyncing = false;
    }
  }

  const PRE_PULL_ALLOWED_ACTIONS = [
    'adminLogin', 'riderLogin', 'staffLogin', 'buyerLogin',
    'sendBuyerResetOtp', 'verifyBuyerResetOtp', 'getLottieJson',
    'testCashfreeConnection', 'createPaymentSession', 'verifyPaymentSession',
    'reconcileAwaitingPayments', 'createOrder', 'rateItem', 'upsertBuyer'
  ];

  async function pushMutation(action, payload = {}) {
    if (
      hasCloudEndpoint() &&
      (currentSyncRole === 'syncAdmin' || currentSyncRole === 'syncAll') &&
      !hasPulledFromCloud &&
      !PRE_PULL_ALLOWED_ACTIONS.includes(action)
    ) {
      console.warn('[Double Lock] Blocked premature push before initial Pull:', action);
      return {
        ok: false,
        blocked: true,
        error: '🔒 Push blocked: Pehle Google Sheet se Pull complete hone dein.'
      };
    }
    emitSyncStatus('syncing', 'Syncing...');
    const localResult = applyOptimisticLocalMutation(action, payload);
    if (typeof onStateUpdatedCallback === 'function') {
      onStateUpdatedCallback(getState(), { source: 'optimistic' });
    }

    if (!hasCloudEndpoint()) {
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      localStorage.setItem(K.LAST_SYNC_TIME, timeStr);
      emitSyncStatus('local', 'Local Mode');
      return { ok: true, result: localResult };
    }

    try {
      const res = await fetch(getGasUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, authToken: getActiveAuthTokenForPost(action), ...payload })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Push failed');

      if (action === 'addAccountingEntry' && json.result && json.result.voucherNo && localResult && localResult.voucherNo && json.result.voucherNo !== localResult.voucherNo) {
        const stAcc = getState();
        stAcc.accountingEntries = stAcc.accountingEntries.map(e =>
          String(e.voucherNo || '') === String(localResult.voucherNo) ? Object.assign({}, e, { voucherNo: json.result.voucherNo }) : e
        );
        localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(stAcc.accountingEntries));
      }

      if (action === 'saveStaffMember' && json.result) {
        const st = getState();
        const sIdx = st.staffMembers.findIndex(x => String(x.id) === String(json.result.id));
        if (sIdx !== -1) {
          st.staffMembers[sIdx] = json.result;
          localStorage.setItem(K.STAFF_MEMBERS, JSON.stringify(st.staffMembers));
        }
      }

      if (action === 'createPaymentSession' && json.result && json.result.ok && json.result.cfOrderId && payload && payload.orderId) {
        const stCf = getState();
        const oIdx = stCf.orders.findIndex(o => String(o.id) === String(payload.orderId));
        if (oIdx !== -1) {
          stCf.orders[oIdx].cfOrderId = String(json.result.cfOrderId).trim();
          localStorage.setItem(K.ORDERS, JSON.stringify(stCf.orders));
        }
      }

      if (action === 'verifyPaymentSession' && json.result && json.result.verified) {
        const stVer = getState();
        const targetOid = String(json.result.orderId || (payload && payload.orderId) || '').trim();
        const targetCf = String(json.result.cfOrderId || (payload && payload.cfOrderId) || '').trim();
        const oIdx = stVer.orders.findIndex(o => (targetOid && String(o.id) === targetOid) || (targetCf && String(o.cfOrderId || '') === targetCf));
        if (oIdx !== -1) {
          if (stVer.orders[oIdx].status === 'Awaiting Payment') {
            stVer.orders[oIdx].status = json.result.status || 'Pending';
          }
          if (json.result.utrNo) stVer.orders[oIdx].utrNo = String(json.result.utrNo).trim();
          if (targetCf) stVer.orders[oIdx].cfOrderId = targetCf;
          stVer.orders[oIdx].updatedAt = new Date().toISOString();
          localStorage.setItem(K.ORDERS, JSON.stringify(stVer.orders));
        }
      }

      if (action === 'createOrder' && json.result) {
        const st = getState();
        const idx = st.orders.findIndex(o =>
          (localResult && String(o.id) === String(localResult.id)) ||
          (payload.order && payload.order.clientRequestId && o.clientRequestId === payload.order.clientRequestId)
        );
        if (idx !== -1) {
          st.orders[idx] = json.result;
        } else if (!st.orders.some(o => String(o.id) === String(json.result.id))) {
          st.orders.push(json.result);
        }
        const tokNum = Number(json.result.token || 0);
        if (tokNum >= Number(st.settings.next_token_num || 101)) {
          st.settings.next_token_num = tokNum + 1;
        }
        const mOrd = String(json.result.id || '').match(/^ORD-(\d+)$/i);
        if (mOrd && Number(mOrd[1]) >= Number(st.settings.next_order_num || 1001)) {
          st.settings.next_order_num = Number(mOrd[1]) + 1;
        }
        localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
        localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      }

      if (['createSupportTicket', 'replySupportTicket', 'resolveSupportTicket', 'reopenSupportTicket'].includes(action) && json.result && K.SUPPORT_TICKETS) {
        const st = getState();
        const tid = String(json.result.id || (localResult && localResult.id) || '').trim();
        const idx = st.supportTickets.findIndex(t => String(t.id).trim() === tid);
        if (idx !== -1) st.supportTickets[idx] = json.result;
        else st.supportTickets.unshift(json.result);
        localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(st.supportTickets));
      }

      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      localStorage.setItem(K.LAST_SYNC_TIME, timeStr);
      emitSyncStatus('synced', `Sheet Synced`);
      if (typeof onStateUpdatedCallback === 'function') {
        onStateUpdatedCallback(getState(), { source: 'cloud-push' });
      }
      return json;
    } catch (err) {
      const msgLower = String((err && err.message) || '').toLowerCase();
      if (msgLower.includes('lock timeout')) {
        setTimeout(() => {
          fetch(getGasUrl(), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action, authToken: getActiveAuthTokenForPost(action), ...payload })
          }).then(() => pullFromCloud(currentSyncRole || 'syncBuyer')).catch(() => {});
        }, 1200);
        emitSyncStatus('synced', 'Sheet Synced');
        return { ok: true, queuedRetry: true, result: localResult };
      }
      const isAuthOrValidation = ['adminLogin', 'riderLogin', 'staffLogin', 'buyerLogin', 'generateOrderBillPdf', 'testTelegramAlert', 'cleanupLegacyCodDuplicates', 'reverseAccountingVoucher', 'saveAdmin', 'saveDeliveryRider', 'refundOrderToWallet', 'issueWalletCashback', 'toggleBuyerWalletStatus', 'expireWalletCashbackNow', 'addAccountingEntry'].includes(action) ||
        msgLower.includes('unauthorized') || msgLower.includes('duplicate utr') || msgLower.includes('golden check') || msgLower.includes('locked') || msgLower.includes('invalid') || msgLower.includes('passcode');
      if (isAuthOrValidation) {
        emitSyncStatus('synced', 'Sheet Synced');
        return { ok: false, error: err.message || 'Request rejected by server', result: localResult };
      }
      enqueueOfflineMutation(action, payload);
      console.warn('[POS Push Queued Offline]:', err.message);
      emitSyncStatus('offline', 'Queued Offline');
      return { ok: false, offline: true, queuedOutbox: true, error: err.message, result: localResult };
    }
  }


  function pushMutationBackground(action, payload = {}) {
    const localResult = applyOptimisticLocalMutation(action, payload);
    if (typeof onStateUpdatedCallback === 'function') {
      onStateUpdatedCallback(getState(), { source: 'optimistic' });
    }
    if (hasCloudEndpoint()) {
      setTimeout(() => {
        pushMutation(action, payload).catch(() => {});
      }, 10);
    } else {
      emitSyncStatus('local', 'Local Mode');
    }
    return { ok: true, result: localResult };
  }

  async function pushAllToCloud(options = {}) {
    const opts = (options && typeof options === 'object') ? options : {};
    if (!hasCloudEndpoint()) {
      emitSyncStatus('local', 'No GAS URL');
      return { ok: false, error: 'GAS URL not configured' };
    }
    if (!hasPulledFromCloud && !opts.bypassPullLock) {
      emitSyncStatus('locked', 'Pull First');
      return {
        ok: false,
        blocked: true,
        error: '🔒 Push blocked: Fresh session mein pehle "Pull Data from Sheet" complete hona zaroori hai.'
      };
    }
    emitSyncStatus('syncing', 'Pushing All...');
    try {
      const st = getState();
      const safeState = Object.assign({}, st);
      if (!opts.allowEmpty) {
        ['categories', 'items', 'orders', 'admins', 'ledgers', 'accountingEntries', 'inventory', 'suppliers', 'deliveryRiders'].forEach(k => {
          if (Array.isArray(safeState[k]) && safeState[k].length === 0) {
            delete safeState[k];
          }
        });
      }
      const res = await fetch(getGasUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'pushAll',
          authToken: getAuthToken('admin'),
          allowEmpty: Boolean(opts.allowEmpty),
          forceOverwrite: Boolean(opts.forceOverwrite),
          state: safeState
        })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Push All failed');
      if (json.result && json.result.blocked) {
        emitSyncStatus('synced', 'Guard Blocked');
        return {
          ok: false,
          blocked: true,
          blockedTabs: json.result.blockedTabs || [],
          error: json.result.error || 'Anti-Wipe Guard blocked unsafe overwrite.'
        };
      }
      emitSyncStatus('synced', 'Sheet Synced');
      return { ok: true, result: json.result };
    } catch (err) {
      emitSyncStatus('offline', 'Push Failed');
      return { ok: false, error: err.message };
    }
  }

  function applyLocalOrderReversalIfNeeded(st, orderObj, now) {
    if (!orderObj || !orderObj.id) return;
    const status = String(orderObj.status || '').trim();
    if (status !== 'Cancelled' && status !== 'Returned') return;

    const saleId = 'VCH-SALE-' + String(orderObj.id).trim();
    const revId = 'VCH-REV-' + String(orderObj.id).trim();
    const saleVch = st.accountingEntries.find(e => String(e.id).trim() === saleId);
    const alreadyRev = st.accountingEntries.some(e => String(e.id).trim() === revId);
    const amt = saleVch ? Number(saleVch.amount || 0) : Number(orderObj.totalAmount || 0);

    if (saleVch && !alreadyRev && amt > 0) {
      const isDeliveryCod = String(orderObj.mode || '').trim() === 'Delivery' && String(orderObj.paymentMethod || '').toUpperCase() === 'CASH';
      const isUpiOrder = !isDeliveryCod && String(orderObj.paymentMethod || '').toUpperCase() === 'UPI';
      const riderTag = String(orderObj.deliveryBoyName || '').trim() || 'Unassigned';
      let cbAcc = null;
      if (!isDeliveryCod) {
        try {
          const rawCb = st.settings && st.settings.cash_bank_accounts;
          const parsedCb = typeof rawCb === 'string' ? JSON.parse(rawCb) : rawCb;
          if (Array.isArray(parsedCb)) {
            if (isUpiOrder) {
              cbAcc = parsedCb.find(a => {
                const t = String(a.subType || a.accountType || '').trim().toLowerCase();
                return t.includes('upi') || t.includes('wallet');
              }) || null;
            } else {
              cbAcc = parsedCb.find(a => String(a.id || '').trim() === 'CBA-CASH-DEFAULT' || String(a.subType || a.accountType || '').trim().toLowerCase() === 'cash') || null;
            }
          }
        } catch (_) {}
      }
      const modeLbl = isDeliveryCod ? 'COD Receivable' : (cbAcc ? String(cbAcc.name || cbAcc.accountName || 'Cash in Hand').trim() : (isUpiOrder ? 'UPI' : 'Cash in Hand'));
      const subId = isDeliveryCod ? '' : (cbAcc ? String(cbAcc.id || 'CBA-CASH-DEFAULT').trim() : 'CBA-CASH-DEFAULT');
      const revVchNo = 'REV-#' + (orderObj.token || '');

      st.accountingEntries.unshift({
        id: revId,
        date: now.slice(0, 10),
        voucherNo: revVchNo,
        ledgerId: 'LDG-4',
        ledgerName: 'Counter & B2B Sales Income',
        accountType: 'Income',
        entrySide: 'Dr',
        amount: amt,
        paymentMode: modeLbl,
        narration: `Auto-reversal (${status}) Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`,
        createdBy: orderObj.processedBy || 'Auto-POS',
        updatedAt: now,
        subAccountId: ''
      });

      if (isDeliveryCod) {
        st.accountingEntries.unshift({
          id: 'VCH-CODREV-' + String(orderObj.id).trim(),
          date: now.slice(0, 10),
          voucherNo: revVchNo,
          ledgerId: 'LDG-8',
          ledgerName: 'Sundry Debtors (COD Receivable)',
          accountType: 'Asset',
          entrySide: 'Cr',
          amount: amt,
          paymentMode: 'COD Receivable',
          narration: `COD Receivable Reversal (${status}) Order #${orderObj.token} • Rider: ${riderTag}`,
          createdBy: orderObj.processedBy || 'Auto-POS',
          updatedAt: now,
          subAccountId: ''
        });
      } else {
        st.accountingEntries.unshift({
          id: 'VCH-ASTREV-' + String(orderObj.id).trim(),
          date: now.slice(0, 10),
          voucherNo: revVchNo,
          ledgerId: 'LDG-5',
          ledgerName: 'Cash & Bank Balance',
          accountType: 'Asset',
          entrySide: 'Cr',
          amount: amt,
          paymentMode: modeLbl,
          narration: `${modeLbl} Refund Reversal (${status}) Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`,
          createdBy: orderObj.processedBy || 'Auto-POS',
          updatedAt: now,
          subAccountId: subId
        });
      }
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
    }
  }

  function applyLocalOrderSaleToAccounting(st, orderObj, now) {
    if (orderObj.status !== 'Completed' && orderObj.status !== 'Delivered') return;
    const amt = Number(orderObj.totalAmount || 0);
    if (amt <= 0) return;
    const autoId = 'VCH-SALE-' + String(orderObj.id).trim();
    if (st.accountingEntries.some(e => String(e.id) === autoId)) return;

    const isDeliveryCod = String(orderObj.mode || '').trim() === 'Delivery' && String(orderObj.paymentMethod || '').toUpperCase() === 'CASH';
    let resolvedSubId = '';
    let effectivePayMode = isDeliveryCod ? 'COD Receivable' : (orderObj.paymentMethod || 'UPI');
    if (!isDeliveryCod) {
      let cbList = [];
      try {
        const rawCb = st.settings && st.settings.cash_bank_accounts;
        const parsedCb = typeof rawCb === 'string' ? JSON.parse(rawCb) : rawCb;
        if (Array.isArray(parsedCb)) cbList = parsedCb;
      } catch (_) {}
      const rawModeLow = String(orderObj.paymentMethod || 'UPI').trim().toLowerCase();
      if (rawModeLow === 'cash' || rawModeLow === 'cash in hand') {
        const defCash = cbList.find(a => String(a.id || '').trim() === 'CBA-CASH-DEFAULT' || String(a.subType || a.accountType || '').trim().toLowerCase() === 'cash');
        resolvedSubId = defCash ? String(defCash.id || 'CBA-CASH-DEFAULT').trim() : 'CBA-CASH-DEFAULT';
        effectivePayMode = defCash ? String(defCash.name || defCash.accountName || 'Cash in Hand').trim() : 'Cash in Hand';
      } else if (rawModeLow === 'upi') {
        const upiAcc = cbList.find(a => {
          const t = String(a.subType || a.accountType || '').trim().toLowerCase();
          return t.includes('upi') || t.includes('wallet');
        });
        if (upiAcc) {
          resolvedSubId = String(upiAcc.id || '').trim();
          effectivePayMode = String(upiAcc.name || upiAcc.accountName || 'UPI').trim();
        }
      } else if (rawModeLow === 'card') {
        const cardAcc = cbList.find(a => String(a.subType || a.accountType || '').trim().toLowerCase() === 'card');
        if (cardAcc) {
          resolvedSubId = String(cardAcc.id || '').trim();
          effectivePayMode = String(cardAcc.name || cardAcc.accountName || 'Card').trim();
        }
      } else if (rawModeLow === 'bank' || rawModeLow === 'bank transfer') {
        const bankAcc = cbList.find(a => String(a.subType || a.accountType || '').trim().toLowerCase() === 'bank');
        if (bankAcc) {
          resolvedSubId = String(bankAcc.id || '').trim();
          effectivePayMode = String(bankAcc.name || bankAcc.accountName || 'Bank Transfer').trim();
        }
      }
    }
    const sourceLabel = String(orderObj.source || 'Online').trim();
    const narrationText = isDeliveryCod
      ? `Auto-posted COD Credit Sale Order #${orderObj.token} (${orderObj.buyerName || 'Guest'}) [Baki / Receivable]`
      : `Auto-posted ${sourceLabel} Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`;

    st.accountingEntries.unshift({
      id: autoId,
      date: orderObj.date || getLocalISODate(0),
      voucherNo: 'SALE-#' + (orderObj.token || ''),
      ledgerId: 'LDG-4',
      ledgerName: 'Counter & B2B Sales Income',
      accountType: 'Income',
      entrySide: 'Cr',
      amount: amt,
      paymentMode: effectivePayMode,
      narration: narrationText,
      createdBy: orderObj.processedBy || 'Auto-POS',
      updatedAt: now,
      subAccountId: resolvedSubId
    });
    if (isDeliveryCod) {
      const recId = 'VCH-CODREC-' + String(orderObj.id).trim();
      st.accountingEntries = st.accountingEntries.filter(e => String(e.id) !== recId);
      const riderTag = String(orderObj.deliveryBoyName || '').trim() || 'Unassigned';
      st.accountingEntries.unshift({
        id: recId,
        date: orderObj.date || getLocalISODate(0),
        voucherNo: 'SALE-#' + (orderObj.token || ''),
        ledgerId: 'LDG-8',
        ledgerName: 'Sundry Debtors (COD Receivable)',
        accountType: 'Asset',
        entrySide: 'Dr',
        amount: amt,
        paymentMode: 'COD Receivable',
        narration: `COD Receivable (Baki) Order #${orderObj.token} • Rider: ${riderTag} (${orderObj.buyerName || 'Guest'})`,
        createdBy: orderObj.processedBy || 'Auto-POS',
        updatedAt: now,
        subAccountId: ''
      });
    } else {
      const assetDrId = 'VCH-SALECB-' + String(orderObj.id).trim();
      st.accountingEntries = st.accountingEntries.filter(e => String(e.id) !== assetDrId);
      st.accountingEntries.unshift({
        id: assetDrId,
        date: orderObj.date || getLocalISODate(0),
        voucherNo: 'SALE-#' + (orderObj.token || ''),
        ledgerId: 'LDG-5',
        ledgerName: 'Cash & Bank Balance',
        accountType: 'Asset',
        entrySide: 'Dr',
        amount: amt,
        paymentMode: effectivePayMode,
        narration: `${sourceLabel} Sale Receipt (${effectivePayMode}) Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`,
        createdBy: orderObj.processedBy || 'Auto-POS',
        updatedAt: now,
        subAccountId: resolvedSubId || 'CBA-CASH-DEFAULT'
      });
    }
    localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
  }

  function applyOptimisticLocalMutation(action, payload) {
    const st = getState();
    const now = new Date().toISOString();

    if (action === 'createOrder') {
      let maxOrd = 1000;
      let maxTok = 100;
      (st.orders || []).forEach(o => {
        const m = String((o && o.id) || '').match(/^ORD-(\d+)$/i);
        if (m && Number(m[1]) > maxOrd) maxOrd = Number(m[1]);
        const t = Number((o && o.token) || 0);
        if (Number.isFinite(t) && t > maxTok) maxTok = t;
      });
      const nextOrderNum = Math.max(Number(st.settings.next_order_num || 1001), maxOrd + 1);
      const nextToken = Math.max(Number(st.settings.next_token_num || 101), maxTok + 1);
      st.settings.next_order_num = nextOrderNum + 1;
      st.settings.next_token_num = nextToken + 1;
      const newOrder = {
        ...payload.order,
        id: 'ORD-' + String(nextOrderNum),
        token: nextToken,
        updatedAt: now
      };
      st.orders.push(newOrder);
      localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      applyLocalOrderSaleToAccounting(st, newOrder, now);
      return newOrder;
    }

    if (action === 'updateOrderStatus') {
      const idx = st.orders.findIndex(o => String(o.id) === String(payload.orderId));
      if (idx !== -1) {
        st.orders[idx].status = payload.status;
        if (payload.cancelReason !== undefined) st.orders[idx].cancelReason = payload.cancelReason;
        if (payload.processedBy) st.orders[idx].processedBy = payload.processedBy;
        if (payload.utrNo) st.orders[idx].utrNo = String(payload.utrNo).trim();
        st.orders[idx].updatedAt = now;
        localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
        applyLocalOrderSaleToAccounting(st, st.orders[idx], now);
        applyLocalOrderReversalIfNeeded(st, st.orders[idx], now);
        return st.orders[idx];
      }
    }

    if (action === 'togglePinOrder') {
      const idx = st.orders.findIndex(o => String(o.id) === String(payload.orderId));
      if (idx !== -1) {
        st.orders[idx].pinned = !st.orders[idx].pinned;
        st.orders[idx].updatedAt = now;
        localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
        return st.orders[idx];
      }
    }

    if (action === 'saveItem') {
      const cleanVars = Array.isArray(payload.item.variants)
        ? payload.item.variants.filter(v => v && String(v.name || '').trim() !== '').map(v => ({
            name: String(v.name || '').trim(),
            price: Number(v.price) || 0,
            stock: v.stock || 'in_stock'
          }))
        : [];
      const item = {
        ...payload.item,
        id: String(payload.item.id || ('itm-' + Date.now())).trim(),
        categoryId: String(payload.item.categoryId).trim(),
        price: Number(payload.item.price) || 0,
        variants: cleanVars,
        updatedAt: now,
        updatedBy: payload.adminName || 'Admin'
      };
      const idx = st.items.findIndex(i => String(i.id) === item.id);
      if (idx !== -1) st.items[idx] = item;
      else st.items.push(item);
      localStorage.setItem(K.ITEMS, JSON.stringify(st.items));
      return item;
    }

    if (action === 'deleteItem') {
      st.items = st.items.filter(i => String(i.id) !== String(payload.itemId));
      localStorage.setItem(K.ITEMS, JSON.stringify(st.items));
      return { deleted: payload.itemId };
    }

    if (action === 'saveCategory') {
      const cat = {
        ...payload.category,
        id: String(payload.category.id || ('cat-' + Date.now())).trim(),
        order: Number(payload.category.order) || 1,
        visible: payload.category.visible !== false,
        updatedAt: now
      };
      const idx = st.categories.findIndex(c => String(c.id) === cat.id);
      if (idx !== -1) st.categories[idx] = cat;
      else st.categories.push(cat);
      localStorage.setItem(K.CATEGORIES, JSON.stringify(st.categories));
      return cat;
    }

    if (action === 'deleteCategory') {
      st.categories = st.categories.filter(c => String(c.id) !== String(payload.categoryId));
      localStorage.setItem(K.CATEGORIES, JSON.stringify(st.categories));
      return { deleted: payload.categoryId };
    }

    if (action === 'reassignAndDeleteCategory') {
      st.items = st.items.map(i => String(i.categoryId) === String(payload.sourceId) ? { ...i, categoryId: String(payload.targetId), updatedAt: now } : i);
      st.categories = st.categories.filter(c => String(c.id) !== String(payload.sourceId));
      localStorage.setItem(K.ITEMS, JSON.stringify(st.items));
      localStorage.setItem(K.CATEGORIES, JSON.stringify(st.categories));
      return { deleted: payload.sourceId };
    }

    if (action === 'saveAdmin') {
      const adm = {
        id: String(payload.admin.id || ('ADM-' + Date.now().toString().slice(-4))).trim(),
        name: String(payload.admin.name || '').trim(),
        role: payload.admin.role || 'Cashier',
        hasPin: true,
        active: payload.admin.active !== false,
        updatedAt: now
      };
      const idx = st.admins.findIndex(a => String(a.id) === adm.id);
      if (idx !== -1) st.admins[idx] = adm;
      else st.admins.push(adm);
      localStorage.setItem(K.ADMINS, JSON.stringify(st.admins));
      return adm;
    }

    if (action === 'deleteAdmin') {
      st.admins = st.admins.filter(a => String(a.id) !== String(payload.adminId));
      localStorage.setItem(K.ADMINS, JSON.stringify(st.admins));
      return { deleted: payload.adminId };
    }

    if (action === 'saveSettings') {
      const sObj = payload.settings || {};
      Object.assign(st.settings, sObj);
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      return st.settings;
    }

    if (action === 'saveSetting') {
      st.settings[payload.key] = payload.value;
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      return payload.value;
    }

    if (action === 'saveGatewaySecret') {
      const prov = String(payload.provider || 'Direct UPI Only').trim();
      const hasSecret = Boolean(String(payload.secretKey || '').trim());
      const statusMap = JSON.parse(localStorage.getItem('cc_erp_gw_secret_status_v6') || '{}');
      if (hasSecret) {
        statusMap[prov] = true;
      } else if (statusMap[prov] === undefined) {
        statusMap[prov] = false;
      }
      localStorage.setItem('cc_erp_gw_secret_status_v6', JSON.stringify(statusMap));
      return { provider: prov, hasSecret: Boolean(statusMap[prov]) };
    }

    if (action === 'resetDailyToken') {
      st.settings.next_token_num = 101;
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      return 101;
    }

    if (action === 'rateItem') {
      const ratings = st.settings.item_ratings || {};
      const cur = ratings[payload.itemId] || { sum: 0, count: 0 };
      ratings[payload.itemId] = { sum: Number(cur.sum || 0) + Number(payload.stars), count: Number(cur.count || 0) + 1 };
      st.settings.item_ratings = ratings;
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      return ratings[payload.itemId];
    }

    if (action === 'saveLedger') {
      const ldg = {
        ...payload.ledger,
        id: String(payload.ledger.id || ('LDG-' + Date.now().toString().slice(-5))).trim(),
        name: String(payload.ledger.name || '').trim(),
        accountType: payload.ledger.accountType || 'Expense',
        openingBalance: Number(payload.ledger.openingBalance) || 0,
        createdAt: payload.ledger.createdAt || now,
        updatedAt: now
      };
      const idx = st.ledgers.findIndex(l => String(l.id) === ldg.id);
      if (idx !== -1) st.ledgers[idx] = ldg;
      else st.ledgers.push(ldg);
      localStorage.setItem(K.LEDGERS, JSON.stringify(st.ledgers));
      return ldg;
    }

    if (action === 'deleteLedger') {
      st.ledgers = st.ledgers.filter(l => String(l.id) !== String(payload.ledgerId));
      localStorage.setItem(K.LEDGERS, JSON.stringify(st.ledgers));
      return { deleted: payload.ledgerId };
    }

    if (action === 'addAccountingEntry') {
      const srcEnt = payload.entry || {};
      const baseId = String(srcEnt.id || ('VCH-' + Date.now().toString().slice(-6))).trim();
      const vch = String(srcEnt.voucherNo || ('JV-' + Date.now().toString().slice(-5))).trim();
      const amt = Number(srcEnt.amount) || 0;
      const ent = {
        ...srcEnt,
        id: baseId,
        voucherNo: vch,
        amount: amt,
        entrySide: srcEnt.entrySide === 'Cr' ? 'Cr' : 'Dr',
        updatedAt: now
      };
      delete ent.pairedOffset;
      if (!st.accountingEntries.some(e => String(e.id || '').trim() === baseId)) {
        st.accountingEntries.unshift(ent);
      }
      if (srcEnt.pairedOffset && typeof srcEnt.pairedOffset === 'object' && amt > 0) {
        const off = srcEnt.pairedOffset;
        const offId = String(off.id || (baseId + '-OFFSET')).trim();
        const offEnt = {
          id: offId,
          date: srcEnt.date || now.slice(0, 10),
          voucherNo: vch,
          ledgerId: off.ledgerId || 'LDG-5',
          ledgerName: off.ledgerName || 'Cash & Bank Balance',
          accountType: off.accountType || 'Asset',
          entrySide: off.entrySide === 'Dr' ? 'Dr' : 'Cr',
          amount: amt,
          paymentMode: srcEnt.paymentMode || 'Cash in Hand',
          narration: off.narration || srcEnt.narration || '',
          createdBy: srcEnt.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(off.subAccountId || 'CBA-CASH-DEFAULT').trim()
        };
        if (!st.accountingEntries.some(e => String(e.id || '').trim() === offId)) {
          st.accountingEntries.unshift(offEnt);
        }
      }
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
      return ent;
    }

    if (action === 'reverseAccountingVoucher' || action === 'deleteAccountingEntry') {
      const targetId = String(payload.entryId || '').trim();
      let targetVch = String(payload.voucherNo || '').trim();
      if (!targetVch && targetId) {
        const found = st.accountingEntries.find(e => String(e.id || '').trim() === targetId);
        if (found) targetVch = String(found.voucherNo || '').trim();
      }
      if (!targetVch || targetVch.startsWith('REV-')) return { reversed: false };
      const revVchNo = 'REV-' + targetVch;
      if (st.accountingEntries.some(e => String(e.voucherNo || '').trim() === revVchNo)) return { reversed: false };
      const matched = st.accountingEntries.filter(e => String(e.voucherNo || '').trim() === targetVch);
      const toRev = matched.length ? matched : st.accountingEntries.filter(e => String(e.id || '').trim() === targetId);
      const revDate = getLocalISODate(0);
      toRev.forEach((ln, idx) => {
        st.accountingEntries.unshift({
          id: 'VCH-REV-' + Date.now().toString().slice(-6) + '-' + (idx + 1),
          date: revDate,
          voucherNo: revVchNo,
          ledgerId: ln.ledgerId || '',
          ledgerName: ln.ledgerName || '',
          accountType: ln.accountType || 'Expense',
          entrySide: ln.entrySide === 'Dr' ? 'Cr' : 'Dr',
          amount: Number(ln.amount || 0),
          paymentMode: ln.paymentMode || 'Cash in Hand',
          narration: `[REVERSAL of ${targetVch}] ${ln.narration || ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(ln.subAccountId || '').trim()
        });
      });
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
      recalculateAllLedgerClosingBalancesLocal(st);
      return { reversed: true, reversalVoucher: revVchNo };
    }

    if (action === 'saveInventoryItem') {
      const inv = {
        ...payload.item,
        id: String(payload.item.id || ('INV-' + Date.now().toString().slice(-5))).trim(),
        name: String(payload.item.name || '').trim(),
        unit: String(payload.item.unit || 'Kg').trim(),
        currentStock: Number(payload.item.currentStock) || 0,
        minStock: Number(payload.item.minStock) || 0,
        unitCost: Number(payload.item.unitCost) || 0,
        updatedAt: now
      };
      const idx = st.inventory.findIndex(i => String(i.id) === inv.id);
      if (idx !== -1) st.inventory[idx] = inv;
      else st.inventory.push(inv);
      localStorage.setItem(K.INVENTORY, JSON.stringify(st.inventory));
      return inv;
    }

    if (action === 'adjustInventoryStock') {
      const idx = st.inventory.findIndex(i => String(i.id) === String(payload.itemId));
      if (idx !== -1) {
        st.inventory[idx].currentStock = Math.max(0, Number(st.inventory[idx].currentStock || 0) + Number(payload.delta || 0));
        st.inventory[idx].updatedAt = now;
        localStorage.setItem(K.INVENTORY, JSON.stringify(st.inventory));
        return st.inventory[idx];
      }
    }

    if (action === 'deleteInventoryItem') {
      st.inventory = st.inventory.filter(i => String(i.id) !== String(payload.itemId));
      localStorage.setItem(K.INVENTORY, JSON.stringify(st.inventory));
      return { deleted: payload.itemId };
    }

    if (action === 'saveSupplier') {
      const sup = {
        ...payload.supplier,
        id: String(payload.supplier.id || ('SUP-' + Date.now().toString().slice(-5))).trim(),
        name: String(payload.supplier.name || '').trim(),
        phone: String(payload.supplier.phone || '').trim(),
        category: String(payload.supplier.category || 'General').trim(),
        balanceDue: Number(payload.supplier.balanceDue) || 0,
        updatedAt: now
      };
      const idx = st.suppliers.findIndex(s => String(s.id) === sup.id);
      if (idx !== -1) st.suppliers[idx] = sup;
      else st.suppliers.push(sup);
      localStorage.setItem(K.SUPPLIERS, JSON.stringify(st.suppliers));
      return sup;
    }

    if (action === 'recordSupplierTransaction') {
      const amt = Number(payload.amount || 0);
      const idx = st.suppliers.findIndex(s => String(s.id) === String(payload.supplierId));
      const supName = idx !== -1 ? st.suppliers[idx].name : (payload.supplierName || 'Vendor');
      const isCreditTx = payload.txType === 'CreditPurchase';
      const isRefundTx = payload.txType === 'VendorRefund';
      if (idx !== -1) {
        const cur = Number(st.suppliers[idx].balanceDue || 0);
        st.suppliers[idx].balanceDue = (isCreditTx || isRefundTx) ? (cur + amt) : Math.max(0, cur - amt);
        st.suppliers[idx].updatedAt = now;
        localStorage.setItem(K.SUPPLIERS, JSON.stringify(st.suppliers));
      }
      const vchCode = 'SUP-' + Date.now().toString().slice(-5);
      const vDate = payload.date || getLocalISODate(0);
      st.accountingEntries.unshift({
        id: 'VCH-SUP-' + Date.now().toString().slice(-6),
        date: vDate,
        voucherNo: vchCode,
        ledgerId: 'LDG-7',
        ledgerName: 'Vendor Payables & Dues',
        accountType: 'Liability',
        entrySide: (isCreditTx || isRefundTx) ? 'Cr' : 'Dr',
        amount: amt,
        paymentMode: isCreditTx ? 'Credit' : (payload.paymentMode || 'Cash in Hand'),
        narration: `${isCreditTx ? 'Credit Purchase from' : (isRefundTx ? 'Vendor Refund / Receipt from' : 'Paid Vendor')} ${supName}${!isCreditTx && payload.paymentMode ? ' via ' + payload.paymentMode : ''}${payload.notes ? ' — ' + payload.notes : ''}`,
        createdBy: payload.createdBy || 'Owner',
        updatedAt: now,
        subAccountId: String(payload.supplierId || '').trim()
      });
      if (isCreditTx) {
        st.accountingEntries.unshift({
          id: 'VCH-SUPDR-' + Date.now().toString().slice(-6),
          date: vDate,
          voucherNo: vchCode,
          ledgerId: 'LDG-1',
          ledgerName: 'Milk, Tea & Raw Materials',
          accountType: 'Expense',
          entrySide: 'Dr',
          amount: amt,
          paymentMode: 'Credit',
          narration: `Credit Purchase (${supName})${payload.notes ? ' — ' + payload.notes : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.supplierId || '').trim()
        });
      } else {
        st.accountingEntries.unshift({
          id: 'VCH-SUPCB-' + Date.now().toString().slice(-6),
          date: vDate,
          voucherNo: vchCode,
          ledgerId: 'LDG-5',
          ledgerName: 'Cash & Bank Balance',
          accountType: 'Asset',
          entrySide: isRefundTx ? 'Dr' : 'Cr',
          amount: amt,
          paymentMode: payload.paymentMode || 'Cash in Hand',
          narration: `${isRefundTx ? 'Vendor Refund Received from' : 'Vendor Payment to'} ${supName} (${payload.paymentMode || 'Cash in Hand'})${payload.notes ? ' — ' + payload.notes : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.subAccountId || 'CBA-CASH-DEFAULT').trim()
        });
      }
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
      return { recorded: true };
    }

    if (action === 'recordPurchaseVoucher') {
      const gstMode = String(payload.gstMode || 'CGST_SGST');
      const rawLines = Array.isArray(payload.items) && payload.items.length > 0
        ? payload.items
        : [{
            itemId: payload.itemId,
            itemName: payload.itemName,
            unit: payload.unit,
            qtyReceived: payload.qtyReceived,
            unitAmt: payload.unitAmt,
            igstRate: payload.igstRate,
            cgstRate: payload.cgstRate,
            sgstRate: payload.sgstRate
          }];
      let totalGst = 0;
      let grandTotal = 0;
      const summaryParts = [];
      const sIdx = st.suppliers.findIndex(s => String(s.id) === String(payload.supplierId));
      const supName = sIdx !== -1 ? st.suppliers[sIdx].name : (payload.supplierName || 'Vendor');

      rawLines.forEach(ln => {
        const qty = Number(ln.qtyReceived || 0);
        const rate = Number(ln.unitAmt || 0);
        if (qty <= 0 || rate <= 0) return;
        const taxable = Number((qty * rate).toFixed(2));
        const gstRate = gstMode === 'IGST' ? Number(ln.igstRate || 0) : (Number(ln.cgstRate || 0) + Number(ln.sgstRate || 0));
        const gstAmt = Number(((taxable * gstRate) / 100).toFixed(2));
        const lineTot = Number((taxable + gstAmt).toFixed(2));
        totalGst = Number((totalGst + gstAmt).toFixed(2));
        grandTotal = Number((grandTotal + lineTot).toFixed(2));

        const iIdx = st.inventory.findIndex(i => String(i.id) === String(ln.itemId));
        const itemName = iIdx !== -1 ? st.inventory[iIdx].name : (ln.itemName || 'Raw Material');
        const itemUnit = iIdx !== -1 ? st.inventory[iIdx].unit : (ln.unit || 'Unit');
        if (iIdx !== -1) {
          st.inventory[iIdx].currentStock = Number((Number(st.inventory[iIdx].currentStock || 0) + qty).toFixed(3));
          st.inventory[iIdx].unitCost = rate;
          st.inventory[iIdx].supplierId = payload.supplierId || '';
          st.inventory[iIdx].supplierName = supName;
          st.inventory[iIdx].updatedAt = now;
        }
        summaryParts.push(`${qty} ${itemUnit} ${itemName} @ ₹${rate.toFixed(2)}`);
      });
      localStorage.setItem(K.INVENTORY, JSON.stringify(st.inventory));

      const vType = String(payload.voucherType || 'Credit');
      if (sIdx !== -1 && vType === 'Credit') {
        st.suppliers[sIdx].balanceDue = Number((Number(st.suppliers[sIdx].balanceDue || 0) + grandTotal).toFixed(2));
        st.suppliers[sIdx].ledgerId = 'LDG-7';
        st.suppliers[sIdx].updatedAt = now;
        localStorage.setItem(K.SUPPLIERS, JSON.stringify(st.suppliers));
      }
      const vchNo = payload.billNo ? ('PUR-' + payload.billNo) : ('PUR-' + Date.now().toString().slice(-5));
      const vDate = payload.date || getLocalISODate(0);
      const payLabel = vType === 'Credit' ? 'Credit' : (payload.paymentMode || 'Cash in Hand');
      const purExpAmtLocal = totalGst > 0 ? Number((grandTotal - totalGst).toFixed(2)) : grandTotal;
      st.accountingEntries.unshift({
        id: 'VCH-PUR-' + Date.now().toString().slice(-6),
        date: vDate,
        voucherNo: vchNo,
        ledgerId: 'LDG-1',
        ledgerName: 'Milk, Tea & Raw Materials',
        accountType: 'Expense',
        entrySide: 'Dr',
        amount: purExpAmtLocal,
        paymentMode: payLabel,
        narration: `Purchase [${vType} • ${summaryParts.length} items]: ${summaryParts.join(', ')} + GST ₹${totalGst.toFixed(2)} | Vendor: ${supName}${payload.billNo ? ' | Bill: ' + payload.billNo : ''}${payload.narration ? ' — ' + payload.narration : ''}`,
        createdBy: payload.createdBy || 'Owner',
        updatedAt: now,
        subAccountId: String(payload.supplierId || '').trim()
      });
      if (totalGst > 0) {
        st.accountingEntries.unshift({
          id: 'VCH-PURGST-' + Date.now().toString().slice(-6),
          date: vDate,
          voucherNo: vchNo,
          ledgerId: 'LDG-12',
          ledgerName: 'Input GST (CGST/SGST/IGST)',
          accountType: 'Asset',
          entrySide: 'Dr',
          amount: totalGst,
          paymentMode: payLabel,
          narration: `Input ${gstMode === 'IGST' ? 'IGST' : 'CGST+SGST'} on Purchase from ${supName}${payload.billNo ? ' • Bill #' + payload.billNo : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.supplierId || '').trim()
        });
      }
      if (vType === 'Credit') {
        st.accountingEntries.unshift({
          id: 'VCH-PURCR-' + Date.now().toString().slice(-6),
          date: vDate,
          voucherNo: vchNo,
          ledgerId: 'LDG-7',
          ledgerName: 'Vendor Payables & Dues',
          accountType: 'Liability',
          entrySide: 'Cr',
          amount: grandTotal,
          paymentMode: 'Credit',
          narration: `Credit Purchase Payable (${supName} • ${summaryParts.length} items)${payload.billNo ? ' • Bill #' + payload.billNo : ''}${payload.narration ? ' — ' + payload.narration : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.supplierId || '').trim()
        });
      } else {
        const tsNum = Date.now();
        st.accountingEntries.unshift({
          id: 'VCH-PURPD-' + String(tsNum).slice(-6),
          date: vDate,
          voucherNo: vchNo,
          ledgerId: 'LDG-5',
          ledgerName: 'Cash & Bank Balance',
          accountType: 'Asset',
          entrySide: 'Cr',
          amount: grandTotal,
          paymentMode: payLabel,
          narration: `Instant Purchase Payment to ${supName} via ${payLabel}${payload.billNo ? ' • Bill #' + payload.billNo : ''}${payload.narration ? ' — ' + payload.narration : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.subAccountId || 'CBA-CASH-DEFAULT').trim()
        });
        st.accountingEntries.unshift({
          id: 'VCH-PURVCR-' + String(tsNum + 1).slice(-6),
          date: vDate,
          voucherNo: vchNo,
          ledgerId: 'LDG-7',
          ledgerName: 'Vendor Payables & Dues',
          accountType: 'Liability',
          entrySide: 'Cr',
          amount: grandTotal,
          paymentMode: payLabel,
          narration: `Instant Purchase Bill (${supName})${payload.billNo ? ' • Bill #' + payload.billNo : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.supplierId || '').trim()
        });
        st.accountingEntries.unshift({
          id: 'VCH-PURVDR-' + String(tsNum + 2).slice(-6),
          date: vDate,
          voucherNo: vchNo,
          ledgerId: 'LDG-7',
          ledgerName: 'Vendor Payables & Dues',
          accountType: 'Liability',
          entrySide: 'Dr',
          amount: grandTotal,
          paymentMode: payLabel,
          narration: `Same-Day Cash Settlement to ${supName} via ${payLabel}${payload.billNo ? ' • Bill #' + payload.billNo : ''}`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: String(payload.supplierId || '').trim()
        });
      }
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
      return { recorded: true, grandTotal };
    }

    if (action === 'saveDailyCashClosing') {
      const c = payload.closing;
      const expectedCash = Number((Number(c.openingCash || 0) + Number(c.cashSales || 0) - Number(c.cashExpenses || 0)).toFixed(2));
      const actualCash = Number(c.actualCash || 0);
      const difference = Number((actualCash - expectedCash).toFixed(2));
      const row = {
        id: 'CLS-' + Date.now().toString().slice(-6),
        date: c.date || getLocalISODate(0),
        shift: c.shift || 'Full Day',
        openingCash: Number(c.openingCash || 0),
        cashSales: Number(c.cashSales || 0),
        cashExpenses: Number(c.cashExpenses || 0),
        expectedCash,
        actualCash,
        difference,
        status: difference === 0 ? 'Matched' : (difference > 0 ? 'Excess' : 'Short'),
        closedBy: c.closedBy || 'Owner',
        notes: c.notes || '',
        updatedAt: now
      };
      st.cashClosings.unshift(row);
      localStorage.setItem(K.CASH_CLOSINGS, JSON.stringify(st.cashClosings));
      return row;
    }

    if (action === 'saveDeliveryRider') {
      const r = {
        id: String(payload.rider.id || ('RDR-' + Date.now().toString().slice(-4))).trim(),
        name: String(payload.rider.name || '').trim(),
        phone: String(payload.rider.phone || '').trim(),
        vehicle: String(payload.rider.vehicle || 'Bike').trim(),
        active: payload.rider.active !== false,
        ledgerId: 'LDG-8',
        updatedAt: now
      };
      const idx = st.deliveryRiders.findIndex(x => String(x.id) === r.id);
      if (idx !== -1) st.deliveryRiders[idx] = r;
      else st.deliveryRiders.push(r);
      localStorage.setItem(K.DELIVERY_RIDERS, JSON.stringify(st.deliveryRiders));
      return r;
    }

    if (action === 'deleteDeliveryRider') {
      st.deliveryRiders = st.deliveryRiders.filter(x => String(x.id) !== String(payload.riderId));
      localStorage.setItem(K.DELIVERY_RIDERS, JSON.stringify(st.deliveryRiders));
      return { deleted: payload.riderId };
    }

    if (action === 'syncDeliveryDispatch') {
      const idx = st.orders.findIndex(o => String(o.id) === String(payload.orderId));
      if (idx !== -1) {
        if (String(st.orders[idx].mode || '').trim() !== 'Delivery') return st.orders[idx];
        if (payload.deliveryBoyName !== undefined) st.orders[idx].deliveryBoyName = payload.deliveryBoyName;
        if (payload.deliveryBoyPhone !== undefined) st.orders[idx].deliveryBoyPhone = payload.deliveryBoyPhone;
        if (payload.deliveryStage !== undefined) {
          st.orders[idx].deliveryStage = payload.deliveryStage;
          if (payload.deliveryStage === 'Delivered' || payload.deliveryStage === 'Cash Verified' || payload.deliveryStage === 'Handover Pending') {
            st.orders[idx].status = 'Delivered';
            if (payload.deliveryStage === 'Delivered') st.orders[idx].deliveryEta = 'Done';
          } else if (payload.deliveryStage === 'Buyer Not Received') {
            st.orders[idx].status = 'Returned';
            st.orders[idx].cancelReason = payload.cancelReason || 'Buyer Not Received';
          } else if (['Pickup Done', 'On the Way', 'Nearby Your Location'].includes(payload.deliveryStage)) {
            if (st.orders[idx].status === 'Pending' || st.orders[idx].status === 'Preparing') {
              st.orders[idx].status = 'Out for Delivery';
            }
          }
        }
        if (payload.note !== undefined) st.orders[idx].note = payload.note;
        if (payload.cancelReason !== undefined) st.orders[idx].cancelReason = payload.cancelReason;
        if (payload.deliveryEta !== undefined) st.orders[idx].deliveryEta = payload.deliveryEta;
        if (payload.routeName !== undefined) st.orders[idx].routeName = payload.routeName;
        if (payload.gpsLink !== undefined) st.orders[idx].gpsLink = payload.gpsLink;
        if (payload.deliveryMailSent !== undefined) st.orders[idx].deliveryMailSent = Boolean(payload.deliveryMailSent);
        st.orders[idx].updatedAt = now;
        localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
        applyLocalOrderSaleToAccounting(st, st.orders[idx], now);
        return st.orders[idx];
      }
    }

    if (action === 'createSupportTicket' && K.SUPPORT_TICKETS) {
      const src = payload.ticket || payload;
      const tid = String(src.id || ('TKT-' + Date.now().toString().slice(-6))).trim();
      const tObj = {
        id: tid,
        buyerId: String(src.buyerId || src.buyerPhone || '').trim(),
        buyerName: String(src.buyerName || 'Guest').trim(),
        buyerPhone: String(src.buyerPhone || '').trim(),
        orderId: String(src.orderId || '').trim(),
        tokenNo: String(src.tokenNo || '').trim(),
        subject: String(src.subject || 'Other').trim(),
        description: String(src.description || '').trim(),
        attachmentJpg: String(src.attachmentJpg || '').trim(),
        messages: Array.isArray(src.messages) && src.messages.length ? src.messages : [{
          sender: 'Buyer',
          senderName: String(src.buyerName || 'Guest').trim(),
          text: String(src.description || '').trim(),
          imageUrl: String(src.attachmentJpg || '').trim(),
          at: now
        }],
        status: 'Open',
        lastReplyBy: 'Buyer',
        adminRepliedAt: '',
        closedAt: '',
        reopenCount: 0,
        rating: 0,
        createdAt: now,
        updatedAt: now
      };
      st.supportTickets.unshift(tObj);
      localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(st.supportTickets));
      return tObj;
    }

    if (action === 'replySupportTicket' && K.SUPPORT_TICKETS) {
      const tid = String(payload.ticketId || '').trim();
      const idx = st.supportTickets.findIndex(t => String(t.id).trim() === tid);
      if (idx !== -1) {
        const sender = String(payload.sender || 'Admin').trim();
        const msgs = Array.isArray(st.supportTickets[idx].messages) ? [...st.supportTickets[idx].messages] : [];
        msgs.push({
          sender,
          senderName: String(payload.senderName || sender).trim(),
          text: String(payload.text || '').trim(),
          imageUrl: String(payload.imageUrl || '').trim(),
          at: now
        });
        st.supportTickets[idx].messages = msgs;
        st.supportTickets[idx].lastReplyBy = sender;
        if (sender === 'Admin') {
          st.supportTickets[idx].status = 'Replied';
          st.supportTickets[idx].adminRepliedAt = now;
        } else {
          st.supportTickets[idx].status = 'Open';
        }
        st.supportTickets[idx].updatedAt = now;
        localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(st.supportTickets));
        return st.supportTickets[idx];
      }
    }

    if (action === 'resolveSupportTicket' && K.SUPPORT_TICKETS) {
      const tid = String(payload.ticketId || '').trim();
      const idx = st.supportTickets.findIndex(t => String(t.id).trim() === tid);
      if (idx !== -1) {
        const resolvedBy = String(payload.resolvedBy || 'Buyer').trim();
        const rating = Number(payload.rating || 0);
        const note = String(payload.note || '').trim();
        const msgs = Array.isArray(st.supportTickets[idx].messages) ? [...st.supportTickets[idx].messages] : [];
        if (note) {
          msgs.push({ sender: resolvedBy, senderName: resolvedBy, text: note, imageUrl: '', at: now });
        }
        st.supportTickets[idx].messages = msgs;
        st.supportTickets[idx].status = 'Closed';
        st.supportTickets[idx].closedAt = now;
        if (rating >= 1 && rating <= 5) st.supportTickets[idx].rating = rating;
        st.supportTickets[idx].updatedAt = now;
        localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(st.supportTickets));
        return st.supportTickets[idx];
      }
    }

    if (action === 'reopenSupportTicket' && K.SUPPORT_TICKETS) {
      const tid = String(payload.ticketId || '').trim();
      const idx = st.supportTickets.findIndex(t => String(t.id).trim() === tid);
      if (idx !== -1) {
        const sender = String(payload.sender || 'Buyer').trim();
        const msgs = Array.isArray(st.supportTickets[idx].messages) ? [...st.supportTickets[idx].messages] : [];
        msgs.push({
          sender,
          senderName: String(payload.senderName || sender).trim(),
          text: '🔄 [Reopened] ' + String(payload.text || 'Ticket reopened').trim(),
          imageUrl: String(payload.imageUrl || '').trim(),
          at: now
        });
        st.supportTickets[idx].messages = msgs;
        st.supportTickets[idx].status = 'Open';
        st.supportTickets[idx].lastReplyBy = sender;
        st.supportTickets[idx].adminRepliedAt = '';
        st.supportTickets[idx].closedAt = '';
        st.supportTickets[idx].reopenCount = (Number(st.supportTickets[idx].reopenCount) || 0) + 1;
        st.supportTickets[idx].updatedAt = now;
        localStorage.setItem(K.SUPPORT_TICKETS, JSON.stringify(st.supportTickets));
        return st.supportTickets[idx];
      }
    }

    if (action === 'saveStaffMember' && K.STAFF_MEMBERS) {
      const s = payload.staff || {};
      const sid = String(s.id || ('STF-' + Date.now().toString().slice(-4))).trim();
      const sname = String(s.name || '').trim();
      const srole = String(s.role || 'Staff').trim();
      const isNirmal = sid.toUpperCase() === 'STF-101' || sname.toLowerCase().includes('nirmal');

      // Ensure dedicated child sub-ledger under LDG-9 in local ledgers immediately
      let subLdgId = String(s.subLedgerId || '').trim();
      if (!subLdgId || (!isNirmal && subLdgId === 'LDG-26244')) {
        const existingChild = (st.ledgers || []).find(l =>
          String(l.parentLedgerId || '').trim().toUpperCase() === 'LDG-9' &&
          (isNirmal ? String(l.id) === 'LDG-26244' : String(l.name || '').toLowerCase().startsWith(sname.toLowerCase() + ' '))
        );
        if (existingChild) {
          subLdgId = String(existingChild.id).trim();
        } else {
          let maxNum = 26247;
          (st.ledgers || []).forEach(l => {
            const m = String(l.id || '').trim().match(/^LDG-(\d+)$/i);
            if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
          });
          subLdgId = 'LDG-' + String(maxNum + 1);
          st.ledgers.push({
            id: subLdgId,
            name: `${sname}${srole ? ' ' + srole : ''} Salary Paid`,
            accountType: 'Expense',
            openingBalance: 0,
            closingBalance: 0,
            createdAt: now,
            updatedAt: now,
            parentLedgerId: 'LDG-9',
            isDefault: false
          });
          localStorage.setItem(K.LEDGERS, JSON.stringify(st.ledgers));
        }
      }

      const item = {
        ...s,
        id: sid,
        monthlySalary: Number(s.monthlySalary) || 0,
        pfEnabled: Boolean(s.pfEnabled),
        pfPercent: Number(s.pfPercent ?? 12),
        esiEnabled: Boolean(s.esiEnabled),
        esiPercent: Number(s.esiPercent ?? 0.75),
        ledgerId: 'LDG-9',
        subLedgerId: subLdgId,
        active: s.active !== false,
        updatedAt: now
      };
      const idx = st.staffMembers.findIndex(x => String(x.id) === item.id);
      if (idx !== -1) st.staffMembers[idx] = item;
      else st.staffMembers.push(item);
      localStorage.setItem(K.STAFF_MEMBERS, JSON.stringify(st.staffMembers));
      return item;
    }

    if (action === 'deleteStaffMember' && K.STAFF_MEMBERS) {
      st.staffMembers = st.staffMembers.filter(x => String(x.id) !== String(payload.staffId));
      localStorage.setItem(K.STAFF_MEMBERS, JSON.stringify(st.staffMembers));
      return { deleted: payload.staffId };
    }

    if (action === 'markStaffAttendance' && K.STAFF_ATTENDANCE) {
      const a = payload.attendance || {};
      const dStr = String(a.date || getLocalISODate(0)).trim();
      const sId = String(a.staffId || '').trim();
      const rec = {
        ...a,
        id: String(a.id || ('ATT-' + dStr.replace(/-/g, '') + '-' + sId)),
        date: dStr,
        staffId: sId,
        status: String(a.status || 'P').toUpperCase(),
        updatedAt: now
      };
      const idx = st.staffAttendance.findIndex(x => String(x.staffId) === sId && String(x.date) === dStr);
      if (idx !== -1) st.staffAttendance[idx] = rec;
      else st.staffAttendance.unshift(rec);
      localStorage.setItem(K.STAFF_ATTENDANCE, JSON.stringify(st.staffAttendance));
      return rec;
    }

    if (action === 'bulkMarkStaffAttendance' && K.STAFF_ATTENDANCE) {
      (payload.records || []).forEach(a => {
        const dStr = String(a.date || getLocalISODate(0)).trim();
        const sId = String(a.staffId || '').trim();
        if (!sId) return;
        const rec = {
          ...a,
          id: String(a.id || ('ATT-' + dStr.replace(/-/g, '') + '-' + sId)),
          date: dStr,
          staffId: sId,
          status: String(a.status || 'P').toUpperCase(),
          updatedAt: now
        };
        const idx = st.staffAttendance.findIndex(x => String(x.staffId) === sId && String(x.date) === dStr);
        if (idx !== -1) st.staffAttendance[idx] = rec;
        else st.staffAttendance.unshift(rec);
      });
      localStorage.setItem(K.STAFF_ATTENDANCE, JSON.stringify(st.staffAttendance));
      return { count: (payload.records || []).length };
    }

    if (action === 'saveStaffPayroll' && K.STAFF_PAYROLL) {
      const p = payload.payroll || {};
      const rec = { ...p, updatedAt: now };
      const idx = st.staffPayroll.findIndex(x => String(x.id) === String(rec.id));
      if (idx !== -1) st.staffPayroll[idx] = rec;
      else st.staffPayroll.unshift(rec);
      localStorage.setItem(K.STAFF_PAYROLL, JSON.stringify(st.staffPayroll));
      return rec;
    }

    if (action === 'payStaffPayroll' && K.STAFF_PAYROLL) {
      const p = Object.assign({}, payload.payroll || payload, {
        payStatus: 'Paid',
        paidDate: payload.paidDate || getLocalISODate(0),
        voucherNo: (payload.payroll && payload.payroll.voucherNo) || ('PAY-SAL-' + Date.now().toString().slice(-4)),
        updatedAt: now
      });
      const idx = st.staffPayroll.findIndex(x => String(x.id) === String(p.id));
      if (idx !== -1) st.staffPayroll[idx] = p;
      else st.staffPayroll.unshift(p);
      localStorage.setItem(K.STAFF_PAYROLL, JSON.stringify(st.staffPayroll));
      const netAmt = Number(p.netPayable || 0);
      if (netAmt > 0 && !st.accountingEntries.some(e => String(e.id) === 'VCH-SAL-' + p.id)) {
        st.accountingEntries.unshift({
          id: 'VCH-SAL-' + p.id,
          date: p.paidDate,
          voucherNo: p.voucherNo,
          ledgerId: p.subLedgerId || 'LDG-26244',
          ledgerName: p.staffName ? `${p.staffName} Salary Paid` : 'Staff Salary Paid',
          accountType: 'Expense',
          entrySide: 'Dr',
          amount: netAmt,
          paymentMode: p.paymentMode || 'Cash in Hand',
          narration: `Salary Paid [${p.month}] to ${p.staffName} (${p.payableDays}/${p.monthDays} days)`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: p.subLedgerId || 'LDG-26244'
        });
        st.accountingEntries.unshift({
          id: 'VCH-SALCB-' + p.id,
          date: p.paidDate,
          voucherNo: p.voucherNo,
          ledgerId: 'LDG-5',
          ledgerName: 'Cash & Bank Balance',
          accountType: 'Asset',
          entrySide: 'Cr',
          amount: netAmt,
          paymentMode: p.paymentMode || 'Cash in Hand',
          narration: `Salary Payout (${p.staffName} • ${p.month})`,
          createdBy: payload.createdBy || 'Owner',
          updatedAt: now,
          subAccountId: p.subAccountId || 'CBA-CASH-DEFAULT'
        });
        localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
        recalculateAllLedgerClosingBalancesLocal(st);
      }
      return { paid: true, payroll: p };
    }

    if (action === 'recalculateLedgerClosingBalances') {
      return recalculateAllLedgerClosingBalancesLocal(st);
    }

    if (['createOrder', 'updateOrderStatus', 'saveLedger', 'deleteLedger', 'addAccountingEntry', 'reverseAccountingVoucher', 'deleteAccountingEntry', 'recordSupplierTransaction', 'recordPurchaseVoucher', 'saveDailyCashClosing', 'syncDeliveryDispatch'].includes(action)) {
      recalculateAllLedgerClosingBalancesLocal(st);
    }

    return null;
  }

  function recalculateAllLedgerClosingBalancesLocal(st) {
    if (!st || !Array.isArray(st.ledgers)) return [];
    const entries = Array.isArray(st.accountingEntries) ? st.accountingEntries : [];
    const allOrders = Array.isArray(st.orders) ? st.orders : [];
    let cbList = [];
    try {
      const rawCb = st.settings && st.settings.cash_bank_accounts;
      const parsed = typeof rawCb === 'string' ? JSON.parse(rawCb) : rawCb;
      if (Array.isArray(parsed)) cbList = parsed;
    } catch (_) {}
    const cbById = {};
    cbList.forEach(a => {
      const cid = String((a && a.id) || '').trim();
      if (cid) cbById[cid] = a;
    });

    function matchCbLocal(e, cbAcc) {
      const eLdgId = String(e.ledgerId || '').trim();
      const accId = String(cbAcc.id || '').trim();
      if (eLdgId === accId) return true;
      if (eLdgId && eLdgId !== 'LDG-5') return false;
      const accNameLow = String(cbAcc.name || cbAcc.accountName || '').trim().toLowerCase();
      const accSubLow = String(cbAcc.subType || cbAcc.accountType || '').trim().toLowerCase();
      const isDefCash = accId === 'CBA-CASH-DEFAULT' || accSubLow === 'cash';
      const eSubId = String(e.subAccountId || '').trim();
      const eModeLow = String(e.paymentMode || '').trim().toLowerCase();
      const eLdgNameLow = String(e.ledgerName || '').trim().toLowerCase();
      const vch = String(e.voucherNo || '').trim();
      if (eSubId && accId && eSubId === accId) return true;
      if (eSubId && accId && eSubId !== accId && eSubId.startsWith('CBA-')) return false;
      if (isDefCash) {
        if (vch.startsWith('SALE-#')) {
          const tokNum = Number(vch.replace('SALE-#', '').trim());
          const linkedOrd = allOrders.find(o => Number(o.token) === tokNum);
          if (linkedOrd && String(linkedOrd.mode || '').trim() === 'Delivery' && String(linkedOrd.paymentMethod || '').toUpperCase() === 'CASH') return false;
        }
        return eModeLow === 'cash' || eModeLow === 'cash in hand' || eLdgNameLow === 'cash in hand';
      }
      if (accNameLow && (eModeLow === accNameLow || eLdgNameLow === accNameLow)) return true;
      return false;
    }

    const directMap = {};
    const openMap = {};
    const matchedLdg5Idx = new Set();

    st.ledgers.forEach(l => {
      const id = String(l.id || '').trim();
      const accType = String(l.accountType || 'Expense').trim();
      const pId = String(l.parentLedgerId || '').trim() || '-';
      const isCbaChild = id.startsWith('CBA-') || pId === 'LDG-5';
      let openBal = Number(l.openingBalance || 0);
      if (isCbaChild && openBal === 0 && cbById[id]) {
        openBal = Number(cbById[id].openingBalance || 0);
      }
      openMap[id] = openBal;
      const isDrNature = (accType === 'Expense' || accType === 'Asset');
      let net = 0;
      if (isCbaChild) {
        const cbRef = cbById[id] || { id, name: l.name, subType: id === 'CBA-CASH-DEFAULT' ? 'Cash' : 'Bank' };
        entries.forEach((e, idx) => {
          if (!matchCbLocal(e, cbRef)) return;
          if (String(e.ledgerId || '').trim() === 'LDG-5') matchedLdg5Idx.add(idx);
          const amt = Number(e.amount || 0);
          net += (e.entrySide === 'Cr' ? -amt : amt);
        });
      } else {
        entries.forEach(e => {
          if (String(e.ledgerId || '').trim() !== id) return;
          const amt = Number(e.amount || 0);
          if (isDrNature) net += (e.entrySide === 'Cr' ? -amt : amt);
          else net += (e.entrySide === 'Dr' ? -amt : amt);
        });
      }
      directMap[id] = Number((openBal + net).toFixed(2));
    });

    const cbaKids = st.ledgers.filter(l => {
      const id = String(l.id || '').trim();
      const pId = String(l.parentLedgerId || '').trim();
      return id.startsWith('CBA-') || pId === 'LDG-5';
    });

    st.ledgers = st.ledgers.map(l => {
      const id = String(l.id || '').trim();
      const pId = String(l.parentLedgerId || '').trim() || '-';
      const isParent = pId === '-' || pId === '';
      let finalClosing = directMap[id] !== undefined ? directMap[id] : Number(l.openingBalance || 0);
      if (id === 'LDG-5' && cbaKids.length > 0) {
        const childOpenSum = cbaKids.reduce((s, c) => s + Number(openMap[String(c.id || '').trim()] || 0), 0);
        const childCloseSum = cbaKids.reduce((s, c) => s + Number(directMap[String(c.id || '').trim()] || 0), 0);
        const unallocOpen = Number((Number(l.openingBalance || 0) - childOpenSum).toFixed(2));
        let orphanDelta = 0;
        entries.forEach((e, idx) => {
          if (String(e.ledgerId || '').trim() !== 'LDG-5' || matchedLdg5Idx.has(idx)) return;
          const amt = Number(e.amount || 0);
          orphanDelta += (e.entrySide === 'Cr' ? -amt : amt);
        });
        finalClosing = Number((childCloseSum + unallocOpen + orphanDelta).toFixed(2));
      } else if (isParent) {
        const childSum = st.ledgers
          .filter(c => {
            const cp = String(c.parentLedgerId || '').trim();
            return cp && cp !== '-' && cp === id;
          })
          .reduce((s, c) => s + Number(directMap[String(c.id || '').trim()] || 0), 0);
        finalClosing = Number((finalClosing + childSum).toFixed(2));
      }
      return Object.assign({}, l, {
        openingBalance: openMap[id] !== undefined ? openMap[id] : Number(l.openingBalance || 0),
        parentLedgerId: pId,
        closingBalance: finalClosing
      });
    });

    try { localStorage.setItem(K.LEDGERS, JSON.stringify(st.ledgers)); } catch (_) {}
    return st.ledgers;
  }

  function startAutoSync({ role = 'syncAll', intervalMs = 3000, onUpdate, onStatusChange }) {
    currentSyncRole = role || 'syncAll';
    onStateUpdatedCallback = onUpdate;
    onSyncStatusChangeCallback = onStatusChange;

    ensureLocalDefaults();
    if (typeof onStateUpdatedCallback === 'function') {
      onStateUpdatedCallback(getState(), { source: 'init' });
    }

    if (isAutoSyncEnabled()) {
      pullFromCloud(role);
    } else {
      emitSyncStatus('paused', 'Sync Paused');
    }

    if (syncTimer) clearInterval(syncTimer);
    const pollMs = Math.max(2500, Number(intervalMs) || 3000);
    syncTimer = setInterval(() => {
      if (isAutoSyncEnabled()) {
        pullFromCloud(role);
      }
    }, pollMs);

    window.addEventListener('storage', (e) => {
      if (Object.values(K).includes(e.key) && typeof onStateUpdatedCallback === 'function') {
        onStateUpdatedCallback(getState(), { source: 'storage-tab' });
      }
    });
  }

  function isAutoSyncEnabled() {
    return localStorage.getItem(K.AUTO_SYNC_ENABLED) !== 'false';
  }

  function setAutoSyncEnabled(enabled, role = 'syncAll') {
    localStorage.setItem(K.AUTO_SYNC_ENABLED, enabled ? 'true' : 'false');
    if (enabled) pullFromCloud(role);
    else emitSyncStatus('paused', 'Sync Paused');
  }

  function normalizeGPhotoUrl(url) {
    if (!url) return '';
    const clean = String(url).trim();
    const driveMatch = clean.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) return `https://lh3.googleusercontent.com/d/${driveMatch[1]}=w1200`;
    const driveIdMatch = clean.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([a-zA-Z0-9_-]+)/);
    if (driveIdMatch && driveIdMatch[1]) return `https://lh3.googleusercontent.com/d/${driveIdMatch[1]}=w1200`;
    if (/lh3\.googleusercontent\.com\//i.test(clean)) {
      if (/=w\d+/i.test(clean) || /=s\d+/i.test(clean)) return clean;
      return clean.includes('=') ? `${clean}-w1200` : `${clean}=w1200`;
    }
    return clean;
  }

  function parseItemPhotos(iconVal) {
    if (!iconVal) return [];
    if (Array.isArray(iconVal)) {
      return iconVal.map(u => normalizeGPhotoUrl(u)).filter(Boolean).slice(0, 3);
    }
    const raw = String(iconVal).trim();
    if (!raw) return [];
    if (raw.startsWith('[') && raw.endsWith(']')) {
      try {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr.map(u => normalizeGPhotoUrl(u)).filter(Boolean).slice(0, 3);
      } catch (_) {}
    }
    if (raw.includes('|')) {
      return raw.split('|').map(s => normalizeGPhotoUrl(s.trim())).filter(Boolean).slice(0, 3);
    }
    return [normalizeGPhotoUrl(raw)];
  }

  function isImageUrl(val) {
    return /^https?:\/\//i.test(String(val || '').trim());
  }

  function getLocalISODate(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  window.POS_API = {
    getState,
    saveLocalState,
    resetDemoData,
    getGasUrl,
    setGasUrl,
    getSheetUrl,
    setSheetUrl,
    pullFromCloud,
    pushMutation,
    pushMutationBackground,
    pushAllToCloud,
    startAutoSync,
    isAutoSyncEnabled,
    setAutoSyncEnabled,
    hasCloudEndpoint,
    isCloudPullComplete,
    resetPullLock,
    getOfflineOutboxCount,
    flushOfflineOutbox,
    setAuthToken,
    getAuthToken,
    clearAuthToken,
    fetchLottieJson,
    isDotLottiePath,
    isLocalAssetPath,
    buildEncodedAssetUrl,
    probeLocalAssetExists,
    normalizeGPhotoUrl,
    parseItemPhotos,
    isImageUrl,
    getLocalISODate,
    escapeHTML
  };
})();
