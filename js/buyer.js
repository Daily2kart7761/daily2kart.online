/**
 * ============================================================================
 * js/buyer.js — LUXURY BUYER PORTAL + CASHFREE PG SDK CHECKOUT & REDIRECT (V6.20.98v1 - LIVE)
 * ============================================================================
 */

(function () {
  const CFG = window.POS_CONFIG || {};
  const K = CFG.STORAGE_KEYS;
  const API = window.POS_API;


  const CART_TTL_MS = 24 * 60 * 60 * 1000;
  function getBuyerCartStorageKey(buyerObj) {
    const active = buyerObj || getActiveBuyer();
    const p10 = active ? normalizePhone10(active.phone) : '';
    return p10 ? `cc_buyer_cart_v6_user_${p10}` : 'cc_buyer_cart_v6_guest';
  }

  function persistCartStateToStorage() {
    try {
      const key = getBuyerCartStorageKey();
      const payload = {
        savedAt: Date.now(),
        cart: Array.isArray(cart) ? cart : [],
        appliedCoupon: appliedCoupon || null,
        activeComboOffer: activeComboOffer || null
      };
      localStorage.setItem(key, JSON.stringify(payload));
      localStorage.setItem('cc_buyer_cart_v6_last', JSON.stringify(payload));
    } catch (_) {}
  }

  function restoreCartStateFromStorage(buyerObj) {
    try {
      const key = getBuyerCartStorageKey(buyerObj);
      let raw = localStorage.getItem(key);
      if (!raw && !buyerObj) {
        raw = localStorage.getItem('cc_buyer_cart_v6_last');
      }
      if (!raw) {
        cart = [];
        appliedCoupon = null;
        activeComboOffer = null;
        return;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.savedAt || (Date.now() - Number(parsed.savedAt)) > CART_TTL_MS) {
        localStorage.removeItem(key);
        cart = [];
        appliedCoupon = null;
        activeComboOffer = null;
        return;
      }
      cart = Array.isArray(parsed.cart) ? parsed.cart : [];
      appliedCoupon = parsed.appliedCoupon || null;
      activeComboOffer = parsed.activeComboOffer || null;
    } catch (_) {
      cart = [];
      appliedCoupon = null;
      activeComboOffer = null;
    }
  }


  function getBuyerContrastText(hex) {
    const c = String(hex || '#000000').replace('#', '');
    if (c.length !== 6) return '#ffffff';
    const yiq = (parseInt(c.slice(0, 2), 16) * 299 + parseInt(c.slice(2, 4), 16) * 587 + parseInt(c.slice(4, 6), 16) * 114) / 1000;
    return yiq >= 150 ? '#1c1917' : '#ffffff';
  }

  function applyBuyerThemeColors(themeObj) {
    let t = themeObj;
    if (!t) {
      try { t = JSON.parse(localStorage.getItem(K.BUYER_THEME_CACHE || 'cc_erp_buyer_theme_cache_v6') || 'null'); } catch (_) {}
    }
    if (!t || typeof t !== 'object') return;
    const hdrLow = String(t.headerColor || '').toLowerCase();
    const priLow = String(t.primaryColor || '').toLowerCase();
    const accLow = String(t.accentColor || '').toLowerCase();
    const bgLow = String(t.bgColor || '').toLowerCase();
    const isLegacyRoyal = (hdrLow === '#24120a' && priLow === '#d97706' && accLow === '#f59e0b' && bgLow === '#fffdf7');
    const isFreshEmerald = (hdrLow === '#064e3b' && priLow === '#059669' && accLow === '#f59e0b' && bgLow === '#f8faf9');
    const root = document.documentElement;
    if (isLegacyRoyal || isFreshEmerald) {
      document.body.classList.remove('d2k-custom-theme');
      return;
    }
    const hdr = t.headerColor || '#24120a';
    const pri = t.primaryColor || '#d97706';
    const acc = t.accentColor || '#f59e0b';
    const bg  = t.bgColor || '#fffdf7';
    root.style.setProperty('--d2k-header', hdr);
    root.style.setProperty('--d2k-header-text', getBuyerContrastText(hdr));
    root.style.setProperty('--d2k-primary', pri);
    root.style.setProperty('--d2k-primary-text', getBuyerContrastText(pri));
    root.style.setProperty('--d2k-accent', acc);
    root.style.setProperty('--d2k-accent-text', getBuyerContrastText(acc));
    root.style.setProperty('--d2k-bg', bg);
    root.style.setProperty('--d2k-bg-text', getBuyerContrastText(bg));
    document.body.classList.add('d2k-custom-theme');
  }

  let cafeLoaderShownAt = 0;
  let cafeLoaderHideTimer = null;

  function showCafePourLoader(titleText, subText, durationMs = 1400) {
    const lCfg = (API.getState().settings && API.getState().settings.buyer_loader) || { enabled: true, lottieUrl: '', loadingText: 'Brewing DAILY2KART...' };
    if (lCfg.enabled === false && durationMs > 0) return;

    let ov = document.getElementById('d2k-cafe-pour-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'd2k-cafe-pour-overlay';
      ov.className = 'fixed inset-0 z-[80] bg-[#fffdf7]/95 backdrop-blur-sm flex items-center justify-center p-4 transition-opacity duration-300';
      ov.innerHTML = `
        <div class="bg-white rounded-3xl border border-amber-200 shadow-2xl px-7 py-6 max-w-xs w-full text-center space-y-3">
          <div id="d2k-loader-anim-stage" class="relative w-28 h-28 mx-auto flex flex-col items-center justify-end">
            <div class="flex gap-1.5 mb-0.5">
              <span class="w-1 h-3 rounded-full bg-amber-300 cafe-steam-line"></span>
              <span class="w-1 h-4 rounded-full bg-amber-400 cafe-steam-line" style="animation-delay:0.35s"></span>
              <span class="w-1 h-3 rounded-full bg-amber-300 cafe-steam-line" style="animation-delay:0.7s"></span>
            </div>
            <div class="w-1.5 h-8 rounded-full bg-gradient-to-b from-amber-800 via-amber-600 to-amber-400 cafe-pour-stream mb-0.5"></div>
            <div class="relative w-14 h-11 rounded-b-2xl rounded-t-md border-2 border-stone-800 bg-stone-50 overflow-hidden shadow-inner">
              <div class="absolute inset-x-0 bottom-0 h-full bg-gradient-to-t from-amber-700 via-amber-600 to-amber-400 cafe-cup-liquid"></div>
            </div>
          </div>
          <div id="d2k-cafe-pour-title" class="text-sm font-extrabold text-stone-900">Brewing DAILY2KART...</div>
          <div id="d2k-cafe-pour-sub" class="text-[11px] text-stone-500">Preparing menu &amp; live status</div>
        </div>
      `;
      document.body.appendChild(ov);
    }
    const tEl = document.getElementById('d2k-cafe-pour-title');
    const sEl = document.getElementById('d2k-cafe-pour-sub');
    if (tEl) tEl.textContent = titleText || lCfg.loadingText || 'Brewing DAILY2KART...';
    if (sEl) sEl.textContent = subText || 'Please wait a moment...';
    ov.classList.remove('hidden');
    ov.style.opacity = '1';
    cafeLoaderShownAt = Date.now();

    // Auto-loader priority: Admin custom URL -> assets/loader.lottie -> assets/Coffee love.lottie -> assets/loader.json -> built-in Chai Pour
    (async () => {
      if (typeof API.fetchLottieJson !== 'function') return;
      const customUrl = String(lCfg.lottieUrl || '').trim();
      const candidates = customUrl
        ? [customUrl]
        : ['assets/Coffee love.lottie', 'assets/loader.lottie', 'assets/loader.json'];
      for (let i = 0; i < candidates.length; i++) {
        const res = await API.fetchLottieJson(candidates[i]);
        const stg = document.getElementById('d2k-loader-anim-stage');
        if (res && res.ok && stg && !ov.classList.contains('hidden')) {
          if (res.format === 'dotlottie' && res.src) {
            stg.innerHTML = `<dotlottie-player src="${API.escapeHTML(res.src)}" background="transparent" speed="1" style="width:112px;height:112px;" loop autoplay></dotlottie-player>`;
            break;
          } else if (res.lottie && typeof window.lottie !== 'undefined') {
            stg.innerHTML = '';
            window.lottie.loadAnimation({ container: stg, renderer: 'svg', loop: true, autoplay: true, animationData: res.lottie });
            break;
          }
        }
      }
    })().catch(() => {});

    if (cafeLoaderHideTimer) { clearTimeout(cafeLoaderHideTimer); cafeLoaderHideTimer = null; }
    if (durationMs > 0) {
      cafeLoaderHideTimer = setTimeout(() => { hideCafePourLoader(); }, durationMs);
    }
  }

  function hideCafePourLoader() {
    const ov = document.getElementById('d2k-cafe-pour-overlay');
    if (!ov) return;
    ov.style.opacity = '0';
    setTimeout(() => { ov.classList.add('hidden'); }, 250);
  }

  let selectedCategory = 'all';
  let selectedDietary = 'All';
  let buyerSortMode = 'default';
  let buyerInStockOnly = false;
  let buyerSavedOnly = false;
  let cart = [];
  let cartMode = 'Dine-In';
  let cartPayment = 'UPI';
  let appliedCoupon = null;
  let useWalletBalance = false;
  let buyerAuthTab = 'login';
  let bannerHoverPaused = false;
  let pendingDeepLinkProcessed = false;
  let dismissedNoticeSig = '';
  let currentBannerIdx = 0;
  let bannerAutoTimer = null;
  let lastReceiptText = '';
  let lastReceiptToken = '';
  let lastReceiptOrder = null;

  function normalizePhone10(p) {
    const digits = String(p || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
  }

  function buildBuyerId(p) {
    const p10 = normalizePhone10(p);
    return p10 ? `BUY-${p10}` : `BUY-${Date.now().toString().slice(-6)}`;
  }

  function getBuyersDB() {
    try { return JSON.parse(localStorage.getItem(K.BUYERS_DB) || '{}'); } catch (_) { return {}; }
  }
  function setBuyersDB(db) {
    localStorage.setItem(K.BUYERS_DB, JSON.stringify(db));
  }
  function getActiveBuyer() {
    const phone = sessionStorage.getItem(K.ACTIVE_BUYER) || localStorage.getItem(K.ACTIVE_BUYER);
    if (!phone) return null;
    const db = getBuyersDB();
    if (db[phone]) return db[phone];
    const norm = normalizePhone10(phone);
    return Object.values(db).find(b => normalizePhone10(b.phone) === norm) || null;
  }

  function getBuyerOrders(buyer) {
    if (!buyer) return [];
    const target10 = normalizePhone10(buyer.phone);
    const targetName = String(buyer.name || '').trim().toLowerCase();
    return API.getState().orders.filter(o => {
      const oPhone10 = normalizePhone10(o.buyerPhone);
      if (target10 && oPhone10 && oPhone10 === target10) return true;
      if (!oPhone10 && targetName && String(o.buyerName || '').trim().toLowerCase() === targetName) return true;
      return false;
    }).sort((a, b) => Number(b.token) - Number(a.token));
  }

  const AWAITING_PAY_WINDOW_MS = 6 * 60 * 60 * 1000;

  function getOrderCreatedMillisBuyer(o) {
    if (o && o.updatedAt) {
      const dt = new Date(o.updatedAt);
      if (!isNaN(dt.getTime())) return dt.getTime();
    }
    const dateStr = String((o && o.date) || '').trim();
    const timeStr = String((o && o.time) || '').trim();
    if (dateStr) {
      const combined = timeStr ? `${dateStr} ${timeStr}` : `${dateStr} 00:00:00`;
      const parsed = new Date(combined);
      if (!isNaN(parsed.getTime())) return parsed.getTime();
    }
    return 0;
  }

  function getAwaitingPaymentWindowInfo(order) {
    if (!order || order.status !== 'Awaiting Payment') {
      return { isAwaiting: false, isExpired: false, remainingMs: 0, remainingLabel: '' };
    }
    const createdMs = getOrderCreatedMillisBuyer(order);
    if (!createdMs) {
      return { isAwaiting: true, isExpired: false, remainingMs: AWAITING_PAY_WINDOW_MS, remainingLabel: 'Valid for 6h 0m' };
    }
    const remMs = (createdMs + AWAITING_PAY_WINDOW_MS) - Date.now();
    if (remMs <= 0) {
      return { isAwaiting: true, isExpired: true, remainingMs: 0, remainingLabel: 'Expired (6h limit over)' };
    }
    const hrs = Math.floor(remMs / (60 * 60 * 1000));
    const mins = Math.floor((remMs % (60 * 60 * 1000)) / (60 * 1000));
    return {
      isAwaiting: true,
      isExpired: false,
      remainingMs: remMs,
      remainingLabel: `Valid for ${hrs}h ${mins}m`
    };
  }

  window.payAwaitingOrderFromHistory = async function (orderId) {
    const order = (API.getState().orders || []).find(o => String(o.id) === String(orderId));
    if (!order) {
      showToast('Order not found', 'error');
      return;
    }
    const winInfo = getAwaitingPaymentWindowInfo(order);
    if (order.status !== 'Awaiting Payment' || winInfo.isExpired) {
      showToast('This order payment window (6 hours) has expired.', 'error');
      if (order.status === 'Awaiting Payment') {
        if (typeof API.pushMutationBackground === 'function') {
          API.pushMutationBackground('updateOrderStatus', {
            orderId: order.id,
            status: 'Cancelled',
            cancelReason: 'Auto-cancelled: Payment not completed within 6 hours'
          });
        }
      }
      renderProfileOrdersList();
      return;
    }
    closeModal('modal-buyer-profile');
    openReceiptModal(order);
    await launchGatewayCheckoutForOrder(order);
  };

  function renderLoyaltyStampCard(buyer) {
    if (!buyer) {
      return `
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-amber-900">☕ DAILY2KART Loyalty Club</span>
          <button type="button" onclick="openBuyerLoginModal()" class="text-[11px] font-extrabold text-amber-700 underline">Sign in for stamps</button>
        </div>
      `;
    }
    const validCount = getBuyerOrders(buyer).filter(o => o.status !== 'Cancelled' && o.status !== 'Returned').length;
    const stampsInCycle = validCount % 5;
    const freeRewardReady = validCount > 0 && stampsInCycle === 0;
    const dots = Array.from({ length: 5 }, (_, idx) => idx < stampsInCycle ? '☕' : '⚪').join(' ');

    return `
      <div class="flex items-center justify-between gap-2">
        <div>
          <div class="font-extrabold text-amber-950">☕ Loyalty Stamps: ${dots} (${stampsInCycle}/5)</div>
          <div class="text-[10px] ${freeRewardReady ? 'text-emerald-700 font-extrabold' : 'text-stone-600'}">
            ${freeRewardReady ? '🎉 Reward Unlocked! Ask counter for complimentary DAILY2KART treat' : `${5 - stampsInCycle} more order(s) for loyalty milestone`}
          </div>
        </div>
      </div>
    `;
  }

  function renderDeliveryBoyLiveCard(order) {
    if (!order || order.mode !== 'Delivery') return '';
    const riderName = order.deliveryBoyName || 'Assigning Delivery Partner...';
    const riderPhone = order.deliveryBoyPhone || '';
    const stage = order.deliveryStage || 'Waiting for Pickup';
    const eta = order.deliveryEta || '';
    const cleanPhone = String(riderPhone).replace(/[^\d+]/g, '');

    return `
      <div class="mt-2 p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs space-y-1">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="font-extrabold text-sky-950">🛵 ${API.escapeHTML(riderName)}</span>
          <span class="px-2 py-0.5 rounded-full bg-sky-700 text-white text-[10px] font-extrabold">${API.escapeHTML(stage)}</span>
        </div>
        <div class="flex items-center justify-between gap-2 text-[11px] text-sky-900">
          <span>${eta ? `⏱️ ETA: <strong>${API.escapeHTML(eta)}</strong>` : '⏱️ Live dispatch status'}</span>
          ${cleanPhone ? `
            <div class="flex items-center gap-2">
              <a href="tel:${API.escapeHTML(cleanPhone)}" class="underline font-bold text-sky-800">📞 Call</a>
              <a href="https://wa.me/${API.escapeHTML(cleanPhone.replace(/^\+/, ''))}" target="_blank" rel="noopener" class="underline font-bold text-emerald-700">💬 WhatsApp</a>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderOrderStepper(status, order = null) {
    if (status === 'Cancelled' || status === 'Returned') {
      return `<div class="text-[11px] font-extrabold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">❌ Order ${API.escapeHTML(status)}</div>`;
    }
    const isDel = order && order.mode === 'Delivery';
    const steps = isDel
      ? [
          { key: 'Waiting for Pickup', label: 'Placed' },
          { key: 'Pickup Done', label: 'Pickup Done' },
          { key: 'On the Way', label: 'On the Way' },
          { key: 'Nearby Your Location', label: 'Nearby' },
          { key: 'Delivered', label: 'Delivered' }
        ]
      : [
          { key: 'Pending', label: 'Placed' },
          { key: 'Preparing', label: 'Preparing' },
          { key: 'Ready', label: 'Ready' },
          { key: 'Completed', label: 'Served' }
        ];

    let activeIdx = 0;
    if (isDel) {
      const stg = String(order.deliveryStage || '').toLowerCase();
      if (status === 'Delivered' || stg === 'delivered') activeIdx = 4;
      else if (stg.includes('nearby')) activeIdx = 3;
      else if (stg.includes('on the way')) activeIdx = 2;
      else if (stg.includes('pickup done')) activeIdx = 1;
      else if (status === 'Out for Delivery') activeIdx = 2;
    } else {
      if (status === 'Preparing') activeIdx = 1;
      else if (status === 'Ready' || status === 'Out for Delivery') activeIdx = 2;
      else if (status === 'Completed' || status === 'Delivered') activeIdx = 3;
    }

    return `
      <div class="grid grid-cols-4 sm:grid-cols-5 gap-1 pt-1.5">
        ${steps.map((s, idx) => {
          const isCurrent = idx === activeIdx && activeIdx < 3;
          const done = idx <= activeIdx;
          return `
            <div class="space-y-1">
              <div class="flex items-center gap-1">
                <span class="w-2 h-2 rounded-full shrink-0 transition-transform ${done ? 'bg-emerald-500' : 'bg-stone-300'} ${isCurrent ? 'animate-pulse scale-110 ring-2 ring-emerald-300' : ''}"></span>
                <div class="h-1.5 flex-1 rounded-full transition-all duration-300 ${done ? 'bg-emerald-500' : 'bg-stone-200'} ${isCurrent ? 'animate-pulse' : ''}"></div>
              </div>
              <div class="text-[9px] font-bold text-center ${isCurrent ? 'text-emerald-700 font-extrabold' : (done ? 'text-emerald-800' : 'text-stone-400')}">${s.label}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  window.forceBuyerSync = async function () {
    await API.pullFromCloud('syncBuyer');
    showToast('✅ Menu & Status synced with Sheet!', 'success');
  };

  function renderDynamicHeaderAndBanners() {
    const st = API.getState();
    const h = st.settings.header_cms || {};
    const wait = st.settings.wait_settings || { estimate: '10–15 mins', highRush: false };

    const cafeName = h.cafeName || 'DAILY2KART';
    document.title = `${cafeName} — Order Online & Live Token Tracker`;
    document.getElementById('buyer-header-name').textContent = cafeName;

    const logoBox = document.getElementById('buyer-header-logo');
    const logoUrl = API.normalizeGPhotoUrl(h.logoUrl);
    if (API.isImageUrl(logoUrl)) {
      logoBox.innerHTML = `<img referrerpolicy="no-referrer" src="${API.escapeHTML(logoUrl)}" alt="${API.escapeHTML(cafeName)}" class="img-fit-square" onerror="this.outerHTML='☕'" />`;
    } else {
      logoBox.textContent = '☕';
    }

    const waitEst = wait.estimate || '10–15 mins';
    document.getElementById('buyer-header-subline').innerHTML = `
      ${h.tagline ? `<span class="hidden md:inline truncate">${API.escapeHTML(h.tagline)} •</span>` : ''}
      <span>Est. Wait: <strong class="text-amber-300">${API.escapeHTML(waitEst)}</strong></span>
      ${wait.highRush ? `<span class="px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 border border-rose-400/40 text-[10px] font-extrabold animate-pulse">🔥 HIGH RUSH</span>` : ''}
    `;

    const activeBanners = (h.banners || []).filter(b => b.active !== false && (b.title || b.imageUrl));
    const carousel = document.getElementById('buyer-hero-carousel');
    if (!activeBanners.length) { carousel.classList.add('hidden'); return; }

    carousel.classList.remove('hidden');
    if (currentBannerIdx >= activeBanners.length) currentBannerIdx = 0;
    const slide = activeBanners[currentBannerIdx];
    const imgUrl = API.normalizeGPhotoUrl(slide.imageUrl);

    const hasLink = slide.linkType && slide.linkType !== 'none' && String(slide.linkTarget || '').trim() !== '';
    const defaultCta = slide.linkType === 'combo' ? 'Add Combo →' : (slide.linkType === 'item' ? 'Order Now →' : (slide.linkType === 'category' ? 'Explore Menu →' : 'View Offer →'));
    const ctaText = String(slide.ctaLabel || '').trim() || defaultCta;

    carousel.innerHTML = `
      <div ${hasLink ? `onclick="handleBannerSlideClick(${currentBannerIdx})"` : ''}
        onmouseenter="pauseBannerAutoSlide(true)" onmouseleave="pauseBannerAutoSlide(false)"
        ontouchstart="pauseBannerAutoSlide(true)"
        class="relative hero-banner-frame w-full bg-gradient-to-r from-[#064e3b] via-[#065f46] to-[#047857] banner-slide-anim ${hasLink ? 'cursor-pointer group' : ''}">
        ${API.isImageUrl(imgUrl) ? `
          <img referrerpolicy="no-referrer" src="${API.escapeHTML(imgUrl)}" alt="${API.escapeHTML(slide.title)}" class="hero-banner-img opacity-80 ${hasLink ? 'group-hover:scale-[1.01] transition-transform duration-300' : ''}" onerror="this.style.display='none'" />
          <div class="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-transparent"></div>
        ` : ''}
        <div class="absolute inset-0 p-4 sm:p-8 flex flex-col justify-center max-w-2xl text-white space-y-1.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="inline-block w-fit px-2.5 py-0.5 rounded-full bg-amber-400 text-stone-950 text-[10px] font-extrabold uppercase tracking-wider">Featured</span>
            ${slide.couponCode ? `<span class="inline-block w-fit px-2 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-mono font-extrabold">🎟️ ${API.escapeHTML(slide.couponCode)}</span>` : ''}
          </div>
          <h2 class="text-base sm:text-2xl md:text-3xl font-extrabold leading-tight drop-shadow">${API.escapeHTML(slide.title)}</h2>
          ${slide.subtitle ? `<p class="text-[11px] sm:text-sm text-amber-100/90 line-clamp-2">${API.escapeHTML(slide.subtitle)}</p>` : ''}
          ${hasLink ? `
            <div class="pt-1">
              <span class="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-amber-500 group-hover:bg-amber-400 text-stone-950 text-[11px] sm:text-xs font-extrabold shadow-lg transition">
                ${API.escapeHTML(ctaText)}
              </span>
            </div>
          ` : ''}
        </div>
        ${activeBanners.length > 1 ? `
          <div class="absolute bottom-3 right-4 flex items-center gap-1.5" onclick="event.stopPropagation()">
            ${activeBanners.map((_, i) => `
              <button type="button" onclick="event.stopPropagation(); setBannerSlide(${i})" class="h-2 rounded-full transition-all ${i === currentBannerIdx ? 'w-6 bg-amber-400' : 'w-2 bg-white/50'}"></button>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;

    if (bannerAutoTimer) clearInterval(bannerAutoTimer);
    if (activeBanners.length > 1 && !bannerHoverPaused) {
      bannerAutoTimer = setInterval(() => {
        if (bannerHoverPaused) return;
        currentBannerIdx = (currentBannerIdx + 1) % activeBanners.length;
        renderDynamicHeaderAndBanners();
      }, 5000);
    }
  }

  window.setBannerSlide = function (idx) { currentBannerIdx = idx; renderDynamicHeaderAndBanners(); };

  function setBuyerUrlView(viewName) {
    try {
      const url = new URL(window.location.href);
      const stParam = String(url.searchParams.get('payment_status') || url.searchParams.get('status') || '').toLowerCase();
      if (url.searchParams.get('gateway_return') === '1' || stParam === 'success' || stParam === 'paid' || stParam === 'completed') {
        return;
      }
      if (viewName) {
        url.searchParams.set('view', viewName);
      } else {
        url.searchParams.delete('view');
      }
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, url.toString());
      }
    } catch (_) {}
  }


  let activeInlineReelId = '';

  function buildEmbeddableReelUrl(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(clean)) return '';

    const ytShorts = clean.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]+)/i);
    if (ytShorts && ytShorts[1]) {
      return `https://www.youtube.com/embed/${ytShorts[1]}?autoplay=1&rel=0`;
    }
    const ytWatch = clean.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]+)/i);
    if (ytWatch && ytWatch[1]) {
      return `https://www.youtube.com/embed/${ytWatch[1]}?autoplay=1&rel=0`;
    }
    const igReel = clean.match(/instagram\.com\/(?:reel|reels|p)\/([a-zA-Z0-9_-]+)/i);
    if (igReel && igReel[1]) {
      return `https://www.instagram.com/reel/${igReel[1]}/embed/`;
    }
    return '';
  }

  window.closeBuyerReelModal = function () {
    activeInlineReelId = '';
    const m = document.getElementById('modal-buyer-reel');
    if (m) m.classList.add('hidden');
    renderBuyerHomeFeedsSlot();
  };

  window.playReelInSameSlot = function (feedId, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    activeInlineReelId = String(feedId || '');
    renderBuyerHomeFeedsSlot();
  };

  window.stopInlineReelInSlot = function (ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    activeInlineReelId = '';
    renderBuyerHomeFeedsSlot();
  };

  window.openBuyerReelModal = function (feedId) {
    playReelInSameSlot(feedId);
  };

  function renderBuyerHomeFeedsSlot() {
    const card = document.getElementById('buyer-home-feeds-card');
    const list = document.getElementById('buyer-home-feeds-list');
    if (!card || !list) return;
    const rawFeeds = Array.isArray(API.getState().settings.buyer_home_feeds) ? API.getState().settings.buyer_home_feeds : [];
    const activeFeeds = rawFeeds.filter(f => f && f.active !== false && (f.title || f.reelUrl || f.posterUrl)).slice(0, 3);
    if (!activeFeeds.length) {
      activeInlineReelId = '';
      card.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    card.classList.remove('hidden');

    list.innerHTML = activeFeeds.map(f => {
      const fid = String(f.id || '');
      const pUrl = API.normalizeGPhotoUrl(f.posterUrl || '');
      const platIcon = String(f.platform || '').toLowerCase().includes('youtube') ? '▶️' : '📸';
      const safeHref = /^https?:\/\//i.test(String(f.reelUrl || '').trim()) ? String(f.reelUrl).trim() : 'https://www.instagram.com/';
      const isPlayingHere = activeInlineReelId && activeInlineReelId === fid;

      if (isPlayingHere) {
        const embedUrl = buildEmbeddableReelUrl(safeHref);
        return `
          <div class="rounded-2xl border border-amber-400 bg-stone-950 text-white p-2.5 space-y-2 shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-[10px] font-extrabold text-amber-300 truncate">${API.escapeHTML(f.platform || 'Reel')} • ${API.escapeHTML(f.badge || 'Offer')}</div>
                <div class="text-xs font-extrabold text-white truncate">${API.escapeHTML(f.title || 'Outlet Reel')}</div>
              </div>
              <button type="button" onclick="stopInlineReelInSlot(event)"
                class="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[10px] font-extrabold text-white shrink-0">✕ Close</button>
            </div>

            <div class="w-full max-w-[210px] aspect-[9/16] mx-auto rounded-xl overflow-hidden bg-black border border-white/15 relative flex items-center justify-center">
              ${embedUrl
                ? `<iframe src="${API.escapeHTML(embedUrl)}" title="${API.escapeHTML(f.title || 'Reel')}" class="w-full h-full border-0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`
                : (API.isImageUrl(pUrl)
                    ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(pUrl)}" alt="${API.escapeHTML(f.title || '')}" class="w-full h-full object-cover" />`
                    : `<div class="p-3 text-center space-y-1"><div class="text-2xl">${platIcon}</div><div class="text-[10px] text-amber-200">Tap link below to watch</div></div>`)}
            </div>

            ${f.caption ? `<p class="text-[11px] text-amber-100/85 leading-snug">${API.escapeHTML(f.caption)}</p>` : ''}

            <div class="flex items-center justify-between gap-2 pt-0.5">
              <button type="button" onclick="stopInlineReelInSlot(event)" class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-stone-200">← Poster</button>
              <a href="${API.escapeHTML(safeHref)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()"
                class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-[10px] font-extrabold">
                Open Original ↗
              </a>
            </div>
          </div>
        `;
      }

      return `
        <div onclick="playReelInSameSlot('${API.escapeHTML(fid)}', event)"
          class="cursor-pointer group rounded-2xl border border-amber-200/90 hover:border-amber-400 bg-gradient-to-r from-amber-50/80 via-white to-orange-50/70 p-2.5 flex items-center gap-3 transition shadow-sm">
          <div class="w-16 aspect-[9/16] rounded-xl bg-stone-900 border border-amber-200 overflow-hidden flex items-center justify-center text-xl text-white shrink-0 relative">
            ${API.isImageUrl(pUrl)
              ? `<img referrerpolicy="no-referrer" loading="lazy" src="${API.escapeHTML(pUrl)}" alt="${API.escapeHTML(f.title || '')}" class="w-full h-full object-cover group-hover:scale-105 transition" onerror="this.outerHTML='🎬'" />`
              : `<span>${platIcon}</span>`}
            <span class="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white text-[9px] flex items-center justify-center">▶</span>
          </div>
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-extrabold">${API.escapeHTML(f.badge || 'Offer')}</span>
              <span class="text-[10px] font-bold text-stone-500 truncate">${API.escapeHTML(f.platform || 'Reel')}</span>
            </div>
            <div class="text-xs font-extrabold text-stone-900 line-clamp-1">${API.escapeHTML(f.title || 'Outlet Announcement')}</div>
            ${f.caption ? `<p class="text-[11px] text-stone-600 line-clamp-2 leading-tight">${API.escapeHTML(f.caption)}</p>` : ''}
            <div class="text-[10px] font-extrabold text-amber-800">▶ Play 9:16 Here →</div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderDynamicFooter() {
    const st = API.getState();
    const h = st.settings.header_cms || {};
    const f = st.settings.footer_cms || {};
    const cafeName = h.cafeName || 'DAILY2KART';

    document.getElementById('footer-brand-title').textContent = cafeName;
    document.getElementById('footer-copyright-name').textContent = cafeName;
    document.getElementById('footer-location-text').textContent = f.locationText || 'Main Market Road';
    document.getElementById('footer-hours-text').textContent = f.hours ? `🕒 ${f.hours}` : '';

    const mapBtn = document.getElementById('footer-map-link');
    if (f.mapLink) { mapBtn.href = f.mapLink; mapBtn.classList.remove('hidden'); }
    else mapBtn.classList.add('hidden');

    document.getElementById('footer-phone-line').innerHTML = f.phone ? `📞 <a href="tel:${API.escapeHTML(f.phone)}" class="hover:underline">${API.escapeHTML(f.phone)}</a>` : '';
    document.getElementById('footer-whatsapp-line').innerHTML = f.whatsapp ? `💬 <span>WhatsApp: ${API.escapeHTML(f.whatsapp)}</span>` : '';
    document.getElementById('footer-email-line').innerHTML = f.email ? `✉️ <a href="mailto:${API.escapeHTML(f.email)}" class="hover:underline">${API.escapeHTML(f.email)}</a>` : '';
    updateFloatingWhatsappButton(f, cafeName);
  }

  function updateFloatingWhatsappButton(footerObj, cafeName) {
    const waBtn = document.getElementById('btn-floating-whatsapp');
    if (!waBtn) return;
    const rawNum = String((footerObj && (footerObj.whatsapp || footerObj.phone)) || '').replace(/\D/g, '');
    if (!rawNum || rawNum.length < 10) {
      waBtn.classList.add('hidden');
      return;
    }
    const intl = rawNum.length === 10 ? ('91' + rawNum) : rawNum;
    const msg = `Hi ${cafeName || 'DAILY2KART'}, I need quick help with an order.`;
    waBtn.href = `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
    waBtn.classList.remove('hidden');
  }

  window.openPolicyModal = function (policyKey) {
    const f = API.getState().settings.footer_cms || {};
    const titles = { returnPolicy: '↩️ Return & Refund Policy', termsConditions: '📜 Terms & Conditions', deliveryPolicy: '🛵 Delivery Policy' };
    document.getElementById('policy-modal-title').textContent = titles[policyKey] || 'Policy';
    document.getElementById('policy-modal-body').textContent = f[policyKey] || 'Details will be updated soon by the store admin.';
    openModal('modal-policy');
  };

  function renderPinnedNoticeBanner() {
    const notice = API.getState().settings.pinned_notice || {};
    const wrapper = document.getElementById('buyer-pinned-banner-wrapper');
    const sig = `${notice.tone}::${notice.text}`;

    if (!notice.active || !String(notice.text || '').trim()) { wrapper.classList.add('hidden'); return; }
    if (notice.tone !== 'Alert / Delay' && dismissedNoticeSig === sig) { wrapper.classList.add('hidden'); return; }

    const toneCls = notice.tone === 'Offer / Promo' ? 'bg-emerald-600 text-white border-emerald-700' :
                    notice.tone === 'Alert / Delay' ? 'bg-rose-600 text-white border-rose-700' :
                    'bg-sky-600 text-white border-sky-700';

    wrapper.className = `border-b ${toneCls}`;
    wrapper.innerHTML = `
      <div class="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex items-center justify-between gap-3">
        <div class="flex items-center gap-2 min-w-0">
          <span class="px-2 py-0.5 rounded bg-black/20 text-[10px] font-extrabold uppercase shrink-0">📌 ${API.escapeHTML(notice.tone || 'Info')}</span>
          <p class="text-xs sm:text-sm font-semibold truncate sm:whitespace-normal">${API.escapeHTML(notice.text)}</p>
        </div>
        ${notice.tone !== 'Alert / Delay' ? `<button onclick="dismissNoticeBanner()" class="w-6 h-6 rounded bg-black/15 hover:bg-black/25 text-xs font-bold shrink-0">✕</button>` : ''}
      </div>
    `;
  }

  window.dismissNoticeBanner = function () {
    const n = API.getState().settings.pinned_notice || {};
    dismissedNoticeSig = `${n.tone}::${n.text}`;
    renderPinnedNoticeBanner();
  };

  function renderPersonalPin() {
    const data = JSON.parse(localStorage.getItem(K.PERSONAL_PIN) || 'null');
    const box = document.getElementById('buyer-personal-pin-display');
    if (!data || (!data.token && !data.note)) {
      box.innerHTML = `<span class="text-xs text-stone-400">No token pinned yet. Place an order or click <strong>Edit Pin</strong>.</span>`;
      return;
    }
    const pinSt = API.getState();
    const order = data.token
      ? ((pinSt.orders || []).find(o => String(o.token) === String(data.token)) || (pinSt.publicOrderStatus || []).find(o => String(o.token) === String(data.token)))
      : null;
    box.innerHTML = `
      <div class="min-w-0 flex-1 space-y-1">
        <div class="flex items-center gap-2 flex-wrap">
          ${data.token ? `<span class="font-mono font-extrabold text-sm text-stone-900">Token #${API.escapeHTML(data.token)}</span>` : ''}
          ${order ? renderStatusPill(order.status) : ''}
        </div>
        ${data.note ? `<p class="text-xs text-stone-600 truncate">📝 ${API.escapeHTML(data.note)}</p>` : ''}
        ${order ? renderOrderStepper(order.status, order) : ''}
        ${order ? renderDeliveryBoyLiveCard(order) : ''}
      </div>
      ${data.token ? `<button onclick="quickTrackToken(${Number(data.token)})" class="px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-[11px] font-bold shrink-0">Track</button>` : ''}
    `;
  }

  window.openPersonalPinModal = function () {
    const data = JSON.parse(localStorage.getItem(K.PERSONAL_PIN) || '{"token":"","note":""}');
    document.getElementById('personal-pin-token-input').value = data.token || '';
    document.getElementById('personal-pin-note-input').value = data.note || '';
    openModal('modal-personal-pin');
  };

  window.savePersonalPin = function () {
    const token = document.getElementById('personal-pin-token-input').value.trim();
    const note = document.getElementById('personal-pin-note-input').value.trim();
    localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({ token, note }));
    closeModal('modal-personal-pin');
    renderPersonalPin();
    showToast('Token & note pinned!', 'success');
  };

  window.clearPersonalPin = function () {
    localStorage.removeItem(K.PERSONAL_PIN);
    closeModal('modal-personal-pin');
    renderPersonalPin();
  };

  function rememberToken(t) {
    let arr = JSON.parse(localStorage.getItem(K.RECENT_TOKENS) || '[]');
    arr = [Number(t), ...arr.filter(x => Number(x) !== Number(t))].slice(0, 5);
    localStorage.setItem(K.RECENT_TOKENS, JSON.stringify(arr));
    renderRecentTokenChips();
  }

  function renderRecentTokenChips() {
    const arr = JSON.parse(localStorage.getItem(K.RECENT_TOKENS) || '[]');
    const el = document.getElementById('recent-tokens-chips');
    if (!arr.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<span class="text-[11px] text-stone-400">Recent:</span>` + arr.map(t => `
      <button onclick="quickTrackToken(${t})" class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-amber-100 font-mono text-xs font-bold">#${t}</button>
    `).join('');
  }

  window.quickTrackToken = function (t) { document.getElementById('token-lookup-input').value = t; lookupToken(); };

  window.lookupToken = function () {
    const raw = document.getElementById('token-lookup-input').value.trim();
    const box = document.getElementById('token-lookup-result');
    if (!raw) { box.classList.add('hidden'); return; }

    const curSt = API.getState();
    const matches = (curSt.orders || []).filter(o => String(o.token) === String(raw));
    const pubMatches = (curSt.publicOrderStatus || []).filter(o => String(o.token) === String(raw));
    const order = matches[matches.length - 1] || pubMatches[pubMatches.length - 1];
    box.classList.remove('hidden');

    if (!order) {
      box.innerHTML = `<div class="p-3 rounded-xl bg-stone-100 text-xs text-stone-600">No active order found for <strong>Token #${API.escapeHTML(raw)}</strong>.</div>`;
      return;
    }

    rememberToken(order.token);
    box.innerHTML = `
      <div class="p-3.5 rounded-xl border ${order.status === 'Ready' ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50/70 border-amber-200'} space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono font-extrabold text-base">Token #${order.token}</span>
            ${renderStatusPill(order.status)}
            <span class="text-[11px] px-2 py-0.5 rounded bg-white border border-stone-200 font-semibold">${API.escapeHTML(order.mode)}</span>
          </div>
          <button onclick="document.getElementById('token-lookup-result').classList.add('hidden')" class="text-xs text-stone-400">✕</button>
        </div>
        <p class="text-xs text-stone-700">${API.escapeHTML((order.items || []).map(i => `${i.qty}× ${i.name}`).join(', '))}</p>
        ${renderOrderStepper(order.status, order)}
        ${order.status === 'Ready' ? `<div class="text-xs font-extrabold text-emerald-800">🔔 Your order is READY for pickup!</div>` : ''}
        ${renderDeliveryBoyLiveCard(order)}
        ${order.status === 'Cancelled' && order.cancelReason ? `<div class="text-xs font-semibold text-rose-700">❌ ${API.escapeHTML(order.cancelReason)}</div>` : ''}
      </div>
    `;
  };

  let activeComboOffer = null;

  function renderSignatureCombos() {
    const st = API.getState();
    const items = st.items || [];
    const row = document.getElementById('signature-combos-row');
    if (!row) return;

    const configured = Array.isArray(st.settings.signature_pairings) ? st.settings.signature_pairings : [];
    const activePairs = configured.filter(p => p && p.active !== false && Array.isArray(p.itemIds) && p.itemIds.length >= 2);
    const stripWrapper = row.parentElement;

    if (!activePairs.length) {
      if (stripWrapper) stripWrapper.classList.add('hidden');
      return;
    }
    if (stripWrapper) stripWrapper.classList.remove('hidden');

    row.innerHTML = activePairs.map(p => {
      const resolved = p.itemIds.map(id => items.find(i => String(i.id) === String(id))).filter(Boolean);
      if (resolved.length < 2) return '';
      const regSum = resolved.reduce((s, i) => s + Number(i.price || 0), 0);
      const customPrice = Number(p.comboPrice || 0);
      const finalPrice = (customPrice > 0 && customPrice < regSum) ? customPrice : regSum;
      const savings = Math.max(0, regSum - finalPrice);
      const soldOut = resolved.some(i => i.stock === 'sold_out');

      return `
        <button type="button" ${soldOut ? 'disabled' : ''} onclick="addSignatureCombo('${API.escapeHTML(String(p.id))}')"
          class="px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap transition flex items-center gap-2 shrink-0 ${soldOut ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed' : 'bg-white hover:bg-amber-50 active:scale-95 border-amber-300 text-stone-900 shadow-sm'}">
          ${(() => {
            const pPhotos = API.parseItemPhotos(p.photo1 || p.photo2 || '');
            const firstP = pPhotos[0] || '';
            return API.isImageUrl(firstP)
              ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(firstP)}" alt="" class="w-5 h-5 rounded-md object-cover shrink-0 border border-amber-200" onerror="this.remove()" />`
              : '';
          })()}
          <span>${API.escapeHTML(p.title)}</span>
          ${savings > 0 ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">Save ₹${savings}</span>` : ''}
          <span class="font-mono text-amber-800">₹${finalPrice}</span>
          ${soldOut ? `<span class="text-[10px] text-rose-600 font-extrabold">(Out)</span>` : ''}
        </button>
      `;
    }).join('');
  }

  window.addSignatureCombo = function (pairId) {
    const st = API.getState();
    const pairings = Array.isArray(st.settings.signature_pairings) ? st.settings.signature_pairings : [];
    const combo = pairings.find(p => String(p.id) === String(pairId));
    if (!combo) return;

    const resolved = (combo.itemIds || []).map(id => st.items.find(i => String(i.id) === String(id))).filter(Boolean);
    if (resolved.length < 2 || resolved.some(i => i.stock === 'sold_out')) {
      showToast('One or more items in this combo are currently sold out', 'error');
      return;
    }

    resolved.forEach(it => addToCart(it.id, true));

    const regSum = resolved.reduce((s, it) => s + Number(it.price || 0), 0);
    const customPrice = Number(combo.comboPrice || 0);
    const savings = (customPrice > 0 && customPrice < regSum) ? Number((regSum - customPrice).toFixed(2)) : 0;
    if (savings > 0) {
      activeComboOffer = { title: combo.title, itemIds: combo.itemIds.map(String), savings };
    }

    renderBuyerMenu();
    renderCart();
    triggerCartBounce();
    showToast(savings > 0 ? `${combo.title} added (₹${savings} combo savings applied)!` : `${combo.title} added to tray!`, 'success');
  };

  function renderDietaryFilters() {
    const buyer = getActiveBuyer();
    const pills = buyer ? ['All', 'Favorites', 'Veg', 'Non-Veg', 'Egg', 'Bestseller', 'Spicy'] : ['All', 'Veg', 'Non-Veg', 'Egg', 'Bestseller', 'Spicy'];
    document.getElementById('buyer-dietary-filters').innerHTML = pills.map(p => `
      <button onclick="setDietaryFilter('${p}')" class="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${selectedDietary === p ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}">
        ${p === 'Favorites' ? '❤️ Favorites' : p}
      </button>
    `).join('');
  }

  window.setDietaryFilter = function (tag) { selectedDietary = tag; renderDietaryFilters(); renderBuyerMenu(); };

  function renderCategoryTabs() {
    const cats = API.getState().categories.filter(c => c.visible !== false).sort((a, b) => Number(a.order) - Number(b.order));
    if (selectedCategory !== 'all' && !cats.some(c => String(c.id) === String(selectedCategory))) selectedCategory = 'all';

    document.getElementById('buyer-category-tabs').innerHTML = `
      <button onclick="setCategoryFilter('all')" class="px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${selectedCategory === 'all' ? 'bg-emerald-700 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'}">🍽️ All Items</button>
    ` + cats.map(c => `
      <button onclick="setCategoryFilter('${API.escapeHTML(String(c.id))}')" class="px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${String(selectedCategory) === String(c.id) ? 'bg-emerald-700 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'}">${API.escapeHTML(c.emoji)} ${API.escapeHTML(c.name)}</button>
    `).join('');
  }

  window.setCategoryFilter = function (catId) {
    selectedCategory = catId;
    renderCategoryTabs();
    renderBuyerMenu();
    try {
      const u = new URL(window.location.href);
      if (catId && catId !== 'all') u.searchParams.set('cat', catId);
      else u.searchParams.delete('cat');
      u.searchParams.delete('item');
      u.searchParams.delete('combo');
      if (window.history && window.history.replaceState) window.history.replaceState({}, document.title, u.toString());
    } catch (_) {}
  };

  const itemSlideIndexMap = {};
  const itemVariantIndexMap = {};
  let touchStartX = 0;

  window.selectProductCardVariant = function (itemId, varIdx, e) {
    if (e) e.stopPropagation();
    itemVariantIndexMap[String(itemId)] = Number(varIdx);
    renderBuyerMenu();
  };

  function formatCleanVariantCartName(item, chosenVar) {
    const baseName = String(item.name || '').trim();
    const vName = String((chosenVar && chosenVar.name) || '').trim();
    if (!vName) return baseName;
    if (vName.toLowerCase().includes(baseName.toLowerCase())) return vName;
    const baseFirstWord = (baseName.split(/\s+/)[0] || '').toLowerCase();
    const vLow = vName.toLowerCase();
    if (baseFirstWord && baseFirstWord.length >= 3 && vLow.includes(baseFirstWord)) return vName;
    if (baseName.toLowerCase().includes('momo') && !vLow.includes('momo')) return `${vName} Momo`;
    if (baseName.toLowerCase().includes('water') && !vLow.includes('water')) return `${vName} Water`;
    return vName;
  }

  function getTagBadgeStyle(tag) {
    const t = String(tag || 'Veg').toLowerCase();
    if (t === 'veg') return 'bg-emerald-600/95 text-white border-emerald-400/50';
    if (t === 'non-veg') return 'bg-rose-600/95 text-white border-rose-400/50';
    if (t === 'spicy') return 'bg-orange-600/95 text-white border-orange-400/50';
    return 'bg-amber-500/95 text-stone-950 border-amber-300/60';
  }

  window.stepProductCardPhoto = function (itemId, delta, e) {
    if (e) e.stopPropagation();
    const item = API.getState().items.find(i => String(i.id) === String(itemId));
    if (!item) return;
    const photos = API.parseItemPhotos(item.icon);
    if (photos.length <= 1) return;
    const cur = itemSlideIndexMap[itemId] || 0;
    itemSlideIndexMap[itemId] = (cur + delta + photos.length) % photos.length;
    renderBuyerMenu();
  };

  window.setProductCardPhoto = function (itemId, idx, e) {
    if (e) e.stopPropagation();
    itemSlideIndexMap[itemId] = idx;
    renderBuyerMenu();
  };

  window.handleCardTouchStart = function (e) {
    if (e && e.touches && e.touches[0]) touchStartX = e.touches[0].clientX;
  };

  window.handleCardTouchEnd = function (itemId, e) {
    if (!e || !e.changedTouches || !e.changedTouches[0]) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 32) {
      stepProductCardPhoto(itemId, dx < 0 ? 1 : -1, e);
    }
  };

  let activeQuickViewItemId = '';
  let quickViewDraftQty = 1;
  let qvTouchStartX = 0;

  function clearProductDeepLinkFromUrl() {
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has('item') || u.searchParams.has('product')) {
        u.searchParams.delete('item');
        u.searchParams.delete('product');
        u.searchParams.delete('add');
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, document.title, u.toString());
        }
      }
    } catch (_) {}
  }

  function buildBuyerSharePayload(item) {
    const cleanName = String(item.name || 'Item').trim();
    const variants = Array.isArray(item.variants) ? item.variants : [];
    const rawSel = itemVariantIndexMap[String(item.id)];
    const selIdx = (variants.length > 0 && rawSel !== undefined && rawSel !== null && Number(rawSel) >= 0)
      ? Math.min(Number(rawSel), variants.length - 1)
      : -1;
    const activeVar = selIdx >= 0 ? variants[selIdx] : null;
    const displayName = activeVar ? formatCleanVariantCartName(item, activeVar) : cleanName;
    const livePrice = activeVar ? (Number(activeVar.price) || Number(item.price)) : Number(item.price || 0);
    const cafeName = (API.getState().settings.header_cms && API.getState().settings.header_cms.cafeName) || 'DAILY2KART';
    const url = `${window.location.origin}/?item=${encodeURIComponent(item.id)}`;
    const shareText = `🍽️ ${displayName} — ₹${livePrice}\n${cafeName} par turant order karein:\n${url}`;
    return { displayName, livePrice, cafeName, url, shareText };
  }

  window.handleQvTouchStart = function (e) {
    if (e && e.touches && e.touches[0]) qvTouchStartX = e.touches[0].clientX;
  };
  window.handleQvTouchEnd = function (e) {
    if (!activeQuickViewItemId || !e || !e.changedTouches || !e.changedTouches[0]) return;
    const dx = e.changedTouches[0].clientX - qvTouchStartX;
    if (Math.abs(dx) > 32) stepQuickViewPhoto(dx < 0 ? 1 : -1);
  };

  window.setQuickViewPhoto = function (idx) {
    if (!activeQuickViewItemId) return;
    itemSlideIndexMap[activeQuickViewItemId] = Math.max(0, Number(idx) || 0);
    renderProductQuickViewModal(activeQuickViewItemId, false);
  };

  window.stepQuickViewPhoto = function (delta) {
    if (!activeQuickViewItemId) return;
    const item = API.getState().items.find(i => String(i.id) === String(activeQuickViewItemId));
    if (!item) return;
    const photos = API.parseItemPhotos(item.icon);
    if (photos.length <= 1) return;
    const cur = itemSlideIndexMap[activeQuickViewItemId] || 0;
    itemSlideIndexMap[activeQuickViewItemId] = (cur + delta + photos.length) % photos.length;
    renderProductQuickViewModal(activeQuickViewItemId, false);
  };

  window.selectQuickViewVariant = function (varIdx) {
    if (!activeQuickViewItemId) return;
    itemVariantIndexMap[String(activeQuickViewItemId)] = Number(varIdx);
    quickViewDraftQty = 1;
    renderBuyerMenu();
    renderProductQuickViewModal(activeQuickViewItemId, false);
  };

  window.adjustQuickViewDraftQty = function (delta) {
    quickViewDraftQty = Math.max(1, Math.min(20, (Number(quickViewDraftQty) || 1) + Number(delta || 0)));
    if (activeQuickViewItemId) renderProductQuickViewModal(activeQuickViewItemId, false);
  };

  window.toggleQuickViewFavorite = async function (itemId) {
    await window.toggleFavorite(itemId);
    if (activeQuickViewItemId) renderProductQuickViewModal(activeQuickViewItemId, false);
  };

  window.pulseMobileFloatingTrayBar = function () {
    const bar = document.getElementById('mobile-floating-cart-bar');
    if (!bar || bar.classList.contains('hidden')) return;
    bar.classList.remove('tray-bar-pulse');
    void bar.offsetWidth;
    bar.classList.add('tray-bar-pulse');
  };

  window.addQuickViewItemToTray = function () {
    if (!activeQuickViewItemId) return;
    const item = API.getState().items.find(i => String(i.id) === String(activeQuickViewItemId));
    if (!item || item.stock === 'sold_out') return;
    const count = Math.max(1, Number(quickViewDraftQty) || 1);
    for (let k = 0; k < count; k++) {
      addToCart(item.id, true);
    }
    const payload = buildBuyerSharePayload(item);
    renderBuyerMenu();
    renderCart();
    closeModal('modal-product-gallery');
    pulseMobileFloatingTrayBar();
    showToast(`✅ Added ${count}× ${payload.displayName} to your tray!`, 'success');
  };

  window.quickViewUpdateCartQty = function (lineKey, delta) {
    updateCartQty(lineKey, delta);
    if (activeQuickViewItemId) renderProductQuickViewModal(activeQuickViewItemId, false);
  };

  window.quickViewOpenTrayNow = function () {
    closeModal('modal-product-gallery');
    scrollToOrderTray();
  };

  window.quickViewViewFullMenu = function () {
    closeModal('modal-product-gallery');
    const menuSec = document.getElementById('buyer-storefront-section');
    if (menuSec) menuSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  window.shareQuickViewWhatsApp = function (itemId) {
    const item = API.getState().items.find(i => String(i.id) === String(itemId || activeQuickViewItemId));
    if (!item) return;
    const p = buildBuyerSharePayload(item);
    window.open(`https://wa.me/?text=${encodeURIComponent(p.shareText)}`, '_blank', 'noopener');
  };

  window.copyQuickViewDirectLink = async function (itemId) {
    const item = API.getState().items.find(i => String(i.id) === String(itemId || activeQuickViewItemId));
    if (!item) return;
    const p = buildBuyerSharePayload(item);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(p.url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = p.url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`📋 Link copied for ${p.displayName}!`, 'success', {
        label: '💬 WhatsApp',
        onClick: () => window.open(`https://wa.me/?text=${encodeURIComponent(p.shareText)}`, '_blank', 'noopener')
      });
    } catch (_) {
      prompt('Copy shareable product link:', p.url);
    }
  };

  function renderProductQuickViewModal(itemId, resetDraft = true) {
    const st = API.getState();
    const item = (st.items || []).find(i => String(i.id) === String(itemId));
    if (!item) return;

    activeQuickViewItemId = String(item.id);
    if (resetDraft) quickViewDraftQty = 1;

    const cleanName = String(item.name || '').trim();
    const cleanDesc = String(item.desc || '').trim();
    const cat = (st.categories || []).find(c => String(c.id) === String(item.categoryId));
    const variants = Array.isArray(item.variants) ? item.variants : [];
    const hasVars = variants.length > 0;
    const rawSelIdx = itemVariantIndexMap[String(item.id)];
    let selVarIdx = (hasVars && rawSelIdx !== undefined && rawSelIdx !== null)
      ? Math.max(-1, Math.min(Number(rawSelIdx), variants.length - 1))
      : -1;
    if (hasVars && selVarIdx >= 0 && variants[selVarIdx]?.stock === 'sold_out') {
      selVarIdx = -1;
      itemVariantIndexMap[String(item.id)] = -1;
    }
    const activeVar = (hasVars && selVarIdx >= 0) ? variants[selVarIdx] : null;
    const effectivePrice = activeVar ? (Number(activeVar.price) || Number(item.price)) : Number(item.price || 0);
    const effectiveStock = item.stock === 'sold_out'
      ? 'sold_out'
      : (activeVar ? (activeVar.stock || 'in_stock') : (item.stock || 'in_stock'));
    const isSoldOut = effectiveStock === 'sold_out';
    const isLow = effectiveStock === 'low_stock';
    const activeCartKey = activeVar ? `${item.id}::v${selVarIdx}` : String(item.id);
    const inCart = cart.find(c => String(c.itemId) === activeCartKey);

    const ratings = st.settings.item_ratings || {};
    const rObj = ratings[item.id];
    const avgRating = rObj && rObj.count > 0 ? (Number(rObj.sum) / Number(rObj.count)).toFixed(1) : null;
    const buyer = getActiveBuyer();
    const isFav = getActiveWishlistSet().has(String(item.id));

    const photos = API.parseItemPhotos(item.icon);
    const validImgPhotos = photos.filter(u => API.isImageUrl(u));
    const slideIdx = Math.min(itemSlideIndexMap[item.id] || 0, Math.max(0, validImgPhotos.length - 1));
    const hasMulti = validImgPhotos.length > 1;
    const tagStyle = getTagBadgeStyle(item.tag);

    const cafeName = (st.settings.header_cms && st.settings.header_cms.cafeName) || 'DAILY2KART';
    document.title = `${cleanName} (₹${effectivePrice}) — ${cafeName}`;

    // Header Badges + Title
    const badgesEl = document.getElementById('qv-badges-row');
    if (badgesEl) {
      badgesEl.innerHTML = `
        <span class="px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${tagStyle}">${API.escapeHTML(item.tag || 'Veg')}</span>
        ${cat ? `<span class="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 text-[10px] font-bold">${API.escapeHTML(cat.emoji || '')} ${API.escapeHTML(cat.name)}</span>` : ''}
        ${avgRating ? `<span class="px-2 py-0.5 rounded-md bg-stone-900 text-amber-300 text-[10px] font-extrabold">★ ${avgRating} (${rObj.count})</span>` : ''}
        ${isSoldOut ? `<span class="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold uppercase">⛔ Currently Sold Out</span>` : (isLow ? `<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">⚠️ Few Left</span>` : '')}
      `;
    }
    document.getElementById('gallery-modal-title').textContent = cleanName;
    document.getElementById('gallery-modal-sub').textContent = activeVar ? `Selected: ${activeVar.name}` : (cat ? cat.name : 'Freshly prepared');

    // Stage: Photo Carousel OR Styled Emoji Preview Card
    const stageEl = document.getElementById('gallery-modal-stage');
    if (validImgPhotos.length > 0) {
      stageEl.innerHTML = `
        <div ontouchstart="handleQvTouchStart(event)" ontouchend="handleQvTouchEnd(event)" class="relative w-full h-full">
          <img referrerpolicy="no-referrer" src="${API.escapeHTML(validImgPhotos[slideIdx])}" alt="${API.escapeHTML(cleanName)}" class="w-full h-full object-cover object-center" />
          <button type="button" onclick="toggleQuickViewFavorite('${API.escapeHTML(String(item.id))}')" aria-label="Favorite"
            class="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 hover:bg-white shadow-md flex items-center justify-center text-sm">${isFav ? '❤️' : '🤍'}</button>
          ${hasMulti ? `
            <button type="button" onclick="stepQuickViewPhoto(-1)" aria-label="Previous" class="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white text-base font-extrabold flex items-center justify-center">‹</button>
            <button type="button" onclick="stepQuickViewPhoto(1)" aria-label="Next" class="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white text-base font-extrabold flex items-center justify-center">›</button>
            <div class="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/45">
              ${validImgPhotos.map((_, i) => `<button type="button" onclick="setQuickViewPhoto(${i})" class="h-1.5 rounded-full transition-all ${i === slideIdx ? 'w-4 bg-amber-400' : 'w-1.5 bg-white/70'}"></button>`).join('')}
            </div>
          ` : ''}
          ${isSoldOut ? `<div class="absolute inset-0 bg-stone-950/55 flex items-center justify-center"><span class="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold uppercase tracking-wider shadow-lg">⛔ Currently Sold Out</span></div>` : ''}
        </div>
      `;
    } else {
      const emojiChar = photos[0] || '🍽️';
      stageEl.innerHTML = `
        <div class="relative w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center">
          <div class="text-6xl drop-shadow-sm">${API.escapeHTML(emojiChar)}</div>
          <div class="text-xs font-extrabold text-amber-950/80">${API.escapeHTML(cleanName)}</div>
          <button type="button" onclick="toggleQuickViewFavorite('${API.escapeHTML(String(item.id))}')" aria-label="Favorite"
            class="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 hover:bg-white shadow-md flex items-center justify-center text-sm">${isFav ? '❤️' : '🤍'}</button>
          ${isSoldOut ? `<div class="absolute inset-0 bg-stone-950/55 flex items-center justify-center"><span class="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold uppercase tracking-wider shadow-lg">⛔ Currently Sold Out</span></div>` : ''}
        </div>
      `;
    }

    // Thumbnails
    const thumbsEl = document.getElementById('gallery-modal-thumbs');
    thumbsEl.innerHTML = hasMulti
      ? validImgPhotos.map((u, i) => `
          <button type="button" onclick="setQuickViewPhoto(${i})"
            class="w-14 h-11 rounded-xl overflow-hidden border-2 transition ${i === slideIdx ? 'border-amber-500 ring-2 ring-amber-200 scale-105' : 'border-stone-200 opacity-70 hover:opacity-100'}">
            <img referrerpolicy="no-referrer" src="${API.escapeHTML(u)}" class="w-full h-full object-cover" />
          </button>
        `).join('')
      : '';

    // Details + Variant Selector Pills
    const detailsEl = document.getElementById('qv-details-body');
    if (detailsEl) {
      detailsEl.innerHTML = `
        <div class="flex items-baseline justify-between gap-2">
          <div class="font-mono font-extrabold text-2xl text-stone-900">₹${effectivePrice.toFixed(0)}</div>
          ${inCart ? `<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">✅ ${inCart.qty} in your tray</span>` : `<span class="text-[11px] text-stone-500 font-semibold">Inclusive of taxes</span>`}
        </div>
        ${cleanDesc ? `<p class="text-xs sm:text-sm text-stone-600 leading-relaxed">${API.escapeHTML(cleanDesc)}</p>` : ''}
        ${hasVars ? `
          <div class="space-y-1.5 pt-1">
            <div class="text-[10px] font-extrabold uppercase tracking-wider text-stone-500">Choose Option / Variant</div>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" onclick="selectQuickViewVariant(-1)"
                class="px-3 py-1.5 rounded-xl border text-xs font-extrabold transition ${selVarIdx === -1 ? 'bg-stone-900 text-amber-300 border-stone-900 shadow-sm' : 'bg-amber-50 hover:bg-amber-100 text-stone-800 border-amber-200'}">
                ${API.escapeHTML(cleanName)} • ₹${Number(item.price)}
              </button>
              ${variants.map((v, vIdx) => {
                const vOut = item.stock === 'sold_out' || v.stock === 'sold_out';
                const isSel = vIdx === selVarIdx;
                const vPrice = Number(v.price || item.price);
                return `
                  <button type="button" ${vOut ? 'disabled' : ''} onclick="selectQuickViewVariant(${vIdx})"
                    class="px-3 py-1.5 rounded-xl border text-xs font-extrabold transition ${isSel ? 'bg-stone-900 text-amber-300 border-stone-900 shadow-sm' : (vOut ? 'bg-stone-100 text-stone-400 border-stone-200 line-through cursor-not-allowed' : 'bg-amber-50 hover:bg-amber-100 text-stone-800 border-amber-200')}">
                    ${API.escapeHTML(v.name)} • ₹${vPrice}${vOut ? ' (Out)' : ''}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      `;
    }

    // Bottom Actions: Live Cart Stepper / Draft Add OR Sold-Out Similar Items
    const actionsEl = document.getElementById('qv-actions-area');
    if (actionsEl) {
      if (isSoldOut) {
        const hiddenCats = new Set((st.categories || []).filter(c => c.visible === false).map(c => String(c.id)));
        let similar = (st.items || []).filter(x =>
          String(x.id) !== String(item.id) &&
          x.stock !== 'sold_out' &&
          !hiddenCats.has(String(x.categoryId)) &&
          String(x.categoryId) === String(item.categoryId)
        );
        if (similar.length < 3) {
          const extras = (st.items || []).filter(x =>
            String(x.id) !== String(item.id) &&
            x.stock !== 'sold_out' &&
            !hiddenCats.has(String(x.categoryId)) &&
            !similar.some(s => String(s.id) === String(x.id))
          );
          similar = similar.concat(extras);
        }
        similar = similar.slice(0, 3);
        actionsEl.innerHTML = `
          <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-bold text-center">
            ⛔ This item is currently Sold Out. Try one of these fresh alternatives:
          </div>
          ${similar.length ? `
            <div class="space-y-1.5">
              <div class="text-[10px] font-extrabold uppercase tracking-wider text-stone-500">✨ Explore Similar Items</div>
              <div class="grid grid-cols-1 gap-1.5">
                ${similar.map(sim => {
                  const sPhotos = API.parseItemPhotos(sim.icon);
                  const sThumb = API.isImageUrl(sPhotos[0])
                    ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(sPhotos[0])}" class="w-10 h-10 rounded-xl object-cover shrink-0 border border-amber-200" />`
                    : `<span class="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-lg shrink-0">${API.escapeHTML(sPhotos[0] || '🍽️')}</span>`;
                  return `
                    <button type="button" onclick="openProductGalleryModal('${API.escapeHTML(String(sim.id))}')"
                      class="w-full p-2 rounded-xl bg-stone-50 hover:bg-amber-50 border border-stone-200 hover:border-amber-300 flex items-center justify-between gap-2.5 text-left transition">
                      <div class="flex items-center gap-2.5 min-w-0">
                        ${sThumb}
                        <div class="min-w-0">
                          <div class="font-bold text-xs text-stone-900 truncate">${API.escapeHTML(sim.name)}</div>
                          <div class="font-mono text-[11px] font-extrabold text-amber-800">₹${Number(sim.price || 0)}</div>
                        </div>
                      </div>
                      <span class="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-extrabold shrink-0">View →</span>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        `;
      } else if (inCart) {
        const lineSub = Number(inCart.price || effectivePrice) * Number(inCart.qty || 1);
        actionsEl.innerHTML = `
          <div class="flex items-center gap-2.5">
            <div class="inline-flex items-center gap-2 bg-amber-50 border-2 border-amber-400 rounded-2xl px-2.5 py-1.5 shrink-0">
              <button type="button" onclick="quickViewUpdateCartQty('${API.escapeHTML(activeCartKey)}', -1)" class="w-8 h-8 rounded-xl bg-white border border-amber-200 font-extrabold text-base shadow-sm active:scale-90">−</button>
              <span class="font-mono font-extrabold text-sm min-w-[20px] text-center">${inCart.qty}</span>
              <button type="button" onclick="quickViewUpdateCartQty('${API.escapeHTML(activeCartKey)}', 1)" class="w-8 h-8 rounded-xl bg-amber-600 text-white font-extrabold text-base shadow-sm active:scale-90">+</button>
            </div>
            <button type="button" id="qv-primary-cta-btn" onclick="quickViewOpenTrayNow()"
              class="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-xs sm:text-sm font-extrabold shadow-md transition">
              ✅ In Tray (₹${lineSub.toFixed(0)}) • View Tray →
            </button>
          </div>
        `;
      } else {
        const draftTot = effectivePrice * quickViewDraftQty;
        actionsEl.innerHTML = `
          <div class="flex items-center gap-2.5">
            <div class="inline-flex items-center gap-2 bg-stone-100 border border-stone-300 rounded-2xl px-2 py-1.5 shrink-0">
              <button type="button" onclick="adjustQuickViewDraftQty(-1)" class="w-8 h-8 rounded-xl bg-white border border-stone-200 font-extrabold text-base shadow-sm active:scale-90">−</button>
              <span class="font-mono font-extrabold text-sm min-w-[20px] text-center">${quickViewDraftQty}</span>
              <button type="button" onclick="adjustQuickViewDraftQty(1)" class="w-8 h-8 rounded-xl bg-stone-900 text-white font-extrabold text-base shadow-sm active:scale-90">+</button>
            </div>
            <button type="button" id="qv-primary-cta-btn" onclick="addQuickViewItemToTray()"
              class="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 active:scale-[0.99] text-white text-xs sm:text-sm font-extrabold shadow-lg transition">
              + Add to Tray • ₹${draftTot.toFixed(0)}
            </button>
          </div>
        `;
      }
    }

    // Footer Share & View Full Menu Bar
    const footerEl = document.getElementById('qv-footer-bar');
    if (footerEl) {
      footerEl.innerHTML = `
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="shareQuickViewWhatsApp('${API.escapeHTML(String(item.id))}')"
            class="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-extrabold transition">
            💬 WhatsApp
          </button>
          <button type="button" onclick="copyQuickViewDirectLink('${API.escapeHTML(String(item.id))}')"
            class="px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 font-extrabold transition">
            📋 Copy Link
          </button>
        </div>
        <button type="button" onclick="quickViewViewFullMenu()"
          class="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-extrabold transition">
          🍽️ Full Menu
        </button>
      `;
    }
  }

  window.openProductGalleryModal = function (itemId) {
    const item = API.getState().items.find(i => String(i.id) === String(itemId));
    if (!item) return;
    renderProductQuickViewModal(item.id, true);
    openModal('modal-product-gallery');
  };

  function getGuestWishlistIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(K.BUYER_WISHLIST || 'cc_buyer_wishlist_v6') || '[]');
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch (_) { return []; }
  }

  function saveGuestWishlistIds(ids) {
    try {
      localStorage.setItem(K.BUYER_WISHLIST || 'cc_buyer_wishlist_v6', JSON.stringify(Array.from(new Set((ids || []).map(String)))));
    } catch (_) {}
  }

  function getActiveWishlistSet() {
    const buyer = getActiveBuyer();
    const set = new Set(getGuestWishlistIds());
    if (buyer && Array.isArray(buyer.favorites)) {
      buyer.favorites.forEach(id => set.add(String(id)));
    }
    return set;
  }

  function renderBuyerSortFilterBar() {
    const bar = document.getElementById('buyer-sort-filter-bar');
    if (!bar) return;
    const savedCount = getActiveWishlistSet().size;
    const chipCls = (active, accent = 'emerald') => active
      ? (accent === 'rose'
          ? 'px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-rose-600 text-white shadow-sm whitespace-nowrap shrink-0 transition'
          : 'px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-emerald-700 text-white shadow-sm whitespace-nowrap shrink-0 transition')
      : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 hover:bg-emerald-50 text-slate-700 border border-slate-200 whitespace-nowrap shrink-0 transition';

    bar.innerHTML = `
      <button type="button" onclick="setBuyerSortMode('price_asc')" class="${chipCls(buyerSortMode === 'price_asc')}">↑ Price: Low → High</button>
      <button type="button" onclick="setBuyerSortMode('price_desc')" class="${chipCls(buyerSortMode === 'price_desc')}">↓ Price: High → Low</button>
      <button type="button" onclick="toggleBuyerInStockOnly()" class="${chipCls(buyerInStockOnly)}">✅ In Stock Only</button>
      <button type="button" onclick="toggleBuyerSavedOnly()" class="${chipCls(buyerSavedOnly, 'rose')}">❤️ Saved${savedCount > 0 ? ` (${savedCount})` : ''}</button>
      ${(buyerSortMode !== 'default' || buyerInStockOnly || buyerSavedOnly) ? `<button type="button" onclick="resetBuyerSortFilters()" class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0">✕ Reset</button>` : ''}
    `;
  }

  window.setBuyerSortMode = function (mode) {
    buyerSortMode = (buyerSortMode === mode) ? 'default' : mode;
    renderBuyerSortFilterBar();
    renderBuyerMenu();
  };

  window.toggleBuyerInStockOnly = function () {
    buyerInStockOnly = !buyerInStockOnly;
    renderBuyerSortFilterBar();
    renderBuyerMenu();
  };

  window.toggleBuyerSavedOnly = function () {
    buyerSavedOnly = !buyerSavedOnly;
    renderBuyerSortFilterBar();
    renderBuyerMenu();
  };

  window.resetBuyerSortFilters = function () {
    buyerSortMode = 'default';
    buyerInStockOnly = false;
    buyerSavedOnly = false;
    renderBuyerSortFilterBar();
    renderBuyerMenu();
  };

  window.renderBuyerMenu = function () {
    const st = API.getState();
    const hiddenCatIds = new Set(st.categories.filter(c => c.visible === false).map(c => String(c.id).trim()));
    const q = (document.getElementById('buyer-search-input').value || '').trim().toLowerCase();
    const favSet = getActiveWishlistSet();
    const ratings = st.settings.item_ratings || {};
    renderBuyerSortFilterBar();

    const items = st.items.filter(item => {
      const catIdStr = String(item.categoryId || '').trim();
      if (hiddenCatIds.has(catIdStr)) return false;
      if (selectedCategory !== 'all' && catIdStr !== String(selectedCategory).trim()) return false;
      if ((selectedDietary === 'Favorites' || buyerSavedOnly) && !favSet.has(String(item.id))) return false;
      if (selectedDietary !== 'All' && selectedDietary !== 'Favorites' && item.tag !== selectedDietary) return false;
      if (buyerInStockOnly && item.stock === 'sold_out') return false;
      if (q && !item.name.toLowerCase().includes(q) && !(item.desc || '').toLowerCase().includes(q)) return false;
      return true;
    });

    if (buyerSortMode === 'price_asc') {
      items.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    } else if (buyerSortMode === 'price_desc') {
      items.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
    }

    const grid = document.getElementById('buyer-menu-grid');
    if (!items.length) {
      grid.innerHTML = `<div class="col-span-2 xl:col-span-3 bg-white rounded-2xl border border-stone-200 p-10 text-center text-xs text-stone-500">No items match your current filter.</div>`;
      return;
    }

    grid.innerHTML = items.map(item => {
      const variants = Array.isArray(item.variants) ? item.variants : [];
      const hasVars = variants.length > 0;
      const rawSelIdx = itemVariantIndexMap[String(item.id)];
      let selVarIdx = (hasVars && rawSelIdx !== undefined && rawSelIdx !== null)
        ? Math.max(-1, Math.min(Number(rawSelIdx), variants.length - 1))
        : -1;
      if (hasVars && selVarIdx >= 0 && variants[selVarIdx]?.stock === 'sold_out') {
        selVarIdx = -1;
        itemVariantIndexMap[String(item.id)] = -1;
      }
      const activeVar = (hasVars && selVarIdx >= 0) ? variants[selVarIdx] : null;
      const effectivePrice = activeVar ? (Number(activeVar.price) || Number(item.price)) : Number(item.price);
      const effectiveStock = item.stock === 'sold_out'
        ? 'sold_out'
        : (activeVar ? (activeVar.stock || 'in_stock') : (item.stock || 'in_stock'));
      const isSoldOut = effectiveStock === 'sold_out';
      const isLow = effectiveStock === 'low_stock';
      const activeCartKey = activeVar ? `${item.id}::v${selVarIdx}` : String(item.id);
      const inCart = cart.find(c => String(c.itemId) === activeCartKey);
      const isFav = favSet.has(String(item.id));
      const photos = API.parseItemPhotos(item.icon);
      const activeSlide = Math.min(itemSlideIndexMap[item.id] || 0, Math.max(0, photos.length - 1));
      const activeMedia = photos[activeSlide] || '🍽️';
      const hasMulti = photos.length > 1;
      const rObj = ratings[item.id];
      const avgRating = rObj && rObj.count > 0 ? (Number(rObj.sum) / Number(rObj.count)).toFixed(1) : null;
      const cleanName = String(item.name || '').trim();
      const cleanDesc = String(item.desc || '').trim();
      const showDesc = cleanDesc && cleanDesc.toLowerCase() !== cleanName.toLowerCase() && cleanDesc.toLowerCase() !== (cleanName + ' sweet').toLowerCase();
      const tagStyle = getTagBadgeStyle(item.tag);

      return `
        <div data-item-card-id="${API.escapeHTML(String(item.id))}" class="bg-white rounded-2xl border ${isSoldOut ? 'border-stone-200 opacity-80' : 'border-stone-200/90 hover:border-amber-400'} p-2.5 sm:p-3.5 shadow-sm flex flex-col justify-between gap-2.5">
          <div class="space-y-2">
            <!-- Top 4:3 Media Box with 3-Photo Carousel, Swipe, Floating Tag & Heart -->
            <div onclick="openProductGalleryModal('${item.id}')"
              ontouchstart="handleCardTouchStart(event)"
              ontouchend="handleCardTouchEnd('${item.id}', event)"
              class="relative w-full aspect-[4/3] rounded-xl bg-amber-50/90 border border-amber-200/60 overflow-hidden flex items-center justify-center text-3xl sm:text-4xl cursor-pointer">
              ${API.isImageUrl(activeMedia)
                ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${API.escapeHTML(activeMedia)}" alt="${API.escapeHTML(cleanName)}" class="w-full h-full object-cover object-center transition-opacity duration-200" onerror="this.outerHTML='🍽️'" />`
                : `<span>${API.escapeHTML(activeMedia)}</span>`}

              <div class="absolute top-1.5 left-1.5 flex items-center gap-1 flex-wrap max-w-[75%]">
                <span class="px-1.5 py-0.5 rounded-md border text-[9px] sm:text-[10px] font-extrabold shadow-sm ${tagStyle}">${API.escapeHTML(item.tag || 'Veg')}</span>
                ${avgRating ? `<span class="px-1.5 py-0.5 rounded-md bg-stone-900/85 text-amber-300 text-[9px] sm:text-[10px] font-extrabold">★ ${avgRating}</span>` : ''}
              </div>

              <div class="absolute top-1.5 right-1.5 flex items-center gap-1">
                <button type="button" onclick="copyBuyerItemShareLink('${API.escapeHTML(String(item.id))}', '${API.escapeHTML(cleanName)}', event)" title="Copy Shareable Item Link" aria-label="Share Item Link"
                  class="w-7 h-7 rounded-full bg-white/95 hover:bg-white border border-stone-200/90 shadow-sm flex items-center justify-center text-[11px] transition active:scale-90">🔗</button>
                <button type="button" onclick="event.stopPropagation(); toggleFavorite('${item.id}')" aria-label="Favorite"
                  class="w-7 h-7 rounded-full bg-white/95 hover:bg-white border border-stone-200/90 shadow-sm flex items-center justify-center text-xs transition active:scale-90">${isFav ? '❤️' : '🤍'}</button>
              </div>

              ${hasMulti ? `
                <button type="button" onclick="stepProductCardPhoto('${item.id}', -1, event)" aria-label="Previous photo"
                  class="absolute left-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-black/50 hover:bg-black/70 text-white text-xs font-extrabold flex items-center justify-center">‹</button>
                <button type="button" onclick="stepProductCardPhoto('${item.id}', 1, event)" aria-label="Next photo"
                  class="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-black/50 hover:bg-black/70 text-white text-xs font-extrabold flex items-center justify-center">›</button>
                <div class="absolute bottom-1.5 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/45">
                  ${photos.map((_, idx) => `
                    <button type="button" onclick="setProductCardPhoto('${item.id}', ${idx}, event)"
                      class="h-1.5 rounded-full transition-all ${idx === activeSlide ? 'w-3.5 bg-amber-400' : 'w-1.5 bg-white/70'}"></button>
                  `).join('')}
                </div>
              ` : ''}

              ${isSoldOut ? `<div class="absolute inset-0 bg-stone-950/55 flex items-center justify-center"><span class="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-extrabold uppercase tracking-wider">Sold Out</span></div>` : ''}
            </div>

            <!-- Title, Variant Selector Pills & Crisp 2-Line Description -->
            <div class="space-y-1 min-w-0">
              <h3 onclick="openProductGalleryModal('${API.escapeHTML(String(item.id))}')" class="cursor-pointer hover:text-amber-800 font-bold text-xs sm:text-sm text-stone-900 leading-snug line-clamp-2 transition">${API.escapeHTML(cleanName)}</h3>
              ${hasVars ? `
                <div class="flex flex-wrap gap-1 pt-0.5">
                  <button type="button" onclick="selectProductCardVariant('${API.escapeHTML(String(item.id))}', -1, event)"
                    class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold transition ${selVarIdx === -1 ? 'bg-stone-900 text-amber-300 border-stone-900 shadow-sm' : 'bg-amber-50/90 hover:bg-amber-100 text-stone-800 border-amber-200'}">
                    ${API.escapeHTML(cleanName)} ₹${Number(item.price)}
                  </button>
                  ${variants.map((v, vIdx) => {
                    const vOut = item.stock === 'sold_out' || v.stock === 'sold_out';
                    const isSelected = vIdx === selVarIdx;
                    const vPrice = Number(v.price || item.price);
                    return `
                      <button type="button" onclick="selectProductCardVariant('${API.escapeHTML(String(item.id))}', ${vIdx}, event)"
                        class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold transition ${isSelected ? 'bg-stone-900 text-amber-300 border-stone-900 shadow-sm' : (vOut ? 'bg-stone-100 text-stone-400 border-stone-200 line-through' : 'bg-amber-50/90 hover:bg-amber-100 text-stone-800 border-amber-200')}">
                        ${API.escapeHTML(v.name)} ₹${vPrice}
                      </button>
                    `;
                  }).join('')}
                </div>
              ` : ''}
              ${isLow && !isSoldOut ? `<div class="text-[10px] font-bold text-amber-700">⚠️ Only a few left</div>` : ''}
              ${showDesc ? `<p class="buyer-card-desc text-[11px] sm:text-xs text-stone-600 line-clamp-2 leading-snug">${API.escapeHTML(cleanDesc)}</p>` : ''}
            </div>
          </div>

          <!-- Bottom Price + Thumb-Friendly + Add / Stepper -->
          <div class="flex items-center justify-between gap-1.5 pt-2 border-t border-stone-100">
            <span class="font-mono font-extrabold text-sm sm:text-base text-stone-900">₹${effectivePrice}</span>
            ${isSoldOut ? `<span class="px-2.5 py-1 rounded-lg bg-stone-100 text-stone-400 text-[10px] font-bold">Sold Out</span>` :
              inCart ? `
                <div class="inline-flex items-center gap-1.5 bg-emerald-50 border-2 border-emerald-500 rounded-xl px-1.5 py-1">
                  <button type="button" onclick="updateCartQty('${API.escapeHTML(activeCartKey)}', -1)" class="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-white border border-amber-200 font-extrabold text-sm shadow-sm active:scale-90">−</button>
                  <span class="font-mono font-extrabold text-xs sm:text-sm min-w-[18px] text-center">${inCart.qty}</span>
                  <button type="button" onclick="updateCartQty('${API.escapeHTML(activeCartKey)}', 1)" class="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-700 text-white font-extrabold text-sm shadow-sm active:scale-90">+</button>
                </div>
              ` : `
                <button type="button" onclick="addToCart('${item.id}')" class="px-3 sm:px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-95 text-white text-xs font-extrabold shadow-sm transition">+ Add</button>
              `}
          </div>
        </div>
      `;
    }).join('');
  };

  window.addToCart = function (itemId, silent = false) {
    const item = API.getState().items.find(i => String(i.id) === String(itemId));
    if (!item || item.stock === 'sold_out') return;
    const variants = Array.isArray(item.variants) ? item.variants : [];
    const hasVars = variants.length > 0;
    const rawIdx = itemVariantIndexMap[String(item.id)];
    const vIdx = (hasVars && rawIdx !== undefined && rawIdx !== null && Number(rawIdx) >= 0)
      ? Math.min(Number(rawIdx), variants.length - 1)
      : -1;
    const chosenVar = (hasVars && vIdx >= 0) ? variants[vIdx] : null;
    if (chosenVar && chosenVar.stock === 'sold_out') {
      showToast(`${chosenVar.name} is currently sold out`, 'error');
      return;
    }
    const lineKey = chosenVar ? `${item.id}::v${vIdx}` : String(item.id);
    const lineName = chosenVar ? formatCleanVariantCartName(item, chosenVar) : item.name;
    const linePrice = chosenVar ? (Number(chosenVar.price) || Number(item.price)) : Number(item.price);

    const ex = cart.find(c => String(c.itemId) === lineKey);
    if (ex) ex.qty += 1;
    else cart.push({ itemId: lineKey, baseItemId: String(item.id), name: lineName, price: linePrice, qty: 1 });
    persistCartStateToStorage();
    if (!silent) { renderBuyerMenu(); renderCart(); triggerCartBounce(); }
  };

  function triggerCartBounce() {
    const hdrBtn = document.getElementById('header-cart-btn');
    if (hdrBtn) {
      hdrBtn.classList.remove('d2k-cart-bounce');
      void hdrBtn.offsetWidth;
      hdrBtn.classList.add('d2k-cart-bounce');
    }
    if (typeof window.pulseMobileFloatingTrayBar === 'function') {
      window.pulseMobileFloatingTrayBar();
    }
  }

  function launchOrderConfetti() {
    try {
      const existing = document.getElementById('d2k-confetti-layer');
      if (existing) existing.remove();
      const layer = document.createElement('div');
      layer.id = 'd2k-confetti-layer';
      layer.className = 'd2k-confetti-layer';
      const colors = ['#059669', '#10b981', '#f59e0b', '#fbbf24', '#0ea5e9', '#f43f5e'];
      for (let i = 0; i < 36; i++) {
        const piece = document.createElement('span');
        piece.className = 'd2k-confetti-piece';
        piece.style.left = (Math.random() * 98) + 'vw';
        piece.style.background = colors[i % colors.length];
        piece.style.setProperty('--dx', ((Math.random() - 0.5) * 140).toFixed(0) + 'px');
        piece.style.setProperty('--rot', (360 + Math.random() * 540).toFixed(0) + 'deg');
        piece.style.setProperty('--dur', (1.7 + Math.random() * 1.1).toFixed(2) + 's');
        piece.style.animationDelay = (Math.random() * 0.25).toFixed(2) + 's';
        layer.appendChild(piece);
      }
      document.body.appendChild(layer);
      setTimeout(() => { if (layer.parentNode) layer.remove(); }, 3200);
    } catch (_) {}
  }

  function updateHeaderCartBadge(totalQty) {
    const badge = document.getElementById('header-cart-badge');
    if (!badge) return;
    const q = Math.max(0, Number(totalQty || 0));
    badge.textContent = String(q);
    badge.className = q > 0
      ? 'absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-extrabold flex items-center justify-center shadow ring-2 ring-[#064e3b]'
      : 'absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white/25 text-white font-mono text-[10px] font-extrabold flex items-center justify-center ring-1 ring-white/30';
  }

  function renderCartUpsellStrip() {
    const box = document.getElementById('cart-upsell-strip');
    if (!box) return;
    if (!cart.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }
    const st = API.getState();
    const hiddenCatIds = new Set((st.categories || []).filter(c => c.visible === false).map(c => String(c.id).trim()));
    const inCartBaseIds = new Set(cart.map(c => String(c.baseItemId || String(c.itemId).split('::v')[0])));
    const inCartCatIds = new Set();
    cart.forEach(c => {
      const bId = String(c.baseItemId || String(c.itemId).split('::v')[0]);
      const it = (st.items || []).find(x => String(x.id) === bId);
      if (it && it.categoryId) inCartCatIds.add(String(it.categoryId));
    });

    const candidates = (st.items || []).filter(it =>
      it &&
      it.stock !== 'sold_out' &&
      !hiddenCatIds.has(String(it.categoryId || '').trim()) &&
      !inCartBaseIds.has(String(it.id))
    );

    candidates.sort((a, b) => {
      const aDiffCat = !inCartCatIds.has(String(a.categoryId)) ? 1 : 0;
      const bDiffCat = !inCartCatIds.has(String(b.categoryId)) ? 1 : 0;
      if (bDiffCat !== aDiffCat) return bDiffCat - aDiffCat;
      const aBest = String(a.tag || '').toLowerCase() === 'bestseller' ? 1 : 0;
      const bBest = String(b.tag || '').toLowerCase() === 'bestseller' ? 1 : 0;
      if (bBest !== aBest) return bBest - aBest;
      return Number(a.price || 0) - Number(b.price || 0);
    });

    const picks = candidates.slice(0, 3);
    if (!picks.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-900">✨ You Might Also Need</span>
        <span class="text-[10px] text-slate-400">1-Tap Add</span>
      </div>
      <div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        ${picks.map(it => {
          const photos = API.parseItemPhotos(it.icon);
          const thumb = API.isImageUrl(photos[0])
            ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(photos[0])}" alt="" class="w-7 h-7 rounded-lg object-cover shrink-0 border border-slate-200" onerror="this.outerHTML='🍽️'" />`
            : `<span class="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-xs shrink-0">${API.escapeHTML(photos[0] || '🍽️')}</span>`;
          return `
            <button type="button" onclick="addToCart('${API.escapeHTML(String(it.id))}')"
              class="flex items-center gap-2 p-1.5 pr-2.5 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-left shrink-0 transition active:scale-95">
              ${thumb}
              <div class="min-w-0 max-w-[110px]">
                <div class="text-[11px] font-bold text-slate-800 truncate">${API.escapeHTML(it.name)}</div>
                <div class="text-[10px] font-mono font-extrabold text-emerald-700">+ ₹${Number(it.price || 0)}</div>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  window.updateCartQty = function (lineKey, delta) {
    const idx = cart.findIndex(c => String(c.itemId) === String(lineKey));
    if (idx === -1) return;
    cart[idx].qty += delta;
    if (cart[idx].qty <= 0) cart.splice(idx, 1);
    persistCartStateToStorage();
    renderBuyerMenu();
    renderCart();
  };

  window.clearCart = function () { cart = []; appliedCoupon = null; activeComboOffer = null; persistCartStateToStorage(); document.getElementById('cart-coupon-status').classList.add('hidden'); renderBuyerMenu(); renderCart(); };

  window.setCartMode = function (mode) {
    cartMode = mode;
    ['Dine-In', 'Takeaway', 'Delivery'].forEach(m => {
      document.getElementById(`mode-${m}`).className = m === mode
        ? 'py-1.5 rounded-lg text-xs font-bold transition bg-white text-stone-900 shadow-sm'
        : 'py-1.5 rounded-lg text-xs font-bold transition text-stone-600';
    });
    document.getElementById('cart-table-wrapper').classList.toggle('hidden', mode !== 'Dine-In');
    document.getElementById('cart-address-wrapper').classList.toggle('hidden', mode !== 'Delivery');
    renderCart();
  };

  function syncPaymentMethodsVisibility() {
    const pm = API.getState().settings.buyer_payment_methods || { upi: true, cash: true };
    const allowed = {
      UPI: true,
      Cash: pm.cash !== false
    };

    const cashBtn = document.getElementById('pay-Cash');
    const upiBtn = document.getElementById('pay-UPI');
    if (upiBtn) upiBtn.classList.remove('hidden');
    if (cashBtn) cashBtn.classList.toggle('hidden', !allowed.Cash);

    const visibleCount = 1 + (allowed.Cash ? 1 : 0);
    const parentGrid = upiBtn ? upiBtn.parentElement : null;
    if (parentGrid) {
      parentGrid.className = visibleCount === 1
        ? 'grid grid-cols-1 gap-1.5'
        : 'grid grid-cols-2 gap-1.5';
    }

    const sbxCartBadge = document.getElementById('cart-sandbox-mode-badge');
    if (sbxCartBadge) {
      const gwMode = (API.getState().settings.payment_gateway_config && API.getState().settings.payment_gateway_config.mode) || 'Live';
      sbxCartBadge.classList.toggle('hidden', !/sandbox|test/i.test(String(gwMode)));
    }
    if (!allowed[cartPayment]) {
      cartPayment = 'UPI';
    }
    ['UPI', 'Cash'].forEach(p => {
      const btn = document.getElementById(`pay-${p}`);
      if (!btn) return;
      btn.className = (p === cartPayment ? 'py-2 rounded-xl border text-xs font-bold transition border-amber-500 bg-amber-50 text-amber-900' : 'py-2 rounded-xl border text-xs font-bold transition border-stone-200 bg-white text-stone-600') + (allowed[p] ? '' : ' hidden');
    });
  }

  window.setCartPayment = function (m) {
    const pm = API.getState().settings.buyer_payment_methods || { upi: true, cash: true };
    if (m !== 'UPI' && m !== 'Cash') m = 'UPI';
    if (m === 'Cash' && pm.cash === false) m = 'UPI';
    cartPayment = m;
    syncPaymentMethodsVisibility();
  };

  window.appendOrderNote = function (snippet) {
    const inp = document.getElementById('cart-order-note');
    const cur = inp.value.trim();
    if (!cur) inp.value = snippet;
    else if (!cur.toLowerCase().includes(snippet.toLowerCase())) inp.value = `${cur}, ${snippet}`;
  };

  window.applyCouponCode = function () {
    const code = document.getElementById('cart-coupon-input').value.trim().toUpperCase();
    const statusEl = document.getElementById('cart-coupon-status');
    const coupons = API.getState().settings.coupons || [];
    const found = coupons.find(c => c.active !== false && String(c.code).toUpperCase() === code);

    if (!found) {
      appliedCoupon = null;
      statusEl.textContent = 'Invalid or expired promo code';
      statusEl.className = 'text-[11px] font-bold text-rose-600 block';
      renderCart();
      return;
    }

    appliedCoupon = found;
    statusEl.textContent = `✅ Applied ${found.code} (${found.type === 'percent' ? `${found.value}% OFF` : `₹${found.value} OFF`})`;
    statusEl.className = 'text-[11px] font-bold text-emerald-700 block';
    renderCart();
  };

  window.openMobileCheckoutSheet = function () {
    if (window.innerWidth >= 1024) {
      const p = document.getElementById('buyer-order-tray-panel');
      if (p) p.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    const panel = document.getElementById('buyer-order-tray-panel');
    const bd = document.getElementById('mobile-tray-backdrop');
    if (panel) panel.classList.add('d2k-tray-open');
    if (bd) bd.classList.remove('hidden');
    pushMobileSheetHistoryState('tray');
  };

  window.closeMobileCheckoutSheet = function () {
    const panel = document.getElementById('buyer-order-tray-panel');
    const bd = document.getElementById('mobile-tray-backdrop');
    if (panel) panel.classList.remove('d2k-tray-open');
    if (bd) bd.classList.add('hidden');
  };

  window.scrollToOrderTray = function () {
    if (window.innerWidth < 1024) {
      openMobileCheckoutSheet();
    } else {
      const p = document.getElementById('buyer-order-tray-panel');
      if (p) p.scrollIntoView({ behavior: 'smooth' });
    }
  };

  function computeTrayTotals(subtotal) {
    let discountAmount = 0;
    if (activeComboOffer && subtotal > 0) {
      const allComboItemsPresent = (activeComboOffer.itemIds || []).every(cid => cart.some(c => String(c.itemId) === String(cid) && c.qty >= 1));
      if (allComboItemsPresent) discountAmount += Number(activeComboOffer.savings || 0);
      else activeComboOffer = null;
    }
    if (appliedCoupon && subtotal > 0) {
      if (appliedCoupon.type === 'percent') discountAmount += Number(((subtotal * Number(appliedCoupon.value)) / 100).toFixed(2));
      else discountAmount += Number(appliedCoupon.value || 0);
    }
    discountAmount = Math.min(subtotal, Number(discountAmount.toFixed(2)));
    const discountedSub = Math.max(0, Number((subtotal - discountAmount).toFixed(2)));
    const dCfg = API.getState().settings.delivery_config || {};
    const baseDelFee = Math.max(0, Number(dCfg.feeAmount ?? 25));
    const freeAbove = Math.max(0, Number(dCfg.freeAboveAmount ?? 299));
    const configuredPkgFee = Math.max(0, Number(dCfg.packagingAmount ?? 25));
    const packagingFee = (cartMode === 'Takeaway' || cartMode === 'Delivery') ? configuredPkgFee : 0;
    const deliveryFee = cartMode === 'Delivery'
      ? ((freeAbove > 0 && discountedSub >= freeAbove) ? 0 : baseDelFee)
      : 0;
    const grandTotal = Number((discountedSub + packagingFee + deliveryFee).toFixed(2));
    const activeB = getActiveBuyer();
    const wltAvail = (activeB && String(activeB.acstatus || 'ACTIVE').toUpperCase() !== 'FROZEN')
      ? Math.max(0, Number(activeB.current_balance || 0))
      : 0;
    const walletUsed = (useWalletBalance && wltAvail > 0 && grandTotal > 0)
      ? Number(Math.min(wltAvail, grandTotal).toFixed(2))
      : 0;
    const balancePayable = Number(Math.max(0, grandTotal - walletUsed).toFixed(2));
    return { subtotal, discountAmount, packagingFee, deliveryFee, freeAbove, grandTotal, wltAvail, walletUsed, balancePayable };
  }


  function renderDesktopEmptyTrayQuickStack() {
    const box = document.getElementById('buyer-empty-tray-quick-stack');
    if (!box) return;
    if (cart.length > 0) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }
    const st = API.getState();
    const items = st.items || [];
    const pairings = Array.isArray(st.settings.signature_pairings) ? st.settings.signature_pairings : [];
    const rows = [];

    pairings.filter(p => p && p.active !== false && Array.isArray(p.itemIds) && p.itemIds.length >= 2).slice(0, 4).forEach(p => {
      const resolved = p.itemIds.map(id => items.find(i => String(i.id) === String(id))).filter(Boolean);
      if (resolved.length < 2) return;
      const regSum = resolved.reduce((s, i) => s + Number(i.price || 0), 0);
      const customPrice = Number(p.comboPrice || 0);
      const finalPrice = (customPrice > 0 && customPrice < regSum) ? customPrice : regSum;
      const savings = Math.max(0, regSum - finalPrice);
      const soldOut = resolved.some(i => i.stock === 'sold_out');
      const pPhotos = API.parseItemPhotos(p.photo1 || p.photo2 || '');
      const thumb = API.isImageUrl(pPhotos[0])
        ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(pPhotos[0])}" alt="" class="w-7 h-7 rounded-lg object-cover shrink-0 border border-amber-200" onerror="this.outerHTML='⚡'" />`
        : `<span class="w-7 h-7 rounded-lg bg-amber-100 flex items-center justify-center text-xs shrink-0">⚡</span>`;
      rows.push(`
        <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs">
          <div class="flex items-center gap-2 min-w-0">
            ${thumb}
            <div class="min-w-0">
              <div class="font-bold text-stone-900 truncate">${API.escapeHTML(p.title)}</div>
              <div class="text-[10px] font-mono text-stone-600">₹${finalPrice}${savings > 0 ? ` • Save ₹${savings}` : ''}</div>
            </div>
          </div>
          <button type="button" ${soldOut ? 'disabled' : ''} onclick="addSignatureCombo('${API.escapeHTML(String(p.id))}')"
            class="px-2.5 py-1 rounded-lg ${soldOut ? 'bg-stone-200 text-stone-400 cursor-not-allowed' : 'bg-amber-600 hover:bg-amber-700 text-white'} text-[11px] font-extrabold shrink-0">
            ${soldOut ? 'Out' : '1-Tap Add'}
          </button>
        </div>
      `);
    });

    items.filter(i => i.stock !== 'sold_out').slice(0, Math.max(2, 6 - rows.length)).forEach(it => {
      const photos = API.parseItemPhotos(it.icon);
      const thumb = API.isImageUrl(photos[0])
        ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(photos[0])}" alt="" class="w-7 h-7 rounded-lg object-cover shrink-0 border border-stone-200" onerror="this.outerHTML='🍽️'" />`
        : `<span class="w-7 h-7 rounded-lg bg-stone-100 flex items-center justify-center text-xs shrink-0">${API.escapeHTML(photos[0] || '🍽️')}</span>`;
      rows.push(`
        <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-stone-50 border border-stone-200/80 text-xs">
          <div class="flex items-center gap-2 min-w-0">
            ${thumb}
            <div class="min-w-0">
              <div class="font-bold text-stone-900 truncate">${API.escapeHTML(it.name)}</div>
              <div class="text-[10px] font-mono text-amber-800 font-bold">₹${Number(it.price || 0)}</div>
            </div>
          </div>
          <button type="button" onclick="addToCart('${API.escapeHTML(String(it.id))}')"
            class="px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-extrabold shrink-0">
            + Add
          </button>
        </div>
      `);
    });

    if (!rows.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-[10px] font-extrabold uppercase tracking-wider text-amber-950">⚡ Quick Add &amp; Combos</span>
        <span class="text-[10px] text-stone-500">1-Tap</span>
      </div>
      <div class="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-0.5">
        ${rows.join('')}
      </div>
    `;
  }

  function renderCart() {
    const buyer = getActiveBuyer();
    document.getElementById('loyalty-stamp-widget').innerHTML = renderLoyaltyStampCard(buyer);

    const liveItems = API.getState().items;
    cart = cart.filter(c => {
      const baseId = String(c.baseItemId || String(c.itemId).split('::v')[0]);
      const live = liveItems.find(i => String(i.id) === baseId);
      if (!live || live.stock === 'sold_out') return false;
      const vMatch = String(c.itemId).match(/::v(\d+)$/);
      if (vMatch && Array.isArray(live.variants) && live.variants[Number(vMatch[1])]) {
        const lv = live.variants[Number(vMatch[1])];
        if (lv.stock === 'sold_out') return false;
        c.price = Number(lv.price) || Number(live.price);
        c.name = formatCleanVariantCartName(live, lv);
      } else {
        c.price = Number(live.price);
        c.name = live.name;
      }
      return true;
    });

    const list = document.getElementById('cart-items-list');
    const clearBtn = document.getElementById('btn-clear-cart');
    const placeBtn = document.getElementById('btn-place-order');
    const pkgRow = document.getElementById('cart-packaging-row');
    const feeEl = document.getElementById('cart-packaging-fee');
    const delRow = document.getElementById('cart-delivery-row');
    const delLabelEl = document.getElementById('cart-delivery-label');
    const delFeeEl = document.getElementById('cart-delivery-fee');
    const mobileBar = document.getElementById('mobile-floating-cart-bar');

    if (!cart.length) {
      clearBtn.classList.add('hidden');
      placeBtn.disabled = true;
      mobileBar.classList.add('hidden');
      const freeBarEmpty = document.getElementById('cart-free-delivery-progress');
      if (freeBarEmpty) freeBarEmpty.classList.add('hidden');
      document.getElementById('cart-total-qty').textContent = '0';
      document.getElementById('cart-subtotal').textContent = '₹0.00';
      document.getElementById('cart-discount-row').classList.add('hidden');
      if (pkgRow) pkgRow.classList.toggle('hidden', cartMode === 'Dine-In');
      feeEl.textContent = '₹0.00';
      if (delRow) delRow.classList.toggle('hidden', cartMode !== 'Delivery');
      if (delFeeEl) delFeeEl.textContent = '₹0.00';
      document.getElementById('cart-grand-total').textContent = '₹0.00';
      if (document.getElementById('cart-wallet-box')) document.getElementById('cart-wallet-box').classList.add('hidden');
      if (document.getElementById('cart-wallet-deduct-row')) document.getElementById('cart-wallet-deduct-row').classList.add('hidden');
      if (document.getElementById('cart-full-wallet-badge')) document.getElementById('cart-full-wallet-badge').classList.add('hidden');
      if (document.getElementById('cart-pay-buttons-grid')) document.getElementById('cart-pay-buttons-grid').classList.remove('hidden');
      list.innerHTML = `<div class="py-6 text-center text-xs text-slate-400">Your tray is empty. Tap + Add on menu items.</div>`;
      document.body.classList.remove('d2k-has-cart');
      updateHeaderCartBadge(0);
      renderCartUpsellStrip();
      renderDesktopEmptyTrayQuickStack();
      return;
    }

    clearBtn.classList.remove('hidden');
    placeBtn.disabled = false;
    mobileBar.classList.remove('hidden');

    let totalQty = 0, rawSub = 0;
    list.innerHTML = cart.map(c => {
      totalQty += c.qty;
      rawSub += c.price * c.qty;
      return `
        <div class="flex items-center justify-between gap-2 bg-stone-50 p-2 rounded-xl border border-stone-200/80 text-xs">
          <div class="min-w-0 flex-1">
            <div class="font-bold text-stone-800 truncate">${API.escapeHTML(c.name)}</div>
            <div class="font-mono text-[11px] text-stone-500">₹${c.price} × ${c.qty} = ₹${c.price * c.qty}</div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button onclick="updateCartQty('${c.itemId}', -1)" class="w-6 h-6 rounded-lg bg-white border border-stone-200 font-bold">−</button>
            <span class="font-mono font-bold w-4 text-center">${c.qty}</span>
            <button onclick="updateCartQty('${c.itemId}', 1)" class="w-6 h-6 rounded-lg bg-emerald-700 text-white font-bold">+</button>
          </div>
        </div>
      `;
    }).join('');

    const { subtotal, discountAmount, packagingFee, deliveryFee, freeAbove, grandTotal, wltAvail, walletUsed, balancePayable } = computeTrayTotals(rawSub);

    const wBox = document.getElementById('cart-wallet-box');
    const wChk = document.getElementById('cart-use-wallet-chk');
    const wSub = document.getElementById('cart-wallet-avail-sub');
    const wPill = document.getElementById('cart-wallet-apply-pill');
    const wDedRow = document.getElementById('cart-wallet-deduct-row');
    const wDedAmt = document.getElementById('cart-wallet-deduct-amount');
    const fullWBadge = document.getElementById('cart-full-wallet-badge');
    const payGridEl = document.getElementById('cart-pay-buttons-grid');
    const grandLbl = document.getElementById('cart-grand-total-label');

    if (wBox) {
      wBox.classList.toggle('hidden', wltAvail <= 0);
      if (wChk) wChk.checked = Boolean(useWalletBalance && wltAvail > 0);
      if (wSub) {
        const promoB = Number((buyer && buyer.promo_balance) || 0);
        wSub.textContent = `Available: ₹${wltAvail.toFixed(2)}${promoB > 0 ? ` (Incl. ₹${promoB.toFixed(0)} Promo)` : ''}`;
      }
      if (wPill) wPill.textContent = walletUsed > 0 ? `-₹${walletUsed.toFixed(0)}` : `₹${wltAvail.toFixed(0)}`;
    }
    if (wDedRow && wDedAmt) {
      wDedRow.classList.toggle('hidden', walletUsed <= 0);
      wDedAmt.textContent = `-₹${walletUsed.toFixed(2)}`;
    }
    const isFullWallet = walletUsed > 0 && balancePayable <= 0;
    if (fullWBadge) fullWBadge.classList.toggle('hidden', !isFullWallet);
    if (payGridEl) payGridEl.classList.toggle('hidden', isFullWallet);
    if (grandLbl) grandLbl.textContent = walletUsed > 0 ? 'Balance Payable' : 'Total Payable';

    document.getElementById('cart-total-qty').textContent = totalQty;
    document.getElementById('cart-subtotal').textContent = `₹${subtotal.toFixed(2)}`;
    if (discountAmount > 0) {
      document.getElementById('cart-discount-row').classList.remove('hidden');
      document.getElementById('cart-discount-amount').textContent = `-₹${discountAmount.toFixed(2)}`;
    } else {
      document.getElementById('cart-discount-row').classList.add('hidden');
    }
    if (pkgRow) pkgRow.classList.toggle('hidden', cartMode === 'Dine-In' && packagingFee <= 0);
    feeEl.textContent = packagingFee > 0 ? `+₹${packagingFee.toFixed(2)}` : '₹0.00';
    if (delRow) {
      delRow.classList.toggle('hidden', cartMode !== 'Delivery');
      if (delLabelEl) {
        delLabelEl.textContent = freeAbove > 0 ? `Delivery Fee (Free ≥ ₹${freeAbove})` : 'Delivery Fee';
      }
      if (delFeeEl) {
        delFeeEl.textContent = deliveryFee > 0 ? `+₹${deliveryFee.toFixed(2)}` : '₹0.00 (Free)';
      }
    }
    document.getElementById('cart-grand-total').textContent = `₹${balancePayable.toFixed(2)}`;
    document.getElementById('mobile-cart-summary').textContent = `🛒 ${totalQty} Item${totalQty > 1 ? 's' : ''} • ₹${balancePayable.toFixed(2)}`;
    const freeBarEl = document.getElementById('cart-free-delivery-progress');
    const mobSubHint = document.getElementById('mobile-cart-sub-hint');
    const discountedSubForFree = Math.max(0, Number((subtotal - discountAmount).toFixed(2)));
    if (freeAbove > 0) {
      const remainForFree = Math.max(0, Number((freeAbove - discountedSubForFree).toFixed(0)));
      const pct = Math.min(100, Math.round((discountedSubForFree / freeAbove) * 100));
      if (freeBarEl) {
        freeBarEl.classList.remove('hidden');
        freeBarEl.innerHTML = remainForFree > 0
          ? `<div class="flex items-center justify-between font-bold text-amber-950"><span>🚚 Add <strong>₹${remainForFree}</strong> more for <strong>FREE Delivery</strong></span><span class="font-mono text-[10px]">${pct}%</span></div><div class="w-full h-1.5 rounded-full bg-amber-200 overflow-hidden"><div class="h-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300" style="width:${pct}%"></div></div>`
          : `<div class="flex items-center justify-between font-extrabold text-emerald-800"><span>🎉 Yay! FREE Delivery Unlocked!</span><span class="font-mono text-[10px]">100%</span></div><div class="w-full h-1.5 rounded-full bg-emerald-200 overflow-hidden"><div class="h-full bg-emerald-600" style="width:100%"></div></div>`;
      }
      if (mobSubHint) {
        mobSubHint.textContent = remainForFree > 0
          ? `Add ₹${remainForFree} more for FREE Delivery • Tap to checkout`
          : '🎉 FREE Delivery Unlocked! Tap to checkout';
      }
    } else {
      if (freeBarEl) freeBarEl.classList.add('hidden');
      if (mobSubHint) mobSubHint.textContent = 'Tap for 1-hand checkout';
    }
    document.body.classList.add('d2k-has-cart');
    updateHeaderCartBadge(totalQty);
    renderCartUpsellStrip();
    renderDesktopEmptyTrayQuickStack();
  }

  let lastOrderGuard = { key: '', ts: 0 };

  let capturedGpsState = {
    lat: '',
    lng: '',
    gpsLink: '',
    routeName: '',
    autoFilledAddress: ''
  };

  function getPositionPromise(options) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation is not supported on this device/browser.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, options);
    });
  }

  function formatNominatimAddressParts(addrObj, displayName) {
    const a = (addrObj && typeof addrObj === 'object') ? addrObj : {};
    const locality = a.suburb || a.neighbourhood || a.village || a.hamlet || a.residential || a.quarter || '';
    const road = a.road || a.pedestrian || a.footway || a.path || '';
    const city = a.city || a.town || a.municipality || a.city_district || a.county || a.state_district || '';
    const state = a.state || '';
    const pin = a.postcode || '';

    const rawParts = [road, locality, city, state, pin].map(x => String(x || '').trim()).filter(Boolean);
    const deduped = [];
    rawParts.forEach(part => {
      if (!deduped.some(existing => existing.toLowerCase() === part.toLowerCase())) {
        deduped.push(part);
      }
    });

    const readable = deduped.length ? deduped.join(', ') : String(displayName || '').trim();
    const routeParts = [locality || road || city, pin ? `PIN ${pin}` : ''].filter(Boolean);
    const routeLabel = routeParts.join(' • ');
    return { readable, routeLabel };
  }

  async function reverseGeocodeNominatim(lat, lng) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 6500) : null;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller ? controller.signal : undefined
      });
      if (!res.ok) throw new Error('Reverse geocode HTTP ' + res.status);
      const data = await res.json();
      return formatNominatimAddressParts(data.address, data.display_name);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function resolveBuyerCoordinatesSequential() {
    if (!navigator.geolocation) {
      const e = new Error('GPS location not supported on this browser.');
      e.code = 0;
      throw e;
    }
    if (navigator.permissions && navigator.permissions.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm && perm.state === 'denied') {
          const e = new Error('Location permission denied');
          e.code = 1;
          throw e;
        }
      } catch (permErr) {
        if (permErr && permErr.code === 1) throw permErr;
      }
    }
    // Single sequential call: Fast network/Wi-Fi first (<1s indoors & PC), then high-accuracy satellite fallback
    try {
      return await getPositionPromise({ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    } catch (err1) {
      if (err1 && err1.code === 1) throw err1;
      return await getPositionPromise({ enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    }
  }

  async function reverseGeocodeBuyerQuick(lat, lng) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tmr = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller ? controller.signal : undefined
      });
      if (!res.ok) return { readable: '', routeLabel: '' };
      const data = await res.json();
      return formatNominatimAddressParts(data.address, data.display_name);
    } catch (_) {
      return { readable: '', routeLabel: '' };
    } finally {
      if (tmr) clearTimeout(tmr);
    }
  }

  window.handleAddressMapLinkPaste = function (rawText) {
    const txt = String(rawText || '').trim();
    const bar = document.getElementById('cart-gps-status-bar');
    const statusTxt = document.getElementById('cart-gps-status-text');
    const mapLinkEl = document.getElementById('cart-gps-map-link');
    const errHint = document.getElementById('cart-gps-error-hint');

    const mapMatch = txt.match(/https?:\/\/(?:www\.)?(?:google\.com\/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl\/maps)\S*/i);
    const coordMatch = txt.match(/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/);
    let detectedLink = '';
    if (mapMatch && mapMatch[0]) {
      detectedLink = mapMatch[0];
    } else if (coordMatch) {
      detectedLink = `https://www.google.com/maps?q=${coordMatch[1]},${coordMatch[2]}`;
    }

    if (detectedLink) {
      capturedGpsState.gpsLink = detectedLink;
      if (errHint) errHint.classList.add('hidden');
      if (bar) bar.classList.remove('hidden');
      if (mapLinkEl) mapLinkEl.href = detectedLink;
      if (statusTxt) statusTxt.textContent = '✅ Google Maps Pin Link Attached';
    }
  };

  window.captureGpsLocation = async function () {
    const btn = document.getElementById('btn-capture-gps');
    const bar = document.getElementById('cart-gps-status-bar');
    const statusTxt = document.getElementById('cart-gps-status-text');
    const mapLinkEl = document.getElementById('cart-gps-map-link');
    const errHint = document.getElementById('cart-gps-error-hint');
    const addrBox = document.getElementById('cart-delivery-address');
    const routeBox = document.getElementById('cart-route-name');

    if (errHint) { errHint.classList.add('hidden'); errHint.textContent = ''; }

    if (!navigator.geolocation) {
      const msg = 'GPS not supported on this browser. Tap 🗺️ Maps to copy your pin or type address manually.';
      if (errHint) { errHint.textContent = msg; errHint.classList.remove('hidden'); }
      showToast(msg, 'error');
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>⏳ Capturing GPS Pin...</span>';
    }

    try {
      const pos = await resolveBuyerCoordinatesSequential();
      const lat = Number(pos.coords.latitude).toFixed(6);
      const lng = Number(pos.coords.longitude).toFixed(6);
      const accMeters = Math.max(1, Math.round(Number(pos.coords.accuracy || 30)));
      const mapUrl = `https://www.google.com/maps?q=${lat},${lng}`;

      capturedGpsState.lat = lat;
      capturedGpsState.lng = lng;
      capturedGpsState.gpsLink = mapUrl;

      const pinAddressFallback = `GPS Pin: ${lat}, ${lng}`;
      if (addrBox) {
        const curVal = addrBox.value.trim();
        const prevAuto = String(capturedGpsState.autoFilledAddress || '').trim();
        if (!curVal || curVal === prevAuto || curVal.startsWith('GPS Pin:')) {
          addrBox.value = pinAddressFallback;
        }
      }
      capturedGpsState.autoFilledAddress = pinAddressFallback;

      if (bar) bar.classList.remove('hidden');
      if (mapLinkEl) mapLinkEl.href = mapUrl;
      if (statusTxt) statusTxt.textContent = `✅ GPS Pin Ready (${lat}, ${lng} ±${accMeters}m)`;
      showToast(`📍 GPS Pin (${lat}, ${lng}) captured!`, 'success');

      reverseGeocodeBuyerQuick(lat, lng).then(geo => {
        if (!geo || !geo.readable) return;
        if (addrBox) {
          const curVal = addrBox.value.trim();
          if (!curVal || curVal === pinAddressFallback || curVal.startsWith('GPS Pin:')) {
            addrBox.value = geo.readable;
          }
        }
        capturedGpsState.autoFilledAddress = geo.readable;
        if (routeBox && geo.routeLabel && !routeBox.value.trim()) {
          routeBox.value = geo.routeLabel;
        }
        capturedGpsState.routeName = (routeBox && routeBox.value.trim()) || geo.routeLabel || '';
      }).catch(() => {});
    } catch (err) {
      let msg = '⏱️ GPS timed out indoors. Type address manually or tap 🗺️ Maps & paste your pin link.';
      if (err && err.code === 1) {
        msg = '🔒 Location blocked! Tap the lock icon in browser address bar → Location → Allow, then retry.';
      } else if (err && err.code === 2) {
        msg = '📡 Device/Windows Location is OFF. Turn ON GPS/Location in phone or PC settings, or tap 🗺️ Maps.';
      }
      if (errHint) { errHint.textContent = msg; errHint.classList.remove('hidden'); }
      showToast(msg, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<span>📍 Use Current GPS Location</span>';
      }
    }
  };

  window.placeOrder = async function () {
    if (!cart.length) return;
    const activeBuyer = getActiveBuyer();
    const trayName = document.getElementById('cart-customer-name').value.trim();
    const trayPhone = document.getElementById('cart-customer-phone').value.trim();
    const buyerName = trayName || (activeBuyer ? String(activeBuyer.name || '').trim() : '');
    const rawPhone = trayPhone || (activeBuyer ? String(activeBuyer.phone || '').trim() : '');
    const buyerPhone = normalizePhone10(rawPhone);
    if (buyerName && !trayName) document.getElementById('cart-customer-name').value = buyerName;
    if (buyerPhone && !trayPhone) document.getElementById('cart-customer-phone').value = buyerPhone;
    const tableNo = document.getElementById('cart-table-no').value.trim();
    const address = document.getElementById('cart-delivery-address').value.trim();
    const note = document.getElementById('cart-order-note').value.trim();

    if (!buyerName) {
      showToast('Please enter your name before placing order', 'error');
      document.getElementById('cart-customer-name').focus();
      return;
    }
    if (buyerPhone.length !== 10) {
      showToast('Please enter a valid 10-digit phone number', 'error');
      document.getElementById('cart-customer-phone').focus();
      return;
    }
    if (cartMode === 'Delivery') {
      if (!activeBuyer) {
        showToast('Please Login first for Delivery orders', 'error');
        openBuyerLoginModal();
        return;
      }
      if (!address) {
        showToast('Please enter delivery address', 'error');
        document.getElementById('cart-delivery-address').focus();
        return;
      }
    }

    const totalQty = cart.reduce((s, i) => s + i.qty, 0);
    const rawSub = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const { subtotal, discountAmount, packagingFee, deliveryFee, grandTotal, walletUsed, balancePayable } = computeTrayTotals(rawSub);

    const guardKey = `${buyerPhone}::${buyerName.toLowerCase()}::${cartMode}::${cartPayment}::${grandTotal}`;
    const nowTs = Date.now();
    if (lastOrderGuard.key === guardKey && (nowTs - lastOrderGuard.ts) < 10000) {
      const remSec = Math.ceil((10000 - (nowTs - lastOrderGuard.ts)) / 1000);
      showToast(`Duplicate order blocked: wait ${remSec}s before placing again`, 'error');
      return;
    }

    const clientReqId = 'REQ-ONL-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000);
    const orderPayload = {
      clientRequestId: clientReqId,
      source: 'Online',
      date: API.getLocalISODate(0),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
      mode: cartMode,
      items: cart.map(c => ({ ...c })),
      totalQty,
      subtotal,
      packagingFee,
      deliveryFee,
      discountAmount,
      couponCode: [appliedCoupon ? appliedCoupon.code : '', activeComboOffer ? 'COMBO' : ''].filter(Boolean).join('+'),
      totalAmount: grandTotal,
      useWallet: Boolean(useWalletBalance && walletUsed > 0),
      walletUsed: walletUsed,
      balancePayable: balancePayable,
      paymentMethod: balancePayable <= 0 ? 'Wallet' : cartPayment,
      status: (balancePayable > 0 && cartPayment === 'UPI' && (API.getState().settings.payment_gateway_config?.enabled) && (API.getState().settings.payment_gateway_config?.provider !== 'Direct UPI Only')) ? 'Awaiting Payment' : 'Pending',
      note,
      buyerName,
      buyerPhone,
      accountType: activeBuyer?.accountType || 'Public',
      gstin: activeBuyer?.accountType === 'B2B' ? (activeBuyer.gstin || '') : '',
      businessName: activeBuyer?.accountType === 'B2B' ? (activeBuyer.businessName || '') : '',
      address: cartMode === 'Delivery' ? address : '',
      tableNo: cartMode === 'Dine-In' ? tableNo : '',
      utrNo: '',
      gpsLink: cartMode === 'Delivery'
        ? (capturedGpsState.gpsLink || ((address.match(/https?:\/\/(?:www\.)?(?:google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)\S*/i) || [])[0] || ''))
        : '',
      deliveryMailSent: false,
      routeName: cartMode === 'Delivery'
        ? ((document.getElementById('cart-route-name')?.value || '').trim() || capturedGpsState.routeName || (address.split(',').slice(-2, -1)[0] || '').trim())
        : ''
    };

    if (window.__d2kPlacingOrderLock) return;
    window.__d2kPlacingOrderLock = true;

    const latestStPre = API.getState();
    const gwPre = latestStPre.settings.payment_gateway_config || {};
    const isOnlinePayPre = cartPayment === 'UPI' && balancePayable > 0;
    const needsGateway = Boolean(gwPre.enabled && gwPre.provider && gwPre.provider !== 'Direct UPI Only' && isOnlinePayPre);

    if (needsGateway) {
      orderPayload.createCashfreeSession = true;
      orderPayload.returnUrl = `${window.location.origin}${window.location.pathname}`;
    }

    const placeBtnEl = document.getElementById('btn-place-order');
    const prevBtnHtml = placeBtnEl ? placeBtnEl.innerHTML : '';
    if (placeBtnEl) {
      placeBtnEl.disabled = true;
      placeBtnEl.innerHTML = needsGateway
        ? '<span>⏳ Creating Order &amp; UPI Session...</span>'
        : '<span>⏳ Generating Token...</span>';
    }

    try {
      const optRes = await API.pushMutation('createOrder', { order: orderPayload });
      if (optRes && optRes.ok === false && optRes.error && !optRes.offline) {
        showToast(optRes.error, 'error');
        return;
      }
      const created = (optRes && optRes.result) || orderPayload;

      lastOrderGuard = { key: guardKey, ts: Date.now() };
      localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({ token: String(created.token), note: note || `${cartMode} • ${cartPayment}` }));
      rememberToken(created.token);

      cart = [];
      appliedCoupon = null;
      activeComboOffer = null;
      useWalletBalance = false;
      persistCartStateToStorage();
      capturedGpsState = { lat: '', lng: '', gpsLink: '', routeName: '', autoFilledAddress: '' };
      const routeInpEl = document.getElementById('cart-route-name');
      if (routeInpEl) routeInpEl.value = '';
      const gpsBarEl = document.getElementById('cart-gps-status-bar');
      if (gpsBarEl) gpsBarEl.classList.add('hidden');
      document.getElementById('cart-coupon-input').value = '';
      document.getElementById('cart-coupon-status').classList.add('hidden');
      renderBuyerMenu();
      renderCart();
      renderPersonalPin();
      closeMobileCheckoutSheet();
      openReceiptModal(created);
      if (!needsGateway) launchOrderConfetti();
      showToast(`Order placed! Token #${created.token}`, 'success');

      if (needsGateway) {
        try {
          await launchGatewayCheckoutForOrder(created);
        } catch (gwErr) {
          console.warn('[Gateway Launch Warning]:', gwErr);
        }
      }
    } finally {
      window.__d2kPlacingOrderLock = false;
      if (placeBtnEl && prevBtnHtml) {
        placeBtnEl.innerHTML = prevBtnHtml;
        placeBtnEl.disabled = !cart.length;
      }
    }
  };

  window.copyReceiptFieldText = async function (text, label) {
    const val = String(text || '').trim();
    if (!val) {
      showToast(`${label} not available`, 'error');
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(val);
      } else {
        const ta = document.createElement('textarea');
        ta.value = val;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`✅ Copied ${label}: ${val}`, 'success');
    } catch (_) {
      showToast(`Copied ${label}: ${val}`, 'info');
    }
  };

  function openReceiptModal(order) {
    lastReceiptOrder = order;
    const st = API.getState();
    const activeBuyer = getActiveBuyer();
    const cafeName = st.settings.header_cms?.cafeName || 'DAILY2KART';
    const wUsedRec = Number(order.walletUsed || 0);
    const balPayRec = (order.balancePayable !== undefined && order.balancePayable !== '') ? Number(order.balancePayable) : Math.max(0, Number((Number(order.totalAmount || 0) - wUsedRec).toFixed(2)));
    const finalAmtStr = balPayRec.toFixed(2);
    const resolvedBuyerName = String(order.buyerName || activeBuyer?.name || 'Guest').trim();
    const resolvedBuyerPhone = normalizePhone10(order.buyerPhone || activeBuyer?.phone || '');
    const copyAllPayload = `Amount: ₹${finalAmtStr} | Phone: ${resolvedBuyerPhone || 'N/A'} | Name: ${resolvedBuyerName} | Token #${order.token}`;

    lastReceiptToken = order.token;
    lastReceiptText = [
      `${cafeName.toUpperCase()} — TOKEN #${order.token}`,
      `Order ID: ${order.id} | ${order.date} ${order.time}`,
      `Customer: ${resolvedBuyerName} (${resolvedBuyerPhone}) | Mode: ${order.mode}`,
      order.accountType === 'B2B' ? `B2B GSTIN: ${order.gstin || ''}` : '',
      '----------------------------------------',
      ...(order.items || []).map(i => `${i.qty}x ${i.name} - ₹${(i.price * i.qty).toFixed(2)}`),
      '----------------------------------------',
      `Grand Total (${order.paymentMethod}): ₹${finalAmtStr}`
    ].filter(Boolean).join('\n');

    document.getElementById('receipt-printable').innerHTML = `
      <div class="text-center border-b border-dashed border-stone-300 pb-3">
        <div class="font-extrabold text-sm">${API.escapeHTML(cafeName)}</div>
        <div class="mt-2 inline-block px-4 py-1.5 rounded-xl bg-stone-900 text-amber-400 font-extrabold text-xl">
          TOKEN #${order.token}
        </div>
      </div>
      <div class="text-[11px] space-y-0.5">
        <div class="flex justify-between"><span>Name:</span><strong>${API.escapeHTML(resolvedBuyerName)}</strong></div>
        <div class="flex justify-between"><span>Phone *:</span><strong>${API.escapeHTML(resolvedBuyerPhone || '—')}</strong></div>
        ${order.accountType === 'B2B' ? `<div class="flex justify-between"><span>B2B GSTIN:</span><strong>${API.escapeHTML(order.gstin || '')}</strong></div>` : ''}
        <div class="flex justify-between"><span>Mode:</span><strong>${API.escapeHTML(order.mode)} ${order.tableNo ? `(${API.escapeHTML(order.tableNo)})` : ''}</strong></div>
        ${order.address ? `<div><span>Address:</span> ${API.escapeHTML(order.address)}</div>` : ''}
      </div>
      <div class="border-y border-dashed border-stone-300 py-2 space-y-1 text-[11px]">
        ${(order.items || []).map(i => `<div class="flex justify-between"><span>${i.qty} × ${API.escapeHTML(i.name)}</span><strong>₹${(i.price * i.qty).toFixed(2)}</strong></div>`).join('')}
        <div class="flex justify-between text-stone-600 pt-1 border-t border-dotted border-stone-200"><span>Subtotal</span><span>₹${Number(order.subtotal || 0).toFixed(2)}</span></div>
        ${Number(order.discountAmount || 0) > 0 ? `<div class="flex justify-between text-emerald-700"><span>Discount</span><span>-₹${Number(order.discountAmount).toFixed(2)}</span></div>` : ''}
        ${(Number(order.packagingFee || 0) > 0 || order.mode === 'Takeaway' || order.mode === 'Delivery') ? `<div class="flex justify-between text-stone-600"><span>Packaging Charges</span><span>+₹${Number(order.packagingFee || 0).toFixed(2)}</span></div>` : ''}
        ${(Number(order.deliveryFee || 0) > 0 || order.mode === 'Delivery') ? `<div class="flex justify-between text-stone-600"><span>Delivery Fee</span><span>${Number(order.deliveryFee || 0) > 0 ? `+₹${Number(order.deliveryFee).toFixed(2)}` : '₹0.00 (Free)'}</span></div>` : ''}
      </div>
      <div class="flex justify-between text-sm font-extrabold">
        <span>TOTAL (${API.escapeHTML(order.paymentMethod)})</span>
        <span>₹${finalAmtStr}</span>
      </div>
      ${(() => {
        const gw = st.settings.payment_gateway_config || {};
        const showGw = gw.enabled && gw.provider && gw.provider !== 'Direct UPI Only' && order.paymentMethod === 'UPI' && balPayRec > 0;
        return showGw ? `
          <div class="pt-3 border-t border-dashed border-stone-300 space-y-2.5 no-print font-sans">
            <div class="rounded-2xl bg-gradient-to-br from-amber-50 via-orange-50 to-sky-50 border border-amber-300 p-3 text-left space-y-2 shadow-sm">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-sky-900">🏦 ${API.escapeHTML(gw.provider)} (${API.escapeHTML(gw.mode || 'Live')})</span>
                <span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-950 font-mono text-[10px] font-extrabold">Auto-cancels in 6h if unpaid</span>
              </div>
              <div class="flex items-center justify-between gap-2 bg-white rounded-xl px-3 py-2 border border-amber-200">
                <div>
                  <div class="text-[10px] font-bold uppercase text-stone-500">Final Payable Amount</div>
                  <div class="font-mono text-lg font-extrabold text-emerald-700">₹${finalAmtStr}</div>
                </div>
                <button type="button" onclick="copyReceiptFieldText('${API.escapeHTML(finalAmtStr)}', 'Amount (₹${API.escapeHTML(finalAmtStr)})')"
                  class="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 active:scale-95 text-white text-[11px] font-extrabold shadow-sm">
                  📋 Copy ${API.escapeHTML(finalAmtStr)}
                </button>
              </div>
              <div class="grid grid-cols-2 gap-1.5 text-[11px]">
                <div class="bg-white rounded-xl px-2.5 py-1.5 border border-stone-200 flex items-center justify-between gap-1">
                  <div class="min-w-0">
                    <div class="text-[9px] font-bold uppercase text-stone-400">Phone Number *</div>
                    <div class="font-mono font-extrabold text-stone-900 truncate">${API.escapeHTML(resolvedBuyerPhone || 'N/A')}</div>
                  </div>
                  <button type="button" onclick="copyReceiptFieldText('${API.escapeHTML(resolvedBuyerPhone)}', 'Phone Number')"
                    class="px-2 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-950 text-[10px] font-extrabold shrink-0">
                    📋 Copy
                  </button>
                </div>
                <div class="bg-white rounded-xl px-2.5 py-1.5 border border-stone-200 flex items-center justify-between gap-1">
                  <div class="min-w-0">
                    <div class="text-[9px] font-bold uppercase text-stone-400">Buyer Name</div>
                    <div class="font-bold text-stone-900 truncate">${API.escapeHTML(resolvedBuyerName)}</div>
                  </div>
                  <button type="button" onclick="copyReceiptFieldText('${API.escapeHTML(resolvedBuyerName)}', 'Buyer Name')"
                    class="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10px] font-extrabold shrink-0">
                    📋 Copy
                  </button>
                </div>
              </div>
              <button type="button" onclick="copyReceiptFieldText('${API.escapeHTML(copyAllPayload)}', 'All Payment Details')"
                class="w-full py-1.5 px-3 rounded-xl bg-white hover:bg-stone-50 border border-stone-300 text-stone-800 text-[11px] font-extrabold">
                📑 Copy All Details (Amount + Phone + Name)
              </button>
            </div>
            <div class="grid grid-cols-3 gap-1.5">
              <button type="button" id="btn-launch-gw-checkout" onclick="retryGatewayCheckoutFromReceipt()" class="col-span-3 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">PAY ONLINE →</button>
              <button type="button" onclick="openOrderHistoryFromRedirect()" class="col-span-2 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">📜 Order History</button>
              <button type="button" onclick="cancelGatewayPaymentPopup('${API.escapeHTML(String(order.id))}', '${API.escapeHTML(String(order.token || ''))}')" class="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-extrabold">✕ Cancel</button>
            </div>
          </div>
        ` : '';
      })()}
    `;
    const gwCfg = st.settings.payment_gateway_config || {};
    const isGwPendingModal = gwCfg.enabled && gwCfg.provider && gwCfg.provider !== 'Direct UPI Only' && order.paymentMethod === 'UPI' && balPayRec > 0;
    const cashActionsEl = document.getElementById('receipt-cash-actions');
    if (cashActionsEl) {
      cashActionsEl.classList.toggle('hidden', Boolean(isGwPendingModal));
    }
    openModal('modal-receipt');
    if (isGwPendingModal && finalAmtStr) {
      try {
        window.copyReceiptFieldText(finalAmtStr, `Amount (₹${finalAmtStr})`);
      } catch (_) {}
    }
  }



  function renderBuyerProfileHeader() {
    const slot = document.getElementById('buyer-profile-slot');
    const badge = document.getElementById('cart-buyer-badge');
    const buyer = getActiveBuyer();
    const curCartQty = cart.reduce((s, c) => s + Number(c.qty || 0), 0);

    const cartBtnHtml = `<button type="button" id="header-cart-btn" onclick="scrollToOrderTray()" title="Open Cart" aria-label="Open Cart"
      class="relative w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white inline-flex items-center justify-center text-base transition active:scale-95">
      <span>🛒</span>
      <span id="header-cart-badge" class="${curCartQty > 0
        ? 'absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-extrabold flex items-center justify-center shadow ring-2 ring-[#064e3b]'
        : 'absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white/25 text-white font-mono text-[10px] font-extrabold flex items-center justify-center ring-1 ring-white/30'}">${curCartQty}</span>
    </button>`;

    if (!buyer) {
      slot.innerHTML = `
        <button type="button" onclick="openBuyerLoginModal('login')" class="px-2.5 sm:px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold shadow-sm transition active:scale-95">👤 Login</button>
        ${cartBtnHtml}
      `;
      badge.textContent = 'Ordering as Guest (Public)';
    } else {
      const isB2B = buyer.accountType === 'B2B';
      const cleanName = String(buyer.name || 'Buyer').trim();
      const firstInitial = (cleanName.match(/[A-Za-z0-9]/) || [cleanName.charAt(0) || 'B'])[0].toUpperCase();
      const wBalHdr = Number(buyer.current_balance || 0);
      slot.innerHTML = `
        ${wBalHdr > 0 ? `<button type="button" onclick="openBuyerProfileModal()" title="Wallet Balance" class="px-2 py-1 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 text-emerald-100 border border-emerald-300/40 font-mono text-[11px] font-extrabold transition">💰 ₹${wBalHdr.toFixed(0)}</button>` : ''}
        <button type="button" onclick="openBuyerProfileModal()" title="${API.escapeHTML(cleanName)}${isB2B ? ' (B2B)' : ''}" aria-label="Account Profile"
          class="relative w-9 h-9 rounded-full ${isB2B ? 'bg-indigo-500/40 border-indigo-300/60' : 'bg-white/15 border-emerald-300/50'} hover:bg-white/25 border text-white inline-flex items-center justify-center font-mono text-xs font-extrabold transition active:scale-95">
          <span>${API.escapeHTML(firstInitial)}</span>
          <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#064e3b]"></span>
        </button>
        ${cartBtnHtml}
      `;
      badge.innerHTML = `Signed in as <strong>${API.escapeHTML(cleanName)}</strong> (${isB2B ? `B2B • ${API.escapeHTML(buyer.gstin || '')}` : 'Public'})`;
    }
  }

  let otpCooldownTimer = null;

  function maskEmailForUi(rawEmail) {
    const s = String(rawEmail || '').trim();
    const at = s.indexOf('@');
    if (at <= 1) return s;
    const head = s.slice(0, Math.min(2, at));
    return `${head}***${s.slice(at)}`;
  }

  window.handleAuthPhoneInput = function (inputId, okBadgeId) {
    const inp = document.getElementById(inputId);
    const okEl = document.getElementById(okBadgeId);
    if (!inp) return;
    const digits = String(inp.value || '').replace(/\D/g, '').slice(0, 10);
    if (inp.value !== digits) inp.value = digits;
    if (okEl) okEl.classList.toggle('hidden', digits.length !== 10);
  };

  function syncSegmentedHiddenValue(container) {
    if (!container) return '';
    const boxes = Array.from(container.querySelectorAll('input'));
    const val = boxes.map(b => String(b.value || '').replace(/\D/g, '').slice(0, 1)).join('');
    boxes.forEach(b => b.classList.toggle('d2k-box-filled', b.value.length === 1));
    const targetId = container.getAttribute('data-target');
    const hiddenEl = targetId ? document.getElementById(targetId) : null;
    if (hiddenEl) hiddenEl.value = val;
    return val;
  }

  function setSegmentedCodeValue(containerId, rawVal) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const digits = String(rawVal || '').replace(/\D/g, '');
    const boxes = Array.from(container.querySelectorAll('input'));
    boxes.forEach((b, idx) => {
      b.value = digits[idx] || '';
      b.classList.remove('d2k-box-error');
      b.classList.toggle('d2k-box-filled', b.value.length === 1);
    });
    syncSegmentedHiddenValue(container);
  }

  function clearSegmentedCodeError(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.classList.remove('d2k-shake');
    container.querySelectorAll('input').forEach(b => b.classList.remove('d2k-box-error'));
  }

  function triggerAuthShake(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.querySelectorAll('input').forEach(b => b.classList.add('d2k-box-error'));
    container.classList.remove('d2k-shake');
    void container.offsetWidth;
    container.classList.add('d2k-shake');
    setTimeout(() => container.classList.remove('d2k-shake'), 420);
  }

  window.toggleSegmentedPinVisibility = function (containerId, btnEl) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const boxes = Array.from(container.querySelectorAll('input'));
    const makeVisible = boxes.length > 0 && boxes[0].type === 'password';
    boxes.forEach(b => { b.type = makeVisible ? 'text' : 'password'; });
    if (btnEl) btnEl.textContent = makeVisible ? '🙈 Hide' : '👁️ Show';
  };

  function initSegmentedCodeBoxes(containerId) {
    const container = document.getElementById(containerId);
    if (!container || container.dataset.bound === '1') return;
    container.dataset.bound = '1';
    const boxes = Array.from(container.querySelectorAll('input'));
    const submitFnName = container.getAttribute('data-submit') || '';

    boxes.forEach((box, idx) => {
      box.addEventListener('input', () => {
        clearSegmentedCodeError(containerId);
        const cleaned = String(box.value || '').replace(/\D/g, '');
        if (cleaned.length > 1) {
          for (let k = 0; k < boxes.length && k < cleaned.length; k++) {
            boxes[k].value = cleaned[k];
          }
          const nextFocus = boxes[Math.min(cleaned.length, boxes.length - 1)];
          if (nextFocus) nextFocus.focus();
        } else {
          box.value = cleaned.slice(0, 1);
          if (box.value && idx < boxes.length - 1) boxes[idx + 1].focus();
        }
        syncSegmentedHiddenValue(container);
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace') {
          if (!box.value && idx > 0) {
            boxes[idx - 1].value = '';
            boxes[idx - 1].focus();
            syncSegmentedHiddenValue(container);
            e.preventDefault();
          }
        } else if (e.key === 'ArrowLeft' && idx > 0) {
          boxes[idx - 1].focus();
        } else if (e.key === 'ArrowRight' && idx < boxes.length - 1) {
          boxes[idx + 1].focus();
        } else if (e.key === 'Enter' && submitFnName && typeof window[submitFnName] === 'function') {
          window[submitFnName]();
        }
      });

      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text') || '';
        const digits = text.replace(/\D/g, '').slice(0, boxes.length);
        if (!digits) return;
        clearSegmentedCodeError(containerId);
        boxes.forEach((b, k) => { b.value = digits[k] || ''; });
        syncSegmentedHiddenValue(container);
        const focusEl = boxes[Math.min(digits.length, boxes.length - 1)];
        if (focusEl) focusEl.focus();
      });
    });
  }

  function updateResetStepIndicator(step) {
    const ind1 = document.getElementById('reset-step-ind-1');
    const ind2 = document.getElementById('reset-step-ind-2');
    if (!ind1 || !ind2) return;
    if (step === 2) {
      ind1.className = 'flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700';
      ind1.innerHTML = '<span class="w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] inline-flex items-center justify-center">✓</span><span>OTP Sent</span>';
      ind2.className = 'flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-400 text-emerald-950 shadow-sm';
      ind2.innerHTML = '<span class="w-4 h-4 rounded-full bg-emerald-700 text-white text-[10px] inline-flex items-center justify-center">2</span><span>Set New PIN</span>';
    } else {
      ind1.className = 'flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-400 text-emerald-950 shadow-sm';
      ind1.innerHTML = '<span class="w-4 h-4 rounded-full bg-emerald-700 text-white text-[10px] inline-flex items-center justify-center">1</span><span>Send OTP</span>';
      ind2.className = 'flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-500';
      ind2.innerHTML = '<span class="w-4 h-4 rounded-full bg-slate-300 text-slate-700 text-[10px] inline-flex items-center justify-center">2</span><span>Set New PIN</span>';
    }
  }

  window.switchBuyerAuthMode = function (mode = 'login') {
    const isReset = mode === 'reset';
    const loginPanel = document.getElementById('buyer-login-panel');
    const resetPanel = document.getElementById('buyer-reset-panel');
    const titleEl = document.getElementById('buyer-auth-modal-title');
    const subEl = document.getElementById('buyer-auth-modal-sub');
    if (loginPanel) loginPanel.classList.toggle('hidden', isReset);
    if (resetPanel) resetPanel.classList.toggle('hidden', !isReset);
    if (titleEl) {
      titleEl.textContent = isReset
        ? 'Reset your PIN'
        : (buyerAuthTab === 'signup' ? 'Create your account' : 'Welcome back!');
    }
    if (subEl) {
      subEl.textContent = isReset
        ? 'Verify 6-digit OTP sent to your registered Gmail'
        : 'Fast checkout, saved address & wallet';
    }
    const statusEl = document.getElementById('buyer-reset-status');
    if (statusEl) statusEl.textContent = '';
    if (isReset) {
      updateResetStepIndicator(1);
      const loginPhone = normalizePhone10(document.getElementById('buyer-login-phone')?.value || '');
      const loginEmail = String(document.getElementById('buyer-login-email')?.value || '').trim();
      const rPhoneInp = document.getElementById('buyer-reset-phone');
      const rEmailInp = document.getElementById('buyer-reset-email');
      if (rPhoneInp && loginPhone && !rPhoneInp.value) {
        rPhoneInp.value = loginPhone;
        handleAuthPhoneInput('buyer-reset-phone', 'buyer-reset-phone-ok');
      }
      if (rEmailInp && loginEmail && !rEmailInp.value) rEmailInp.value = loginEmail;
    }
  };

  window.openBuyerLoginModal = function (defaultTab = 'login') {
    initSegmentedCodeBoxes('login-pin-boxes');
    initSegmentedCodeBoxes('reset-otp-boxes');
    initSegmentedCodeBoxes('reset-new-pin-boxes');
    initSegmentedCodeBoxes('reset-confirm-pin-boxes');
    document.getElementById('buyer-login-error').textContent = '';
    clearSegmentedCodeError('login-pin-boxes');
    switchBuyerAuthTab(defaultTab === 'signup' ? 'signup' : 'login');
    switchBuyerAuthMode('login');
    openModal('modal-buyer-login');
    setTimeout(() => document.getElementById('buyer-login-phone')?.focus(), 140);
  };

  window.sendBuyerResetOtpAction = async function () {
    const phone = normalizePhone10(document.getElementById('buyer-reset-phone')?.value || '');
    const email = String(document.getElementById('buyer-reset-email')?.value || '').trim().toLowerCase();
    const statusEl = document.getElementById('buyer-reset-status');
    const sendBtn = document.getElementById('btn-send-buyer-otp');

    if (phone.length !== 10) {
      statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
      statusEl.textContent = 'Enter your registered 10-digit mobile number.';
      document.getElementById('buyer-reset-phone')?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
      statusEl.textContent = 'Enter a valid Gmail address.';
      document.getElementById('buyer-reset-email')?.focus();
      return;
    }

    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = '⏳ Sending Gmail OTP...';
    }
    statusEl.textContent = '';

    try {
      const res = await API.pushMutation('sendBuyerResetOtp', { phone, email });
      const payload = (res && res.result) || res || {};
      if (!res || res.ok === false || payload.ok === false) {
        statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
        statusEl.textContent = payload.error || res.error || 'Could not send OTP. Check phone/Gmail.';
        if (sendBtn) {
          sendBtn.disabled = false;
          sendBtn.textContent = '📩 Send 6-Digit Gmail OTP';
        }
        return;
      }

      const step2 = document.getElementById('buyer-reset-step2');
      if (step2) step2.classList.remove('hidden');
      updateResetStepIndicator(2);
      const maskedEl = document.getElementById('buyer-reset-masked-banner');
      if (maskedEl) maskedEl.textContent = `✅ 6-digit OTP sent to ${maskEmailForUi(email)} (valid 5 mins)`;
      statusEl.className = 'text-xs font-semibold text-emerald-700 min-h-[16px] text-center';
      statusEl.textContent = 'Check your inbox or spam folder & enter the 6-digit OTP.';
      showToast('📩 Gmail OTP sent! Check your inbox/spam.', 'success');
      setTimeout(() => document.querySelector('#reset-otp-boxes input')?.focus(), 100);

      let sec = 45;
      if (otpCooldownTimer) clearInterval(otpCooldownTimer);
      otpCooldownTimer = setInterval(() => {
        sec -= 1;
        if (sec <= 0) {
          clearInterval(otpCooldownTimer);
          otpCooldownTimer = null;
          if (sendBtn) {
            sendBtn.disabled = false;
            sendBtn.textContent = '📩 Resend Gmail OTP';
          }
        } else if (sendBtn) {
          sendBtn.disabled = true;
          sendBtn.textContent = `Resend OTP in 00:${String(sec).padStart(2, '0')}`;
        }
      }, 1000);
    } catch (err) {
      statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
      statusEl.textContent = err.message || 'Failed to send OTP.';
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.textContent = '📩 Send 6-Digit Gmail OTP';
      }
    }
  };

  window.verifyBuyerResetOtpAction = async function () {
    const phone = normalizePhone10(document.getElementById('buyer-reset-phone')?.value || '');
    const email = String(document.getElementById('buyer-reset-email')?.value || '').trim().toLowerCase();
    const otp = syncSegmentedHiddenValue(document.getElementById('reset-otp-boxes')) || String(document.getElementById('buyer-reset-otp')?.value || '').trim();
    const newPin = syncSegmentedHiddenValue(document.getElementById('reset-new-pin-boxes')) || String(document.getElementById('buyer-reset-new-pin')?.value || '').trim();
    const confirmPin = syncSegmentedHiddenValue(document.getElementById('reset-confirm-pin-boxes')) || String(document.getElementById('buyer-reset-confirm-pin')?.value || '').trim();
    const statusEl = document.getElementById('buyer-reset-status');
    const verifyBtn = document.getElementById('btn-verify-buyer-otp');

    if (!/^\d{6}$/.test(otp)) {
      statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
      statusEl.textContent = 'Enter the 6-digit OTP from Gmail.';
      triggerAuthShake('reset-otp-boxes');
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
      statusEl.textContent = 'New PIN must be 4 numeric digits.';
      triggerAuthShake('reset-new-pin-boxes');
      return;
    }
    if (newPin !== confirmPin) {
      statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
      statusEl.textContent = 'New PIN and Confirm PIN do not match.';
      triggerAuthShake('reset-confirm-pin-boxes');
      return;
    }

    if (verifyBtn) {
      verifyBtn.disabled = true;
      verifyBtn.textContent = '⏳ Verifying OTP...';
    }

    try {
      const res = await API.pushMutation('verifyBuyerResetOtp', { phone, email, otp, newPin });
      const payload = (res && res.result) || res || {};
      if (!res || res.ok === false || payload.ok === false) {
        statusEl.className = 'text-xs font-semibold text-rose-600 min-h-[16px] text-center';
        statusEl.textContent = payload.error || res.error || 'OTP verification failed.';
        triggerAuthShake('reset-otp-boxes');
        return;
      }

      const db = getBuyersDB();
      if (db[phone]) {
        db[phone].pin = newPin;
        if (email) db[phone].email = email;
        setBuyersDB(db);
      }

      setSegmentedCodeValue('reset-otp-boxes', '');
      setSegmentedCodeValue('reset-new-pin-boxes', '');
      setSegmentedCodeValue('reset-confirm-pin-boxes', '');
      document.getElementById('buyer-login-phone').value = phone;
      handleAuthPhoneInput('buyer-login-phone', 'buyer-login-phone-ok');
      if (email) document.getElementById('buyer-login-email').value = email;
      setSegmentedCodeValue('login-pin-boxes', newPin);

      switchBuyerAuthTab('login');
      switchBuyerAuthMode('login');
      document.getElementById('buyer-login-error').className = 'text-xs font-semibold text-emerald-700 min-h-[16px]';
      document.getElementById('buyer-login-error').textContent = '✅ PIN reset! Tap Sign In to continue.';
      showToast('✅ 4-digit PIN reset & synced!', 'success');
    } finally {
      if (verifyBtn) {
        verifyBtn.disabled = false;
        verifyBtn.textContent = '✅ Verify OTP & Save New PIN';
      }
    }
  };

  window.switchBuyerAuthTab = function (tab) {
    buyerAuthTab = tab === 'signup' ? 'signup' : 'login';
    const isSignup = buyerAuthTab === 'signup';
    const bLogin = document.getElementById('btn-auth-tab-login');
    const bSignup = document.getElementById('btn-auth-tab-signup');
    const nameInp = document.getElementById('buyer-login-name');
    const emailWrap = document.getElementById('buyer-signup-email-wrap');
    const subBtn = document.getElementById('btn-buyer-auth-submit');
    const titleEl = document.getElementById('buyer-auth-modal-title');
    const errEl = document.getElementById('buyer-login-error');
    if (bLogin) bLogin.className = !isSignup ? 'py-2 rounded-xl text-xs font-extrabold bg-emerald-800 text-white shadow-sm transition' : 'py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition';
    if (bSignup) bSignup.className = isSignup ? 'py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 shadow-sm transition' : 'py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition';
    if (nameInp) nameInp.classList.toggle('hidden', !isSignup);
    if (emailWrap) emailWrap.classList.toggle('hidden', !isSignup);
    if (titleEl) titleEl.textContent = isSignup ? 'Create your account' : 'Welcome back!';
    if (subBtn) subBtn.textContent = isSignup ? '✨ Create Account →' : 'Sign In →';
    if (errEl) errEl.textContent = '';
    clearSegmentedCodeError('login-pin-boxes');
  };

  window.submitBuyerLogin = async function () {
    const phone = normalizePhone10(document.getElementById('buyer-login-phone').value);
    const name = document.getElementById('buyer-login-name').value.trim();
    const emailInput = String(document.getElementById('buyer-login-email')?.value || '').trim().toLowerCase();
    const pin = syncSegmentedHiddenValue(document.getElementById('login-pin-boxes')) || String(document.getElementById('buyer-login-pin').value || '').trim();
    const err = document.getElementById('buyer-login-error');
    const subBtn = document.getElementById('btn-buyer-auth-submit');
    err.className = 'text-xs font-semibold text-rose-600 min-h-[16px]';

    if (phone.length !== 10) {
      err.textContent = 'Enter a valid 10-digit mobile number.';
      document.getElementById('buyer-login-phone')?.focus();
      return;
    }
    if (!/^[0-9]{4}$/.test(pin)) {
      err.textContent = 'Enter your 4-digit numeric PIN.';
      triggerAuthShake('login-pin-boxes');
      return;
    }

    if (buyerAuthTab === 'signup') {
      if (!name) {
        err.textContent = 'Please enter your Full Name.';
        document.getElementById('buyer-login-name')?.focus();
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput)) {
        err.textContent = 'Valid Email / Gmail address is mandatory for Sign-Up.';
        document.getElementById('buyer-login-email')?.focus();
        return;
      }
    }

    if (subBtn) {
      subBtn.disabled = true;
      subBtn.textContent = buyerAuthTab === 'signup' ? '⏳ Creating Account...' : '⏳ Signing In...';
    }

    try {
      let buyer = null;
      let needsEmailUpdate = false;
      if (API.hasCloudEndpoint()) {
        err.textContent = '';
        const res = await API.pushMutation('buyerLogin', { mode: buyerAuthTab, phone, name, email: emailInput, pin });
        const payload = (res && res.result) || res || {};
        if (!res || res.ok === false || payload.ok === false || !payload.buyer) {
          err.textContent = payload.error || res.error || 'Login failed. Please check details.';
          triggerAuthShake('login-pin-boxes');
          return;
        }
        if (payload.authToken) API.setAuthToken('buyer', payload.authToken);
        buyer = payload.buyer;
        needsEmailUpdate = Boolean(payload.needsEmailUpdate || !buyer.email);
      } else {
        const dbLocal = getBuyersDB();
        if (buyerAuthTab === 'signup' && dbLocal[phone]) {
          err.textContent = 'Account already exists. Please use Sign In tab.';
          return;
        }
        if (buyerAuthTab === 'login' && !dbLocal[phone]) {
          err.textContent = 'Account not found. Please switch to Sign Up tab.';
          return;
        }
        buyer = dbLocal[phone] || { buyerId: buildBuyerId(phone), phone, email: emailInput, name: name || 'Buyer', accountType: 'Public', gstin: '', businessName: '', favorites: [], prefs: { mode: 'Dine-In', payment: 'UPI', address: '', note: '' }, wallet_id: 'WLT-' + phone, main_balance: 0, promo_balance: 0, current_balance: 0, acstatus: 'ACTIVE' };
        needsEmailUpdate = !Boolean(buyer.email);
      }

      const guestFavs = getGuestWishlistIds();
      if (guestFavs.length > 0) {
        const mergedFavs = Array.from(new Set([...(buyer.favorites || []).map(String), ...guestFavs]));
        buyer.favorites = mergedFavs;
        if (API.hasCloudEndpoint()) {
          API.pushMutationBackground('upsertBuyer', { buyer });
        }
      }

      const db = getBuyersDB();
      db[phone] = buyer;
      setBuyersDB(db);
      localStorage.setItem(K.ACTIVE_BUYER, phone);
      sessionStorage.setItem(K.ACTIVE_BUYER, phone);

      setSegmentedCodeValue('login-pin-boxes', '');
      restoreCartStateFromStorage(buyer);
      applyBuyerPrefsToTray(buyer);
      closeModal('modal-buyer-login');
      await API.pullFromCloud('syncBuyer');
      syncBuyerUI();
      showToast(`Welcome, ${buyer.name}!`, 'success');

      if (needsEmailUpdate && !sessionStorage.getItem('d2k_email_prompt_shown_' + phone)) {
        sessionStorage.setItem('d2k_email_prompt_shown_' + phone, '1');
        setTimeout(() => {
          const inp = document.getElementById('legacy-buyer-email-input');
          const eErr = document.getElementById('legacy-buyer-email-err');
          if (inp) inp.value = '';
          if (eErr) eErr.textContent = '';
          openModal('modal-buyer-add-email');
        }, 350);
      }
    } finally {
      if (subBtn) {
        subBtn.disabled = false;
        subBtn.textContent = buyerAuthTab === 'signup' ? '✨ Create Account →' : 'Sign In →';
      }
    }
  };

  function applyBuyerPrefsToTray(buyer) {
    if (!buyer) return;
    document.getElementById('cart-customer-name').value = buyer.name || '';
    document.getElementById('cart-customer-phone').value = buyer.phone || '';
    if (buyer.prefs?.mode) setCartMode(buyer.prefs.mode);
    if (buyer.prefs?.payment) setCartPayment(buyer.prefs.payment);
    if (buyer.prefs?.address) {
      document.getElementById('cart-table-no').value = buyer.prefs.address;
      document.getElementById('cart-delivery-address').value = buyer.prefs.address;
    }
    if (buyer.prefs?.note) document.getElementById('cart-order-note').value = buyer.prefs.note;
  }

  window.toggleFavorite = async function (itemId) {
    const idStr = String(itemId);
    const buyer = getActiveBuyer();
    if (!buyer) {
      const set = new Set(getGuestWishlistIds());
      const added = !set.has(idStr);
      if (added) set.add(idStr);
      else set.delete(idStr);
      saveGuestWishlistIds(Array.from(set));
      renderBuyerMenu();
      showToast(added ? '❤️ Saved to Wishlist' : 'Removed from Wishlist', 'info');
      return;
    }
    const db = getBuyersDB();
    const set = new Set((buyer.favorites || []).map(String));
    const added = !set.has(idStr);
    if (added) set.add(idStr);
    else set.delete(idStr);
    buyer.favorites = Array.from(set);
    db[buyer.phone] = buyer;
    setBuyersDB(db);
    saveGuestWishlistIds(buyer.favorites);
    renderBuyerMenu();
    showToast(added ? '❤️ Saved to Wishlist' : 'Removed from Wishlist', 'info');
    API.pushMutationBackground('upsertBuyer', { buyer });
  };

  let draftB2BState = null;

  window.openB2BGstinPopup = function () {
    const buyer = getActiveBuyer();
    document.getElementById('b2b-popup-error').textContent = '';
    document.getElementById('profile-b2b-gstin-input').value = (draftB2BState ? draftB2BState.gstin : buyer?.gstin) || '';
    document.getElementById('profile-b2b-business-name').value = (draftB2BState ? draftB2BState.businessName : buyer?.businessName) || '';
    openModal('modal-b2b-gstin');
  };

  window.confirmB2BGstinPopupOk = function () {
    const gstin = document.getElementById('profile-b2b-gstin-input').value.trim().toUpperCase();
    const businessName = document.getElementById('profile-b2b-business-name').value.trim();
    const errEl = document.getElementById('b2b-popup-error');

    if (!/^[0-9A-Z]{15}$/.test(gstin)) {
      errEl.textContent = 'Enter a valid 15-character GSTIN number.';
      return;
    }

    draftB2BState = { accountType: 'B2B', gstin, businessName };
    closeModal('modal-b2b-gstin');
    updateProfileAccountBadge({ accountType: 'B2B', gstin, businessName }, true);
    showToast('GSTIN verified (OK). Now click "Save Profile" to save!', 'info');
  };

  window.revertToPublicAccount = function () {
    draftB2BState = { accountType: 'Public', gstin: '', businessName: '' };
    updateProfileAccountBadge(draftB2BState, true);
    showToast('Set to Public. Click "Save Profile" to confirm.', 'info');
  };

  function updateProfileAccountBadge(buyer, isDraft = false) {
    const badge = document.getElementById('profile-account-badge');
    const btn = document.getElementById('btn-toggle-b2b-form');
    const pubBtn = document.getElementById('btn-switch-public');
    const summary = document.getElementById('b2b-status-summary');
    if (!badge || !btn) return;
    if (buyer.accountType === 'B2B') {
      badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-300';
      badge.textContent = `B2B • ${buyer.gstin || ''}${isDraft ? ' (Unsaved)' : ''}`;
      btn.textContent = 'Edit GSTIN';
      if (pubBtn) pubBtn.classList.remove('hidden');
      if (summary) summary.textContent = `B2B GSTIN: ${buyer.gstin || ''}${buyer.businessName ? ` (${buyer.businessName})` : ''}${isDraft ? ' — Click Save Profile below' : ''}`;
    } else {
      badge.className = 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-stone-100 text-stone-700';
      badge.textContent = 'Public';
      btn.textContent = 'Convert to B2B';
      if (pubBtn) pubBtn.classList.add('hidden');
      if (summary) summary.textContent = 'Default is Public. Click Convert to B2B to enter GSTIN.';
    }
  }

  let lastProfileOrdersSig = '';
  let lastProfileOrdersHtml = '';

  function renderProfileOrdersList() {
    const buyer = getActiveBuyer();
    const listEl = document.getElementById('profile-orders-list');
    if (!buyer || !listEl) return;

    renderBuyerProfileWalletCard(buyer);
    document.getElementById('profile-loyalty-banner').innerHTML = renderLoyaltyStampCard(buyer);
    const allStateOrders = API.getState().orders || [];
    const myOrders = getBuyerOrders(buyer);

    const nextSig = myOrders.map(o =>
      `${o.id}|${o.token}|${o.status}|${isOrderBeingVerifiedNow(o.id) ? 'V' : 'I'}|${o.deliveryStage || ''}|${o.deliveryEta || ''}|${Number(o.totalAmount || 0).toFixed(2)}|${o.updatedAt || ''}`
    ).join(';;');

    if (nextSig === lastProfileOrdersSig && listEl.innerHTML.trim() !== '') {
      return;
    }

    if (!myOrders.length && allStateOrders.length > 0 && lastProfileOrdersHtml.trim() !== '') {
      return;
    }

    lastProfileOrdersSig = nextSig;

    listEl.innerHTML = myOrders.length
      ? myOrders.map(o => {
          const winInfo = getAwaitingPaymentWindowInfo(o);
          const effectiveStatus = (winInfo.isAwaiting && winInfo.isExpired) ? 'Cancelled' : o.status;
          const canPayNow = winInfo.isAwaiting && !winInfo.isExpired;
          const canRate = effectiveStatus === 'Completed' || effectiveStatus === 'Delivered';
          const firstItem = (o.items && o.items[0]) || null;
          const amtText = Number(o.totalAmount || 0).toFixed(2);
          return `
            <div class="p-3 rounded-2xl ${canPayNow ? 'bg-amber-50/70 border-amber-300' : 'bg-stone-50 border-stone-200'} border text-xs space-y-2">
              <div class="flex items-center justify-between gap-2 font-bold">
                <span>Token #${o.token} • ${API.escapeHTML(o.date)} ${API.escapeHTML(o.time || '')}</span>
                ${renderStatusPill(effectiveStatus)}
              </div>
              ${canPayNow ? (() => {
                const isVerNow = isOrderBeingVerifiedNow(o.id);
                const payAmtStr = ((o.balancePayable !== undefined && o.balancePayable !== '') ? Number(o.balancePayable) : Number(o.totalAmount || 0)).toFixed(2);
                return isVerNow ? `
                  <div class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-sky-50 border border-sky-300">
                    <div class="text-[11px] font-extrabold text-sky-900 animate-pulse">⏳ Verifying UPI Payment with Cashfree...</div>
                    <span class="px-2 py-0.5 rounded-lg bg-sky-200 text-sky-950 font-mono text-[10px] font-bold">Checking</span>
                  </div>
                ` : `
                  <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-amber-100/90 border border-amber-300">
                    <div class="text-[11px] font-bold text-amber-950">
                      ⏳ Awaiting UPI Payment • <span class="font-mono text-rose-700">${API.escapeHTML(winInfo.remainingLabel)}</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                      <button type="button" onclick="checkOrderPaymentStatusNow('${API.escapeHTML(String(o.id))}')"
                        class="px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-95 text-white text-[11px] font-extrabold shadow-sm transition">
                        🔄 Check Status
                      </button>
                      <button type="button" onclick="payAwaitingOrderFromHistory('${API.escapeHTML(String(o.id))}')"
                        class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-[11px] font-extrabold shadow-sm transition">
                        💳 Pay Now (₹${payAmtStr})
                      </button>
                    </div>
                  </div>
                `;
              })() : ''}
              ${(winInfo.isAwaiting && winInfo.isExpired) ? `
                <div class="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
                  Auto-cancelled: Payment not completed within 6 hours
                </div>
              ` : ''}
              <div class="text-stone-700 font-medium">${API.escapeHTML((o.items || []).map(i => `${i.qty}× ${i.name}`).join(', '))}</div>
              ${renderOrderStepper(effectiveStatus, o)}
              ${renderDeliveryBoyLiveCard(o)}
              <div class="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-stone-200/70">
                <span class="font-mono font-extrabold text-stone-900">₹${amtText}</span>
                <div class="flex items-center gap-1.5 flex-wrap">
                  ${canPayNow ? `<button type="button" onclick="payAwaitingOrderFromHistory('${API.escapeHTML(String(o.id))}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold">💳 Pay ₹${amtText}</button>` : ''}
                  <button type="button" onclick="openBuyerSupportModal('${o.id}', '${o.token}')" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold">🎧 Need Help?</button>
                  <button type="button" onclick="printSpecificOrderTokenPdf('${o.id}')" class="px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[10px] font-bold">🖨️ Print Token PDF</button>
                  <button type="button" onclick="downloadSpecificOrderTokenPdf('${o.id}')" class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold">⬇️ Download PDF</button>
                  <button type="button" onclick="reorderPastOrder('${o.id}')" class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold">↻ Reorder</button>
                </div>
              </div>
              ${canRate && firstItem ? `
                <div class="flex items-center justify-between pt-1 text-[11px]">
                  <span class="text-stone-500">Rate ${API.escapeHTML(firstItem.name)}:</span>
                  <div class="flex gap-1">
                    ${[1, 2, 3, 4, 5].map(stVal => `
                      <button type="button" onclick="submitItemRating('${firstItem.itemId}', ${stVal})" class="hover:scale-125 transition">⭐</button>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')
      : `<div class="text-xs text-stone-400 text-center py-4">No past orders yet for ${API.escapeHTML(buyer.phone)}.</div>`;
    lastProfileOrdersHtml = listEl.innerHTML;
  }

  window.openBuyerProfileModal = function () {
    const buyer = getActiveBuyer();
    if (!buyer) return;
    const resolvedBuyerId = buyer.buyerId || buildBuyerId(buyer.phone);
    document.getElementById('profile-modal-name').textContent = buyer.name;
    document.getElementById('profile-modal-phone').textContent = `📱 ${buyer.phone}`;
    const bidBadge = document.getElementById('profile-buyer-id-badge');
    if (bidBadge) bidBadge.textContent = `ID: ${resolvedBuyerId}`;
    const bidMob = document.getElementById('profile-buyer-id-badge-mobile');
    if (bidMob) bidMob.textContent = resolvedBuyerId;
    document.getElementById('profile-b2b-business-name').value = buyer.businessName || '';
    document.getElementById('profile-b2b-gstin-input').value = buyer.gstin || '';
    draftB2BState = { accountType: buyer.accountType || 'Public', gstin: buyer.gstin || '', businessName: buyer.businessName || '' };
    updateProfileAccountBadge(draftB2BState, false);

    const profEmailEl = document.getElementById('profile-email-input');
    if (profEmailEl) profEmailEl.value = buyer.email || '';
    document.getElementById('profile-pref-mode').value = buyer.prefs?.mode || 'Dine-In';
    document.getElementById('profile-pref-payment').value = (buyer.prefs?.payment === 'Cash' ? 'Cash' : 'UPI');
    document.getElementById('profile-pref-address').value = buyer.prefs?.address || '';
    document.getElementById('profile-pref-note').value = buyer.prefs?.note || '';

    renderProfileOrdersList();
    openModal('modal-buyer-profile');
    autoVerifyAwaitingOrdersInBackground(false);
  };

  window.reorderPastOrder = function (orderId) {
    const order = API.getState().orders.find(o => String(o.id) === String(orderId));
    if (!order) return;
    let added = 0;
    (order.items || []).forEach(oldItem => {
      const targetBaseId = oldItem.baseItemId || String(oldItem.itemId || '').split('::v')[0];
      const vMatch = String(oldItem.itemId || '').match(/::v(\d+)$/);
      if (vMatch) itemVariantIndexMap[String(targetBaseId)] = Number(vMatch[1]);
      for (let q = 0; q < Number(oldItem.qty || 1); q++) {
        addToCart(targetBaseId, true);
        added++;
      }
    });
    if (order.mode) setCartMode(order.mode);
    if (order.paymentMethod) setCartPayment(order.paymentMethod);
    closeModal('modal-buyer-profile');
    renderBuyerMenu();
    renderCart();
    scrollToOrderTray();
    if (added > 0) showToast(`Reordered items from Token #${order.token}!`, 'success');
  };

  window.submitItemRating = async function (itemId, stars) {
    if (!itemId) return;
    await API.pushMutation('rateItem', { itemId, stars });
    renderBuyerMenu();
    showToast(`Thank you! Rated ${stars} ⭐`, 'success');
  };

  window.saveBuyerProfileAll = async function () {
    const buyer = getActiveBuyer();
    if (!buyer) return;
    if (!buyer.buyerId) buyer.buyerId = buildBuyerId(buyer.phone);
    const db = getBuyersDB();
    if (draftB2BState) {
      buyer.accountType = draftB2BState.accountType || 'Public';
      buyer.gstin = buyer.accountType === 'B2B' ? (draftB2BState.gstin || '') : '';
      buyer.businessName = buyer.accountType === 'B2B' ? (draftB2BState.businessName || '') : '';
    }
    const profEmailVal = String(document.getElementById('profile-email-input')?.value || '').trim().toLowerCase();
    if (profEmailVal) buyer.email = profEmailVal;
    buyer.prefs = {
      mode: document.getElementById('profile-pref-mode').value,
      payment: document.getElementById('profile-pref-payment').value,
      address: document.getElementById('profile-pref-address').value.trim(),
      note: document.getElementById('profile-pref-note').value.trim()
    };
    db[buyer.phone] = buyer;
    setBuyersDB(db);
    await API.pushMutation('upsertBuyer', { buyer });
    applyBuyerPrefsToTray(buyer);
    renderBuyerProfileHeader();
    closeModal('modal-buyer-profile');
    showToast('Profile saved & synced!', 'success');
  };

  window.logoutBuyer = function () {
    API.clearAuthToken('buyer');
    localStorage.removeItem(K.ACTIVE_BUYER);
    sessionStorage.removeItem(K.ACTIVE_BUYER);
    localStorage.removeItem(K.PERSONAL_PIN);
    if (selectedDietary === 'Favorites') selectedDietary = 'All';
    lastProfileOrdersSig = '';
    lastProfileOrdersHtml = '';
    restoreCartStateFromStorage(null);
    closeModal('modal-buyer-profile');
    syncBuyerUI();
    showToast('Signed out', 'info');
  };

  function renderStatusPill(status) {
    const map = {
      'Awaiting Payment': 'bg-amber-100 text-amber-900 border border-amber-300',
      'Pending': 'bg-amber-100 text-amber-800',
      'Preparing': 'bg-sky-100 text-sky-800',
      'Ready': 'bg-emerald-100 text-emerald-800',
      'Out for Delivery': 'bg-purple-100 text-purple-800',
      'Delivered': 'bg-emerald-200 text-emerald-900',
      'Completed': 'bg-stone-200 text-stone-800',
      'Cancelled': 'bg-rose-100 text-rose-700',
      'Returned': 'bg-orange-100 text-orange-800'
    };
    return `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${map[status] || 'bg-stone-100'}">${API.escapeHTML(status)}</span>`;
  }

  window.openModal = function (id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
    if (id === 'modal-buyer-profile') setBuyerUrlView('profile');
    else if (id === 'modal-buyer-support') setBuyerUrlView('support');
    else if (id === 'modal-buyer-reel') setBuyerUrlView('reels');
  };
  window.closeModal = function (id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
    if (id === 'modal-buyer-profile' || id === 'modal-buyer-support' || id === 'modal-buyer-reel') {
      setBuyerUrlView('');
    }
    if (id === 'modal-product-gallery') {
      activeQuickViewItemId = '';
      clearProductDeepLinkFromUrl();
      const cafeName = (API.getState().settings.header_cms && API.getState().settings.header_cms.cafeName) || 'DAILY2KART';
      document.title = `${cafeName} — Order Online & Live Token Tracker`;
    }
  };

  function showToast(msg, type = 'info', actionBtn = null) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    const cls = type === 'success' ? 'bg-stone-900 text-white border-emerald-500/50' :
                type === 'error' ? 'bg-rose-700 text-white border-rose-400' :
                'bg-stone-800 text-white border-stone-600';
    el.className = `pointer-events-auto rounded-2xl border px-4 py-3 shadow-xl text-xs font-bold flex items-center justify-between gap-2.5 ${cls}`;
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if (actionBtn && actionBtn.label && typeof actionBtn.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-[11px] font-extrabold shrink-0';
      btn.textContent = actionBtn.label;
      btn.onclick = () => { actionBtn.onClick(); if (el.parentNode) el.remove(); };
      el.appendChild(btn);
    }
    container.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, actionBtn ? 5500 : 3000);
  }

  function syncCloudBuyersIntoLocalDb() {
    const st = API.getState();
    if (!Array.isArray(st.buyers) || !st.buyers.length) return;
    const db = getBuyersDB();
    let changed = false;
    st.buyers.forEach(cb => {
      const p10 = normalizePhone10(cb.phone);
      if (!p10) return;
      const bid = String(cb.buyerId || '').trim() || buildBuyerId(p10);
      const cEmail = String(cb.email || '').trim().toLowerCase();
      if (!db[p10]) {
        db[p10] = {
          buyerId: bid,
          phone: p10,
          email: cEmail,
          name: cb.name || 'Buyer',
          pin: String(cb.pin || ''),
          accountType: cb.accountType || 'Public',
          gstin: cb.gstin || '',
          businessName: cb.businessName || '',
          favorites: Array.isArray(cb.favorites) ? cb.favorites : [],
          prefs: (cb.prefs && typeof cb.prefs === 'object') ? cb.prefs : { mode: 'Dine-In', payment: 'UPI', address: '', note: '' }
        };
        changed = true;
      } else {
        if (db[p10].buyerId !== bid) { db[p10].buyerId = bid; changed = true; }
        if (cEmail && db[p10].email !== cEmail) { db[p10].email = cEmail; changed = true; }
        if (cb.pin && String(cb.pin).trim() && db[p10].pin !== String(cb.pin).trim()) { db[p10].pin = String(cb.pin).trim(); changed = true; }
      }
    });
    if (changed) setBuyersDB(db);
  }


  const seenBuyerStatusTransitions = {};
  function checkBuyerOrderReadyAlerts() {
    try {
      const pinData = JSON.parse(localStorage.getItem(K.PERSONAL_PIN) || 'null');
      const buyer = getActiveBuyer();
      const targetToken = pinData && pinData.token ? String(pinData.token).trim() : '';
      const orders = API.getState().orders || [];
      orders.forEach(o => {
        const isPinned = targetToken && String(o.token) === targetToken;
        const isMine = buyer && normalizePhone10(o.buyerPhone) === normalizePhone10(buyer.phone);
        if (!isPinned && !isMine) return;
        const sig = `${o.status}|${o.deliveryStage || ''}`;
        const prev = seenBuyerStatusTransitions[o.id];
        seenBuyerStatusTransitions[o.id] = sig;
        if (!prev || prev === sig) return;
        if (o.status === 'Ready') {
          showToast(`🔔 Token #${o.token} is READY for pickup!`, 'success');
        } else if (o.status === 'Out for Delivery' || o.deliveryStage === 'Nearby Your Location') {
          showToast(`🛵 Token #${o.token}: ${o.deliveryStage || 'Out for Delivery'}!`, 'info');
        } else if (o.status === 'Delivered') {
          showToast(`✅ Token #${o.token} Delivered! Enjoy your order.`, 'success');
        }
      });
    } catch (_) {}
  }

  function syncBuyerUI() {
    applyBuyerThemeColors(API.getState().settings && API.getState().settings.buyer_theme);
    checkBuyerOrderReadyAlerts();
    syncCloudBuyersIntoLocalDb();
    renderBuyerProfileHeader();
    renderDynamicHeaderAndBanners();
    renderPinnedNoticeBanner();
    renderPersonalPin();
    renderRecentTokenChips();
    renderSignatureCombos();
    renderDietaryFilters();
    renderCategoryTabs();
    renderBuyerMenu();
    syncPaymentMethodsVisibility();
    renderCart();
    renderDynamicFooter();
    renderBuyerHomeFeedsSlot();
    if (!document.getElementById('token-lookup-result').classList.contains('hidden')) {
      lookupToken();
    }
    if (!document.getElementById('modal-buyer-profile').classList.contains('hidden')) {
      renderProfileOrdersList();
    }
    if (activeQuickViewItemId && !document.getElementById('modal-product-gallery').classList.contains('hidden')) {
      renderProductQuickViewModal(activeQuickViewItemId, false);
    }
    if (typeof window.syncBuyerSupportUI === 'function') {
      window.syncBuyerSupportUI();
    }
    renderMobileLiveOrderStrip();
    syncMobileBottomNavBadges();
  }


  let redirectCountdownTimer = null;


  window.retryGatewayCheckoutFromReceipt = async function () {
    if (!lastReceiptOrder) return;
    await launchGatewayCheckoutForOrder(lastReceiptOrder);
  };

  const verifyingOrderIds = new Set();
  const lastAutoVerifyAtByOrder = {};
  let activeUpiPollTimer = null;

  function savePendingGwOrderMeta(meta) {
    try {
      const payload = JSON.stringify({ ...meta, savedAt: Date.now() });
      sessionStorage.setItem('cc_pending_gw_order', payload);
      localStorage.setItem('cc_pending_gw_order_last', payload);
    } catch (_) {}
  }

  function readPendingGwOrderMeta() {
    try {
      const raw = sessionStorage.getItem('cc_pending_gw_order') || localStorage.getItem('cc_pending_gw_order_last') || '{}';
      const obj = JSON.parse(raw) || {};
      if (obj.savedAt && (Date.now() - Number(obj.savedAt)) > 30 * 60 * 1000) {
        clearPendingGwOrderMeta();
        return {};
      }
      return obj;
    } catch (_) { return {}; }
  }

  function clearPendingGwOrderMeta() {
    try {
      sessionStorage.removeItem('cc_pending_gw_order');
      localStorage.removeItem('cc_pending_gw_order_last');
    } catch (_) {}
    if (activeUpiPollTimer) {
      clearInterval(activeUpiPollTimer);
      activeUpiPollTimer = null;
    }
  }

  function isOrderBeingVerifiedNow(orderId) {
    return verifyingOrderIds.has(String(orderId || '').trim());
  }

  async function verifyOrderPaymentWithServer(orderOrId, opts = {}) {
    const orderId = String((typeof orderOrId === 'object' && orderOrId ? orderOrId.id : orderOrId) || '').trim();
    if (!orderId || !API.hasCloudEndpoint()) return { verified: false };
    const st = API.getState();
    const ordObj = (typeof orderOrId === 'object' && orderOrId)
      ? orderOrId
      : (st.orders || []).find(o => String(o.id) === orderId);
    const pendingMeta = readPendingGwOrderMeta();
    const cfOrderId = String(
      opts.cfOrderId ||
      (ordObj && ordObj.cfOrderId) ||
      (pendingMeta && String(pendingMeta.orderId) === orderId ? pendingMeta.cfOrderId : '') ||
      ''
    ).trim();

    if (verifyingOrderIds.has(orderId)) return { verified: false, busy: true };
    verifyingOrderIds.add(orderId);
    lastAutoVerifyAtByOrder[orderId] = Date.now();
    renderProfileOrdersList();

    const maxRetries = Math.max(0, Number(opts.maxRetries || 0));
    const retryDelayMs = Math.max(1200, Number(opts.retryDelayMs || 2200));
    try {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const res = await API.pushMutation('verifyPaymentSession', { orderId, cfOrderId });
        const info = (res && res.result) || res || {};
        if (info && info.verified) {
          clearPendingGwOrderMeta();
          await API.pullFromCloud('syncBuyer');
          syncBuyerUI();
          return { verified: true, info };
        }
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, retryDelayMs));
        } else {
          return { verified: false, info };
        }
      }
    } catch (err) {
      return { verified: false, error: err.message };
    } finally {
      verifyingOrderIds.delete(orderId);
      renderProfileOrdersList();
    }
    return { verified: false };
  }

  function startSmartUpiBackgroundPoller(order, cfOrderId) {
    if (activeUpiPollTimer) {
      clearInterval(activeUpiPollTimer);
      activeUpiPollTimer = null;
    }
    if (!order || !order.id || !cfOrderId) return;
    let ticks = 0;
    activeUpiPollTimer = setInterval(async () => {
      ticks += 1;
      if (ticks > 6) {
        clearInterval(activeUpiPollTimer);
        activeUpiPollTimer = null;
        return;
      }
      const vRes = await verifyOrderPaymentWithServer(order, { cfOrderId, maxRetries: 0 });
      if (vRes && vRes.verified) {
        clearPendingGwOrderMeta();
        closeModal('modal-thank-you-return');
        window.triggerPaymentSuccessRedirect(order.id, order.token || '');
      }
    }, 5000);
  }

  window.checkOrderPaymentStatusNow = async function (orderId) {
    const st = API.getState();
    const ord = (st.orders || []).find(o => String(o.id) === String(orderId));
    if (!ord) {
      showToast('Order not found', 'error');
      return;
    }
    showToast(`⏳ Checking UPI payment status for Token #${ord.token}...`, 'info');
    const vRes = await verifyOrderPaymentWithServer(ord, { maxRetries: 1 });
    if (vRes && vRes.verified) {
      showToast(`✅ Payment Confirmed! Token #${ord.token} is now Placed.`, 'success');
      renderProfileOrdersList();
      renderPersonalPin();
    } else {
      const reason = (vRes && vRes.info && (vRes.info.reason || vRes.info.orderStatus)) || 'Still pending at Cashfree';
      showToast(`Payment not confirmed yet (${reason}). If debited, wait 10s & tap Check Status again.`, 'info');
    }
  };

  async function autoVerifyAwaitingOrdersInBackground(force = false) {
    if (!API.hasCloudEndpoint()) return;
    const pm = readPendingGwOrderMeta();
    const checkedIds = new Set();

    // 1. Check active pending gateway order (works for BOTH Guest & Logged-In Buyers!)
    if (pm && pm.orderId && pm.cfOrderId) {
      const lastAt = Number(lastAutoVerifyAtByOrder[String(pm.orderId)] || 0);
      if (force || (Date.now() - lastAt) >= 10000) {
        checkedIds.add(String(pm.orderId));
        const vRes = await verifyOrderPaymentWithServer(pm.orderId, { cfOrderId: pm.cfOrderId, maxRetries: 0 });
        if (vRes && vRes.verified) {
          closeModal('modal-thank-you-return');
          window.triggerPaymentSuccessRedirect(pm.orderId, pm.token || '');
          return;
        }
      }
    }

    // 2. Check logged-in buyer's awaiting orders from Order History
    const buyer = getActiveBuyer();
    if (!buyer) return;
    const myAwaiting = getBuyerOrders(buyer).filter(o => {
      if (o.status !== 'Awaiting Payment') return false;
      if (checkedIds.has(String(o.id))) return false;
      const w = getAwaitingPaymentWindowInfo(o);
      if (w.isExpired) return false;
      if (!o.cfOrderId) return false;
      const lastAt = Number(lastAutoVerifyAtByOrder[String(o.id)] || 0);
      return force || (Date.now() - lastAt) >= 12000;
    });

    for (let i = 0; i < Math.min(2, myAwaiting.length); i++) {
      const ord = myAwaiting[i];
      const vRes = await verifyOrderPaymentWithServer(ord, { maxRetries: 0 });
      if (vRes && vRes.verified) {
        showToast(`✅ UPI Payment Confirmed for Token #${ord.token}!`, 'success');
      }
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      autoVerifyAwaitingOrdersInBackground(false).catch(() => {});
    }
  });

  window.launchGatewayCheckoutForOrder = async function (order) {
    if (!order) return;
    const st = API.getState();
    const gw = st.settings.payment_gateway_config || {};
    if (!gw.enabled || !gw.provider || gw.provider === 'Direct UPI Only') return;

    const isSandboxCfg = /sandbox|test/i.test(String(gw.mode || ''));
    onGatewayPayLinkOpened(order.id, order.token || '');

    const payBtn = document.getElementById('btn-launch-gw-checkout');
    if (payBtn) {
      payBtn.disabled = true;
      payBtn.textContent = '⏳ Opening Cashfree...';
    }

    try {
      const baseHomeUrl = `${window.location.origin}${window.location.pathname}`;
      const returnUrl = `${baseHomeUrl}?gateway_return=1&payment_status=success&orderId=${encodeURIComponent(order.id)}&token=${encodeURIComponent(order.token || '')}`;

      const sessCacheKey = `d2k_cf_sess_${String(order.id || '').trim()}`;
      let payload = null;

      // 1. FAST PATH: Reuse inline Cashfree session returned by createOrder (0 extra Apps Script calls!)
      if (order.paymentSession && order.paymentSession.ok && order.paymentSession.paymentSessionId) {
        payload = order.paymentSession;
      }

      // 2. SessionStorage cache (for retry clicks within 10 mins)
      if (!payload || !payload.paymentSessionId) {
        try {
          const cachedRaw = sessionStorage.getItem(sessCacheKey);
          if (cachedRaw) {
            const cachedObj = JSON.parse(cachedRaw);
            if (cachedObj && cachedObj.paymentSessionId && (Date.now() - Number(cachedObj.cachedAt || 0)) < 10 * 60 * 1000) {
              payload = cachedObj;
            }
          }
        } catch (_) {}
      }

      // 3. Fallback: createPaymentSession API call (e.g., Pay Now from Order History)
      if (!payload || !payload.paymentSessionId) {
        showCafePourLoader('Opening Cashfree Checkout...', isSandboxCfg ? '🧪 Sandbox Test UPI & QR...' : 'Connecting live UPI & QR...', 0);
        let sessionRes = await API.pushMutation('createPaymentSession', {
          orderId: order.id,
          token: order.token || '',
          amount: (order.balancePayable !== undefined && order.balancePayable !== '') ? Number(order.balancePayable) : Math.max(0, Number((Number(order.totalAmount || 0) - Number(order.walletUsed || 0)).toFixed(2))),
          buyerName: order.buyerName || 'Customer',
          buyerPhone: order.buyerPhone || '',
          paymentMethod: order.paymentMethod || 'UPI',
          returnUrl
        });

        payload = (sessionRes && sessionRes.result) || sessionRes || {};
        if ((!payload || !payload.paymentSessionId) && String(payload.error || '').toLowerCase().includes('lock')) {
          await new Promise(r => setTimeout(r, 800));
          sessionRes = await API.pushMutation('createPaymentSession', {
            orderId: order.id,
            token: order.token || '',
            amount: (order.balancePayable !== undefined && order.balancePayable !== '') ? Number(order.balancePayable) : Math.max(0, Number((Number(order.totalAmount || 0) - Number(order.walletUsed || 0)).toFixed(2))),
            buyerName: order.buyerName || 'Customer',
            buyerPhone: order.buyerPhone || '',
            paymentMethod: order.paymentMethod || 'UPI',
            returnUrl
          });
          payload = (sessionRes && sessionRes.result) || sessionRes || {};
        }
      }

      if (payload && payload.paymentSessionId) {
        try {
          sessionStorage.setItem(sessCacheKey, JSON.stringify({
            paymentSessionId: payload.paymentSessionId,
            cfOrderId: payload.cfOrderId || order.cfOrderId || '',
            env: payload.env || (isSandboxCfg ? 'sandbox' : 'production'),
            cachedAt: Date.now()
          }));
        } catch (_) {}
      }

      const formattedAmt = ((order.balancePayable !== undefined && order.balancePayable !== '') ? Number(order.balancePayable) : Number(order.totalAmount || 0)).toFixed(2);
      if (gw.provider === 'Cashfree' && payload && payload.paymentSessionId && typeof window.Cashfree === 'function') {
        const cfOrdIdVal = String(payload.cfOrderId || order.cfOrderId || '');
        order.cfOrderId = cfOrdIdVal;
        savePendingGwOrderMeta({
          orderId: String(order.id || ''),
          token: String(order.token || ''),
          cfOrderId: cfOrdIdVal
        });

        const sdkMode = (payload.env === 'sandbox' || isSandboxCfg) ? 'sandbox' : 'production';
        const cfInstance = window.Cashfree({ mode: sdkMode });
        if (cfInstance && typeof cfInstance.checkout === 'function') {
          hideCafePourLoader();
          showToast(sdkMode === 'sandbox' ? `🧪 Cashfree SANDBOX ready (₹${formattedAmt})` : `Cashfree UPI & QR ready (₹${formattedAmt})`, 'info');
          const checkoutPromise = cfInstance.checkout({
            paymentSessionId: payload.paymentSessionId,
            redirectTarget: '_modal'
          });

          const handleModalClosedOrDone = async (res) => {
            const hasPaidHint = Boolean(
              (res && res.paymentDetails && res.paymentDetails.paymentMessage) ||
              (res && res.paymentDetails && /^(success|paid|completed)$/i.test(String(res.paymentDetails.paymentStatus || '')))
            );
            showCafePourLoader('Verifying UPI Payment...', 'Confirming live payment status with Cashfree...', 0);
            const vRes = await verifyOrderPaymentWithServer(order, {
              cfOrderId: cfOrdIdVal,
              maxRetries: hasPaidHint ? 2 : 1,
              retryDelayMs: 2200
            });
            hideCafePourLoader();

            if (vRes && vRes.verified) {
              window.triggerPaymentSuccessRedirect(order.id, order.token || '');
              return;
            }
            window.openThankYouReturnPopup(order);
            // Keep polling quietly for 30s (every 5s) in case UPI settlement completes a few seconds later!
            startSmartUpiBackgroundPoller(order, cfOrdIdVal);
          };

          if (checkoutPromise && typeof checkoutPromise.then === 'function') {
            checkoutPromise.then(handleModalClosedOrDone).catch(() => handleModalClosedOrDone(null));
          }
          return;
        }
      }

      hideCafePourLoader();
      showToast(payload.error || 'Could not open same-page Cashfree popup. Tap PAY ONLINE to retry.', 'error');
    } finally {
      hideCafePourLoader();
      if (payBtn) {
        payBtn.disabled = false;
        payBtn.textContent = 'PAY ONLINE →';
      }
    }
  };

  window.onGatewayPayLinkOpened = function (orderId, token) {
    sessionStorage.setItem('cc_pending_gw_order', JSON.stringify({ orderId: String(orderId || ''), token: String(token || '') }));
  };


  window.cancelGatewayPaymentPopup = function (orderId = '', token = '') {
    sessionStorage.removeItem('cc_pending_gw_order');
    closeModal('modal-receipt');
    showToast(`Payment cancelled for Token #${token || orderId || 'Order'}`, 'info');
  };

  window.openOrderHistoryFromRedirect = function () {
    if (redirectCountdownTimer) {
      clearInterval(redirectCountdownTimer);
      redirectCountdownTimer = null;
    }
    const banner = document.getElementById('buyer-payment-success-banner');
    if (banner) banner.classList.add('hidden');
    closeModal('modal-receipt');

    const buyer = getActiveBuyer();
    if (buyer) {
      openBuyerProfileModal();
    } else {
      openBuyerLoginModal();
    }
  };

  let pendingThankYouToken = '';

  window.openThankYouReturnPopup = function (order) {
    closeModal('modal-receipt');
    const tokenVal = String((order && order.token) || lastReceiptToken || '');
    const orderIdVal = String((order && order.id) || (lastReceiptOrder && lastReceiptOrder.id) || '');
    const amtNum = Number((order && order.totalAmount) || (lastReceiptOrder && lastReceiptOrder.totalAmount) || 0);
    pendingThankYouToken = tokenVal;

    if (tokenVal) {
      localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({
        token: tokenVal,
        note: 'Order Saved • Pay anytime via Order History'
      }));
      rememberToken(tokenVal);
      renderPersonalPin();
    }

    const badgeEl = document.getElementById('thank-you-token-badge');
    const oidEl = document.getElementById('thank-you-order-id');
    const amtEl = document.getElementById('thank-you-amount');
    if (badgeEl) badgeEl.textContent = `TOKEN #${tokenVal || '—'}`;
    if (oidEl) oidEl.textContent = orderIdVal || '—';
    if (amtEl) amtEl.textContent = `₹${amtNum.toFixed(2)}`;

    openModal('modal-thank-you-return');
  };

  window.closeThankYouAndGoHome = function () {
    closeModal('modal-thank-you-return');
    const t = pendingThankYouToken;
    pendingThankYouToken = '';
    if (typeof window.redirectToOrderHomeNow === 'function') {
      window.redirectToOrderHomeNow(t);
    }
  };

  window.closeThankYouAndOpenHistory = function () {
    closeModal('modal-thank-you-return');
    const t = pendingThankYouToken;
    pendingThankYouToken = '';
    if (t) {
      localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({
        token: t,
        note: 'Order Saved • Pay anytime via Order History'
      }));
      rememberToken(t);
      renderPersonalPin();
    }
    if (typeof window.openOrderHistoryFromRedirect === 'function') {
      window.openOrderHistoryFromRedirect();
    }
  };

  function populateOrderTokenReceiptView(order) {
    if (!order) return;
    const cashActionsEl = document.getElementById('receipt-cash-actions');
    if (cashActionsEl) cashActionsEl.classList.remove('hidden');
    lastReceiptOrder = order;
    lastReceiptToken = order.token;
    const st = API.getState();
    const cafeName = st.settings.header_cms?.cafeName || 'DAILY2KART';

    const itemsArr = Array.isArray(order.items) ? order.items : [];
    const computedItemsSub = itemsArr.reduce((s, i) => s + (Number(i.price || 0) * Number(i.qty || 0)), 0);
    const subtotalVal = Number(order.subtotal || computedItemsSub || 0);
    const discountVal = Number(order.discountAmount || 0);
    const totalAmtVal = Number(order.totalAmount || 0);

    const dCfg = st.settings.delivery_config || {};
    const freeAboveCfg = Math.max(0, Number(dCfg.freeAboveAmount ?? 299));
    const discountedSubVal = Math.max(0, Number((subtotalVal - discountVal).toFixed(2)));
    let deliveryFeeVal = Number(order.deliveryFee || 0);
    let packagingFeeVal = Number(order.packagingFee || 0);

    if (order.mode === 'Delivery') {
      if (deliveryFeeVal <= 0 && !(freeAboveCfg > 0 && discountedSubVal >= freeAboveCfg)) {
        const impliedDel = Number((totalAmtVal - discountedSubVal - packagingFeeVal).toFixed(2));
        if (impliedDel > 0) deliveryFeeVal = impliedDel;
      }
      if (packagingFeeVal <= 0) {
        const impliedPkg = Number((totalAmtVal - discountedSubVal - deliveryFeeVal).toFixed(2));
        if (impliedPkg > 0) packagingFeeVal = impliedPkg;
      }
    } else if (order.mode === 'Takeaway') {
      if (packagingFeeVal <= 0) {
        const implied = Number((totalAmtVal - discountedSubVal - deliveryFeeVal).toFixed(2));
        if (implied > 0) packagingFeeVal = implied;
      }
    } else {
      packagingFeeVal = 0;
      deliveryFeeVal = 0;
    }

    const showPackagingRow = packagingFeeVal > 0 || order.mode === 'Takeaway' || order.mode === 'Delivery';
    const showDeliveryRow = deliveryFeeVal > 0 || order.mode === 'Delivery';

    document.getElementById('receipt-printable').innerHTML = `
      <div class="text-center border-b border-dashed border-stone-300 pb-3">
        <div class="font-extrabold text-sm">${API.escapeHTML(cafeName)}</div>
        <div class="mt-2 inline-block px-4 py-1.5 rounded-xl bg-stone-900 text-amber-400 font-extrabold text-xl">
          TOKEN #${order.token}
        </div>
      </div>
      <div class="text-[11px] space-y-0.5">
        <div class="flex justify-between"><span>Order ID:</span><strong>${API.escapeHTML(order.id)}</strong></div>
        <div class="flex justify-between"><span>Date/Time:</span><span>${API.escapeHTML(order.date || '')} ${API.escapeHTML(order.time || '')}</span></div>
        <div class="flex justify-between"><span>Customer:</span><strong>${API.escapeHTML(order.buyerName || 'Guest')}</strong></div>
        <div class="flex justify-between"><span>Mode:</span><strong>${API.escapeHTML(order.mode || 'Dine-In')} ${order.tableNo ? `(${API.escapeHTML(order.tableNo)})` : ''}</strong></div>
        <div class="flex justify-between"><span>Status:</span><strong>${API.escapeHTML(order.status || 'Pending')}</strong></div>
      </div>
      <div class="border-y border-dashed border-stone-300 py-2 space-y-1 text-[11px]">
        ${itemsArr.map(i => `<div class="flex justify-between"><span>${i.qty} × ${API.escapeHTML(i.name)}</span><strong>₹${(Number(i.price) * Number(i.qty)).toFixed(2)}</strong></div>`).join('')}
      </div>
      <div class="space-y-1 text-[11px] pb-2 border-b border-dashed border-stone-300">
        <div class="flex justify-between text-stone-600">
          <span>Subtotal:</span>
          <span class="font-bold">₹${subtotalVal.toFixed(2)}</span>
        </div>
        ${discountVal > 0 ? `
          <div class="flex justify-between text-emerald-700">
            <span>Discount${order.couponCode ? ` (${API.escapeHTML(order.couponCode)})` : ''}:</span>
            <span class="font-bold">-₹${discountVal.toFixed(2)}</span>
          </div>
        ` : ''}
        ${showPackagingRow ? `
          <div class="flex justify-between text-stone-700">
            <span>Packaging Charges:</span>
            <span class="font-bold">+₹${packagingFeeVal.toFixed(2)}</span>
          </div>
        ` : ''}
        ${showDeliveryRow ? `
          <div class="flex justify-between text-stone-700">
            <span>Delivery Fee:</span>
            <span class="font-bold">${deliveryFeeVal > 0 ? `+₹${deliveryFeeVal.toFixed(2)}` : '₹0.00 (Free)'}</span>
          </div>
        ` : ''}
      </div>
      <div class="flex justify-between text-sm font-extrabold">
        <span>TOTAL (${API.escapeHTML(order.paymentMethod || 'UPI')})</span>
        <span>₹${totalAmtVal.toFixed(2)}</span>
      </div>
    `;
  }

  window.printOrderTokenPdf = function () {
    if (lastReceiptOrder) populateOrderTokenReceiptView(lastReceiptOrder);
    openModal('modal-receipt');
    setTimeout(() => window.print(), 120);
  };

  window.downloadOrderTokenPdf = function () {
    printOrderTokenPdf();
    showToast('Use "Save as PDF" in print dialog to download Token PDF', 'info');
  };

  window.printSpecificOrderTokenPdf = function (orderId) {
    const order = API.getState().orders.find(o => String(o.id) === String(orderId));
    if (!order) return;
    populateOrderTokenReceiptView(order);
    openModal('modal-receipt');
    setTimeout(() => window.print(), 120);
  };

  window.downloadSpecificOrderTokenPdf = function (orderId) {
    const order = API.getState().orders.find(o => String(o.id) === String(orderId));
    if (!order) return;
    populateOrderTokenReceiptView(order);
    openModal('modal-receipt');
    setTimeout(() => window.print(), 120);
    showToast(`Token #${order.token} PDF ready — choose "Save as PDF"`, 'info');
  };

  window.redirectToOrderHomeNow = function (token = '') {
    if (redirectCountdownTimer) {
      clearInterval(redirectCountdownTimer);
      redirectCountdownTimer = null;
    }
    const banner = document.getElementById('buyer-payment-success-banner');
    if (banner) banner.classList.add('hidden');
    closeModal('modal-receipt');

    if (token) {
      localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({
        token: String(token),
        note: 'Payment Confirmed • Order Active'
      }));
      rememberToken(token);
      const lookupInp = document.getElementById('token-lookup-input');
      if (lookupInp) lookupInp.value = String(token);
      lookupToken();
      renderPersonalPin();
    }

    const cleanUrl = `${window.location.origin}${window.location.pathname}`;
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, cleanUrl);
    }

    const homeSec = document.getElementById('buyer-storefront-section');
    if (homeSec) {
      homeSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  let pendingUpiConfirmedInfo = { orderId: '', token: '', mode: '', amount: 0 };

  window.openUpiOrderConfirmedPopup = function (info = {}) {
    const tokenVal = String(info.token || '').trim();
    const orderIdVal = String(info.orderId || '').trim();
    const modeVal = String(info.mode || 'Dine-In').trim();
    const amtNum = Number(info.amount || 0);
    pendingUpiConfirmedInfo = { orderId: orderIdVal, token: tokenVal, mode: modeVal, amount: amtNum };

    const tBadge = document.getElementById('upi-confirmed-token-badge');
    const oEl = document.getElementById('upi-confirmed-order-id');
    const mEl = document.getElementById('upi-confirmed-mode');
    const aEl = document.getElementById('upi-confirmed-amount');
    if (tBadge) tBadge.textContent = `TOKEN #${tokenVal || '—'}`;
    if (oEl) oEl.textContent = orderIdVal || '—';
    if (mEl) mEl.textContent = modeVal || '—';
    if (aEl) aEl.textContent = `₹${amtNum.toFixed(2)}`;

    openModal('modal-upi-order-confirmed');
    launchOrderConfetti();
  };

  window.closeUpiConfirmedAndGoHome = function () {
    closeModal('modal-upi-order-confirmed');
    const t = pendingUpiConfirmedInfo.token;
    pendingUpiConfirmedInfo = { orderId: '', token: '', mode: '', amount: 0 };
    redirectToOrderHomeNow(t);
  };

  window.closeUpiConfirmedAndOpenHistory = function () {
    closeModal('modal-upi-order-confirmed');
    const t = pendingUpiConfirmedInfo.token;
    if (t) {
      localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({
        token: t,
        note: 'UPI Payment Confirmed • Order Active'
      }));
      rememberToken(t);
      renderPersonalPin();
    }
    pendingUpiConfirmedInfo = { orderId: '', token: '', mode: '', amount: 0 };
    openOrderHistoryFromRedirect();
  };

  window.triggerPaymentSuccessRedirect = function (orderId = '', token = '') {
    let matchedOrder = null;
    if (orderId) {
      matchedOrder = (API.getState().orders || []).find(o => String(o.id) === String(orderId)) || null;
    }
    closeModal('modal-receipt');

    let resolvedToken = String(token || (matchedOrder && matchedOrder.token) || '');
    let resolvedOrderId = String(orderId || (matchedOrder && matchedOrder.id) || '');
    let pendingMeta = {};
    try {
      pendingMeta = JSON.parse(sessionStorage.getItem('cc_pending_gw_order') || '{}') || {};
    } catch (_) {}

    if (!resolvedToken && pendingMeta.token) resolvedToken = String(pendingMeta.token);
    if (!resolvedOrderId && pendingMeta.orderId) resolvedOrderId = String(pendingMeta.orderId);

    if (!matchedOrder && (resolvedOrderId || resolvedToken)) {
      matchedOrder = (API.getState().orders || []).find(o =>
        (resolvedOrderId && String(o.id) === resolvedOrderId) ||
        (resolvedToken && String(o.token) === resolvedToken)
      ) || null;
      if (matchedOrder && !resolvedToken && matchedOrder.token) resolvedToken = String(matchedOrder.token);
      if (matchedOrder && !resolvedOrderId && matchedOrder.id) resolvedOrderId = String(matchedOrder.id);
    }

    if (resolvedToken) {
      localStorage.setItem(K.PERSONAL_PIN, JSON.stringify({
        token: resolvedToken,
        note: 'Payment Successful • Tracking Order'
      }));
      rememberToken(resolvedToken);
      const lookupInp = document.getElementById('token-lookup-input');
      if (lookupInp) lookupInp.value = resolvedToken;
      lookupToken();
      renderPersonalPin();
    }

    sessionStorage.removeItem('cc_pending_gw_order');

    const isUpiOrder = Boolean(
      (matchedOrder && String(matchedOrder.paymentMethod || 'UPI').toUpperCase() === 'UPI') ||
      (lastReceiptOrder && String(lastReceiptOrder.id) === resolvedOrderId && String(lastReceiptOrder.paymentMethod || 'UPI').toUpperCase() === 'UPI') ||
      !matchedOrder
    );

    if (isUpiOrder) {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, cleanUrl);
      }
      const modeVal = (matchedOrder && matchedOrder.mode) || (lastReceiptOrder && lastReceiptOrder.mode) || cartMode || 'Dine-In';
      const amtVal = Number((matchedOrder && matchedOrder.totalAmount) ?? (lastReceiptOrder && lastReceiptOrder.totalAmount) ?? 0);
      openUpiOrderConfirmedPopup({
        orderId: resolvedOrderId,
        token: resolvedToken,
        mode: modeVal,
        amount: amtVal
      });
      return;
    }

    let secs = 4;
    const banner = document.getElementById('buyer-payment-success-banner');
    if (!banner) {
      redirectToOrderHomeNow(resolvedToken);
      return;
    }

    const paintBanner = () => {
      banner.className = 'bg-emerald-600 text-white border-b border-emerald-700 shadow-md';
      banner.innerHTML = `
        <div class="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="px-2.5 py-1 rounded-lg bg-white/20 text-xs font-extrabold shrink-0">✅ Payment Successful</span>
            <p class="text-xs sm:text-sm font-bold truncate">
              ${resolvedToken ? `Token #${API.escapeHTML(resolvedToken)} tracked • ` : ''}Redirecting to Order / Home in <strong>${secs}s</strong>...
            </p>
          </div>
          <button type="button" onclick="openOrderHistoryFromRedirect()" class="px-3.5 py-1.5 rounded-xl bg-white text-emerald-900 hover:bg-emerald-50 text-xs font-extrabold shadow-sm shrink-0">
            Open Order History Now →
          </button>
        </div>
      `;
    };

    paintBanner();
    if (redirectCountdownTimer) clearInterval(redirectCountdownTimer);
    redirectCountdownTimer = setInterval(() => {
      secs -= 1;
      if (secs <= 0) {
        redirectToOrderHomeNow(resolvedToken);
      } else {
        paintBanner();
      }
    }, 1000);
  };

  async function checkGatewayReturnParamsOnLoad() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      const status = String(params.get('payment_status') || params.get('status') || '').toLowerCase();
      const gwReturn = params.get('gateway_return') === '1' || status === 'success' || status === 'paid' || status === 'completed';
      if (gwReturn) {
        const orderId = params.get('orderId') || params.get('order_id') || '';
        const token = params.get('token') || '';
        const cfOrderId = params.get('cf_order_id') || '';
        showCafePourLoader('Verifying UPI Payment...', 'Confirming payment status with Cashfree...', 0);
        const vRes = await verifyOrderPaymentWithServer(orderId, { cfOrderId, maxRetries: 2 });
        hideCafePourLoader();
        if (vRes && vRes.verified) {
          triggerPaymentSuccessRedirect(orderId, token);
        } else {
          const ord = (API.getState().orders || []).find(o => String(o.id) === String(orderId)) || { id: orderId, token, totalAmount: 0 };
          openThankYouReturnPopup(ord);
        }
      }
    } catch (_) {
      hideCafePourLoader();
    }
  }


  // ==========================================================================
  // V6.20.98: CLICKABLE BANNERS, URL DEEP-LINKING, SHARE LINKS & WALLET UI
  // ==========================================================================
  window.pauseBannerAutoSlide = function (paused) {
    bannerHoverPaused = Boolean(paused);
    if (bannerHoverPaused && bannerAutoTimer) {
      clearInterval(bannerAutoTimer);
      bannerAutoTimer = null;
    } else if (!bannerHoverPaused) {
      renderDynamicHeaderAndBanners();
    }
  };

  function autoApplyCouponByCode(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return;
    const inp = document.getElementById('cart-coupon-input');
    if (inp) inp.value = code;
    applyCouponCode();
  }

  window.handleBannerSlideClick = function (slideIdx) {
    const h = API.getState().settings.header_cms || {};
    const activeBanners = (h.banners || []).filter(b => b.active !== false && (b.title || b.imageUrl));
    const slide = activeBanners[slideIdx];
    if (!slide || !slide.linkType || slide.linkType === 'none' || !slide.linkTarget) return;

    const lType = String(slide.linkType).trim();
    const target = String(slide.linkTarget).trim();

    if (lType === 'category') {
      activateDeepLinkCategory(target);
      if (slide.couponCode) autoApplyCouponByCode(slide.couponCode);
    } else if (lType === 'item') {
      activateDeepLinkItem(target, true);
      if (slide.couponCode) autoApplyCouponByCode(slide.couponCode);
    } else if (lType === 'combo') {
      addSignatureCombo(target);
      if (slide.couponCode) autoApplyCouponByCode(slide.couponCode);
      scrollToOrderTray();
    } else if (lType === 'url' && /^https?:\/\//i.test(target)) {
      window.open(target, '_blank', 'noopener');
    }
  };

  function activateDeepLinkCategory(catId) {
    const st = API.getState();
    const cat = (st.categories || []).find(c => String(c.id).trim() === String(catId).trim());
    if (!cat || cat.visible === false) {
      showToast('This category is currently unavailable.', 'info');
      return false;
    }
    setCategoryFilter(cat.id);
    const menuSec = document.getElementById('buyer-storefront-section');
    if (menuSec) menuSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  function findItemCardElement(itemId) {
    const cards = document.querySelectorAll('[data-item-card-id]');
    for (let i = 0; i < cards.length; i++) {
      if (String(cards[i].getAttribute('data-item-card-id')) === String(itemId)) return cards[i];
    }
    return null;
  }

  function activateDeepLinkItem(itemId, addToTrayNow) {
    const st = API.getState();
    const item = (st.items || []).find(i => String(i.id).trim() === String(itemId).trim());
    if (!item) return false;
    const cat = (st.categories || []).find(c => String(c.id) === String(item.categoryId));
    if (cat && cat.visible === false) {
      showToast('This offer/item is currently unavailable.', 'info');
      return true;
    }

    selectedCategory = item.categoryId || 'all';
    selectedDietary = 'All';
    renderCategoryTabs();
    renderDietaryFilters();
    renderBuyerMenu();

    if (addToTrayNow && item.stock !== 'sold_out') {
      addToCart(item.id);
      pulseMobileFloatingTrayBar();
      showToast(`Added "${item.name}" to your tray!`, 'success');
    }

    setTimeout(() => {
      const card = findItemCardElement(item.id);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.add('ring-4', 'ring-amber-400');
        setTimeout(() => card.classList.remove('ring-4', 'ring-amber-400'), 2800);
      }
      // Open Full Product Quick-View Modal for ALL items (Photos, Emoji-only, AND Sold-Out with Similar Items!)
      if (!addToTrayNow) {
        openProductGalleryModal(item.id);
      }
    }, 120);
    return true;
  }

  function applyBuyerDeepLinkParams(isPostCloudSync = false) {
    if (pendingDeepLinkProcessed) return;
    try {
      const params = new URLSearchParams(window.location.search || '');
      const catP = String(params.get('cat') || '').trim();
      const itemP = String(params.get('item') || params.get('product') || '').trim();
      const comboP = String(params.get('combo') || '').trim();
      const couponP = String(params.get('coupon') || '').trim();
      const addFlag = params.get('add') === '1' || params.get('add') === 'true';
      if (!catP && !itemP && !comboP && !couponP) {
        pendingDeepLinkProcessed = true;
        return;
      }

      const st = API.getState();
      if (itemP) {
        const exists = (st.items || []).some(i => String(i.id).trim() === itemP);
        if (!exists && !isPostCloudSync) return; // Wait for fresh cloud sync!
        pendingDeepLinkProcessed = true;
        if (!exists) showToast('Linked product is no longer available.', 'info');
        else activateDeepLinkItem(itemP, addFlag);
      } else if (comboP) {
        const exists = (st.settings?.signature_pairings || []).some(p => String(p.id).trim() === comboP);
        if (!exists && !isPostCloudSync) return;
        pendingDeepLinkProcessed = true;
        if (!exists) showToast('This combo offer is no longer active.', 'info');
        else { addSignatureCombo(comboP); scrollToOrderTray(); }
      } else if (catP) {
        const exists = (st.categories || []).some(c => String(c.id).trim() === catP);
        if (!exists && !isPostCloudSync) return;
        pendingDeepLinkProcessed = true;
        activateDeepLinkCategory(catP);
      } else {
        pendingDeepLinkProcessed = true;
      }

      if (couponP) autoApplyCouponByCode(couponP);
    } catch (_) {}
  }

  window.copyBuyerItemShareLink = async function (itemId, itemName, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const item = API.getState().items.find(i => String(i.id) === String(itemId));
    const p = item
      ? buildBuyerSharePayload(item)
      : {
          displayName: itemName || 'Item',
          url: `${window.location.origin}/?item=${encodeURIComponent(itemId)}`,
          shareText: `🍽️ ${itemName || 'Item'} — DAILY2KART par order karein:\n${window.location.origin}/?item=${encodeURIComponent(itemId)}`
        };

    const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    if (isMobileDevice && navigator.share) {
      try {
        await navigator.share({ title: p.displayName, text: p.shareText, url: p.url });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(p.url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = p.url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`📋 Link copied for ${p.displayName}!`, 'success', {
        label: '💬 WhatsApp',
        onClick: () => window.open(`https://wa.me/?text=${encodeURIComponent(p.shareText)}`, '_blank', 'noopener')
      });
    } catch (_) {
      window.open(`https://wa.me/?text=${encodeURIComponent(p.shareText)}`, '_blank', 'noopener');
    }
  };

  window.toggleUseWalletBalance = function () {
    const chk = document.getElementById('cart-use-wallet-chk');
    useWalletBalance = Boolean(chk && chk.checked);
    renderCart();
  };

  window.toggleBuyerPassbookList = function () {
    const el = document.getElementById('profile-wallet-passbook');
    if (el) el.classList.toggle('hidden');
  };

  function renderBuyerProfileWalletCard(buyer) {
    const card = document.getElementById('profile-wallet-card');
    if (!card || !buyer) return;
    const totalB = Number(buyer.current_balance || 0);
    const mainB = Number(buyer.main_balance || 0);
    const promoB = Number(buyer.promo_balance || 0);
    const isFrozen = String(buyer.acstatus || 'ACTIVE').toUpperCase() === 'FROZEN';
    const wId = buyer.wallet_id || ('WLT-' + normalizePhone10(buyer.phone));
    const txns = (API.getState().walletTransactions || []).filter(t =>
      String(t.buyerId || '') === String(buyer.buyerId || '') || String(t.wallet_id || '') === String(wId)
    );

    card.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <div>
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-900">💰 DAILY2KART Store Wallet</div>
          <div class="text-xl font-mono font-extrabold text-emerald-800 mt-0.5">₹${totalB.toFixed(2)}</div>
          <div class="text-[10px] font-mono text-stone-500">${API.escapeHTML(wId)} • Closed-Loop Credit</div>
        </div>
        <div class="text-right space-y-1">
          <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isFrozen ? 'bg-rose-100 text-rose-800' : 'bg-emerald-600 text-white'}">${isFrozen ? '❄️ FROZEN' : '✅ ACTIVE'}</span>
          <div>
            <button type="button" onclick="toggleBuyerPassbookList()" class="text-[11px] font-extrabold text-emerald-800 underline">📜 Passbook (${txns.length})</button>
          </div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2 pt-1.5 border-t border-emerald-200/80 text-[11px]">
        <div class="bg-white rounded-xl p-2 border border-emerald-200/70">
          <div class="text-[9px] font-bold uppercase text-stone-400">Refund / Main Balance</div>
          <div class="font-mono font-extrabold text-stone-900">₹${mainB.toFixed(2)}</div>
        </div>
        <div class="bg-white rounded-xl p-2 border border-amber-200/70">
          <div class="text-[9px] font-bold uppercase text-amber-700">Promo Cashback (30d)</div>
          <div class="font-mono font-extrabold text-amber-800">₹${promoB.toFixed(2)}</div>
        </div>
      </div>
      <div id="profile-wallet-passbook" class="hidden pt-2 border-t border-emerald-200 space-y-1.5 max-h-44 overflow-y-auto">
        ${txns.length ? txns.slice(0, 25).map(t => {
          const isCr = String(t.txn_type || '').toUpperCase() === 'CREDIT';
          return `
            <div class="p-2 rounded-xl bg-white border border-stone-200 flex items-center justify-between gap-2 text-[11px]">
              <div class="min-w-0">
                <div class="font-bold text-stone-900 truncate">${API.escapeHTML(t.source_type || '')} ${t.reference_id ? `• ${API.escapeHTML(t.reference_id)}` : ''}</div>
                <div class="text-[10px] text-stone-500 truncate">${API.escapeHTML(t.note || '')} ${t.expires_at ? `(Exp: ${API.escapeHTML(t.expires_at)})` : ''}</div>
              </div>
              <div class="text-right font-mono shrink-0">
                <div class="font-extrabold ${isCr ? 'text-emerald-700' : 'text-rose-700'}">${isCr ? '+' : '-'}₹${Number(t.amount || 0).toFixed(2)}</div>
                <div class="text-[9px] text-stone-400">Bal ₹${Number(t.balance_after || 0).toFixed(2)}</div>
              </div>
            </div>
          `;
        }).join('') : `<div class="text-center text-[11px] text-stone-400 py-2">No wallet transactions yet.</div>`}
      </div>
    `;
  }

  window.saveLegacyBuyerEmailAction = async function () {
    const email = String(document.getElementById('legacy-buyer-email-input')?.value || '').trim().toLowerCase();
    const errEl = document.getElementById('legacy-buyer-email-err');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      if (errEl) errEl.textContent = 'Enter a valid Email / Gmail address (e.g. name@gmail.com).';
      return;
    }
    const buyer = getActiveBuyer();
    if (!buyer) { closeModal('modal-buyer-add-email'); return; }
    buyer.email = email;
    const db = getBuyersDB();
    db[buyer.phone] = buyer;
    setBuyersDB(db);
    await API.pushMutation('upsertBuyer', { buyer });
    closeModal('modal-buyer-add-email');
    showToast('✅ Email saved! OTP PIN reset & Order emails enabled.', 'success');
  };


  // ==========================================================================
  // V6.20.98: BLINKIT / ZEPTO MOBILE APP NAVIGATION, SHEETS, SEARCH, SKELETON & PWA
  // ==========================================================================
  let buyerSearchDebounceTimer = null;
  let activeMobileNavTab = 'home';
  let deferredPwaPrompt = null;
  let buyerInitialCloudLoaded = false;

  function pushMobileSheetHistoryState(sheetKey) {
    try {
      if (window.innerWidth < 1024 && window.history && window.history.pushState) {
        if (!window.history.state || window.history.state.d2kSheet !== sheetKey) {
          window.history.pushState({ d2kSheet: sheetKey }, '');
        }
      }
    } catch (_) {}
  }

  window.addEventListener('popstate', () => {
    // Hardware Android Back button closes open sheets/modals cleanly instead of exiting site
    const trayPanel = document.getElementById('buyer-order-tray-panel');
    if (trayPanel && trayPanel.classList.contains('d2k-tray-open')) {
      closeMobileCheckoutSheet();
      return;
    }
    const closableModals = ['modal-product-gallery', 'modal-mobile-categories', 'modal-mobile-offers', 'modal-buyer-profile', 'modal-buyer-support', 'modal-buyer-guest-profile', 'modal-buyer-login'];
    for (let i = 0; i < closableModals.length; i++) {
      const el = document.getElementById(closableModals[i]);
      if (el && !el.classList.contains('hidden')) {
        closeModal(closableModals[i]);
        return;
      }
    }
  });

  window.handleBuyerSearchInput = function () {
    const inp = document.getElementById('buyer-search-input');
    const clr = document.getElementById('buyer-search-clear-btn');
    const hasVal = Boolean(inp && inp.value.trim());
    if (clr) clr.classList.toggle('hidden', !hasVal);
    if (buyerSearchDebounceTimer) clearTimeout(buyerSearchDebounceTimer);
    buyerSearchDebounceTimer = setTimeout(() => {
      renderBuyerMenu();
    }, 150);
  };

  window.clearBuyerSearchInput = function () {
    const inp = document.getElementById('buyer-search-input');
    const clr = document.getElementById('buyer-search-clear-btn');
    if (inp) { inp.value = ''; inp.focus(); }
    if (clr) clr.classList.add('hidden');
    renderBuyerMenu();
  };

  function renderBuyerMenuSkeleton() {
    const grid = document.getElementById('buyer-menu-grid');
    if (!grid) return;
    grid.innerHTML = Array.from({ length: 6 }, () => `
      <div class="bg-white rounded-2xl border border-stone-200 p-3 space-y-2.5">
        <div class="w-full aspect-[4/3] rounded-xl d2k-skeleton"></div>
        <div class="h-3.5 w-3/4 rounded d2k-skeleton"></div>
        <div class="h-3 w-full rounded d2k-skeleton"></div>
        <div class="flex items-center justify-between pt-2">
          <div class="h-4 w-12 rounded d2k-skeleton"></div>
          <div class="h-7 w-16 rounded-xl d2k-skeleton"></div>
        </div>
      </div>
    `).join('');
  }

  function triggerMenuFadeTransition() {
    const grid = document.getElementById('buyer-menu-grid');
    if (!grid) return;
    grid.classList.remove('d2k-tab-fade-in');
    void grid.offsetWidth;
    grid.classList.add('d2k-tab-fade-in');
  }

  function setActiveMobileBottomNav(tab) {
    activeMobileNavTab = tab;
    ['home', 'categories', 'orders', 'offers', 'profile'].forEach(t => {
      const btn = document.getElementById(`bnav-${t}`);
      if (!btn) return;
      btn.className = t === tab
        ? 'd2k-bnav-btn relative flex flex-col items-center justify-center gap-0.5 text-emerald-700 font-extrabold'
        : 'd2k-bnav-btn relative flex flex-col items-center justify-center gap-0.5 text-stone-500 font-semibold';
    });
  }

  function syncMobileBottomNavBadges() {
    const buyer = getActiveBuyer();
    const wPill = document.getElementById('bnav-wallet-pill');
    if (wPill) {
      const bal = buyer ? Number(buyer.current_balance || 0) : 0;
      if (bal > 0) {
        wPill.textContent = `₹${bal.toFixed(0)}`;
        wPill.classList.remove('hidden');
      } else {
        wPill.classList.add('hidden');
      }
    }
    const oDot = document.getElementById('bnav-orders-dot');
    if (oDot) {
      const activeOrd = findLatestActiveBuyerOrder();
      oDot.classList.toggle('hidden', !activeOrd);
    }
  }

  function findLatestActiveBuyerOrder() {
    const st = API.getState();
    const activeStatuses = ['Pending', 'Preparing', 'Ready', 'Out for Delivery'];
    const buyer = getActiveBuyer();
    if (buyer) {
      const mine = getBuyerOrders(buyer).find(o => activeStatuses.includes(o.status));
      if (mine) return mine;
    }
    try {
      const pinData = JSON.parse(localStorage.getItem(K.PERSONAL_PIN) || 'null');
      if (pinData && pinData.token) {
        const ord = (st.orders || []).find(o => String(o.token) === String(pinData.token))
          || (st.publicOrderStatus || []).find(o => String(o.token) === String(pinData.token));
        if (ord && activeStatuses.includes(ord.status)) return ord;
      }
    } catch (_) {}
    return null;
  }

  function renderMobileLiveOrderStrip() {
    const strip = document.getElementById('mobile-live-order-strip');
    if (!strip) return;
    const ord = findLatestActiveBuyerOrder();
    if (!ord) {
      strip.classList.add('hidden');
      return;
    }
    const stageTxt = ord.mode === 'Delivery' && ord.deliveryStage ? ord.deliveryStage : ord.status;
    strip.classList.remove('hidden');
    strip.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <span class="w-2.5 h-2.5 rounded-full bg-amber-300 animate-pulse shrink-0"></span>
        <div class="min-w-0">
          <div class="text-xs font-extrabold truncate">🔥 Live Token #${API.escapeHTML(String(ord.token))} • ${API.escapeHTML(stageTxt)}</div>
          <div class="text-[10px] text-emerald-100 truncate">${ord.deliveryEta ? `ETA: ${API.escapeHTML(ord.deliveryEta)}` : 'Auto-updating every 3s'}</div>
        </div>
      </div>
      <button type="button" onclick="quickTrackToken(${Number(ord.token)}); document.getElementById('token-lookup-input')?.scrollIntoView({behavior:'smooth', block:'center'})"
        class="px-3 py-1.5 rounded-xl bg-white text-emerald-900 text-[11px] font-extrabold shadow-sm shrink-0">
        Track →
      </button>
    `;
  }

  window.openMobileCategoriesSheet = function () {
    const st = API.getState();
    const cats = (st.categories || []).filter(c => c.visible !== false).sort((a, b) => Number(a.order) - Number(b.order));
    const items = st.items || [];
    const grid = document.getElementById('mobile-categories-sheet-grid');
    if (grid) {
      const totalVisibleItems = items.filter(i => cats.some(c => String(c.id) === String(i.categoryId))).length;
      grid.innerHTML = `
        <button type="button" onclick="pickMobileCategoryFromSheet('all')"
          class="p-3 rounded-2xl border text-left transition flex items-center gap-2.5 ${selectedCategory === 'all' ? 'bg-amber-600 text-white border-amber-700 shadow-md' : 'bg-amber-50/70 hover:bg-amber-100 border-amber-200 text-stone-900'}">
          <span class="text-2xl">🍽️</span>
          <div class="min-w-0">
            <div class="text-xs font-extrabold truncate">All Items</div>
            <div class="text-[10px] opacity-80 font-mono">${totalVisibleItems} items</div>
          </div>
        </button>
      ` + cats.map(c => {
        const cnt = items.filter(i => String(i.categoryId) === String(c.id)).length;
        const active = String(selectedCategory) === String(c.id);
        return `
          <button type="button" onclick="pickMobileCategoryFromSheet('${API.escapeHTML(String(c.id))}')"
            class="p-3 rounded-2xl border text-left transition flex items-center gap-2.5 ${active ? 'bg-amber-600 text-white border-amber-700 shadow-md' : 'bg-stone-50 hover:bg-amber-50 border-stone-200 text-stone-900'}">
            <span class="text-2xl">${API.escapeHTML(c.emoji || '🍽️')}</span>
            <div class="min-w-0">
              <div class="text-xs font-extrabold truncate">${API.escapeHTML(c.name)}</div>
              <div class="text-[10px] opacity-75 font-mono">${cnt} item${cnt === 1 ? '' : 's'}</div>
            </div>
          </button>
        `;
      }).join('');
    }
    pushMobileSheetHistoryState('categories');
    openModal('modal-mobile-categories');
  };

  window.pickMobileCategoryFromSheet = function (catId) {
    closeModal('modal-mobile-categories');
    setCategoryFilter(catId);
    triggerMenuFadeTransition();
    setActiveMobileBottomNav('home');
    const sec = document.getElementById('buyer-sticky-search-bar') || document.getElementById('buyer-storefront-section');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  window.applyOfferCouponFromSheet = function (code) {
    closeModal('modal-mobile-offers');
    autoApplyCouponByCode(code);
    if (cart.length > 0) openMobileCheckoutSheet();
    else showToast(`🎟️ Code ${code} ready — add items to your tray!`, 'success');
  };

  window.addComboFromOffersSheet = function (pairId) {
    closeModal('modal-mobile-offers');
    addSignatureCombo(pairId);
    pulseMobileFloatingTrayBar();
  };

  window.openMobileOffersSheet = function () {
    const st = API.getState();
    const coupons = (st.settings.coupons || []).filter(c => c && c.active !== false);
    const pairings = (st.settings.signature_pairings || []).filter(p => p && p.active !== false && Array.isArray(p.itemIds) && p.itemIds.length >= 2);
    const items = st.items || [];
    const body = document.getElementById('mobile-offers-sheet-body');
    if (body) {
      body.innerHTML = `
        <div class="space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">🎟️ Active Promo Coupons (1-Tap Apply)</div>
          ${coupons.length ? coupons.map(c => `
            <div class="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200 flex items-center justify-between gap-2">
              <div>
                <div class="font-mono font-extrabold text-sm text-emerald-950">${API.escapeHTML(c.code)}</div>
                <div class="text-[11px] text-emerald-800 font-semibold">${c.type === 'percent' ? `${c.value}% Instant Discount` : `Flat ₹${c.value} OFF`}</div>
              </div>
              <button type="button" onclick="applyOfferCouponFromSheet('${API.escapeHTML(String(c.code))}')"
                class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">Apply</button>
            </div>
          `).join('') : `<div class="text-xs text-stone-400">No active promo codes right now.</div>`}
        </div>

        <div class="space-y-2 pt-2 border-t border-stone-100">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-900">⚡ Chef's Signature Combos (1-Tap Add)</div>
          ${pairings.length ? pairings.map(p => {
            const resolved = p.itemIds.map(id => items.find(i => String(i.id) === String(id))).filter(Boolean);
            const regSum = resolved.reduce((s, i) => s + Number(i.price || 0), 0);
            const finalP = (Number(p.comboPrice || 0) > 0 && Number(p.comboPrice) < regSum) ? Number(p.comboPrice) : regSum;
            const save = Math.max(0, regSum - finalP);
            const out = resolved.some(i => i.stock === 'sold_out');
            return `
              <div class="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-extrabold text-xs text-stone-900 truncate">${API.escapeHTML(p.title)}</div>
                  <div class="text-[11px] font-mono text-amber-900 font-bold">₹${finalP} ${save > 0 ? `<span class="text-emerald-700">(Save ₹${save})</span>` : ''}</div>
                </div>
                <button type="button" ${out ? 'disabled' : ''} onclick="addComboFromOffersSheet('${API.escapeHTML(String(p.id))}')"
                  class="px-3.5 py-1.5 rounded-xl ${out ? 'bg-stone-200 text-stone-400' : 'bg-amber-600 hover:bg-amber-700 text-white'} text-xs font-extrabold shrink-0">
                  ${out ? 'Sold Out' : '+ Add'}
                </button>
              </div>
            `;
          }).join('') : `<div class="text-xs text-stone-400">No combo deals active right now.</div>`}
        </div>
      `;
    }
    pushMobileSheetHistoryState('offers');
    openModal('modal-mobile-offers');
  };

  window.handleMobileNavTab = function (tab) {
    closeMobileCheckoutSheet();
    setActiveMobileBottomNav(tab);
    if (tab === 'home') {
      selectedCategory = 'all';
      selectedDietary = 'All';
      renderCategoryTabs();
      renderDietaryFilters();
      renderBuyerMenu();
      triggerMenuFadeTransition();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (tab === 'categories') {
      openMobileCategoriesSheet();
    } else if (tab === 'orders') {
      const buyer = getActiveBuyer();
      if (buyer) {
        openBuyerProfileModal();
        setTimeout(() => {
          document.getElementById('profile-orders-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      } else {
        const tkInp = document.getElementById('token-lookup-input');
        if (tkInp) {
          tkInp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => tkInp.focus(), 250);
        }
      }
    } else if (tab === 'offers') {
      openMobileOffersSheet();
    } else if (tab === 'profile') {
      const buyer = getActiveBuyer();
      if (buyer) openBuyerProfileModal();
      else {
        pushMobileSheetHistoryState('guest-profile');
        openModal('modal-buyer-guest-profile');
      }
    }
  };

  // Mobile Android Keyboard Guard: hide fixed bottom nav & floating cart while typing inside inputs
  document.addEventListener('focusin', (e) => {
    if (window.innerWidth >= 1024) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      document.body.classList.add('d2k-kbd-open');
    }
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        document.body.classList.remove('d2k-kbd-open');
      }
    }, 120);
  });

  // PWA Add-to-Home-Screen Setup (Chrome/Android native prompt + iOS Safari helper)
  function showPwaInstallBannerIfEligible(isIosHint = false) {
    try {
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      if (isStandalone) return;
      const dismissedAt = Number(localStorage.getItem('d2k_pwa_dismissed_at') || 0);
      if (dismissedAt && (Date.now() - dismissedAt) < 7 * 24 * 60 * 60 * 1000) return;
      const bnr = document.getElementById('pwa-install-banner');
      const sub = document.getElementById('pwa-install-sub');
      if (!bnr) return;
      if (isIosHint && sub) {
        sub.textContent = 'Tap Share (⬆️) → "Add to Home Screen" for app icon';
      }
      bnr.classList.remove('hidden');
    } catch (_) {}
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    showPwaInstallBannerIfEligible(false);
  });

  window.triggerPwaInstallPrompt = async function () {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      try {
        const choice = await deferredPwaPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          document.getElementById('pwa-install-banner')?.classList.add('hidden');
          showToast('📲 DAILY2KART App installed on your Home Screen!', 'success');
        }
      } catch (_) {}
      deferredPwaPrompt = null;
    } else {
      showToast('In browser menu (⋮ or Share ⬆️), tap "Add to Home Screen"!', 'info');
    }
  };

  window.dismissPwaInstallBanner = function () {
    try { localStorage.setItem('d2k_pwa_dismissed_at', String(Date.now())); } catch (_) {}
    document.getElementById('pwa-install-banner')?.classList.add('hidden');
  };

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
      const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if (isIos) showPwaInstallBannerIfEligible(true);
    });
  }

  window.addEventListener('scroll', () => {
    const topBtn = document.getElementById('btn-back-to-top');
    if (topBtn) topBtn.classList.toggle('hidden', window.scrollY < 320);
  }, { passive: true });

  window.addEventListener('DOMContentLoaded', () => {
    applyBuyerThemeColors();
    initSegmentedCodeBoxes('login-pin-boxes');
    initSegmentedCodeBoxes('reset-otp-boxes');
    initSegmentedCodeBoxes('reset-new-pin-boxes');
    initSegmentedCodeBoxes('reset-confirm-pin-boxes');
    checkGatewayReturnParamsOnLoad();
    setTimeout(() => autoVerifyAwaitingOrdersInBackground(false).catch(() => {}), 1500);
    setTimeout(() => applyBuyerDeepLinkParams(false), 180);
    try {
      const vParam = new URLSearchParams(window.location.search || '').get('view');
      if (vParam === 'profile' && getActiveBuyer()) setTimeout(() => openBuyerProfileModal(), 250);
      else if (vParam === 'support') setTimeout(() => { if (typeof openBuyerSupportModal === 'function') openBuyerSupportModal(); }, 250);
    } catch (_) {}
    const buyer = getActiveBuyer();
    restoreCartStateFromStorage(buyer);
    if (buyer) applyBuyerPrefsToTray(buyer);

    if (!sessionStorage.getItem('d2k_site_opened_v98')) {
      sessionStorage.setItem('d2k_site_opened_v98', '1');
      showCafePourLoader('Welcome to DAILY2KART', 'Loading fresh menu & live tokens...', 1400);
    }
    if (!(API.getState().items || []).length) {
      renderBuyerMenuSkeleton();
    }
    API.startAutoSync({
      role: 'syncBuyer',
      intervalMs: CFG.BUYER_SYNC_INTERVAL_MS,
      onUpdate: (_st, meta) => {
        syncBuyerUI();
        if (meta && meta.source === 'cloud') {
          if (!buyerInitialCloudLoaded) {
            buyerInitialCloudLoaded = true;
            const elapsed = Date.now() - cafeLoaderShownAt;
            if (elapsed >= 700) hideCafePourLoader();
          }
          applyBuyerDeepLinkParams(true);
        }
      },
      onStatusChange: (status, detail) => {
        const pill = document.getElementById('buyer-sync-badge');
        const txt = document.getElementById('buyer-sync-text');
        const icon = document.getElementById('buyer-sync-icon');
        if (!pill || !txt || !icon) return;
        if (status === 'synced') {
          pill.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300 shadow-sm transition';
          icon.textContent = '✅';
          txt.textContent = 'Synced';
        } else if (status === 'syncing') {
          pill.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 shadow-sm transition';
          icon.textContent = '⏳';
          txt.textContent = 'Syncing...';
        } else {
          txt.textContent = detail || 'Live';
        }
      }
    });
  });
})();
