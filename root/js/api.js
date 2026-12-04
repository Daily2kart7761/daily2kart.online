/**
 * ============================================================================
 * js/api.js — SHARED 3s PUSH/PULL AUTO-SYNC ENGINE & ACCOUNTING STORE (V6)
 * ============================================================================
 */

(function () {
  const CFG = window.POS_CONFIG;
  const K = CFG.STORAGE_KEYS;

  let syncTimer = null;
  let isSyncing = false;
  let onStateUpdatedCallback = null;
  let onSyncStatusChangeCallback = null;

  function getGasUrl() {
    const saved = localStorage.getItem(K.CUSTOM_GAS_URL);
    if (saved !== null && saved.trim() !== '') return saved.trim();
    return (CFG.DEFAULT_GAS_URL || '').trim();
  }

  function setGasUrl(url) {
    localStorage.setItem(K.CUSTOM_GAS_URL, String(url || '').trim());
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
        { id: 'ADM-1', name: 'Main Owner', role: 'Owner', pin: CFG.DEFAULT_OWNER_PIN || '2026', active: true, updatedAt: now },
        { id: 'ADM-2', name: 'Counter Staff', role: 'Cashier', pin: '1111', active: true, updatedAt: now }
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
        { id: 'LDG-7', name: 'Vendor Payables & Dues', accountType: 'Liability', openingBalance: 0, createdAt: now, updatedAt: now }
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
        },
        {
          id: 'VCH-1002',
          date: today,
          voucherNo: 'JV-102',
          ledgerId: 'LDG-4',
          ledgerName: 'Counter & B2B Sales Income',
          accountType: 'Income',
          entrySide: 'Cr',
          amount: 2450,
          paymentMode: 'UPI',
          narration: 'Daily counter & B2B catering settlement',
          createdBy: 'Main Owner',
          updatedAt: now
        }
      ]));
    }

    if (!localStorage.getItem(K.SETTINGS)) {
      localStorage.setItem(K.SETTINGS, JSON.stringify({
        next_token_num: 103,
        wait_settings: { estimate: '10–15 mins', highRush: false },
        pinned_notice: { active: true, text: 'Fresh batch of hot samosas & steamed momos ready now! UPI & Cash accepted.', tone: 'Info' },
        upi_config: { upiId: 'chaiandcrumb@upi', payeeName: 'Chai & Crumb Cafe' },
        coupons: [
          { code: 'WELCOME10', type: 'percent', value: 10, active: true },
          { code: 'CHAI20', type: 'flat', value: 20, active: true }
        ],
        item_ratings: {},
        header_cms: {
          cafeName: 'Chai & Crumb',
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
        footer_cms: {
          locationText: 'Station Road, Main Market, Near City Square',
          mapLink: 'https://maps.google.com',
          phone: '+91 98765 43210',
          whatsapp: '+91 98765 43210',
          email: 'hello@chaiandcrumb.in',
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

    if (localStorage.getItem(K.AUTO_SYNC_ENABLED) === null) {
      localStorage.setItem(K.AUTO_SYNC_ENABLED, 'true');
    }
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
      orders: JSON.parse(localStorage.getItem(K.ORDERS) || '[]'),
      admins: JSON.parse(localStorage.getItem(K.ADMINS) || '[]'),
      ledgers: JSON.parse(localStorage.getItem(K.LEDGERS) || '[]'),
      accountingEntries: JSON.parse(localStorage.getItem(K.ACCOUNTING_ENTRIES) || '[]'),
      settings: rawSettings
    };
  }

  function saveLocalState(partial) {
    if (Array.isArray(partial.categories)) {
      const normCats = partial.categories.map(c => ({
        ...c,
        id: String(c.id).trim(),
        order: Number(c.order) || 1,
        visible: c.visible === true || String(c.visible).toLowerCase() === 'true'
      }));
      localStorage.setItem(K.CATEGORIES, JSON.stringify(normCats));
    }
    if (Array.isArray(partial.items)) {
      const normItems = partial.items.map(i => ({
        ...i,
        id: String(i.id).trim(),
        categoryId: String(i.categoryId).trim(),
        price: Number(i.price) || 0
      }));
      localStorage.setItem(K.ITEMS, JSON.stringify(normItems));
    }
    if (Array.isArray(partial.orders)) {
      localStorage.setItem(K.ORDERS, JSON.stringify(partial.orders));
    }
    if (Array.isArray(partial.admins) && partial.admins.length > 0) {
      const normAdmins = partial.admins.map((a, idx) => ({
        id: String(a.id || a.id_admin || ('ADM-' + (idx + 1))).trim(),
        name: String(a.name || a.Name || 'Admin').trim(),
        role: String(a.role || a.Role || 'Owner').trim(),
        pin: String(a.pin || a.PIN || '').trim(),
        active: a.active === true || String(a.active).toLowerCase() === 'true',
        updatedAt: a.updatedAt || a.date || new Date().toISOString()
      }));
      localStorage.setItem(K.ADMINS, JSON.stringify(normAdmins));
    }
    if (Array.isArray(partial.ledgers)) {
      const normLedgers = partial.ledgers.map(l => ({
        ...l,
        id: String(l.id).trim(),
        name: String(l.name || '').trim(),
        accountType: l.accountType || 'Expense',
        openingBalance: Number(l.openingBalance) || 0
      }));
      localStorage.setItem(K.LEDGERS, JSON.stringify(normLedgers));
    }
    if (Array.isArray(partial.accountingEntries)) {
      const normEntries = partial.accountingEntries.map(e => ({
        ...e,
        id: String(e.id).trim(),
        ledgerId: String(e.ledgerId || '').trim(),
        amount: Number(e.amount) || 0,
        entrySide: e.entrySide === 'Cr' ? 'Cr' : 'Dr'
      }));
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(normEntries));
    }
    if (partial.settings && typeof partial.settings === 'object' && Object.keys(partial.settings).length > 0) {
      const currentSettings = JSON.parse(localStorage.getItem(K.SETTINGS) || '{}');
      localStorage.setItem(K.SETTINGS, JSON.stringify({ ...currentSettings, ...partial.settings }));
    }
  }

  function resetDemoData() {
    localStorage.removeItem(K.CATEGORIES);
    localStorage.removeItem(K.ITEMS);
    localStorage.removeItem(K.ORDERS);
    localStorage.removeItem(K.ADMINS);
    localStorage.removeItem(K.LEDGERS);
    localStorage.removeItem(K.ACCOUNTING_ENTRIES);
    localStorage.removeItem(K.SETTINGS);
    ensureLocalDefaults();
    if (typeof onStateUpdatedCallback === 'function') {
      onStateUpdatedCallback(getState(), { source: 'reset' });
    }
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
    emitSyncStatus('syncing', 'Syncing...');

    try {
      const prevOrders = getState().orders;
      const url = `${getGasUrl()}?action=${encodeURIComponent(role)}&_t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET', cache: 'no-store' });
      const json = await res.json();

      if (!json.ok) throw new Error(json.error || 'Pull failed');

      saveLocalState(json.data || {});
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      localStorage.setItem(K.LAST_SYNC_TIME, timeStr);
      emitSyncStatus('synced', `Sheet Synced`);

      const newState = getState();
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

  async function pushMutation(action, payload = {}) {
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
        body: JSON.stringify({ action, ...payload })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Push failed');

      if (action === 'createOrder' && json.result) {
        const st = getState();
        const idx = st.orders.findIndex(o => o.id === localResult.id);
        if (idx !== -1) {
          st.orders[idx] = json.result;
          localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
        }
      }

      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      localStorage.setItem(K.LAST_SYNC_TIME, timeStr);
      emitSyncStatus('synced', `Sheet Synced`);
      if (typeof onStateUpdatedCallback === 'function') {
        onStateUpdatedCallback(getState(), { source: 'cloud-push' });
      }
      return json;
    } catch (err) {
      console.error('[POS Push Error]:', err.message);
      emitSyncStatus('offline', 'Saved Offline');
      return { ok: false, offline: true, result: localResult };
    }
  }

  async function pushAllToCloud() {
    if (!hasCloudEndpoint()) {
      emitSyncStatus('local', 'No GAS URL');
      return { ok: false, error: 'GAS URL not configured' };
    }
    emitSyncStatus('syncing', 'Pushing All...');
    try {
      const st = getState();
      const res = await fetch(getGasUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'pushAll', state: st })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Push All failed');
      emitSyncStatus('synced', 'Sheet Synced');
      return { ok: true };
    } catch (err) {
      emitSyncStatus('offline', 'Push Failed');
      return { ok: false, error: err.message };
    }
  }

  function applyOptimisticLocalMutation(action, payload) {
    const st = getState();
    const now = new Date().toISOString();

    if (action === 'createOrder') {
      const nextToken = Number(st.settings.next_token_num || 101);
      st.settings.next_token_num = nextToken + 1;
      const newOrder = {
        ...payload.order,
        id: payload.order.id || ('ORD-' + Date.now().toString().slice(-6)),
        token: nextToken,
        updatedAt: now
      };
      st.orders.push(newOrder);
      localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      return newOrder;
    }

    if (action === 'updateOrderStatus') {
      const idx = st.orders.findIndex(o => String(o.id) === String(payload.orderId));
      if (idx !== -1) {
        st.orders[idx].status = payload.status;
        if (payload.cancelReason !== undefined) st.orders[idx].cancelReason = payload.cancelReason;
        if (payload.processedBy) st.orders[idx].processedBy = payload.processedBy;
        st.orders[idx].updatedAt = now;
        localStorage.setItem(K.ORDERS, JSON.stringify(st.orders));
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
      const item = {
        ...payload.item,
        id: String(payload.item.id || ('itm-' + Date.now())).trim(),
        categoryId: String(payload.item.categoryId).trim(),
        price: Number(payload.item.price) || 0,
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
        ...payload.admin,
        id: String(payload.admin.id || ('ADM-' + Date.now().toString().slice(-4))).trim(),
        pin: String(payload.admin.pin).trim().slice(0, 4),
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

    if (action === 'saveSetting') {
      st.settings[payload.key] = payload.value;
      localStorage.setItem(K.SETTINGS, JSON.stringify(st.settings));
      return payload.value;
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
      const ent = {
        ...payload.entry,
        id: String(payload.entry.id || ('VCH-' + Date.now().toString().slice(-6))).trim(),
        amount: Number(payload.entry.amount) || 0,
        entrySide: payload.entry.entrySide === 'Cr' ? 'Cr' : 'Dr',
        updatedAt: now
      };
      st.accountingEntries.unshift(ent);
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
      return ent;
    }

    if (action === 'deleteAccountingEntry') {
      st.accountingEntries = st.accountingEntries.filter(e => String(e.id) !== String(payload.entryId));
      localStorage.setItem(K.ACCOUNTING_ENTRIES, JSON.stringify(st.accountingEntries));
      return { deleted: payload.entryId };
    }

    return null;
  }

  function startAutoSync({ role = 'syncAll', intervalMs = 3000, onUpdate, onStatusChange }) {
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
    syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && isAutoSyncEnabled()) {
        pullFromCloud(role);
      }
    }, intervalMs);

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
    if (enabled) {
      pullFromCloud(role);
    } else {
      emitSyncStatus('paused', 'Sync Paused');
    }
  }

  function normalizeGPhotoUrl(url) {
    if (!url) return '';
    const clean = String(url).trim();
    const driveMatch = clean.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) {
      return `https://lh3.googleusercontent.com/d/${driveMatch[1]}=w1200`;
    }
    const driveOpenMatch = clean.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
    if (driveOpenMatch && driveOpenMatch[1]) {
      return `https://lh3.googleusercontent.com/d/${driveOpenMatch[1]}=w1200`;
    }
    return clean;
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
    pushAllToCloud,
    startAutoSync,
    isAutoSyncEnabled,
    setAutoSyncEnabled,
    hasCloudEndpoint,
    normalizeGPhotoUrl,
    isImageUrl,
    getLocalISODate,
    escapeHTML
  };
})();
