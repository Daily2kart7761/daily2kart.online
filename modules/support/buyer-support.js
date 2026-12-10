/**
 * ============================================================================
 * modules/support/buyer-support.js — BUYER SUPPORT & HELP TICKET MODULE (V6.20.19 - LIVE)
 * ============================================================================
 */

(function () {
  const CFG = window.POS_CONFIG;
  const K = CFG.STORAGE_KEYS;
  const API = window.POS_API;

  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
  let pendingJpgBase64 = '';
  let activeBuyerSupportTab = 'raise';
  let ratingDraftMap = {};

  function normalizePhone10(p) {
    const digits = String(p || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
  }

  function getActiveBuyerLocal() {
    const phone = sessionStorage.getItem(K.ACTIVE_BUYER) || localStorage.getItem(K.ACTIVE_BUYER);
    if (!phone) return null;
    try {
      const db = JSON.parse(localStorage.getItem(K.BUYERS_DB) || '{}');
      if (db[phone]) return db[phone];
      const norm = normalizePhone10(phone);
      return Object.values(db).find(b => normalizePhone10(b.phone) === norm) || null;
    } catch (_) {
      return null;
    }
  }

  function getMySupportTickets() {
    const buyer = getActiveBuyerLocal();
    if (!buyer) return [];
    const target10 = normalizePhone10(buyer.phone);
    const list = (API.getState().supportTickets || []).filter(t => {
      const p10 = normalizePhone10(t.buyerPhone || t.buyerId);
      return target10 && p10 && p10 === target10;
    });
    return list.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  }

  function formatAutoCloseCountdown(ticket) {
    if (!ticket || ticket.status !== 'Replied' || !ticket.adminRepliedAt) return '';
    const dt = new Date(ticket.adminRepliedAt);
    if (isNaN(dt.getTime())) return '';
    const remMs = (dt.getTime() + TWELVE_HOURS_MS) - Date.now();
    if (remMs <= 0) return 'Closing soon...';
    const hrs = Math.floor(remMs / (60 * 60 * 1000));
    const mins = Math.floor((remMs % (60 * 60 * 1000)) / (60 * 1000));
    return `Auto-closes in ${hrs}h ${mins}m`;
  }

  function formatMsgTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true });
  }

  function compressImageToJpgDataUrl(file, maxDim = 900, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function (ev) {
        const img = new Image();
        img.onload = function () {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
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
        img.onerror = () => reject(new Error('Invalid image file'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }

  window.openBuyerSupportZoom = function (src) {
    const url = API.normalizeGPhotoUrl(src);
    if (!url) return;
    const img = document.getElementById('buyer-support-zoom-img');
    if (img) img.src = url;
    window.openModal('modal-buyer-support-zoom');
  };

  window.switchBuyerSupportTab = function (tab) {
    activeBuyerSupportTab = tab;
    const rPanel = document.getElementById('bsup-panel-raise');
    const lPanel = document.getElementById('bsup-panel-list');
    const rBtn = document.getElementById('bsup-tab-raise');
    const lBtn = document.getElementById('bsup-tab-list');
    if (rPanel) rPanel.classList.toggle('hidden', tab !== 'raise');
    if (lPanel) lPanel.classList.toggle('hidden', tab !== 'list');
    if (rBtn) {
      rBtn.className = tab === 'raise'
        ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white shadow-sm'
        : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    }
    if (lBtn) {
      lBtn.className = tab === 'list'
        ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white shadow-sm flex items-center gap-1.5'
        : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900 flex items-center gap-1.5';
    }
    if (tab === 'list') renderBuyerSupportTicketsList();
  };

  window.updateBuyerSupportSubjectHint = function () {
    const subj = document.getElementById('bsup-subject-select')?.value || '';
    const hint = document.getElementById('bsup-subject-hint');
    if (!hint) return;
    if (subj.includes('Payment') || subj.includes('Refund')) {
      hint.textContent = '💡 Tip: Keep your Order / Token selected and attach the UPI / Cashfree payment receipt JPG for instant verification.';
    } else if (subj.includes('Quality') || subj.includes('Wrong Item')) {
      hint.textContent = '📸 Tip: Attach a clear JPG photo of the item or packaging so Admin can arrange an immediate replacement/credit.';
    } else if (subj.includes('Delivery')) {
      hint.textContent = '🛵 Tip: Mention delivery time or rider details; Admin will check live dispatch logs right away.';
    } else {
      hint.textContent = '💡 Tip: Select your Order / Token above so Admin can see full order details immediately.';
    }
  };

  window.handleBuyerSupportJpgSelect = async function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const compressed = await compressImageToJpgDataUrl(file, 900, 0.72);
      pendingJpgBase64 = compressed;
      const box = document.getElementById('bsup-jpg-preview-box');
      const img = document.getElementById('bsup-jpg-preview-img');
      const info = document.getElementById('bsup-jpg-preview-info');
      if (img) img.src = compressed;
      if (info) info.textContent = `JPG Ready (${Math.round((compressed.length * 3) / 4096)} KB • Drive Auto-Upload)`;
      if (box) box.classList.remove('hidden');
    } catch (_) {
      alert('Could not process selected image. Please choose a valid JPG/PNG photo.');
    }
  };

  window.clearBuyerSupportJpg = function () {
    pendingJpgBase64 = '';
    const inp = document.getElementById('bsup-jpg-input');
    const box = document.getElementById('bsup-jpg-preview-box');
    if (inp) inp.value = '';
    if (box) box.classList.add('hidden');
  };

  function populateBuyerSupportOrdersDropdown(preselectOrderId = '') {
    const sel = document.getElementById('bsup-order-select');
    const buyer = getActiveBuyerLocal();
    if (!sel) return;
    const target10 = buyer ? normalizePhone10(buyer.phone) : '';
    const myOrders = (API.getState().orders || [])
      .filter(o => target10 && normalizePhone10(o.buyerPhone) === target10)
      .sort((a, b) => Number(b.token) - Number(a.token));

    sel.innerHTML = `<option value="">-- General / No Specific Order --</option>` +
      myOrders.map(o => {
        const val = `${o.id}|${o.token}`;
        const isSel = preselectOrderId && String(o.id) === String(preselectOrderId) ? 'selected' : '';
        return `<option value="${API.escapeHTML(val)}" ${isSel}>Token #${o.token} (${API.escapeHTML(o.id)}) • ₹${Number(o.totalAmount || 0).toFixed(0)} • ${API.escapeHTML(o.status)}</option>`;
      }).join('');
  }

  window.openBuyerSupportModal = function (preselectOrderId = '', _token = '') {
    const buyer = getActiveBuyerLocal();
    if (!buyer) {
      if (typeof window.openBuyerLoginModal === 'function') window.openBuyerLoginModal();
      return;
    }
    if (typeof window.closeModal === 'function') {
      window.closeModal('modal-buyer-profile');
    }
    populateBuyerSupportOrdersDropdown(preselectOrderId);
    updateBuyerSupportSubjectHint();
    updateBuyerSupportBadges();
    renderBuyerSupportTicketsList();

    const myTickets = getMySupportTickets();
    if (!preselectOrderId && myTickets.some(t => t.status === 'Replied')) {
      switchBuyerSupportTab('list');
    } else {
      switchBuyerSupportTab('raise');
    }
    window.openModal('modal-buyer-support');
  };

  window.submitBuyerSupportTicket = async function () {
    const buyer = getActiveBuyerLocal();
    if (!buyer) return;
    const orderPair = document.getElementById('bsup-order-select')?.value || '';
    const [orderId, tokenNo] = orderPair.split('|');
    const subject = document.getElementById('bsup-subject-select')?.value || 'Other';
    const description = (document.getElementById('bsup-issue-text')?.value || '').trim();

    if (!description) {
      alert('Please describe your issue / reason before submitting.');
      return;
    }

    const btn = document.getElementById('btn-submit-buyer-ticket');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Submitting...';
    }

    try {
      const ticketPayload = {
        id: 'TKT-' + Date.now().toString().slice(-6),
        buyerId: normalizePhone10(buyer.phone),
        buyerName: buyer.name || 'Customer',
        buyerPhone: normalizePhone10(buyer.phone),
        orderId: orderId || '',
        tokenNo: tokenNo || '',
        subject,
        description,
        attachmentJpg: pendingJpgBase64 || ''
      };

      const res = await API.pushMutation('createSupportTicket', { ticket: ticketPayload });
      const created = (res && res.result) || ticketPayload;
      document.getElementById('bsup-issue-text').value = '';
      clearBuyerSupportJpg();
      updateBuyerSupportBadges();
      switchBuyerSupportTab('list');
      const container = document.getElementById('toast-container');
      if (container) {
        const el = document.createElement('div');
        el.className = 'pointer-events-auto rounded-2xl border px-4 py-3 shadow-xl text-xs font-bold bg-stone-900 text-white border-emerald-500/50';
        el.textContent = `🎫 Support Ticket ${created.id} submitted!`;
        container.appendChild(el);
        setTimeout(() => { if (el.parentNode) el.remove(); }, 3200);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🚀 Submit Support Ticket';
      }
    }
  };

  window.sendBuyerTicketFollowUp = async function (ticketId) {
    const buyer = getActiveBuyerLocal();
    if (!buyer) return;
    const inp = document.getElementById(`bsup-reply-inp-${ticketId}`);
    const text = inp ? inp.value.trim() : '';
    if (!text) return;
    inp.value = '';
    await API.pushMutation('replySupportTicket', {
      ticketId,
      sender: 'Buyer',
      senderName: buyer.name || 'Buyer',
      text
    });
    renderBuyerSupportTicketsList();
  };

  window.setBuyerTicketRatingChoice = function (ticketId, stars) {
    ratingDraftMap[ticketId] = stars;
    renderBuyerSupportTicketsList();
  };

  window.markBuyerTicketResolved = async function (ticketId) {
    const stars = Number(ratingDraftMap[ticketId] || 5);
    await API.pushMutation('resolveSupportTicket', {
      ticketId,
      resolvedBy: 'Buyer',
      rating: stars,
      note: `✅ Buyer marked issue as resolved (${stars}★)`
    });
    renderBuyerSupportTicketsList();
    updateBuyerSupportBadges();
  };

  window.reopenBuyerClosedTicket = async function (ticketId) {
    const buyer = getActiveBuyerLocal();
    if (!buyer) return;
    const inp = document.getElementById(`bsup-reopen-inp-${ticketId}`);
    const reason = (inp ? inp.value.trim() : '') || 'Need further help on this ticket';
    await API.pushMutation('reopenSupportTicket', {
      ticketId,
      sender: 'Buyer',
      senderName: buyer.name || 'Buyer',
      text: reason
    });
    renderBuyerSupportTicketsList();
    updateBuyerSupportBadges();
  };

  function renderBuyerSupportTicketsList() {
    const panel = document.getElementById('bsup-panel-list');
    if (!panel) return;
    const tickets = getMySupportTickets();
    if (!tickets.length) {
      panel.innerHTML = `<div class="p-8 text-center text-xs text-stone-400 bg-stone-50 rounded-2xl border border-stone-200">No support tickets raised yet.</div>`;
      return;
    }

    panel.innerHTML = tickets.map(t => {
      const badgeCls = t.status === 'Replied' ? 'sup-badge-replied' : (t.status === 'Closed' ? 'sup-badge-closed' : 'sup-badge-open');
      const statusLabel = t.status === 'Replied' ? '🟢 Admin Replied' : (t.status === 'Closed' ? '⚫ Closed' : '🟡 Open');
      const timerText = formatAutoCloseCountdown(t);
      const msgs = Array.isArray(t.messages) ? t.messages : [];
      const chosenRating = Number(ratingDraftMap[t.id] || t.rating || 5);

      return `
        <div class="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3 text-xs">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-mono font-extrabold text-stone-900">${API.escapeHTML(t.id)}</span>
                <span class="${badgeCls}">${statusLabel}</span>
                ${t.tokenNo ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[10px] font-bold">Token #${API.escapeHTML(t.tokenNo)}</span>` : ''}
                ${t.orderId ? `<span class="text-[10px] font-mono text-stone-500">${API.escapeHTML(t.orderId)}</span>` : ''}
              </div>
              <div class="font-bold text-stone-900 mt-1">${API.escapeHTML(t.subject)}</div>
            </div>
            ${timerText ? `<span class="sup-timer-pill">⏱️ ${API.escapeHTML(timerText)}</span>` : ''}
          </div>

          <div class="sup-chat-thread">
            ${msgs.map(m => {
              const isAdm = m.sender === 'Admin';
              const imgUrl = API.normalizeGPhotoUrl(m.imageUrl || '');
              return `
                <div class="${isAdm ? 'sup-bubble-admin' : 'sup-bubble-buyer'} space-y-1.5">
                  <div class="flex items-center justify-between gap-3 text-[10px] font-bold ${isAdm ? 'text-amber-900' : 'text-stone-500'}">
                    <span>${isAdm ? '🎧 Support Admin' : '👤 You'}</span>
                    <span>${API.escapeHTML(formatMsgTime(m.at))}</span>
                  </div>
                  <div class="text-xs text-stone-800 whitespace-pre-line">${API.escapeHTML(m.text || '')}</div>
                  ${imgUrl ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(imgUrl)}" alt="Proof" onclick="openBuyerSupportZoom('${API.escapeHTML(imgUrl)}')" class="sup-thumb-img" />` : ''}
                </div>
              `;
            }).join('')}
          </div>

          ${t.status !== 'Closed' ? `
            <div class="space-y-2 pt-1">
              <div class="flex gap-1.5">
                <input id="bsup-reply-inp-${API.escapeHTML(t.id)}" type="text" placeholder="Write a follow-up reply..."
                  onkeydown="if(event.key==='Enter') sendBuyerTicketFollowUp('${API.escapeHTML(t.id)}')"
                  class="flex-1 px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs" />
                <button type="button" onclick="sendBuyerTicketFollowUp('${API.escapeHTML(t.id)}')"
                  class="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold">Send</button>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                <div class="flex items-center gap-1">
                  <span class="text-[11px] font-bold text-emerald-900 mr-1">Rate Support:</span>
                  ${[1, 2, 3, 4, 5].map(stVal => `
                    <button type="button" onclick="setBuyerTicketRatingChoice('${API.escapeHTML(t.id)}', ${stVal})"
                      class="text-sm ${stVal <= chosenRating ? 'opacity-100 scale-110' : 'opacity-35'} transition">⭐</button>
                  `).join('')}
                </div>
                <button type="button" onclick="markBuyerTicketResolved('${API.escapeHTML(t.id)}')"
                  class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">
                  ✅ Issue Resolved
                </button>
              </div>
            </div>
          ` : `
            <div class="bg-stone-100 border border-stone-200 rounded-xl p-2.5 space-y-2">
              <div class="flex items-center justify-between text-[11px] text-stone-600">
                <span>Ticket Closed ${t.rating ? `• Rated ${'⭐'.repeat(Number(t.rating))}` : ''}</span>
                <span>Reopened: ${Number(t.reopenCount || 0)}x</span>
              </div>
              <div class="flex gap-1.5">
                <input id="bsup-reopen-inp-${API.escapeHTML(t.id)}" type="text" placeholder="Need more help? Enter message to reopen..."
                  class="flex-1 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs" />
                <button type="button" onclick="reopenBuyerClosedTicket('${API.escapeHTML(t.id)}')"
                  class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shrink-0">
                  🔄 Reopen Ticket
                </button>
              </div>
            </div>
          `}
        </div>
      `;
    }).join('');
  }

  function updateBuyerSupportBadges() {
    const tickets = getMySupportTickets();
    const activeCount = tickets.filter(t => t.status !== 'Closed').length;
    const pBadge = document.getElementById('profile-support-badge');
    const tCount = document.getElementById('bsup-tab-count');
    if (pBadge) {
      if (activeCount > 0) {
        pBadge.textContent = activeCount;
        pBadge.classList.remove('hidden');
      } else {
        pBadge.classList.add('hidden');
      }
    }
    if (tCount) tCount.textContent = tickets.length;
  }

  window.syncBuyerSupportUI = function () {
    updateBuyerSupportBadges();
    const modal = document.getElementById('modal-buyer-support');
    if (modal && !modal.classList.contains('hidden') && activeBuyerSupportTab === 'list') {
      renderBuyerSupportTicketsList();
    }
  };
})();
