/**
 * ============================================================================
 * modules/support/support.js — ADMIN HELP & SUPPORT DESK (V6.20.45 - LIVE)
 * ============================================================================
 */

(function () {
  const CFG = window.POS_CONFIG;
  const K = CFG.STORAGE_KEYS;
  const API = window.POS_API;

  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
  let supportStatusFilter = 'All';
  let selectedTicketId = '';
  let adminProofJpgBase64 = '';
  let lastKnownOpenCount = -1;

  function getActiveAdminLocal() {
    try { return JSON.parse(sessionStorage.getItem(K.ACTIVE_ADMIN_SESSION) || 'null'); }
    catch (_) { return null; }
  }

  function getAllSupportTickets() {
    const list = [...(API.getState().supportTickets || [])];
    return list.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  }

  window.updateAdminSupportNavBadge = function () {
    const tickets = getAllSupportTickets();
    const openCount = tickets.filter(t => t.status === 'Open').length;
    const badge = document.getElementById('nav-support-badge');
    if (!badge) return;
    if (openCount > 0) {
      badge.textContent = openCount;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  };

  window.checkNewSupportTicketAlert = function () {
    const openCount = getAllSupportTickets().filter(t => t.status === 'Open').length;
    const isNew = lastKnownOpenCount !== -1 && openCount > lastKnownOpenCount;
    lastKnownOpenCount = openCount;
    return isNew;
  };

  function formatAdminTimer(ticket) {
    if (!ticket || ticket.status !== 'Replied' || !ticket.adminRepliedAt) return '';
    const dt = new Date(ticket.adminRepliedAt);
    if (isNaN(dt.getTime())) return '';
    const remMs = (dt.getTime() + TWELVE_HOURS_MS) - Date.now();
    if (remMs <= 0) return 'Auto-closing...';
    const hrs = Math.floor(remMs / (60 * 60 * 1000));
    const mins = Math.floor((remMs % (60 * 60 * 1000)) / (60 * 1000));
    return `Auto-closes in ${hrs}h ${mins}m`;
  }

  function formatShortTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true });
  }

  function compressAdminJpg(file, maxDim = 900, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function (ev) {
        const img = new Image();
        img.onload = function () {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => reject(new Error('Invalid image'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('File read error'));
      reader.readAsDataURL(file);
    });
  }

  window.openAdminSupportZoom = function (src) {
    const url = API.normalizeGPhotoUrl(src);
    if (!url) return;
    const img = document.getElementById('support-zoom-img-el');
    if (img) img.src = url;
    window.openModal('modal-support-img-zoom');
  };

  window.setAdminSupportFilter = function (st) {
    supportStatusFilter = st;
    renderAdminSupportModule();
  };

  window.selectAdminSupportTicket = function (ticketId) {
    selectedTicketId = String(ticketId || '').trim();
    adminProofJpgBase64 = '';
    renderAdminSupportModule();
  };

  window.handleAdminSupportProofSelect = async function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      adminProofJpgBase64 = await compressAdminJpg(file, 900, 0.72);
      const lbl = document.getElementById('admin-sup-proof-label');
      if (lbl) lbl.textContent = `✅ JPG Attached (${Math.round((adminProofJpgBase64.length * 3) / 4096)} KB)`;
    } catch (_) {
      alert('Invalid image file');
    }
  };

  window.applyAdminSupportQuickReply = function (msgText) {
    const inp = document.getElementById('admin-sup-reply-text');
    if (inp) {
      inp.value = msgText;
      inp.focus();
    }
  };

  window.sendAdminSupportReply = async function (ticketId) {
    const inp = document.getElementById('admin-sup-reply-text');
    const text = inp ? inp.value.trim() : '';
    if (!text && !adminProofJpgBase64) return;
    const admin = getActiveAdminLocal();
    const proof = adminProofJpgBase64;
    if (inp) inp.value = '';
    adminProofJpgBase64 = '';

    await API.pushMutation('replySupportTicket', {
      ticketId,
      sender: 'Admin',
      senderName: admin ? admin.name : 'Support Admin',
      text: text || '📎 Attached proof image',
      imageUrl: proof
    });
    renderAdminSupportModule();
  };

  window.adminCloseSupportTicket = async function (ticketId, resolutionNote = '') {
    const admin = getActiveAdminLocal();
    await API.pushMutation('resolveSupportTicket', {
      ticketId,
      resolvedBy: 'Admin',
      note: resolutionNote || `Closed by ${admin ? admin.name : 'Admin'}`
    });
    renderAdminSupportModule();
  };

  window.adminReopenSupportTicket = async function (ticketId) {
    const admin = getActiveAdminLocal();
    await API.pushMutation('reopenSupportTicket', {
      ticketId,
      sender: 'Admin',
      senderName: admin ? admin.name : 'Admin',
      text: 'Reopened by Admin for follow-up'
    });
    renderAdminSupportModule();
  };

  window.renderAdminSupportModule = function () {
    window.updateAdminSupportNavBadge();
    const allTickets = getAllSupportTickets();
    const openCnt = allTickets.filter(t => t.status === 'Open').length;
    const repliedCnt = allTickets.filter(t => t.status === 'Replied').length;
    const closedCnt = allTickets.filter(t => t.status === 'Closed').length;

    const kpiStrip = document.getElementById('admin-support-kpi-strip');
    if (kpiStrip) {
      kpiStrip.innerHTML = `
        <span class="px-3 py-1 rounded-full bg-amber-100 text-amber-900 font-extrabold">🟡 Open: ${openCnt}</span>
        <span class="px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 font-extrabold">🟢 Replied (12h): ${repliedCnt}</span>
        <span class="px-3 py-1 rounded-full bg-stone-200 text-stone-800 font-extrabold">⚫ Closed: ${closedCnt}</span>
      `;
    }

    const filterBox = document.getElementById('admin-support-status-filters');
    if (filterBox) {
      const filters = [
        { key: 'All', label: `All (${allTickets.length})` },
        { key: 'Open', label: `🟡 Open (${openCnt})` },
        { key: 'Replied', label: `🟢 Replied / 12h Timer (${repliedCnt})` },
        { key: 'Closed', label: `⚫ Closed (${closedCnt})` }
      ];
      filterBox.innerHTML = filters.map(f => `
        <button type="button" onclick="setAdminSupportFilter('${f.key}')"
          class="px-3 py-1.5 rounded-xl text-xs font-bold transition ${supportStatusFilter === f.key ? 'bg-stone-900 text-white shadow-sm' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}">
          ${f.label}
        </button>
      `).join('');
    }

    const q = (document.getElementById('admin-support-search')?.value || '').trim().toLowerCase();
    const filtered = allTickets.filter(t => {
      if (supportStatusFilter !== 'All' && t.status !== supportStatusFilter) return false;
      if (q) {
        const hay = `${t.id} ${t.orderId} ${t.tokenNo} ${t.buyerName} ${t.buyerPhone} ${t.subject}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const listEl = document.getElementById('admin-support-tickets-list');
    const detailEl = document.getElementById('admin-support-detail-panel');
    if (!listEl || !detailEl) return;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="bg-white rounded-2xl border border-stone-200 p-8 text-center text-xs text-stone-400">No support tickets match this filter.</div>`;
      detailEl.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-stone-400 py-16">Select a support ticket from the left to view details &amp; reply.</div>`;
      return;
    }

    if (!selectedTicketId || !filtered.some(t => String(t.id) === String(selectedTicketId))) {
      selectedTicketId = String(filtered[0].id);
    }

    listEl.innerHTML = filtered.map(t => {
      const isSel = String(t.id) === String(selectedTicketId);
      const badgeCls = t.status === 'Replied' ? 'sup-badge-replied' : (t.status === 'Closed' ? 'sup-badge-closed' : 'sup-badge-open');
      const timerTxt = formatAdminTimer(t);
      return `
        <button type="button" onclick="selectAdminSupportTicket('${API.escapeHTML(t.id)}')"
          class="w-full text-left p-3.5 rounded-2xl border transition space-y-1.5 ${isSel ? 'bg-amber-50/90 border-amber-500 ring-2 ring-amber-200 shadow-sm' : 'bg-white border-stone-200 hover:border-amber-300'}">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-mono font-extrabold text-xs text-stone-900">${API.escapeHTML(t.id)}</span>
              <span class="${badgeCls}">${API.escapeHTML(t.status)}</span>
              ${t.tokenNo ? `<span class="px-1.5 py-0.5 rounded bg-stone-900 text-amber-300 font-mono text-[10px] font-bold">#${API.escapeHTML(t.tokenNo)}</span>` : ''}
            </div>
            <span class="text-[10px] text-stone-400 font-mono">${API.escapeHTML(formatShortTime(t.updatedAt || t.createdAt))}</span>
          </div>
          <div class="font-bold text-xs text-stone-900 truncate">${API.escapeHTML(t.subject)}</div>
          <div class="flex items-center justify-between text-[11px] text-stone-600">
            <span>👤 ${API.escapeHTML(t.buyerName)} (${API.escapeHTML(t.buyerPhone)})</span>
            ${t.rating ? `<span>${'⭐'.repeat(Number(t.rating))}</span>` : ''}
          </div>
          ${timerTxt ? `<div class="sup-timer-pill">⏱️ ${API.escapeHTML(timerTxt)}</div>` : ''}
        </button>
      `;
    }).join('');

    const activeTicket = filtered.find(t => String(t.id) === String(selectedTicketId)) || filtered[0];
    const linkedOrder = activeTicket.orderId
      ? (API.getState().orders || []).find(o => String(o.id) === String(activeTicket.orderId))
      : null;
    const msgs = Array.isArray(activeTicket.messages) ? activeTicket.messages : [];
    const timerStr = formatAdminTimer(activeTicket);
    const activeImg = API.normalizeGPhotoUrl(activeTicket.attachmentJpg || '');

    detailEl.innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-stone-100">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-mono font-extrabold text-base text-stone-900">${API.escapeHTML(activeTicket.id)}</span>
              <span class="${activeTicket.status === 'Replied' ? 'sup-badge-replied' : (activeTicket.status === 'Closed' ? 'sup-badge-closed' : 'sup-badge-open')}">${API.escapeHTML(activeTicket.status)}</span>
              ${timerStr ? `<span class="sup-timer-pill">⏱️ ${API.escapeHTML(timerStr)}</span>` : ''}
            </div>
            <h3 class="font-extrabold text-sm text-stone-900 mt-1">${API.escapeHTML(activeTicket.subject)}</h3>
            <div class="text-xs text-stone-500 mt-0.5">
              Buyer: <strong>${API.escapeHTML(activeTicket.buyerName)}</strong> • 📱 <span class="font-mono">${API.escapeHTML(activeTicket.buyerPhone)}</span>
              ${activeTicket.reopenCount ? ` • Reopened ${activeTicket.reopenCount}x` : ''}
              ${activeTicket.rating ? ` • Buyer Rating: <strong>${'⭐'.repeat(Number(activeTicket.rating))}</strong>` : ''}
            </div>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            ${activeTicket.status !== 'Closed' ? `
              <button type="button" onclick="adminCloseSupportTicket('${API.escapeHTML(activeTicket.id)}', '✅ Marked Resolved by Admin')"
                class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">✅ Mark Resolved</button>
              <button type="button" onclick="adminCloseSupportTicket('${API.escapeHTML(activeTicket.id)}', 'Closed by Admin')"
                class="px-3 py-1.5 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-800 text-xs font-bold">Close</button>
            ` : `
              <button type="button" onclick="adminReopenSupportTicket('${API.escapeHTML(activeTicket.id)}')"
                class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold">🔄 Reopen Ticket</button>
            `}
          </div>
        </div>

        ${linkedOrder ? `
          <div class="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs space-y-1">
            <div class="flex items-center justify-between font-bold text-amber-950">
              <span>🧾 Linked Order: Token #${linkedOrder.token} (${API.escapeHTML(linkedOrder.id)})</span>
              <span>₹${Number(linkedOrder.totalAmount || 0).toFixed(2)} • ${API.escapeHTML(linkedOrder.paymentMethod)} • ${API.escapeHTML(linkedOrder.status)}</span>
            </div>
            <div class="text-stone-700">${API.escapeHTML((linkedOrder.items || []).map(i => `${i.qty}× ${i.name}`).join(', '))}</div>
            ${linkedOrder.deliveryBoyName ? `<div class="text-[11px] text-sky-900">🛵 Rider: <strong>${API.escapeHTML(linkedOrder.deliveryBoyName)}</strong> (${API.escapeHTML(linkedOrder.deliveryBoyPhone || '')})</div>` : ''}
          </div>
        ` : (activeTicket.orderId ? `<div class="text-xs font-mono text-stone-600 bg-stone-50 px-3 py-2 rounded-xl border border-stone-200">Order Ref: ${API.escapeHTML(activeTicket.orderId)} ${activeTicket.tokenNo ? `(Token #${API.escapeHTML(activeTicket.tokenNo)})` : ''}</div>` : '')}

        ${activeImg ? `
          <div class="flex items-center gap-3 p-2.5 rounded-xl bg-stone-50 border border-stone-200">
            <img referrerpolicy="no-referrer" src="${API.escapeHTML(activeImg)}" alt="Attachment" onclick="openAdminSupportZoom('${API.escapeHTML(activeImg)}')" class="sup-thumb-img" />
            <div class="text-xs text-stone-600">
              <div class="font-bold text-stone-900">📸 Buyer Attached Photo (Click to Zoom)</div>
              <div class="text-[11px] text-stone-500">Stored in Google Drive (DAILY2KART_Support_Proofs)</div>
            </div>
          </div>
        ` : ''}

        <div class="sup-chat-thread">
          ${msgs.map(m => {
            const isAdm = m.sender === 'Admin';
            const imgUrl = API.normalizeGPhotoUrl(m.imageUrl || '');
            return `
              <div class="${isAdm ? 'sup-bubble-admin' : 'sup-bubble-buyer'} space-y-1.5">
                <div class="flex items-center justify-between gap-3 text-[10px] font-bold ${isAdm ? 'text-amber-900' : 'text-stone-500'}">
                  <span>${isAdm ? `🎧 ${API.escapeHTML(m.senderName || 'Admin')}` : `👤 ${API.escapeHTML(m.senderName || 'Buyer')}`}</span>
                  <span>${API.escapeHTML(formatShortTime(m.at))}</span>
                </div>
                <div class="text-xs text-stone-900 whitespace-pre-line">${API.escapeHTML(m.text || '')}</div>
                ${imgUrl ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(imgUrl)}" alt="Proof" onclick="openAdminSupportZoom('${API.escapeHTML(imgUrl)}')" class="sup-thumb-img" />` : ''}
              </div>
            `;
          }).join('')}
        </div>

        <div class="space-y-2 pt-1">
          <div class="flex flex-wrap gap-1.5">
            <button type="button" onclick="applyAdminSupportQuickReply('Apologize for the inconvenience! We have arranged a fresh replacement for your order.')"
              class="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-100 text-[11px] font-bold text-stone-700">+ Replacement Arranged</button>
            <button type="button" onclick="applyAdminSupportQuickReply('Your payment / refund has been verified and processed. Please check your account.')"
              class="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-100 text-[11px] font-bold text-stone-700">+ Payment / Refund Verified</button>
            <button type="button" onclick="applyAdminSupportQuickReply('Our delivery partner is reaching your location shortly. Thank you for your patience!')"
              class="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-100 text-[11px] font-bold text-stone-700">+ Rider On The Way</button>
          </div>

          <textarea id="admin-sup-reply-text" rows="2" placeholder="Write reply to buyer (starts 12-hour auto-close timer)..."
            class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"></textarea>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <label class="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold cursor-pointer">
                📎 Attach Proof JPG
                <input type="file" accept="image/jpeg,image/jpg,image/png" onchange="handleAdminSupportProofSelect(event)" class="hidden" />
              </label>
              <span id="admin-sup-proof-label" class="text-[11px] font-mono text-emerald-700"></span>
            </div>
            <button type="button" onclick="sendAdminSupportReply('${API.escapeHTML(activeTicket.id)}')"
              class="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shadow-sm">
              📨 Send Reply (Start 12h Timer)
            </button>
          </div>
        </div>
      </div>
    `;
  };
})();
