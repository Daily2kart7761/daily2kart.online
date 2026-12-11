/**
 * ============================================================================
 * modules/delivery/delivery.js — DEDICATED DELIVERY BOY PORTAL (/delivery) (V6.20.28)
 * Displays:
 * - Delivery Boy-wise & routeName (Orders AI) wise orders
 * - Customer Address (Orders W) & clickable gpsLink (Orders AG)
 * - COD Cash Collection from Buyer & Delivery Boy Payable Amount
 * ============================================================================
 */
(function () {
  const CFG = window.POS_CONFIG;
  const K = CFG.STORAGE_KEYS;
  const API = window.POS_API;

  let activeRiderPhone = sessionStorage.getItem(K.ACTIVE_DELIVERY_RIDER) || '';
  let supervisorMode = sessionStorage.getItem('cc_del_supervisor_mode') === '1';

  function norm10(p) {
    const d = String(p || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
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

  window.submitDeliveryRiderLogin = function () {
    const raw = document.getElementById('del-login-phone')?.value || '';
    const p10 = norm10(raw);
    const errEl = document.getElementById('del-login-error');
    if (p10.length !== 10) {
      if (errEl) errEl.textContent = 'Enter a valid 10-digit registered Delivery Boy phone number.';
      return;
    }
    const riders = API.getState().deliveryRiders || [];
    const matched = riders.find(r => r.active !== false && norm10(r.phone) === p10);
    if (!matched && riders.length > 0) {
      if (errEl) errEl.textContent = 'Phone number not found in active Delivery Boys list.';
      return;
    }
    activeRiderPhone = p10;
    supervisorMode = false;
    sessionStorage.setItem(K.ACTIVE_DELIVERY_RIDER, p10);
    sessionStorage.removeItem('cc_del_supervisor_mode');
    document.getElementById('delivery-login-screen').classList.add('hidden');
    renderDeliveryPortal();
    showToast(`Welcome, ${matched ? matched.name : 'Delivery Partner'}!`, 'success');
  };

  window.enterDeliverySupervisorMode = function () {
    activeRiderPhone = '';
    supervisorMode = true;
    sessionStorage.removeItem(K.ACTIVE_DELIVERY_RIDER);
    sessionStorage.setItem('cc_del_supervisor_mode', '1');
    document.getElementById('delivery-login-screen').classList.add('hidden');
    renderDeliveryPortal();
  };

  window.logoutDeliveryPortal = function () {
    activeRiderPhone = '';
    supervisorMode = false;
    sessionStorage.removeItem(K.ACTIVE_DELIVERY_RIDER);
    sessionStorage.removeItem('cc_del_supervisor_mode');
    document.getElementById('del-login-phone').value = '';
    document.getElementById('del-login-error').textContent = '';
    document.getElementById('delivery-login-screen').classList.remove('hidden');
  };

  window.forceDeliveryPortalSync = async function () {
    await API.pullFromCloud('syncDelivery');
    renderDeliveryPortal();
    showToast('✅ Delivery route synced with Google Sheet!', 'success');
  };

  window.setDeliveryDateFilter = function (mode) {
    const fromEl = document.getElementById('del-portal-from-date');
    const toEl = document.getElementById('del-portal-to-date');
    const val = mode === 'today' ? API.getLocalISODate(0) : '';
    if (fromEl) fromEl.value = val;
    if (toEl) toEl.value = val;
    renderDeliveryPortal();
  };

  const RIDER_ETA_OPTIONS = ['5 min', '10 min', '15 min', 'Arriving Now', 'Done'];

  window.updateDeliveryEtaFromPortal = async function (orderId, etaVal) {
    const cleanEta = String(etaVal || '').trim();
    if (!cleanEta) return;
    await API.pushMutation('syncDeliveryDispatch', {
      orderId: orderId,
      deliveryEta: cleanEta
    });
    renderDeliveryPortal();
    showToast(`ETA set to "${cleanEta}" & synced!`, 'success');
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
    if (!confirm(`Mark Token #${o ? o.token : ''} as "Buyer Not Received"? (COD will not be added to Payable)`)) {
      return;
    }
    const prevNote = String(o?.note || '').trim();
    const nextNote = prevNote.toLowerCase().includes('buyer not received')
      ? prevNote
      : [prevNote, 'Buyer Not Received'].filter(Boolean).join(' • ');
    await API.pushMutation('syncDeliveryDispatch', {
      orderId: orderId,
      deliveryStage: 'Buyer Not Received',
      cancelReason: 'Buyer Not Received',
      note: nextNote
    });
    renderDeliveryPortal();
    showToast('Marked "Buyer Not Received" & synced!', 'info');
  };

  window.requestCodCashHandoverAtCounter = async function () {
    const st = API.getState();
    const allDel = (st.orders || []).filter(o => String(o.mode || '').trim() === 'Delivery');
    const riderSelVal = document.getElementById('del-portal-rider-filter')?.value || 'all';
    const eligibleCod = allDel.filter(o => {
      if (String(o.paymentMethod || '').toUpperCase() !== 'CASH') return false;
      const stg = String(o.deliveryStage || '').trim();
      const doneStage = (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered')
        && stg !== 'Handover Pending'
        && stg !== 'Cash Verified';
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

    const totalCash = eligibleCod.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    if (!eligibleCod.length || totalCash <= 0) {
      showToast('No delivered COD cash pending handover', 'info');
      return;
    }

    if (!confirm(`Confirm "Cash Deposited at Counter" for ₹${totalCash.toFixed(2)} across ${eligibleCod.length} COD order(s)?`)) {
      return;
    }

    for (let i = 0; i < eligibleCod.length; i++) {
      await API.pushMutation('syncDeliveryDispatch', {
        orderId: eligibleCod[i].id,
        deliveryStage: 'Handover Pending'
      });
    }
    renderDeliveryPortal();
    showToast(`💵 Cash handover request (₹${totalCash.toFixed(2)}) sent for Admin verification!`, 'success');
  };

  window.updateDeliveryOrderStageFromPortal = async function (orderId, nextStage) {
    const o = (API.getState().orders || []).find(x => String(x.id) === String(orderId));
    const isCod = o && String(o.paymentMethod || '').toUpperCase() === 'CASH';
    const amtLabel = o ? Number(o.totalAmount || 0).toFixed(2) : '0.00';

    if (nextStage === 'Delivered') {
      const confirmMsg = isCod
        ? `Confirm Delivered? Verify ₹${amtLabel} COD Cash buyer se collect ho gaya.`
        : `Confirm order #${o ? o.token : ''} is Delivered to customer?`;
      if (!confirm(confirmMsg)) {
        return;
      }
      await API.pushMutation('syncDeliveryDispatch', {
        orderId: orderId,
        deliveryStage: 'Delivered',
        deliveryEta: 'Done'
      });
      renderDeliveryPortal();
      showToast(isCod ? `✅ Delivered & ₹${amtLabel} COD added to Payable!` : 'Order marked "Delivered" & synced!', 'success');
      return;
    }

    await API.pushMutation('syncDeliveryDispatch', {
      orderId: orderId,
      deliveryStage: nextStage
    });
    renderDeliveryPortal();
    showToast(`Order marked "${nextStage}" & synced!`, 'success');
  };


  window.renderDeliveryPortal = function () {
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

    // Populate Delivery Boy filter
    const riderSel = document.getElementById('del-portal-rider-filter');
    if (riderSel) {
      const prevR = riderSel.value || 'all';
      const riderNames = Array.from(new Set([
        ...riders.map(r => String(r.name || '').trim()).filter(Boolean),
        ...allDelOrders.map(o => String(o.deliveryBoyName || '').trim() || 'Unassigned')
      ]));
      riderSel.innerHTML = `<option value="all">All Delivery Boys (${riderNames.length})</option>` +
        riderNames.map(rn => `<option value="${API.escapeHTML(rn)}">${API.escapeHTML(rn)}</option>`).join('');
      if (loggedRider) {
        riderSel.value = loggedRider.name;
      } else if (prevR && riderNames.includes(prevR)) {
        riderSel.value = prevR;
      }
    }

    // Populate Route Name (Orders AI) filter
    const routeSel = document.getElementById('del-portal-route-filter');
    if (routeSel) {
      const prevRoute = routeSel.value || 'all';
      const routes = Array.from(new Set(allDelOrders.map(o => String(o.routeName || '').trim()).filter(Boolean)));
      routeSel.innerHTML = `<option value="all">All Routes (${routes.length})</option>` +
        routes.map(rt => `<option value="${API.escapeHTML(rt)}">${API.escapeHTML(rt)}</option>`).join('');
      if (prevRoute && routes.includes(prevRoute)) routeSel.value = prevRoute;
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
      if (selPay === 'PREPAID' && isCodRow) return false;
      const oDate = String(o.date || '').trim();
      if (fromDate && oDate < fromDate) return false;
      if (toDate && oDate > toDate) return false;
      if (selStage === 'Delivered' && o.status !== 'Delivered' && o.deliveryStage !== 'Delivered' && o.deliveryStage !== 'Handover Pending' && o.deliveryStage !== 'Cash Verified') return false;
      if (selStage === 'Buyer Not Received' && String(o.deliveryStage || '').trim() !== 'Buyer Not Received') return false;
      if (selStage === 'active' && (o.status === 'Delivered' || o.deliveryStage === 'Delivered' || o.deliveryStage === 'Handover Pending' || o.deliveryStage === 'Cash Verified' || o.status === 'Cancelled' || o.status === 'Returned')) return false;
      return true;
    }).sort((a, b) => {
      const aDone = (a.status === 'Delivered' || a.status === 'Completed' || a.deliveryStage === 'Delivered') ? 1 : 0;
      const bDone = (b.status === 'Delivered' || b.status === 'Completed' || b.deliveryStage === 'Delivered') ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return Number(b.token || 0) - Number(a.token || 0);
    });

    // Calculate COD Cash Collection from Buyer & Delivery Boy Payable Amount
    const validOrders = filtered.filter(o => o.status !== 'Cancelled' && o.status !== 'Returned');
    const codOrders = validOrders.filter(o => String(o.paymentMethod || '').toUpperCase() === 'CASH');
    const onlineOrders = validOrders.filter(o => String(o.paymentMethod || '').toUpperCase() !== 'CASH');

    const codHandoverPending = codOrders
      .filter(o => String(o.deliveryStage || '').trim() === 'Handover Pending')
      .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const codVerified = codOrders
      .filter(o => String(o.deliveryStage || '').trim() === 'Cash Verified')
      .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const codPayableNow = codOrders
      .filter(o => {
        const stg = String(o.deliveryStage || '').trim();
        const isDone = (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered');
        return isDone && stg !== 'Handover Pending' && stg !== 'Cash Verified';
      })
      .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const codPendingDelivery = codOrders
      .filter(o => {
        const stg = String(o.deliveryStage || '').trim();
        const isDone = (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered' || stg === 'Handover Pending' || stg === 'Cash Verified');
        return !isDone;
      })
      .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const codCollected = codPayableNow + codHandoverPending + codVerified;
    const totalCodFromBuyer = codCollected + codPendingDelivery;
    const onlinePrepaidTotal = onlineOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const deliveryBoyPayable = codPayableNow;

    const kpiEl = document.getElementById('del-portal-kpi-cards');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="bg-white rounded-2xl border border-amber-300 p-4 shadow-sm flex flex-col justify-between gap-2">
          <div>
            <div class="text-[10px] font-extrabold uppercase text-amber-900">💵 COD Cash Collection (From Buyer)</div>
            <div class="text-2xl font-mono font-extrabold text-amber-950 mt-1">₹${totalCodFromBuyer.toFixed(2)}</div>
            <div class="text-[11px] text-stone-600 mt-1">Collected: <strong>₹${codCollected.toFixed(0)}</strong> • Un-delivered COD: <strong>₹${codPendingDelivery.toFixed(0)}</strong></div>
          </div>
          <button type="button" id="btn-del-cash-handover" onclick="requestCodCashHandoverAtCounter()"
            class="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-stone-950 text-xs font-extrabold shadow-sm transition no-print">
            💵 Cash Deposited at Counter
          </button>
        </div>
        <div class="bg-white rounded-2xl border border-rose-300 p-4 shadow-sm flex flex-col justify-between gap-2">
          <div>
            <div class="text-[10px] font-extrabold uppercase text-rose-800">🏦 Delivery Boy Payable Amount</div>
            <div class="text-2xl font-mono font-extrabold text-rose-700 mt-1">₹${deliveryBoyPayable.toFixed(2)}</div>
            <div class="text-[11px] text-stone-600 mt-1">Handover Pending: <strong>₹${codHandoverPending.toFixed(0)}</strong> • Verified: <strong>₹${codVerified.toFixed(0)}</strong></div>
          </div>
          <span class="inline-block w-fit px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-mono text-[10px] font-bold">
            COD Orders: ${codOrders.length}
          </span>
        </div>
        <div class="bg-white rounded-2xl border border-emerald-300 p-4 shadow-sm">
          <div class="text-[10px] font-extrabold uppercase text-emerald-800">📱 Online / UPI Paid Orders</div>
          <div class="text-2xl font-mono font-extrabold text-emerald-700 mt-1">₹${onlinePrepaidTotal.toFixed(2)}</div>
          <div class="text-[11px] text-stone-600 mt-1">${onlineOrders.length} prepaid order(s) (₹0 cash due)</div>
        </div>
        <div class="bg-white rounded-2xl border border-sky-300 p-4 shadow-sm">
          <div class="text-[10px] font-extrabold uppercase text-sky-800">🛵 Total Assigned Deliveries</div>
          <div class="text-2xl font-mono font-extrabold text-sky-900 mt-1">${validOrders.length}</div>
          <div class="text-[11px] text-stone-600 mt-1">COD: ${codOrders.length} • Online: ${onlineOrders.length}</div>
        </div>
      `;
    }

    // Rider-wise COD & Payable Breakdown
    const riderMap = {};
    validOrders.forEach(o => {
      const rKey = String(o.deliveryBoyName || '').trim() || 'Unassigned';
      if (!riderMap[rKey]) riderMap[rKey] = { name: rKey, phone: o.deliveryBoyPhone || '', totalOrders: 0, codCollected: 0, codPending: 0, online: 0 };
      riderMap[rKey].totalOrders += 1;
      const amt = Number(o.totalAmount || 0);
      const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
      const isDelDone = o.status === 'Delivered' || o.status === 'Completed' || o.deliveryStage === 'Delivered';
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
          <button type="button" onclick="requestCodCashHandoverAtCounter()"
            class="mt-1.5 w-full py-1.5 px-2.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[11px] font-extrabold no-print">
            💵 Cash Deposited at Counter
          </button>
        </div>
      `).join('');
    }

    // Render Delivery Order Cards
    const gridEl = document.getElementById('del-portal-orders-grid');
    if (!gridEl) return;
    if (!filtered.length) {
      gridEl.innerHTML = `<div class="md:col-span-2 lg:col-span-3 bg-white rounded-2xl border border-stone-200 p-10 text-center text-xs text-stone-500">No delivery orders found for the selected filter.</div>`;
      return;
    }

    const stages = ['Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'];

    gridEl.innerHTML = filtered.map(o => {
      const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
      const isDelivered = o.status === 'Delivered' || o.status === 'Completed' || o.deliveryStage === 'Delivered';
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
                <div class="text-[11px] text-stone-500 mt-0.5">${API.escapeHTML(o.date || '')} • ${API.escapeHTML(o.time || '')} • Rider: <strong>${API.escapeHTML(o.deliveryBoyName || 'Unassigned')}</strong></div>
              </div>
              <div class="text-right font-mono">
                <div class="text-base font-extrabold ${isCod ? 'text-amber-800' : 'text-emerald-700'}">₹${Number(o.totalAmount || 0).toFixed(2)}</div>
                <div class="text-[9px] font-bold uppercase text-stone-400">${isCod ? 'Cash Due' : 'Prepaid'}</div>
              </div>
            </div>

            <!-- Route Name (Orders AI), Address (Orders W), GPS Pin (Orders AG), UTR (Orders AF) -->
            <div class="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs space-y-1.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="font-extrabold text-sky-950">🗺️ Route (AI): <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-950">${API.escapeHTML(o.routeName || 'General Area')}</span></span>
                ${o.deliveryEta ? `<span class="font-mono text-[10px] font-bold text-sky-800">⏱️ ETA: ${API.escapeHTML(o.deliveryEta)}</span>` : ''}
              </div>
              <div class="flex items-start justify-between gap-2">
                <div class="text-stone-800 min-w-0"><strong>📍 Address (W):</strong> ${API.escapeHTML(o.address || 'Address not provided')}</div>
                <button type="button" onclick="copyDeliveryAddressFromPortal('${API.escapeHTML(String(o.id))}')"
                  class="px-2 py-0.5 rounded-md bg-white hover:bg-amber-50 border border-stone-300 text-[10px] font-bold text-stone-800 shrink-0 no-print">📋 Copy</button>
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
                <div class="flex items-center gap-1.5 no-print">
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

          <!-- Quick 1-Tap ETA Chips -->
          <div class="pt-2 border-t border-stone-100 space-y-1.5 no-print">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-amber-900">⏱️ ETA Update</span>
              <span class="font-mono text-[10px] font-bold text-stone-500">${API.escapeHTML(o.deliveryEta || 'Not Set')}</span>
            </div>
            <div class="flex flex-wrap gap-1">
              ${RIDER_ETA_OPTIONS.map(etaOpt => {
                const isEtaActive = String(o.deliveryEta || '').trim().toLowerCase() === etaOpt.toLowerCase();
                return `
                  <button type="button" onclick="updateDeliveryEtaFromPortal('${API.escapeHTML(String(o.id))}', '${API.escapeHTML(etaOpt)}')"
                    class="px-2 py-1 rounded-md border text-[10px] font-mono font-extrabold transition ${isEtaActive ? 'bg-amber-600 text-white border-amber-700 shadow-sm' : 'bg-amber-50/70 hover:bg-amber-100 text-amber-950 border-amber-200'}">
                    ${API.escapeHTML(etaOpt)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Quick Delivery Stage Controls -->
          <div class="pt-1.5 flex flex-wrap gap-1.5 no-print">
            ${stages.map(stg => {
              const isCur = String(o.deliveryStage || '') === stg || (stg === 'Delivered' && isDelivered);
              return `
                <button type="button" onclick="updateDeliveryOrderStageFromPortal('${API.escapeHTML(String(o.id))}', '${API.escapeHTML(stg)}')"
                  class="flex-1 min-w-[90px] py-1.5 px-2 rounded-lg border text-[10px] font-extrabold transition ${isCur ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-stone-50 hover:bg-sky-50 text-stone-800 border-stone-200'}">
                  ${stg === 'Delivered' ? '✅ Delivered' : stg}
                </button>
              `;
            }).join('')}
            <button type="button" onclick="markBuyerNotReceivedFromPortal('${API.escapeHTML(String(o.id))}')"
              class="w-full py-1.5 px-2 rounded-lg border text-[10px] font-extrabold transition ${String(o.deliveryStage || '') === 'Buyer Not Received' ? 'bg-rose-600 text-white border-rose-700' : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-200'}">
              ⚠️ Buyer Not Received
            </button>
          </div>
        </div>
      `;
    }).join('');
  };

  window.addEventListener('DOMContentLoaded', () => {
    if (activeRiderPhone || supervisorMode) {
      document.getElementById('delivery-login-screen').classList.add('hidden');
    }
    API.startAutoSync({
      role: 'syncDelivery',
      intervalMs: CFG.ADMIN_SYNC_INTERVAL_MS || 3000,
      onUpdate: () => renderDeliveryPortal(),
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
