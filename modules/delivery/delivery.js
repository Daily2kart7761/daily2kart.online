/**
 * ============================================================================
 * modules/delivery/delivery.js — DEDICATED DELIVERY BOY PORTAL (/delivery) (V6.20.93)
 * ============================================================================
 */
(function () {
  function getOrderCodCashDue(o) {
    if (!o) return 0;
    if (o.balancePayable !== '' && o.balancePayable !== undefined && o.balancePayable !== null) {
      return Math.max(0, Number(o.balancePayable) || 0);
    }
    return Math.max(0, Number((Number(o.totalAmount || 0) - Number(o.walletUsed || 0)).toFixed(2)));
  }
  const CFG = window.POS_CONFIG;
  const K = CFG.STORAGE_KEYS;
  const API = window.POS_API;
  let delOrdersPage = 1;
  let delOrdersPageSize = 6;

  function formatCleanDelDate(rawDate) {
    const s = String(rawDate || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const p = s.split('-');
      return `${p[2]}-${p[1]}-${p[0]}`;
    }
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yy = d.getFullYear();
      return `${dd}-${mm}-${yy}`;
    }
    return s;
  }

  function formatCleanDelTime(rawTime) {
    const s = String(rawTime || '').trim();
    if (!s) return '';
    const m1899 = s.match(/(\d{1,2}:\d{2})(?::\d{2})?/);
    if (s.includes('1899') && m1899) return m1899[1];
    if (/^\d{1,2}:\d{2}(\s?(AM|PM))?$/i.test(s)) return s;
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
    }
    return m1899 ? m1899[1] : s;
  }

  window.setDeliveryOrdersPage = function (p) {
    delOrdersPage = Math.max(1, Number(p) || 1);
    renderDeliveryPortal(true);
  };

  window.setDeliveryOrdersPageSize = function (sz) {
    delOrdersPageSize = Math.max(1, Number(sz) || 6);
    delOrdersPage = 1;
    renderDeliveryPortal(true);
  };

  let activeRiderPhone = sessionStorage.getItem(K.ACTIVE_DELIVERY_RIDER) || '';
  let supervisorMode = sessionStorage.getItem('cc_del_supervisor_mode') === '1';
  let riderDutyMode = localStorage.getItem('cc_del_rider_duty_mode') || 'active'; // 'active' | 'silent'
  const inFlightOrderIds = new Set();
  let isHandoverInFlight = false;
  let lastKnownAssignedIds = null;
  let lastRenderSignature = '';
  let pendingConfirmResolver = null;

  function norm10(p) {
    const d = String(p || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
  }

  function playRiderBellIfActive() {
    if (riderDutyMode !== 'active') return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch (_) {}
  }

  function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    const cls = type === 'success' ? 'bg-stone-900 text-white border-emerald-500/50' :
                type === 'error' ? 'bg-rose-700 text-white border-rose-400' :
                'bg-stone-800 text-white border-stone-600';
    el.className = `pointer-events-auto rounded-2xl border px-4 py-3 shadow-xl text-xs font-bold ${cls}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 3000);
  }

  window.setDeliveryRiderMode = function (mode) {
    riderDutyMode = mode === 'silent' ? 'silent' : 'active';
    localStorage.setItem('cc_del_rider_duty_mode', riderDutyMode);
    updateRiderDutyModeUI();
    showToast(
      riderDutyMode === 'active'
        ? '🛵 Rider Mode: ACTIVE (Live alerts ON)'
        : '🔕 Rider Mode: SILENT (Alert sound muted, 3s sync active)',
      'info'
    );
  };

  function updateRiderDutyModeUI() {
    const actBtn = document.getElementById('btn-rider-mode-active');
    const silBtn = document.getElementById('btn-rider-mode-silent');
    if (!actBtn || !silBtn) return;
    if (riderDutyMode === 'active') {
      actBtn.className = 'px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-[11px] font-extrabold shadow-sm transition';
      silBtn.className = 'px-2.5 py-1 rounded-lg text-sky-200 hover:text-white text-[11px] font-bold transition';
    } else {
      actBtn.className = 'px-2.5 py-1 rounded-lg text-sky-200 hover:text-white text-[11px] font-bold transition';
      silBtn.className = 'px-2.5 py-1 rounded-lg bg-amber-400 text-stone-950 text-[11px] font-extrabold shadow-sm transition';
    }
  }

  window.showDeliveryPopup = function ({ type = 'success', title = '✔️ OK Successfully', message = '' }) {
    const modal = document.getElementById('modal-delivery-ok-popup');
    const card = document.getElementById('del-popup-card');
    const icon = document.getElementById('del-popup-icon');
    const titleEl = document.getElementById('del-popup-title');
    const descEl = document.getElementById('del-popup-desc');
    const btn = document.getElementById('btn-del-popup-ok');
    if (!modal || !card || !icon || !titleEl || !descEl || !btn) {
      showToast(message || title, type === 'error' ? 'error' : 'success');
      return;
    }
    const isErr = type === 'error';
    card.className = `bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border-2 ${isErr ? 'border-rose-300' : 'border-emerald-300'} text-center space-y-4`;
    icon.className = `w-14 h-14 rounded-2xl ${isErr ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'} flex items-center justify-center text-3xl font-extrabold mx-auto shadow-sm`;
    icon.textContent = isErr ? '⚠️' : '✔️';
    titleEl.textContent = title;
    descEl.textContent = message;
    btn.className = `w-full py-2.5 px-5 rounded-xl ${isErr ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'} active:scale-[0.99] text-white text-sm font-extrabold shadow-sm transition`;
    btn.textContent = isErr ? 'OK, Got It' : '✔️ OK';
    modal.classList.remove('hidden');
    setTimeout(() => { try { btn.focus(); } catch (_) {} }, 30);
  };

  window.closeDeliveryOkPopup = function () {
    const modal = document.getElementById('modal-delivery-ok-popup');
    if (modal) modal.classList.add('hidden');
  };

  function askDeliveryConfirm({ icon = '💵', title = 'Confirm Action', message = '', confirmText = '✔️ Confirm' }) {
    const modal = document.getElementById('modal-delivery-confirm');
    const iconEl = document.getElementById('del-confirm-icon');
    const titleEl = document.getElementById('del-confirm-title');
    const descEl = document.getElementById('del-confirm-desc');
    const yesBtn = document.getElementById('btn-del-confirm-yes');
    if (!modal || !titleEl || !descEl || !yesBtn) {
      return Promise.resolve(window.confirm(`${title}\n${message}`));
    }
    if (pendingConfirmResolver) {
      try { pendingConfirmResolver(false); } catch (_) {}
      pendingConfirmResolver = null;
    }
    if (iconEl) iconEl.textContent = icon;
    titleEl.textContent = title;
    descEl.textContent = message;
    yesBtn.textContent = confirmText;
    modal.classList.remove('hidden');
    setTimeout(() => { try { yesBtn.focus(); } catch (_) {} }, 30);
    return new Promise(resolve => {
      pendingConfirmResolver = resolve;
    });
  }

  window.resolveDeliveryConfirmModal = function (accepted) {
    const modal = document.getElementById('modal-delivery-confirm');
    if (modal) modal.classList.add('hidden');
    const fn = pendingConfirmResolver;
    pendingConfirmResolver = null;
    if (typeof fn === 'function') fn(Boolean(accepted));
  };

  window.setDeliveryOrderTypePill = function (typeVal) {
    const sel = document.getElementById('del-portal-pay-filter');
    if (sel) sel.value = typeVal;
    syncOrderTypePillsFromSelect();
    renderDeliveryPortal(true);
  };

  window.syncOrderTypePillsFromSelect = function () {
    const cur = document.getElementById('del-portal-pay-filter')?.value || 'all';
    ['all', 'CASH', 'UPI'].forEach(k => {
      const btn = document.getElementById(`btn-order-type-${k}`);
      if (!btn) return;
      btn.className = cur === k
        ? 'px-2.5 py-1 rounded-lg bg-stone-900 text-white text-[11px] font-extrabold transition shadow-sm'
        : 'px-2.5 py-1 rounded-lg text-stone-700 hover:bg-white text-[11px] font-extrabold transition';
    });
  };

  window.toggleDispatcherAdminBox = function () {
    const box = document.getElementById('del-dispatcher-pin-box');
    if (box) box.classList.toggle('hidden');
  };

  window.submitDeliveryRiderLogin = async function () {
    const raw = document.getElementById('del-login-phone')?.value || '';
    const pin = String(document.getElementById('del-login-pin')?.value || '').trim();
    const p10 = norm10(raw);
    const errEl = document.getElementById('del-login-error');
    const btn = document.getElementById('btn-del-rider-login');
    if (p10.length !== 10) {
      if (errEl) errEl.textContent = 'Enter a valid 10-digit registered Delivery Boy phone number.';
      return;
    }
    if (!pin || pin.length < 6) {
      if (errEl) errEl.textContent = 'Enter your 8-char Delivery Boy Passcode (e.g. Nir@2026).';
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = '⏳ Verifying Rider Login...'; }
    if (errEl) errEl.textContent = '';
    try {
      const res = await API.pushMutation('riderLogin', { phone: p10, pin });
      const payload = (res && res.result) || res || {};
      if (!res || res.ok === false || payload.ok === false || !payload.authToken || !payload.rider) {
        if (errEl) errEl.textContent = payload.error || res.error || 'Invalid Delivery Boy Phone or Passcode.';
        return;
      }
      API.setAuthToken('delivery', payload.authToken);
      activeRiderPhone = p10;
      supervisorMode = false;
      sessionStorage.setItem(K.ACTIVE_DELIVERY_RIDER, p10);
      sessionStorage.removeItem('cc_del_supervisor_mode');
      document.getElementById('del-login-pin').value = '';
      document.getElementById('delivery-login-screen').classList.add('hidden');
      await API.pullFromCloud('syncDelivery');
      renderDeliveryPortal(true);
      showToast(`Welcome, ${payload.rider.name || 'Delivery Partner'}!`, 'success');
    } catch (err) {
      if (errEl) errEl.textContent = err.message || 'Login failed.';
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔐 Verify & Open My Delivery Route →'; }
    }
  };

  window.enterDeliverySupervisorMode = async function () {
    const pin = String(document.getElementById('del-dispatcher-pin')?.value || '').trim();
    const errEl = document.getElementById('del-login-error');
    if (!pin) {
      if (errEl) errEl.textContent = 'Enter Owner or Manager Passcode for Dispatcher View.';
      return;
    }
    if (errEl) errEl.textContent = 'Verifying Admin Passcode...';
    const res = await API.pushMutation('adminLogin', { pin });
    const payload = (res && res.result) || res || {};
    if (!res || res.ok === false || payload.ok === false || !payload.authToken || !['Owner', 'Manager'].includes(payload.admin && payload.admin.role)) {
      if (errEl) errEl.textContent = payload.error || 'Owner or Manager passcode required for Dispatcher View.';
      return;
    }
    API.setAuthToken('delivery', payload.authToken);
    activeRiderPhone = '';
    supervisorMode = true;
    sessionStorage.removeItem(K.ACTIVE_DELIVERY_RIDER);
    sessionStorage.setItem('cc_del_supervisor_mode', '1');
    document.getElementById('del-dispatcher-pin').value = '';
    if (errEl) errEl.textContent = '';
    document.getElementById('delivery-login-screen').classList.add('hidden');
    await API.pullFromCloud('syncDelivery');
    renderDeliveryPortal(true);
    showToast(`Dispatcher View unlocked (${payload.admin.name})`, 'success');
  };

  window.logoutDeliveryPortal = function () {
    activeRiderPhone = '';
    supervisorMode = false;
    API.clearAuthToken('delivery');
    sessionStorage.removeItem(K.ACTIVE_DELIVERY_RIDER);
    sessionStorage.removeItem('cc_del_supervisor_mode');
    if (document.getElementById('del-login-phone')) document.getElementById('del-login-phone').value = '';
    if (document.getElementById('del-login-pin')) document.getElementById('del-login-pin').value = '';
    if (document.getElementById('del-login-error')) document.getElementById('del-login-error').textContent = '';
    document.getElementById('delivery-login-screen').classList.remove('hidden');
  };

  window.forceDeliveryPortalSync = async function () {
    await API.pullFromCloud('syncDelivery');
    renderDeliveryPortal(true);
    showToast('✅ Delivery route synced with Google Sheet!', 'success');
  };

  window.setDeliveryDateFilter = function (mode) {
    const fromEl = document.getElementById('del-portal-from-date');
    const toEl = document.getElementById('del-portal-to-date');
    const val = mode === 'today' ? API.getLocalISODate(0) : '';
    if (fromEl) fromEl.value = val;
    if (toEl) toEl.value = val;
    renderDeliveryPortal(true);
  };

  const RIDER_ETA_OPTIONS = ['5 min', '10 min', '15 min', 'Arriving Now', 'Done'];

  function isOrderDeliveredState(o) {
    if (!o) return false;
    const stg = String(o.deliveryStage || '').trim();
    const sts = String(o.status || '').trim();
    return (
      sts === 'Delivered' ||
      sts === 'Completed' ||
      ['Delivered', 'Handover Pending', 'Cash Verified'].includes(stg)
    );
  }

  window.updateDeliveryEtaFromPortal = async function (orderId, etaVal) {
    const cleanEta = String(etaVal || '').trim();
    if (!cleanEta) return;
    const o = (API.getState().orders || []).find(x => String(x.id) === String(orderId));
    if (isOrderDeliveredState(o) && cleanEta !== 'Done') {
      showDeliveryPopup({
        type: 'error',
        title: '⚠️ Order Already Delivered',
        message: `Token #${o.token} pehle hi Delivered ho chuka hai aur ETA: Done locked hai.`
      });
      return;
    }
    await API.pushMutation('syncDeliveryDispatch', {
      orderId: orderId,
      deliveryEta: cleanEta
    });
    renderDeliveryPortal(true);
    showDeliveryPopup({
      type: 'success',
      title: '✔️ OK Successfully',
      message: `Token #${o ? o.token : ''} ETA "${cleanEta}" par update & Sheet mein sync ho gaya.`
    });
  };

  window.copyDeliveryAddressFromPortal = async function (orderId) {
    const o = (API.getState().orders || []).find(x => String(x.id) === String(orderId));
    if (!o) return;
    const parts = [
      o.buyerName ? `Buyer: ${o.buyerName} (${o.buyerPhone || ''})` : '',
      o.routeName ? `Route: ${o.routeName}` : '',
      o.address ? `Address: ${o.address}` : '',
      o.gpsLink ? `Map: ${o.gpsLink}` : ''
    ].filter(Boolean);
    const textToCopy = parts.join(' | ');
    if (!textToCopy) {
      showToast('No address available to copy', 'error');
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast('📋 Delivery address copied!', 'success');
    } catch (_) {
      showToast('Copied address details', 'info');
    }
  };

  window.markBuyerNotReceivedFromPortal = async function (orderId) {
    const o = (API.getState().orders || []).find(x => String(x.id) === String(orderId));
    if (!o) return;
    if (isOrderDeliveredState(o)) {
      showDeliveryPopup({
        type: 'error',
        title: '⚠️ Order Already Delivered',
        message: `Token #${o.token} pehle hi Delivered ho chuka hai.`
      });
      return;
    }
    const ok = await askDeliveryConfirm({
      icon: '⚠️',
      title: `Buyer Not Received (#${o.token})?`,
      message: `Token #${o.token} ko "Buyer Not Received" mark karein?
(COD amount Payable mein add nahi hoga)`,
      confirmText: 'Mark Not Received'
    });
    if (!ok) return;

    const prevNote = String(o.note || '').trim();
    const nextNote = prevNote.toLowerCase().includes('buyer not received')
      ? prevNote
      : [prevNote, 'Buyer Not Received'].filter(Boolean).join(' • ');
    await API.pushMutation('syncDeliveryDispatch', {
      orderId: orderId,
      deliveryStage: 'Buyer Not Received',
      cancelReason: 'Buyer Not Received',
      note: nextNote
    });
    renderDeliveryPortal(true);
    showDeliveryPopup({
      type: 'success',
      title: '✔️ OK Successfully',
      message: `Token #${o.token} "Buyer Not Received" mark & sync ho gaya.`
    });
  };

  window.requestCodCashHandoverAtCounter = async function () {
    if (isHandoverInFlight) return;
    const st = API.getState();
    const allDel = (st.orders || []).filter(o => String(o.mode || '').trim() === 'Delivery');
    const riderSelVal = document.getElementById('del-portal-rider-filter')?.value || 'all';
    const eligibleCod = allDel.filter(o => {
      if (String(o.paymentMethod || '').toUpperCase() !== 'CASH') return false;
      if (o.status === 'Cancelled' || o.status === 'Returned') return false;
      const stg = String(o.deliveryStage || '').trim();
      if (stg === 'Buyer Not Received' || stg === 'Handover Pending' || stg === 'Cash Verified') return false;
      const doneStage = (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered');
      if (!doneStage) return false;
      if (activeRiderPhone && !supervisorMode) {
        const matchP = norm10(o.deliveryBoyPhone) === activeRiderPhone;
        const riders = st.deliveryRiders || [];
        const lr = riders.find(r => norm10(r.phone) === activeRiderPhone);
        const matchN = lr && String(o.deliveryBoyName || '').trim().toLowerCase() === String(lr.name || '').trim().toLowerCase();
        if (!matchP && !matchN) return false;
      } else if (riderSelVal !== 'all') {
        const rName = String(o.deliveryBoyName || '').trim() || 'Unassigned';
        if (rName !== riderSelVal) return false;
      }
      return true;
    });

    const totalCash = eligibleCod.reduce((s, o) => s + getOrderCodCashDue(o), 0);
    if (!eligibleCod.length || totalCash <= 0) {
      showDeliveryPopup({
        type: 'error',
        title: '⚠️ Payable: ₹0.00 (No Cash Pending)',
        message: 'Cash pehle hi Counter par deposit ho chuka hai ya abhi Payable ₹0.00 hai. Dobara deposit allowed nahi hai.'
      });
      return;
    }

    const ok = await askDeliveryConfirm({
      icon: '💵',
      title: 'Cash Deposited at Counter?',
      message: `Payable: ₹${totalCash.toFixed(2)} (${eligibleCod.length} COD order)
Counter par cash deposit confirm karein?`,
      confirmText: '✔️ Confirm Deposit'
    });
    if (!ok) return;

    isHandoverInFlight = true;
    try {
      for (let i = 0; i < eligibleCod.length; i++) {
        await API.pushMutation('syncDeliveryDispatch', {
          orderId: eligibleCod[i].id,
          deliveryStage: 'Handover Pending'
        });
      }
      renderDeliveryPortal(true);
      showDeliveryPopup({
        type: 'success',
        title: '✔️ OK Successfully',
        message: `₹${totalCash.toFixed(2)} Cash Deposited at Counter (${eligibleCod.length} COD order) record ho gaya & Admin verification ke liye sync ho gaya!`
      });
    } finally {
      isHandoverInFlight = false;
    }
  };

  window.updateDeliveryOrderStageFromPortal = async function (orderId, nextStage) {
    const key = String(orderId);
    if (inFlightOrderIds.has(key)) return;
    const o = (API.getState().orders || []).find(x => String(x.id) === key);
    if (!o) return;
    const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
    const amtLabel = (isCod ? getOrderCodCashDue(o) : Number(o.totalAmount || 0)).toFixed(2);
    const alreadyDelivered = isOrderDeliveredState(o);

    if (nextStage === 'Delivered') {
      if (alreadyDelivered) {
        showDeliveryPopup({
          type: 'error',
          title: '⚠️ Already Delivered & Locked',
          message: isCod
            ? `Token #${o.token} ka ₹${amtLabel} COD Cash buyer se pehle hi collect & Delivered mark ho chuka hai (ETA: Done). Dobara entry allowed nahi hai.`
            : `Token #${o.token} pehle hi Delivered mark ho chuka hai (ETA: Done).`
        });
        return;
      }

      const ok = await askDeliveryConfirm({
        icon: isCod ? '💵' : '✅',
        title: `Confirm Delivered? (#${o.token})`,
        message: isCod
          ? `Verify ₹${amtLabel} COD Cash buyer se collect ho gaya.

Delivery Stage = Delivered & ETA = Done auto-update hoga.`
          : `Order #${o.token} buyer ko deliver ho gaya?

Delivery Stage = Delivered & ETA = Done auto-update hoga.`,
        confirmText: '✔️ Confirm Delivered'
      });
      if (!ok) return;

      inFlightOrderIds.add(key);
      try {
        await API.pushMutation('syncDeliveryDispatch', {
          orderId: orderId,
          deliveryStage: 'Delivered',
          deliveryEta: 'Done'
        });
        renderDeliveryPortal(true);
        showDeliveryPopup({
          type: 'success',
          title: '✔️ OK Successfully',
          message: isCod
            ? `Token #${o.token} Delivered • ₹${amtLabel} COD Cash buyer se collect ho gaya & Payable mein add ho gaya (ETA: Done synced).`
            : `Token #${o.token} Delivered & ETA: Done Buyer, Admin aur Sheet mein auto-update ho gaya!`
        });
      } finally {
        inFlightOrderIds.delete(key);
      }
      return;
    }

    if (alreadyDelivered) {
      showDeliveryPopup({
        type: 'error',
        title: '⚠️ Order Already Delivered',
        message: `Token #${o.token} pehle hi Delivered ho chuka hai. Stage wapas "${nextStage}" par change nahi ho sakta.`
      });
      return;
    }

    inFlightOrderIds.add(key);
    try {
      await API.pushMutation('syncDeliveryDispatch', {
        orderId: orderId,
        deliveryStage: nextStage
      });
      renderDeliveryPortal(true);
      showDeliveryPopup({
        type: 'success',
        title: '✔️ OK Successfully',
        message: `Token #${o.token} stage "${nextStage}" par update & Sheet mein sync ho gaya.`
      });
    } finally {
      inFlightOrderIds.delete(key);
    }
  };

  window.printAssignedDeliveryRoute = function () {
    renderDeliveryPortal(true);
    setTimeout(() => window.print(), 80);
  };

  function buildAssignedDateWisePrintSheet(assignedOrders, meta) {
    const printEl = document.getElementById('delivery-route-printable');
    if (!printEl) return;

    const dateSorted = [...assignedOrders].sort((a, b) => {
      const da = `${a.date || ''} ${a.time || ''}`;
      const db = `${b.date || ''} ${b.time || ''}`;
      if (da !== db) return da.localeCompare(db);
      return Number(a.token || 0) - Number(b.token || 0);
    });

    const validRows = dateSorted.filter(o => o.status !== 'Cancelled' && o.status !== 'Returned');
    const codSum = validRows.filter(o => String(o.paymentMethod || '').toUpperCase() === 'CASH').reduce((s, o) => s + getOrderCodCashDue(o), 0);
    const upiSum = validRows.filter(o => String(o.paymentMethod || '').toUpperCase() !== 'CASH').reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const grandSum = codSum + upiSum;

    printEl.innerHTML = `
      <div style="border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;">
        <div>
          <div style="font-size: 16px; font-weight: 800; letter-spacing: 0.02em;">${API.escapeHTML(meta.brandName)} — ASSIGNED DELIVERY ROUTE SHEET</div>
          <div style="font-size: 12px; margin-top: 3px;">
            Rider: <strong>${API.escapeHTML(meta.riderLabel)}</strong>
            ${meta.riderPhone ? ` (${API.escapeHTML(meta.riderPhone)})` : ''}
            &nbsp;•&nbsp; Date Range: <strong>${API.escapeHTML(meta.dateLabel)}</strong>
          </div>
          <div style="font-size: 11px; color: #475569; margin-top: 2px;">
            Route Filter: <strong>${API.escapeHTML(meta.routeLabel)}</strong> &nbsp;•&nbsp; Order Type: <strong>${API.escapeHTML(meta.payLabel)}</strong>
          </div>
        </div>
        <div style="text-align: right; font-family: monospace; font-size: 11px;">
          <div>Printed: ${API.escapeHTML(new Date().toLocaleString())}</div>
          <div>Assigned Orders: <strong>${validRows.length}</strong></div>
          <div>COD Cash: <strong>₹${codSum.toFixed(2)}</strong> | UPI Paid: <strong>₹${upiSum.toFixed(2)}</strong></div>
          <div style="font-size: 12px; font-weight: 800;">Total Value: ₹${grandSum.toFixed(2)}</div>
        </div>
      </div>

      ${dateSorted.length ? `
        <table>
          <thead>
            <tr>
              <th style="width: 30px;">#</th>
              <th style="width: 88px;">Date &amp; Time</th>
              <th style="width: 58px;">Token</th>
              <th style="width: 140px;">Customer &amp; Phone</th>
              <th>Route &amp; Delivery Address</th>
              <th style="width: 145px;">Items</th>
              <th style="width: 90px;">Mode &amp; Amt</th>
              <th style="width: 95px;">Status / Sign</th>
            </tr>
          </thead>
          <tbody>
            ${dateSorted.map((o, idx) => {
              const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
              const isDone = isOrderDeliveredState(o);
              return `
                <tr>
                  <td style="font-family: monospace; font-weight: 700;">${idx + 1}</td>
                  <td style="font-family: monospace;">${API.escapeHTML(formatCleanDelDate(o.date))}<br/><span style="color:#475569;">${API.escapeHTML(formatCleanDelTime(o.time))}</span></td>
                  <td style="font-family: monospace; font-weight: 800; font-size: 12px;">#${o.token}</td>
                  <td><strong>${API.escapeHTML(o.buyerName || 'Customer')}</strong><br/><span style="font-family: monospace;">${API.escapeHTML(o.buyerPhone || '')}</span></td>
                  <td>
                    ${o.routeName ? `<strong>[${API.escapeHTML(o.routeName)}]</strong> ` : ''}
                    ${API.escapeHTML(o.address || '—')}
                  </td>
                  <td>${(o.items || []).map(i => `${i.qty}× ${API.escapeHTML(i.name)}`).join(', ')}</td>
                  <td style="font-family: monospace;">
                    <strong>${isCod ? 'CASH (COD)' : 'UPI PAID'}</strong><br/>
                    ₹${(isCod ? getOrderCodCashDue(o) : Number(o.totalAmount || 0)).toFixed(2)}
                  </td>
                  <td>${isDone ? '✅ Delivered' : API.escapeHTML(o.deliveryStage || o.status || 'Pending')}<br/><span style="color:#94a3b8;">Sign: ________</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      ` : `<div style="padding: 24px; text-align: center; border: 1px dashed #cbd5e1; font-size: 12px;">No assigned delivery orders found for the selected rider/date filter.</div>`}
    `;
  }

  window.renderDeliveryPortal = function (forceRebuild = false) {
    updateRiderDutyModeUI();
    syncOrderTypePillsFromSelect();
    const st = API.getState();
    const brandName = st.settings?.header_cms?.cafeName || 'DAILY2KART';
    const brandEl = document.getElementById('del-header-brand');
    if (brandEl) brandEl.textContent = `${brandName} Delivery`;

    const allDelOrders = (st.orders || []).filter(o => String(o.mode || '').trim() === 'Delivery');
    const riders = st.deliveryRiders || [];
    const loggedRider = activeRiderPhone ? riders.find(r => norm10(r.phone) === activeRiderPhone) : null;

    const badgeEl = document.getElementById('del-active-rider-badge');
    if (badgeEl) {
      badgeEl.textContent = loggedRider
        ? `🛵 ${loggedRider.name} (${loggedRider.phone})`
        : (activeRiderPhone ? `🛵 Rider (${activeRiderPhone})` : 'All Delivery Boys');
    }

    // Populate Delivery Boy filter without clobbering user's open select dropdown
    const riderSel = document.getElementById('del-portal-rider-filter');
    if (riderSel && document.activeElement !== riderSel) {
      const prevR = riderSel.value || 'all';
      const riderNames = Array.from(new Set([
        ...riders.map(r => String(r.name || '').trim()).filter(Boolean),
        ...allDelOrders.map(o => String(o.deliveryBoyName || '').trim() || 'Unassigned')
      ]));
      const nextRiderOptsHtml = `<option value="all">All Delivery Boys (${riderNames.length})</option>` +
        riderNames.map(rn => `<option value="${API.escapeHTML(rn)}">${API.escapeHTML(rn)}</option>`).join('');
      if (riderSel.innerHTML !== nextRiderOptsHtml) {
        riderSel.innerHTML = nextRiderOptsHtml;
      }
      if (loggedRider && !supervisorMode) {
        riderSel.value = loggedRider.name;
      } else if (prevR && riderNames.includes(prevR)) {
        riderSel.value = prevR;
      } else {
        riderSel.value = 'all';
      }
    }

    // Populate Route Name (Orders AI) filter without clobbering open select
    const routeSel = document.getElementById('del-portal-route-filter');
    if (routeSel && document.activeElement !== routeSel) {
      const prevRoute = routeSel.value || 'all';
      const routes = Array.from(new Set(allDelOrders.map(o => String(o.routeName || '').trim()).filter(Boolean)));
      const nextRouteOptsHtml = `<option value="all">All Routes (${routes.length})</option>` +
        routes.map(rt => `<option value="${API.escapeHTML(rt)}">${API.escapeHTML(rt)}</option>`).join('');
      if (routeSel.innerHTML !== nextRouteOptsHtml) {
        routeSel.innerHTML = nextRouteOptsHtml;
      }
      if (prevRoute && routes.includes(prevRoute)) routeSel.value = prevRoute;
      else routeSel.value = 'all';
    }

    const selRider = riderSel ? riderSel.value : 'all';
    const selRoute = routeSel ? routeSel.value : 'all';
    const selPay = document.getElementById('del-portal-pay-filter')?.value || 'all';
    const fromDate = document.getElementById('del-portal-from-date')?.value || '';
    const toDate = document.getElementById('del-portal-to-date')?.value || '';
    const selStage = document.getElementById('del-portal-stage-filter')?.value || 'all';

    const filtered = allDelOrders.filter(o => {
      if (activeRiderPhone && !supervisorMode) {
        const oRiderPhone = norm10(o.deliveryBoyPhone);
        const oRiderName = String(o.deliveryBoyName || '').trim().toLowerCase();
        const matchPhone = oRiderPhone && oRiderPhone === activeRiderPhone;
        const matchName = loggedRider && oRiderName === String(loggedRider.name || '').trim().toLowerCase();
        if (!matchPhone && !matchName) return false;
      } else if (selRider !== 'all') {
        const rName = String(o.deliveryBoyName || '').trim() || 'Unassigned';
        if (rName !== selRider) return false;
      }
      if (selRoute !== 'all' && String(o.routeName || '').trim() !== selRoute) return false;
      const isCodRow = String(o.paymentMethod || '').toUpperCase() === 'CASH';
      if (selPay === 'COD' && !isCodRow) return false;
      if ((selPay === 'UPI' || selPay === 'PREPAID') && isCodRow) return false;
      const oDate = String(o.date || '').trim();
      if (fromDate && oDate < fromDate) return false;
      if (toDate && oDate > toDate) return false;
      if (selStage === 'Delivered' && !isOrderDeliveredState(o)) return false;
      if (selStage === 'Buyer Not Received' && String(o.deliveryStage || '').trim() !== 'Buyer Not Received') return false;
      if (selStage === 'active' && (isOrderDeliveredState(o) || o.status === 'Cancelled' || o.status === 'Returned')) return false;
      return true;
    }).sort((a, b) => {
      const aDone = isOrderDeliveredState(a) ? 1 : 0;
      const bDone = isOrderDeliveredState(b) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return Number(b.token || 0) - Number(a.token || 0);
    });

    const validOrders = filtered.filter(o => o.status !== 'Cancelled' && o.status !== 'Returned');
    const codOrders = validOrders.filter(o => String(o.paymentMethod || '').toUpperCase() === 'CASH');
    const onlineOrders = validOrders.filter(o => String(o.paymentMethod || '').toUpperCase() !== 'CASH');

    const codHandoverPending = codOrders
      .filter(o => String(o.deliveryStage || '').trim() === 'Handover Pending')
      .reduce((s, o) => s + getOrderCodCashDue(o), 0);
    const codVerified = codOrders
      .filter(o => String(o.deliveryStage || '').trim() === 'Cash Verified')
      .reduce((s, o) => s + getOrderCodCashDue(o), 0);
    const codPayableNow = codOrders
      .filter(o => {
        const stg = String(o.deliveryStage || '').trim();
        const isDone = (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered');
        return isDone && stg !== 'Handover Pending' && stg !== 'Cash Verified';
      })
      .reduce((s, o) => s + getOrderCodCashDue(o), 0);
    const codPendingDelivery = codOrders
      .filter(o => !isOrderDeliveredState(o))
      .reduce((s, o) => s + getOrderCodCashDue(o), 0);
    const codCollected = codPayableNow + codHandoverPending + codVerified;
    const totalCodFromBuyer = codCollected + codPendingDelivery;
    const onlinePrepaidTotal = onlineOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const deliveryBoyPayable = codPayableNow;

    // Play alert bell on newly assigned active orders ONLY in Active mode
    const activeIdsNow = validOrders.filter(o => !isOrderDeliveredState(o)).map(o => String(o.id));
    if (lastKnownAssignedIds !== null) {
      const hasNewOrder = activeIdsNow.some(id => !lastKnownAssignedIds.has(id));
      if (hasNewOrder) playRiderBellIfActive();
    }
    lastKnownAssignedIds = new Set(activeIdsNow);

    // Build dedicated Assigned-Only Date-Wise Print Route Sheet (excludes Unassigned orders)
    const assignedOnlyForPrint = filtered.filter(o => {
      const rName = String(o.deliveryBoyName || '').trim();
      const rPhone = norm10(o.deliveryBoyPhone);
      return Boolean((rName && rName.toLowerCase() !== 'unassigned') || rPhone.length === 10);
    });
    const dateLabelText = (fromDate && toDate)
      ? (fromDate === toDate ? fromDate : `${fromDate} to ${toDate}`)
      : (fromDate ? `From ${fromDate}` : (toDate ? `Up to ${toDate}` : 'All Dates'));
    buildAssignedDateWisePrintSheet(assignedOnlyForPrint, {
      brandName,
      riderLabel: loggedRider ? loggedRider.name : (selRider !== 'all' ? selRider : 'All Assigned Riders'),
      riderPhone: loggedRider ? loggedRider.phone : '',
      dateLabel: dateLabelText,
      routeLabel: selRoute !== 'all' ? selRoute : 'All Routes',
      payLabel: selPay === 'COD' ? 'CASH (COD)' : (selPay === 'UPI' ? 'UPI (Prepaid)' : 'All (CASH + UPI)')
    });

    // Skip redundant DOM rewrite during 3s poll if state & filters are identical (prevents tap/click loss!)
    const sig = JSON.stringify({
      selRider, selRoute, selPay, fromDate, toDate, selStage, activeRiderPhone, supervisorMode,
      delOrdersPage, delOrdersPageSize,
      orders: filtered.map(o => [o.id, o.status, o.deliveryStage, o.deliveryEta, o.deliveryBoyName, o.routeName, o.totalAmount, o.paymentMethod])
    });
    if (!forceRebuild && sig === lastRenderSignature) {
      return;
    }
    lastRenderSignature = sig;

    const kpiEl = document.getElementById('del-portal-kpi-cards');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="bg-white rounded-2xl border-2 border-rose-300 p-4 shadow-sm flex flex-col justify-between gap-2">
          <div>
            <div class="text-[10px] font-extrabold uppercase text-rose-800">💵 Cash Payable (To Deposit at Counter)</div>
            <div class="text-2xl font-mono font-extrabold text-rose-700 mt-1">₹${deliveryBoyPayable.toFixed(2)}</div>
            <div class="text-[11px] text-stone-600 mt-1">Collected Cash Due Now • In-Transit COD: <strong>₹${codPendingDelivery.toFixed(0)}</strong></div>
          </div>
          <button type="button" id="btn-del-cash-handover" onclick="requestCodCashHandoverAtCounter()"
            class="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-stone-950 text-xs font-extrabold shadow-md ring-2 ring-amber-300 transition">
            💵 Cash Deposited at Counter
          </button>
        </div>
        <div class="bg-white rounded-2xl border border-amber-300 p-4 shadow-sm flex flex-col justify-between gap-2">
          <div>
            <div class="text-[10px] font-extrabold uppercase text-amber-900">🧾 Counter Deposit &amp; Verification Status</div>
            <div class="text-lg font-mono font-extrabold text-amber-950 mt-1">Pending Verify: ₹${codHandoverPending.toFixed(2)}</div>
            <div class="text-[11px] text-emerald-800 mt-1">✅ Verified by Admin: <strong>₹${codVerified.toFixed(2)}</strong> • Total COD: <strong>₹${totalCodFromBuyer.toFixed(0)}</strong></div>
          </div>
          <span class="inline-block w-fit px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-mono text-[10px] font-bold">
            COD Orders: ${codOrders.length}
          </span>
        </div>
        <div class="bg-white rounded-2xl border border-emerald-300 p-4 shadow-sm">
          <div class="text-[10px] font-extrabold uppercase text-emerald-800">📱 Online / UPI Paid Orders</div>
          <div class="text-2xl font-mono font-extrabold text-emerald-700 mt-1">₹${onlinePrepaidTotal.toFixed(2)}</div>
          <div class="text-[11px] text-stone-600 mt-1">${onlineOrders.length} prepaid order(s) (₹0 cash payable)</div>
        </div>
        <div class="bg-white rounded-2xl border border-sky-300 p-4 shadow-sm">
          <div class="text-[10px] font-extrabold uppercase text-sky-800">🛵 Total Assigned Deliveries</div>
          <div class="text-2xl font-mono font-extrabold text-sky-900 mt-1">${validOrders.length}</div>
          <div class="text-[11px] text-stone-600 mt-1">COD: ${codOrders.length} • Online: ${onlineOrders.length}</div>
        </div>
      `;
    }

    const riderMap = {};
    validOrders.forEach(o => {
      const rKey = String(o.deliveryBoyName || '').trim() || 'Unassigned';
      if (!riderMap[rKey]) riderMap[rKey] = { name: rKey, phone: o.deliveryBoyPhone || '', totalOrders: 0, codCollected: 0, codPending: 0, online: 0 };
      riderMap[rKey].totalOrders += 1;
      const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
      const amt = isCod ? getOrderCodCashDue(o) : Number(o.totalAmount || 0);
      const isDelDone = isOrderDeliveredState(o);
      const dStg = String(o.deliveryStage || '').trim();
      if (isCod) {
        if (isDelDone && dStg !== 'Handover Pending' && dStg !== 'Cash Verified') riderMap[rKey].codCollected += amt;
        else if (dStg === 'Handover Pending' || dStg === 'Cash Verified') riderMap[rKey].codSettled = (riderMap[rKey].codSettled || 0) + amt;
        else riderMap[rKey].codPending += amt;
      } else {
        riderMap[rKey].online += amt;
      }
    });

    const brkEl = document.getElementById('del-portal-rider-breakdown');
    if (brkEl) {
      brkEl.innerHTML = Object.values(riderMap).map(rm => `
        <div class="p-3 rounded-2xl bg-white border border-sky-200 text-xs space-y-1 shadow-sm">
          <div class="flex items-center justify-between gap-1">
            <span class="font-extrabold text-sky-950 truncate">🛵 ${API.escapeHTML(rm.name)}</span>
            <span class="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-mono text-[10px] font-bold">${rm.totalOrders} orders</span>
          </div>
          ${rm.phone ? `<div class="text-[10px] font-mono text-stone-500">${API.escapeHTML(rm.phone)}</div>` : ''}
          <div class="pt-1 border-t border-stone-100 flex justify-between font-mono text-[11px]">
            <span class="text-amber-900">COD Total: <strong>₹${(rm.codCollected + rm.codPending).toFixed(0)}</strong></span>
            <span class="text-rose-700">Payable: <strong>₹${rm.codCollected.toFixed(0)}</strong></span>
          </div>
        </div>
      `).join('');
    }

    const gridEl = document.getElementById('del-portal-orders-grid');
    const pagBarEl = document.getElementById('del-portal-orders-pagination');
    if (!gridEl) return;
    if (!filtered.length) {
      gridEl.innerHTML = `<div class="md:col-span-2 lg:col-span-3 bg-white rounded-2xl border border-stone-200 p-10 text-center text-xs text-stone-500">No delivery orders found for the selected filter.</div>`;
      if (pagBarEl) pagBarEl.innerHTML = `<span class="text-stone-400 font-mono">Showing 0 orders</span>`;
      return;
    }

    const totalDelPages = Math.max(1, Math.ceil(filtered.length / delOrdersPageSize));
    if (delOrdersPage > totalDelPages) delOrdersPage = totalDelPages;
    const dStart = (delOrdersPage - 1) * delOrdersPageSize;
    const pagedFiltered = filtered.slice(dStart, dStart + delOrdersPageSize);

    if (pagBarEl) {
      const pNums = [];
      for (let p = 1; p <= totalDelPages; p++) {
        pNums.push(`<button type="button" onclick="setDeliveryOrdersPage(${p})" class="px-2.5 py-1 rounded-lg font-mono font-bold ${p === delOrdersPage ? 'bg-sky-800 text-white' : 'bg-stone-100 hover:bg-stone-200 text-stone-700'}">${p}</button>`);
      }
      pagBarEl.innerHTML = `
        <div class="flex flex-wrap items-center gap-1">
          <button type="button" onclick="setDeliveryOrdersPage(1)" ${delOrdersPage <= 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">« First</button>
          <button type="button" onclick="setDeliveryOrdersPage(${delOrdersPage - 1})" ${delOrdersPage <= 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">‹ Prev</button>
          ${pNums.join('')}
          <button type="button" onclick="setDeliveryOrdersPage(${delOrdersPage + 1})" ${delOrdersPage >= totalDelPages ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Next ›</button>
          <button type="button" onclick="setDeliveryOrdersPage(${totalDelPages})" ${delOrdersPage >= totalDelPages ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Last »</button>
        </div>
        <div class="flex items-center gap-2 font-mono text-stone-600">
          <label class="text-[11px]">Rows:</label>
          <select onchange="setDeliveryOrdersPageSize(this.value)" class="px-2 py-1 rounded-lg border border-stone-300 bg-white font-bold text-xs">
            ${[6, 12, 24, 50].map(sz => `<option value="${sz}" ${delOrdersPageSize === sz ? 'selected' : ''}>${sz}</option>`).join('')}
          </select>
          <span>Page ${delOrdersPage}/${totalDelPages} (${filtered.length})</span>
        </div>
      `;
    }

    const stages = ['Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'];

    gridEl.innerHTML = pagedFiltered.map(o => {
      const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
      const isDelivered = isOrderDeliveredState(o);
      const cleanBuyerPhone = String(o.buyerPhone || '').replace(/[^\d+]/g, '');
      const hasGps = /^https?:\/\//i.test(String(o.gpsLink || '').trim());

      return `
        <div class="delivery-order-card bg-white rounded-2xl border ${isDelivered ? 'border-emerald-300' : 'border-sky-200'} p-4 shadow-sm flex flex-col justify-between gap-3">
          <div class="space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-mono font-extrabold text-lg text-stone-900">#${o.token}</span>
                  <span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${isDelivered ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-900'}">${API.escapeHTML(o.deliveryStage || o.status)}</span>
                  <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${isCod ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}">
                    ${isCod ? '💵 COD COLLECT' : '📱 ONLINE PAID'}
                  </span>
                </div>
                <div class="text-[11px] text-stone-500 mt-0.5">${API.escapeHTML(formatCleanDelDate(o.date))} • ${API.escapeHTML(formatCleanDelTime(o.time))} • Rider: <strong>${API.escapeHTML(o.deliveryBoyName || 'Unassigned')}</strong></div>
              </div>
              <div class="text-right font-mono">
                <div class="text-base font-extrabold ${isCod ? 'text-amber-800' : 'text-emerald-700'}">₹${(isCod ? getOrderCodCashDue(o) : Number(o.totalAmount || 0)).toFixed(2)}${Number(o.walletUsed || 0) > 0 ? `<div class="text-[9px] font-bold text-emerald-700">Wallet ₹${Number(o.walletUsed).toFixed(0)} Paid</div>` : ''}</div>
                <div class="text-[9px] font-bold uppercase text-stone-400">${isCod ? 'Cash Due' : 'Prepaid'}</div>
              </div>
            </div>

            <!-- Route Name (Orders AI), Address (Orders W), GPS Pin (Orders AG), UTR (Orders AF) -->
            <div class="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs space-y-1.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="font-extrabold text-sky-950">🗺️ Route (AI): <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-950">${API.escapeHTML(o.routeName || 'General Area')}</span></span>
                <span class="font-mono text-[10px] font-bold ${isDelivered ? 'text-emerald-700' : 'text-sky-800'}">⏱️ ETA: ${isDelivered ? 'Done' : API.escapeHTML(o.deliveryEta || 'Not Set')}</span>
              </div>
              <div class="flex items-start justify-between gap-2">
                <div class="text-stone-800 min-w-0"><strong>📍 Address (W):</strong> ${API.escapeHTML(o.address || 'Address not provided')}</div>
                <button type="button" onclick="copyDeliveryAddressFromPortal('${API.escapeHTML(String(o.id))}')"
                  class="px-2 py-0.5 rounded-md bg-white hover:bg-amber-50 border border-stone-300 text-[10px] font-bold text-stone-800 shrink-0">📋 Copy</button>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                ${hasGps
                  ? `<a href="${API.escapeHTML(o.gpsLink)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-extrabold shadow-sm">📍 Open GPS Pin (AG) ↗</a>`
                  : `<span class="text-[10px] text-stone-400">No GPS pin link attached</span>`}
                ${o.utrNo ? `<span class="font-mono text-[10px] text-emerald-800 font-bold">UTR: ${API.escapeHTML(o.utrNo)}</span>` : ''}
              </div>
            </div>

            <!-- Buyer Contact -->
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-50 border border-stone-200/80 text-xs">
              <div>
                <div class="font-bold text-stone-900">👤 ${API.escapeHTML(o.buyerName || 'Customer')}</div>
                <div class="font-mono text-[11px] text-stone-500">${API.escapeHTML(o.buyerPhone || '')}</div>
              </div>
              ${cleanBuyerPhone ? `
                <div class="flex items-center gap-1.5">
                  <a href="tel:${API.escapeHTML(cleanBuyerPhone)}" class="px-2.5 py-1 rounded-lg bg-white border border-stone-300 text-[11px] font-bold text-sky-800">📞 Call</a>
                  <a href="https://wa.me/${API.escapeHTML(cleanBuyerPhone.replace(/^\+/, ''))}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">💬 WhatsApp</a>
                </div>
              ` : ''}
            </div>

            <!-- Order Items -->
            <div class="text-[11px] text-stone-600 bg-stone-50/70 rounded-xl px-3 py-2 border border-stone-100">
              ${(o.items || []).map(i => `${i.qty}× ${API.escapeHTML(i.name)}`).join(', ')}
            </div>
          </div>

          <!-- Quick 1-Tap ETA Chips (Auto-locked to Done on Delivered) -->
          <div class="pt-2 border-t border-stone-100 space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-amber-900">⏱️ ETA Update</span>
              <span class="font-mono text-[10px] font-bold ${isDelivered ? 'text-emerald-700' : 'text-stone-500'}">${isDelivered ? 'Done (Locked)' : API.escapeHTML(o.deliveryEta || 'Not Set')}</span>
            </div>
            <div class="flex flex-wrap gap-1">
              ${RIDER_ETA_OPTIONS.map(etaOpt => {
                const isDonePill = etaOpt === 'Done';
                const isEtaActive = isDelivered ? isDonePill : (String(o.deliveryEta || '').trim().toLowerCase() === etaOpt.toLowerCase());
                const isLockedEtaBtn = isDelivered && !isDonePill;
                return `
                  <button type="button" ${isLockedEtaBtn ? 'disabled' : ''} onclick="updateDeliveryEtaFromPortal('${API.escapeHTML(String(o.id))}', '${API.escapeHTML(etaOpt)}')"
                    class="px-2 py-1 rounded-md border text-[10px] font-mono font-extrabold transition ${isEtaActive ? 'bg-amber-600 text-white border-amber-700 shadow-sm' : (isLockedEtaBtn ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed opacity-60' : 'bg-amber-50/70 hover:bg-amber-100 text-amber-950 border-amber-200')}">
                    ${API.escapeHTML(etaOpt)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Quick Delivery Stage Controls -->
          <div class="pt-1.5 flex flex-wrap gap-1.5">
            ${stages.map(stg => {
              const isCur = String(o.deliveryStage || '') === stg || (stg === 'Delivered' && isDelivered);
              const isStageLocked = isDelivered && stg !== 'Delivered';
              const delLabel = isDelivered && stg === 'Delivered'
                ? (isCod ? '✔️ COD Collected & Delivered' : '✔️ Delivered (Done)')
                : (stg === 'Delivered' ? '✅ Delivered' : stg);
              return `
                <button type="button" ${isStageLocked ? 'disabled' : ''} onclick="updateDeliveryOrderStageFromPortal('${API.escapeHTML(String(o.id))}', '${API.escapeHTML(stg)}')"
                  class="flex-1 min-w-[90px] py-1.5 px-2 rounded-lg border text-[10px] font-extrabold transition ${isCur ? 'bg-emerald-600 text-white border-emerald-700' : (isStageLocked ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed opacity-60' : 'bg-stone-50 hover:bg-sky-50 text-stone-800 border-stone-200')}">
                  ${delLabel}
                </button>
              `;
            }).join('')}
            ${isDelivered ? '' : `
              <button type="button" onclick="markBuyerNotReceivedFromPortal('${API.escapeHTML(String(o.id))}')"
                class="w-full py-1.5 px-2 rounded-lg border text-[10px] font-extrabold transition ${String(o.deliveryStage || '') === 'Buyer Not Received' ? 'bg-rose-600 text-white border-rose-700' : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-200'}">
                ⚠️ Buyer Not Received
              </button>
            `}
          </div>
        </div>
      `;
    }).join('');
  };

  window.addEventListener('DOMContentLoaded', () => {
    if ((activeRiderPhone || supervisorMode) && API.getAuthToken('delivery')) {
      document.getElementById('delivery-login-screen').classList.add('hidden');
    } else {
      activeRiderPhone = '';
      supervisorMode = false;
      sessionStorage.removeItem(K.ACTIVE_DELIVERY_RIDER);
      sessionStorage.removeItem('cc_del_supervisor_mode');
    }
    API.startAutoSync({
      role: 'syncDelivery',
      intervalMs: CFG.ADMIN_SYNC_INTERVAL_MS || 3000,
      onUpdate: (_st, meta) => {
        if (meta && meta.source === 'auth_required') { logoutDeliveryPortal(); return; }
        renderDeliveryPortal(false);
      },
      onStatusChange: (status, detail) => {
        const icon = document.getElementById('del-sync-icon');
        const label = document.getElementById('del-sync-label');
        if (!icon || !label) return;
        if (status === 'synced') {
          icon.textContent = '✅';
          label.textContent = 'Sheet Synced';
        } else if (status === 'syncing') {
          icon.textContent = '⏳';
          label.textContent = 'Syncing...';
        } else {
          label.textContent = detail || 'Live';
        }
      }
    });
  });
})();
