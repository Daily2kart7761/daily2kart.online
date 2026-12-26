/**
 * ============================================================================
 * js/admin.js — ALL 7 ADMIN ERP MODULES + ACCOUNTING BOOK + LEDGER PDF (V6.20.98v1 - DOUBLE LOCK)
 * ============================================================================
 */

(function () {
  const CFG = window.POS_CONFIG || {};
  const K = CFG.STORAGE_KEYS;
  const API = window.POS_API;

  let currentModule = 'dashboard';
  let posCart = [];
  let posSelectedCat = 'all';
  let posPaymentMethod = 'Cash';
  let orderStreamFilter = 'All';
  let orderStatusFilter = 'All';
  let catalogSubTab = 'items';
  let settingsSubTab = 'admins';
  let draftBanners = [];

  function getActiveAdmin() {
    try { return JSON.parse(sessionStorage.getItem(K.ACTIVE_ADMIN_SESSION) || 'null'); }
    catch (_) { return null; }
  }

  let adminIdleCheckInterval = null;
  let adminIdleThrottleAt = 0;
  let lastUnlockedAdminId = '';

  function getAdminIdleLockMinutes() {
    const raw = localStorage.getItem(K.ADMIN_IDLE_LOCK_MINS || 'cc_admin_idle_lock_mins_v6');
    if (raw === null || raw === '') return 10; // Default 10 minutes
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 10;
  }

  function hideAdminIdleWarningBar() {
    const bar = document.getElementById('admin-idle-warning-bar');
    if (bar) bar.classList.add('hidden');
  }

  function recordAdminActivityNow(force = false) {
    if (!getActiveAdmin()) return;
    const now = Date.now();
    if (!force && (now - adminIdleThrottleAt) < 2500) return;
    adminIdleThrottleAt = now;
    try { localStorage.setItem(K.ADMIN_LAST_ACTIVITY || 'cc_admin_last_activity_v6', String(now)); } catch (_) {}
    hideAdminIdleWarningBar();
  }

  function evaluateAdminIdleLockNow() {
    const active = getActiveAdmin();
    if (!active) {
      hideAdminIdleWarningBar();
      return;
    }
    const mins = getAdminIdleLockMinutes();
    if (mins <= 0) {
      hideAdminIdleWarningBar();
      return;
    }
    const limitMs = mins * 60 * 1000;
    const lastTs = Number(localStorage.getItem(K.ADMIN_LAST_ACTIVITY || 'cc_admin_last_activity_v6') || 0);
    if (!lastTs) {
      recordAdminActivityNow(true);
      return;
    }
    const elapsed = Date.now() - lastTs;
    const remMs = limitMs - elapsed;

    if (remMs <= 0) {
      hideAdminIdleWarningBar();
      lockAdminPortal(true);
      showToast(`🔒 Auto-locked after ${mins} min of inactivity`, 'info');
      return;
    }
    if (remMs <= 30000) {
      const bar = document.getElementById('admin-idle-warning-bar');
      const secEl = document.getElementById('admin-idle-countdown-sec');
      if (secEl) secEl.textContent = String(Math.max(1, Math.ceil(remMs / 1000)));
      if (bar) bar.classList.remove('hidden');
    } else {
      hideAdminIdleWarningBar();
    }
  }

  function startAdminIdleMonitor() {
    if (adminIdleCheckInterval) clearInterval(adminIdleCheckInterval);
    recordAdminActivityNow(true);
    adminIdleCheckInterval = setInterval(evaluateAdminIdleLockNow, 1000);
  }

  function resetAdminInactivityTimer() {
    startAdminIdleMonitor();
  }

  window.stayLoggedInAdminIdle = function () {
    recordAdminActivityNow(true);
    showToast('✅ Session extended', 'success');
  };

  window.saveAdminIdleLockSetting = function (rawMins) {
    const n = Math.max(0, Number(rawMins) || 0);
    try { localStorage.setItem(K.ADMIN_IDLE_LOCK_MINS || 'cc_admin_idle_lock_mins_v6', String(n)); } catch (_) {}
    recordAdminActivityNow(true);
    showToast(n === 0 ? '⏱️ Idle Auto-Lock turned OFF for this device' : `🔒 Idle Auto-Lock set to ${n} minutes`, 'success');
  };

  ['mousemove', 'scroll', 'keydown', 'click', 'touchstart'].forEach(ev => {
    window.addEventListener(ev, () => recordAdminActivityNow(false), { passive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) evaluateAdminIdleLockNow();
  });
  window.addEventListener('focus', () => evaluateAdminIdleLockNow());
  window.addEventListener('storage', (e) => {
    if (e.key === (K.ADMIN_LAST_ACTIVITY || 'cc_admin_last_activity_v6')) {
      evaluateAdminIdleLockNow();
    }
  });

  window.togglePasscodeVisibility = function (inputId, btnEl) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    if (btnEl) btnEl.textContent = show ? '🙈' : '👁️';
  };

  window.unlockAdminPortal = async function () {
    const pinInp = document.getElementById('lock-pin-input');
    const errEl = document.getElementById('lock-pin-error');
    const btn = document.getElementById('btn-unlock-admin');
    const pin = String(pinInp ? pinInp.value : '').trim();
    if (!pin || pin.length < 4) {
      if (errEl) errEl.textContent = 'Enter your Admin Passcode (e.g. Nir@2026).';
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = '⏳ Verifying Passcode...'; }
    if (errEl) errEl.textContent = '';

    try {
      if (!API.hasCloudEndpoint()) {
        if (errEl) errEl.textContent = 'Configure Google Apps Script URL first to verify Admin login.';
        return;
      }
      const res = await API.pushMutation('adminLogin', { pin });
      const payload = (res && res.result) || res || {};
      if (!res || res.ok === false || payload.ok === false || !payload.authToken || !payload.admin) {
        if (errEl) errEl.textContent = payload.error || res.error || 'Invalid Admin passcode.';
        if (pinInp) pinInp.value = '';
        return;
      }

      const cleanSessionAdmin = {
        id: String(payload.admin.id || 'ADM-1').trim(),
        name: String(payload.admin.name || 'Main Owner').trim(),
        role: String(payload.admin.role || 'Owner').trim(),
        active: true
      };
      // Unsaved POS Bill Protection: preserve posCart if same admin unlocks; reset if different admin logs in
      if (lastUnlockedAdminId && lastUnlockedAdminId !== cleanSessionAdmin.id) {
        posCart = [];
      }
      lastUnlockedAdminId = cleanSessionAdmin.id;

      API.setAuthToken('admin', payload.authToken);
      sessionStorage.setItem(K.ACTIVE_ADMIN_SESSION, JSON.stringify(cleanSessionAdmin));

      const lockScreen = document.getElementById('admin-lock-screen');
      if (lockScreen) lockScreen.classList.add('hidden');
      if (pinInp) pinInp.value = '';
      if (errEl) errEl.textContent = '';

      // INSTANT UNLOCK UI: Render cached data right away, sync fresh cloud data in background!
      applyAdminRolePermissions(cleanSessionAdmin);
      startAdminIdleMonitor();
      renderAllModules();
      showToast(`Unlocked as ${cleanSessionAdmin.name} (${cleanSessionAdmin.role})`, 'success');

      if (typeof API.resetPullLock === 'function') API.resetPullLock();
      API.pullFromCloud('syncAdmin').then(() => {
        renderAllModules();
      }).catch(() => {});
    } catch (err) {
      if (errEl) errEl.textContent = err.message || 'Login verification failed.';
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔐 Verify & Unlock Admin ERP →'; }
    }
  };

  window.lockAdminPortal = function (isAutoIdle = false) {
    sessionStorage.removeItem(K.ACTIVE_ADMIN_SESSION);
    API.clearAuthToken('admin');
    if (adminIdleCheckInterval) { clearInterval(adminIdleCheckInterval); adminIdleCheckInterval = null; }
    hideAdminIdleWarningBar();
    const pinInp = document.getElementById('lock-pin-input');
    const errEl = document.getElementById('lock-pin-error');
    if (pinInp) { pinInp.value = ''; pinInp.type = 'password'; }
    if (errEl) errEl.textContent = isAutoIdle ? '🔒 Locked automatically due to inactivity. Re-enter passcode.' : '';
    document.getElementById('admin-lock-screen').classList.remove('hidden');
  };

  function isModuleAllowedForRole(role, mod) {
    const r = String(role || 'Cashier').trim();
    if (r === 'Owner') return true;
    if (r === 'Manager') {
      return !['settings', 'accounting'].includes(mod);
    }
    // Cashier: Dashboard, Inhouse POS, Orders, Support
    return ['dashboard', 'inhouse', 'orders', 'support'].includes(mod);
  }

  function applyAdminRolePermissions(admin) {
    document.getElementById('active-admin-badge').textContent = `${admin.name} • ${admin.role}`;
    const restrictedMods = ['catalog', 'reports', 'settings', 'accounting', 'inventory', 'cashclosing'];
    restrictedMods.forEach(m => {
      const el = document.getElementById(`nav-${m}`);
      if (el) el.classList.toggle('hidden', !isModuleAllowedForRole(admin.role, m));
    });
    if (!isModuleAllowedForRole(admin.role, currentModule)) {
      currentModule = 'dashboard';
    }
  }

  window.openGoogleSheetSyncModal = function () {
    document.getElementById('gsheet-url-input').value = API.getGasUrl();
    document.getElementById('gsheet-open-link').href = API.getSheetUrl();
    document.getElementById('gsheet-autosync-checkbox').checked = API.isAutoSyncEnabled();
    const lockBadge = document.getElementById('gsheet-double-lock-status');
    if (lockBadge) {
      const pulled = typeof API.isCloudPullComplete === 'function' && API.isCloudPullComplete('syncAdmin');
      lockBadge.textContent = pulled
        ? '🛡️ Double-Lock Active • Initial Pull Verified (Safe to Sync)'
        : '🔒 Double-Lock Active • Pull Required Before Any Push';
    }
    openModal('modal-gsheet-setup');
  };

  window.saveAndSyncGoogleSheet = async function () {
    const url = document.getElementById('gsheet-url-input').value.trim();
    const enabled = document.getElementById('gsheet-autosync-checkbox').checked;
    if (typeof API.resetPullLock === 'function') API.resetPullLock();
    API.setGasUrl(url);
    API.setAutoSyncEnabled(enabled, 'syncAdmin');
    closeModal('modal-gsheet-setup');
    if (url) {
      // Double Lock: URL save par hamesha Pull chalega, Push kabhi nahi!
      await API.pullFromCloud('syncAdmin');
      renderAllModules();
      showSuccessOkPopup('Successful ✔', 'Google Sheet URL saved & live data pulled safely (Double-Lock Active)!');
    } else {
      showToast('Sync settings saved (Local Mode)', 'info');
    }
  };

  window.pushAllToGoogleSheetAction = async function () {
    const url = document.getElementById('gsheet-url-input').value.trim();
    const prevUrl = API.getGasUrl();
    if (url && url !== prevUrl) {
      API.setGasUrl(url);
      showToast('🔒 Naya URL detect hua — pehle "Pull Data from Sheet" chalayein taaki Sheet wipe na ho!', 'error');
      return;
    }
    if (typeof API.isCloudPullComplete === 'function' && !API.isCloudPullComplete('syncAdmin')) {
      showToast('🔒 Push blocked: Fresh session mein pehle "Pull Data from Sheet" complete karein!', 'error');
      return;
    }
    const res = await API.pushAllToCloud();
    if (res && res.ok) {
      showSuccessOkPopup('Successful ✔', 'All local data safely pushed to Google Sheet!');
    } else if (res && res.blocked) {
      const wantForce = confirm(
        '🛡️ Anti-Wipe Guard Alert:\n\n' +
        (res.error || 'Unsafe overwrite blocked.') +
        '\n\nCancel dabayein aur pehle "Pull Data from Sheet" karein (Recommended).\nSirf agar aap Jaan-Boojh kar overwrite karna chahte hain tabhi OK dabayein.'
      );
      if (wantForce) {
        const forced = await API.pushAllToCloud({ forceOverwrite: true });
        if (forced && forced.ok) showSuccessOkPopup('Successful ✔', 'Force-confirmed data pushed to Google Sheet!');
        else showToast('Push blocked: ' + ((forced && forced.error) || 'Check GAS URL'), 'error');
      }
    } else {
      showToast('Failed to push: ' + ((res && res.error) || 'Check GAS URL'), 'error');
    }
  };

  window.pullFromGoogleSheetAction = async function () {
    const url = document.getElementById('gsheet-url-input').value.trim();
    if (url) API.setGasUrl(url);
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showToast('⬇️ Latest data pulled from Google Sheet (Push Unlocked)!', 'success');
  };

  window.runGoogleSheetHealthDiagnostic = async function () {
    const stEl = document.getElementById('gsheet-health-status');
    const btn = document.getElementById('btn-gsheet-health-check');
    const url = (document.getElementById('gsheet-url-input')?.value || API.getGasUrl() || '').trim();
    if (!url || !url.startsWith('http')) {
      if (stEl) stEl.textContent = '⚠️ No valid Google Apps Script Web App URL configured.';
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Checking...'; }
    const t0 = Date.now();
    try {
      const res = await fetch(`${url}?action=ping&_t=${t0}`, { method: 'GET', cache: 'no-store' });
      const json = await res.json();
      const ms = Date.now() - t0;
      const lastSync = localStorage.getItem(K.LAST_SYNC_TIME) || 'Just now';
      const outboxLen = typeof API.getOfflineOutboxCount === 'function' ? API.getOfflineOutboxCount() : 0;
      if (json && json.ok) {
        if (stEl) {
          stEl.innerHTML = `<span class="text-emerald-700 font-extrabold">✅ Connected (${ms}ms)</span> • Last Sync: <strong>${API.escapeHTML(lastSync)}</strong> • Outbox Queue: <strong>${outboxLen}</strong>`;
        }
        showToast(`Cloud Health OK (${ms}ms)!`, 'success');
      } else {
        if (stEl) stEl.textContent = `⚠️ Endpoint responded with error: ${(json && json.error) || 'Check permissions'}`;
      }
    } catch (err) {
      if (stEl) stEl.textContent = `❌ Unreachable: ${err.message}`;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🩺 Run Health Check'; }
    }
  };


  window.backupDatabaseJson = function () {
    const payload = { exportedAt: new Date().toISOString(), app: 'DAILY2KART ERP V6.20.98v1', state: API.getState() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `daily2kart_backup_${API.getLocalISODate(0)}.json`;
    a.click();
    showToast('💾 Backup JSON downloaded!', 'success');
  };

  window.triggerRestoreJson = function () {
    document.getElementById('restore-json-file-input').value = '';
    document.getElementById('restore-json-file-input').click();
  };

  window.handleRestoreJsonFile = function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function (e) {
      try {
        const parsed = JSON.parse(e.target.result);
        const restoredObj = parsed.state || parsed;
        if (!restoredObj || typeof restoredObj !== 'object') {
          showToast('Invalid backup JSON structure', 'error');
          return;
        }
        API.saveLocalState(restoredObj);
        renderAllModules();
        if (API.hasCloudEndpoint() && API.isAutoSyncEnabled()) {
          const pushConfirm = confirm('📥 Backup JSON locally load ho gaya hai.\n\nKya aap is backup ko LIVE Google Sheet par bhi push/overwrite karna chahte hain?');
          if (pushConfirm) {
            const pRes = await API.pushAllToCloud({ forceOverwrite: true, bypassPullLock: true });
            if (pRes && pRes.ok) showToast('📥 Backup JSON restored & synced to Sheet!', 'success');
            else showToast('Restored locally; Sheet push skipped: ' + ((pRes && pRes.error) || ''), 'info');
          } else {
            showToast('📥 Backup JSON loaded locally (Live Sheet untouched)', 'info');
          }
        } else {
          showToast('📥 Backup JSON restored locally!', 'success');
        }
      } catch (_) {
        showToast('Invalid backup JSON file', 'error');
      }
    };
    reader.readAsText(file);
  };

  window.confirmResetDemoData = async function () {
    if (!confirm('Reset local demo catalog, ledgers, settings & sample orders to defaults?')) return;
    API.resetDemoData();
    renderAllModules();
    showToast('🔄 Demo data reset to defaults', 'info');
  };

  window.manualForceSync = async function () {
    await API.pullFromCloud('syncAdmin');
    showToast('✅ Sheet Synced!', 'success');
  };

  window.toggleSoundAlerts = function () {
    const next = !(localStorage.getItem(K.SOUND_ALERTS) !== 'false');
    localStorage.setItem(K.SOUND_ALERTS, next ? 'true' : 'false');
    updateSoundButtonUI();
    if (next) playOrderBell();
    showToast(next ? 'New order bell ON' : 'New order bell MUTED', 'info');
  };

  function updateSoundButtonUI() {
    const on = localStorage.getItem(K.SOUND_ALERTS) !== 'false';
    const btn = document.getElementById('btn-sound-toggle');
    if (btn) btn.textContent = on ? '🔔' : '🔕';
  }

  let userInteractedForAudio = false;
  ['pointerdown', 'keydown', 'click'].forEach(evName => {
    window.addEventListener(evName, () => { userInteractedForAudio = true; }, { passive: true });
  });

  function playOrderBell() {
    if (localStorage.getItem(K.SOUND_ALERTS) === 'false') return;
    if (!userInteractedForAudio) return;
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
      osc.frequency.exponentialRampToValueAtTime(1174, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
    } catch (_) {}
  }

  function handleSyncStatusChange(status, detail) {
    const pill = document.getElementById('sheet-synced-pill');
    const icon = document.getElementById('sheet-synced-icon');
    const label = document.getElementById('sheet-synced-label');
    if (!pill || !icon || !label) return;
    if (status === 'synced') {
      pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-extrabold shadow-sm transition';
      icon.textContent = '✅';
      label.textContent = 'Sheet Synced';
    } else if (status === 'syncing') {
      pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold shadow-sm transition';
      icon.textContent = '⏳';
      label.textContent = 'Syncing...';
    } else {
      pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sky-100 text-sky-900 border border-sky-300 text-xs font-extrabold shadow-sm transition';
      icon.textContent = '💾';
      label.textContent = detail || 'Local Mode';
    }
  }

  window.scrollAdminNav = function (delta) {
    const nav = document.getElementById('admin-main-nav');
    if (nav) nav.scrollBy({ left: delta, behavior: 'smooth' });
  };

  window.switchAdminModule = function (mod) {
    const activeAdm = getActiveAdmin();
    if (activeAdm && !isModuleAllowedForRole(activeAdm.role, mod)) {
      showToast(`Access denied for ${activeAdm.role}: Owner permission required`, 'error');
      mod = 'dashboard';
    }
    currentModule = mod;
    try {
      const u = new URL(window.location.href);
      if (mod && mod !== 'dashboard') u.searchParams.set('mod', mod);
      else u.searchParams.delete('mod');
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, u.toString());
      }
    } catch (_) {}
    const modules = ['dashboard', 'inhouse', 'orders', 'catalog', 'reports', 'settings', 'accounting', 'inventory', 'cashclosing', 'support', 'hrm'];
    modules.forEach(m => {
      document.getElementById(`module-${m}`).classList.toggle('hidden', m !== mod);
      const btn = document.getElementById(`nav-${m}`);
      if (!btn) return;
      if (m === mod && btn.scrollIntoView) { try { btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }); } catch (_) {} }
      btn.className = m === mod
        ? 'admin-nav-tab px-2 xl:px-2.5 py-2.5 text-xs font-bold border-b-2 border-amber-400 text-amber-300 whitespace-nowrap flex items-center gap-1'
        : 'admin-nav-tab px-2 xl:px-2.5 py-2.5 text-xs font-semibold border-b-2 border-transparent text-stone-300 hover:text-white whitespace-nowrap flex items-center gap-1';
    });
    renderAllModules();
  };

  function renderAdminHeaderBranding() {
    const st = API.getState();
    const ah = st.settings.admin_header_cms || {};
    const title = ah.erpTitle || 'DAILY2KART ERP';
    const titleEl = document.getElementById('admin-header-title');
    if (titleEl) titleEl.textContent = title;
    document.title = `${title} — Admin & Counter POS`;

    const logoBox = document.getElementById('admin-header-logo');
    if (logoBox) {
      const logoNorm = API.normalizeGPhotoUrl(ah.logoUrl);
      if (API.isImageUrl(logoNorm)) {
        logoBox.innerHTML = `<img referrerpolicy="no-referrer" src="${API.escapeHTML(logoNorm)}" alt="${API.escapeHTML(title)}" class="img-fit-square" onerror="this.outerHTML='☕'" />`;
      } else {
        logoBox.textContent = logoNorm || '☕';
      }
    }
    const sbxBadge = document.getElementById('admin-sandbox-mode-badge');
    if (sbxBadge) {
      const gwMode = (st.settings && st.settings.payment_gateway_config && st.settings.payment_gateway_config.mode) || 'Live';
      sbxBadge.classList.toggle('hidden', !/sandbox|test/i.test(String(gwMode)));
    }
  }

  window.previewAdminHeaderLogo = function () {
    const raw = document.getElementById('cms-admin-logo-url').value.trim();
    const titleVal = document.getElementById('cms-admin-title').value.trim() || 'DAILY2KART ERP';
    document.getElementById('cms-admin-logo-preview').innerHTML = raw ? renderMediaThumb(raw) : '☕';
    const tp = document.getElementById('cms-admin-title-preview');
    if (tp) tp.textContent = titleVal;
  };

  window.saveAdminHeaderCmsSettings = async function () {
    const erpTitle = document.getElementById('cms-admin-title').value.trim() || 'DAILY2KART ERP';
    const rawLogo = document.getElementById('cms-admin-logo-url').value.trim();
    const logoUrl = API.isImageUrl(rawLogo) ? API.normalizeGPhotoUrl(rawLogo) : rawLogo;
    await API.pushMutation('saveSetting', { key: 'admin_header_cms', value: { erpTitle, logoUrl } });
    renderAdminHeaderBranding();
    showSuccessOkPopup('Successful ✔', 'Admin Header Logo & Title synced to Sheet!');
  };

  function renderAllModules() {
    renderAdminHeaderBranding();
    const st = API.getState();
    const pendingCount = st.orders.filter(o => o.status === 'Pending').length;
    const badge = document.getElementById('nav-pending-badge');
    if (pendingCount > 0) { badge.textContent = pendingCount; badge.classList.remove('hidden'); }
    else badge.classList.add('hidden');

    if (currentModule === 'dashboard') renderDashboard();
    if (currentModule === 'inhouse') { renderInhouseCatalog(); renderInhouseCart(); }
    if (currentModule === 'orders') renderAllOrdersModule();
    if (currentModule === 'catalog') { renderCatalogItems(); renderCatalogCategories(); }
    if (currentModule === 'reports') renderReportsModule();
    if (currentModule === 'settings') renderSettingsModule();
    if (currentModule === 'accounting') renderAccountingModule();
    if (currentModule === 'inventory') renderInventoryModule();
    if (currentModule === 'cashclosing') renderCashClosingModule();
    const mlrMod = document.getElementById('modal-multi-ledger-report');
    if (mlrMod && !mlrMod.classList.contains('hidden')) renderMultiLedgerReportView();
    const lpdfMod = document.getElementById('modal-ledger-pdf');
    if (lpdfMod && !lpdfMod.classList.contains('hidden')) renderLedgerStatementModalContent();
    if (currentModule === 'hrm') renderHrmModule();
    if (typeof window.updateAdminSupportNavBadge === 'function') window.updateAdminSupportNavBadge();
    if (currentModule === 'support' && typeof window.renderAdminSupportModule === 'function') window.renderAdminSupportModule();
  }

  // --------------------------------------------------------------------------
  // MODULE 7: ACCOUNTING BOOK (EXPENSES (DR.), INCOME (CR.), ASSETS, LIABILITY)
  // --------------------------------------------------------------------------
  function getCashBankAccountsList() {
    const st = API.getState();
    let list = [];
    try {
      const raw = st.settings && st.settings.cash_bank_accounts;
      if (raw) {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) {
          list = parsed
            .filter(item => item && String(item.name || item.accountName || '').trim() !== '')
            .map(item => ({
              id: String(item.id || '').trim() || ('CBA-' + Date.now().toString().slice(-6)),
              ledgerId: 'LDG-5',
              name: String(item.name || item.accountName || '').trim(),
              subType: String(item.subType || item.accountType || 'Cash').trim(),
              accountRef: String(item.accountRef || '-').trim() || '-',
              openingBalance: Number(item.openingBalance || 0),
              isDefault: item.isDefault === true || String(item.isDefault).toLowerCase() === 'true' || String(item.id || '').trim() === 'CBA-CASH-DEFAULT'
            }));
        }
      }
    } catch (e) {}

    const defaultCashLedger = (st.ledgers || []).find(l => String(l.id) === 'LDG-5');
    const defaultOpening = defaultCashLedger ? Number(defaultCashLedger.openingBalance || 0) : 0;
    const hasDefaultCash = list.some(a => String(a.id) === 'CBA-CASH-DEFAULT');
    if (!hasDefaultCash) {
      list.unshift({
        id: 'CBA-CASH-DEFAULT',
        ledgerId: 'LDG-5',
        name: 'Cash in Hand',
        subType: 'Cash',
        accountRef: '-',
        openingBalance: defaultOpening,
        isDefault: true
      });
    } else {
      list = list.map(a => String(a.id) === 'CBA-CASH-DEFAULT'
        ? Object.assign({}, a, { subType: 'Cash', isDefault: true, ledgerId: a.ledgerId || 'LDG-5' })
        : a
      );
    }
    return list;
  }

  function entryMatchesCashBankAccount(e, acc, allOrders) {
    const eLdgId = String(e.ledgerId || '').trim();
    if (eLdgId && eLdgId !== 'LDG-5') {
      return false;
    }
    const accId = String(acc.id || '').trim();
    const accNameLow = String(acc.name || '').trim().toLowerCase();
    const accSubLow = String(acc.subType || '').trim().toLowerCase();
    const isDefaultCash = accId === 'CBA-CASH-DEFAULT' || accSubLow === 'cash';
    const eSubId = String(e.subAccountId || '').trim();
    const eLdgNameLow = String(e.ledgerName || '').trim().toLowerCase();
    const eModeLow = String(e.paymentMode || '').trim().toLowerCase();
    const vch = String(e.voucherNo || '').trim();

    if (eSubId && accId && eSubId === accId) {
      return true;
    }

    if (isDefaultCash) {
      if (vch.startsWith('SALE-#')) {
        const tokNum = Number(vch.replace('SALE-#', '').trim());
        const linkedOrd = (allOrders || []).find(o => Number(o.token) === tokNum);
        if (linkedOrd && String(linkedOrd.mode || '').trim() === 'Delivery' && String(linkedOrd.paymentMethod || '').toUpperCase() === 'CASH') {
          return false;
        }
      }
      return eModeLow === 'cash' || eModeLow === 'cash in hand' || eLdgNameLow === 'cash in hand';
    }

    if (eModeLow === accNameLow || eLdgNameLow === accNameLow || eLdgNameLow === `${accNameLow} (${accSubLow})`) {
      return true;
    }

    // Legacy generic paymentMode mapping ('upi', 'card', 'bank transfer') to the primary CASH_BANK sub-account of that type
    const allCb = getCashBankAccountsList();
    if ((accSubLow.includes('upi') || accSubLow.includes('wallet')) && eModeLow === 'upi') {
      const firstUpi = allCb.find(a => {
        const t = String(a.subType || '').trim().toLowerCase();
        return t.includes('upi') || t.includes('wallet');
      });
      if (firstUpi && String(firstUpi.id) === accId) return true;
    }
    if (accSubLow === 'card' && eModeLow === 'card') {
      const firstCard = allCb.find(a => String(a.subType || '').trim().toLowerCase() === 'card');
      if (firstCard && String(firstCard.id) === accId) return true;
    }
    if (accSubLow === 'bank' && (eModeLow === 'bank' || eModeLow === 'bank transfer')) {
      const firstBank = allCb.find(a => String(a.subType || '').trim().toLowerCase() === 'bank');
      if (firstBank && String(firstBank.id) === accId) return true;
    }

    return false;
  }

  function computeCashBankAccountClosing(acc) {
    const st = API.getState();
    const entries = Array.isArray(st.accountingEntries) ? st.accountingEntries : [];
    const allOrders = Array.isArray(st.orders) ? st.orders : [];
    const opening = Number(acc.openingBalance || 0);

    let crTotal = 0;
    let drTotal = 0;

    entries.forEach(e => {
      const amt = Number(e.amount || 0);
      if (!amt) return;
      if (!entryMatchesCashBankAccount(e, acc, allOrders)) return;
      if (e.entrySide === 'Cr') crTotal += amt;
      else drTotal += amt;
    });

    return Number((opening + drTotal - crTotal).toFixed(2));
  }

  function populateDynamicAccountDropdowns() {
    const entryTypeCur = document.getElementById('acc-entry-type')?.value || 'expense_dr';
    if (entryTypeCur === 'journal_jv') return;
    const accounts = getCashBankAccountsList();
    const modeSel = document.getElementById('acc-entry-mode');
    if (modeSel) {
      const prevMode = modeSel.value;
      const accOpts = accounts.map(a => {
        const icon = a.subType === 'Cash' ? '💵' : (a.subType === 'Bank' ? '🏦' : (a.subType === 'Card' ? '💳' : '📱'));
        return `<option value="${API.escapeHTML(a.name)}">${icon} ${API.escapeHTML(a.name)} (${API.escapeHTML(a.subType)})</option>`;
      }).join('');
      modeSel.innerHTML = accOpts;
      if (prevMode && Array.from(modeSel.options).some(o => o.value === prevMode)) {
        modeSel.value = prevMode;
      }
    }
  }

  window.openCashBankMasterModal = function () {
    resetCashBankMasterForm();
    renderCashBankMasterTable();
    openModal('modal-cash-bank-master');
  };

  window.resetCashBankMasterForm = function () {
    if (document.getElementById('cbm-edit-id')) document.getElementById('cbm-edit-id').value = '';
    if (document.getElementById('cbm-acc-name')) {
      document.getElementById('cbm-acc-name').value = '';
      document.getElementById('cbm-acc-name').disabled = false;
    }
    if (document.getElementById('cbm-acc-type')) {
      document.getElementById('cbm-acc-type').value = 'Cash';
      document.getElementById('cbm-acc-type').disabled = false;
    }
    if (document.getElementById('cbm-parent-ledger')) document.getElementById('cbm-parent-ledger').value = 'LDG-5';
    if (document.getElementById('cbm-acc-ref')) document.getElementById('cbm-acc-ref').value = '';
    if (document.getElementById('cbm-acc-opening')) document.getElementById('cbm-acc-opening').value = '0';
  };

  window.editCashBankMasterAccount = function (accId) {
    const acc = getCashBankAccountsList().find(a => String(a.id) === String(accId));
    if (!acc) return;
    document.getElementById('cbm-edit-id').value = acc.id;
    document.getElementById('cbm-acc-name').value = acc.name || '';
    document.getElementById('cbm-acc-type').value = acc.subType || 'Cash';
    document.getElementById('cbm-acc-ref').value = acc.accountRef === '-' ? '' : (acc.accountRef || '');
    document.getElementById('cbm-acc-opening').value = Number(acc.openingBalance || 0);
    document.getElementById('cbm-acc-type').disabled = Boolean(acc.isDefault);
  };

  window.deleteCashBankMasterAccount = async function (accId) {
    const list = getCashBankAccountsList();
    const target = list.find(a => String(a.id) === String(accId));
    if (!target) return;
    if (target.isDefault || String(target.id) === 'CBA-CASH-DEFAULT') {
      showToast('Default Cash in Hand account cannot be deleted', 'error');
      return;
    }
    if (!confirm(`Delete account "${target.name}"?`)) return;
    const updated = list.filter(a => String(a.id) !== String(accId));
    await API.pushMutation('saveSettings', {
      settings: { cash_bank_accounts: JSON.stringify(updated) }
    });
    renderCashBankMasterTable();
    renderAccountingModule();
    showToast('Account removed!', 'info');
  };

  window.saveCashBankMasterAccount = async function () {
    const editId = (document.getElementById('cbm-edit-id')?.value || '').trim();
    const name = (document.getElementById('cbm-acc-name')?.value || '').trim();
    const subType = document.getElementById('cbm-acc-type')?.value || 'Cash';
    const accountRef = (document.getElementById('cbm-acc-ref')?.value || '').trim() || '-';
    const openingBalance = Number(document.getElementById('cbm-acc-opening')?.value || 0);

    if (!name) {
      showToast('Enter Account Name (e.g. SBI SB Account 77865)', 'error');
      return;
    }

    const list = getCashBankAccountsList();
    let updated = [];

    if (editId) {
      updated = list.map(a => {
        if (String(a.id) !== editId) return Object.assign({}, a, { ledgerId: 'LDG-5' });
        return Object.assign({}, a, {
          name,
          subType: a.isDefault ? 'Cash' : subType,
          accountRef,
          openingBalance,
          ledgerId: 'LDG-5'
        });
      });
    } else {
      const newId = 'CBA-' + Date.now().toString().slice(-6);
      updated = [
        ...list.map(a => Object.assign({}, a, { ledgerId: 'LDG-5' })),
        {
          id: newId,
          ledgerId: 'LDG-5',
          name,
          subType,
          accountRef,
          openingBalance,
          isDefault: false
        }
      ];
    }

    const totalControlOpening = Number(updated.reduce((s, item) => s + Number(item.openingBalance || 0), 0).toFixed(2));
    await API.pushMutation('saveLedger', {
      ledger: {
        id: 'LDG-5',
        name: 'Cash & Bank Balance',
        accountType: 'Asset',
        openingBalance: totalControlOpening
      }
    });

    const withClosing = updated.map(item => Object.assign({}, item, {
      accountName: item.name,
      accountType: item.subType,
      ledgerId: 'LDG-5',
      closingBalance: computeCashBankAccountClosing(item),
      updatedAt: new Date().toISOString()
    }));

    await API.pushMutation('saveSettings', {
      settings: { cash_bank_accounts: JSON.stringify(withClosing) }
    });

    resetCashBankMasterForm();
    renderCashBankMasterTable();
    renderAccountingModule();
    showSuccessOkPopup('Successful ✔', 'Cash / Bank sub-ledger saved under LDG-5 & synced!');
  };

  window.renderCashBankMasterTable = function () {
    const tbody = document.getElementById('cbm-accounts-tbody');
    if (!tbody) return;
    const list = getCashBankAccountsList();
    let totalClosing = 0;

    tbody.innerHTML = list.map(acc => {
      const closing = computeCashBankAccountClosing(acc);
      totalClosing += closing;
      const badgeCls = acc.subType === 'Cash'
        ? 'bg-emerald-100 text-emerald-800'
        : (acc.subType === 'Bank'
          ? 'bg-sky-100 text-sky-800'
          : (acc.subType === 'Card' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-900'));
      return `
        <tr class="hover:bg-stone-50">
          <td class="py-2.5 px-3 font-extrabold text-stone-900">
            ${API.escapeHTML(acc.name)}
            ${acc.isDefault ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 text-[9px] font-bold">DEFAULT</span>` : ''}
          </td>
          <td class="py-2.5 px-3">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${badgeCls}">${API.escapeHTML(acc.subType)}</span>
          </td>
          <td class="py-2.5 px-3 font-mono text-stone-600">${API.escapeHTML(acc.accountRef || '-')}</td>
          <td class="py-2.5 px-3 text-right font-mono font-bold">₹${Number(acc.openingBalance || 0).toFixed(2)}</td>
          <td class="py-2.5 px-3 text-right font-mono font-extrabold ${closing >= 0 ? 'text-emerald-700' : 'text-rose-700'}">₹${closing.toFixed(2)}</td>
          <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
            <button type="button" onclick="editCashBankMasterAccount('${API.escapeHTML(String(acc.id))}')" title="Edit" class="px-2 py-1 rounded-lg border border-stone-300 hover:bg-stone-100 text-[11px] font-bold">✏️</button>
            ${acc.isDefault ? '' : `<button type="button" onclick="deleteCashBankMasterAccount('${API.escapeHTML(String(acc.id))}')" title="Delete" class="px-2 py-1 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 text-[11px] font-bold">🗑️</button>`}
          </td>
        </tr>
      `;
    }).join('');

    const totalBadge = document.getElementById('cbm-total-badge');
    if (totalBadge) {
      totalBadge.textContent = `Total Cash + Bank + Wallet Closing: ₹${totalClosing.toFixed(2)}`;
    }
  };

  function computeRiderCodSubLedgers() {
    const st = API.getState();
    const riders = Array.isArray(st.deliveryRiders) ? st.deliveryRiders : [];
    const orders = Array.isArray(st.orders) ? st.orders : [];
    const map = new Map();

    const ensureRider = (rawName, phone) => {
      const name = String(rawName || '').trim() || 'Unassigned';
      const key = name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name,
          phone: String(phone || '').trim(),
          inTransitAmt: 0,
          pendingDepositAmt: 0,
          handoverPendingAmt: 0,
          verifiedSettledAmt: 0,
          orderCount: 0
        });
      }
      const rec = map.get(key);
      if (!rec.phone && phone) rec.phone = String(phone).trim();
      return rec;
    };

    riders.forEach(r => {
      if (r && r.name) ensureRider(r.name, r.phone);
    });

    orders.forEach(o => {
      if (String(o.mode || '').trim() !== 'Delivery') return;
      if (String(o.paymentMethod || '').toUpperCase() !== 'CASH') return;
      const stg = String(o.deliveryStage || '').trim();
      if (o.status === 'Cancelled' || o.status === 'Returned' || stg === 'Buyer Not Received') return;

      const amt = (o.balancePayable !== '' && o.balancePayable !== undefined && o.balancePayable !== null)
        ? Number(o.balancePayable)
        : Math.max(0, Number((Number(o.totalAmount || 0) - Number(o.walletUsed || 0)).toFixed(2)));
      if (amt <= 0) return;
      const rec = ensureRider(o.deliveryBoyName, o.deliveryBoyPhone);
      rec.orderCount += 1;

      if (stg === 'Cash Verified') {
        rec.verifiedSettledAmt = Number((rec.verifiedSettledAmt + amt).toFixed(2));
      } else if (stg === 'Handover Pending') {
        rec.handoverPendingAmt = Number((rec.handoverPendingAmt + amt).toFixed(2));
      } else if (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered') {
        rec.pendingDepositAmt = Number((rec.pendingDepositAmt + amt).toFixed(2));
      } else {
        rec.inTransitAmt = Number((rec.inTransitAmt + amt).toFixed(2));
      }
    });

    return Array.from(map.values()).map(r => Object.assign({}, r, {
      activeReceivable: Number((r.pendingDepositAmt + r.handoverPendingAmt).toFixed(2))
    }));
  }

  window.openRiderCodSubLedgerReport = function (riderName) {
    openMultiLedgerReportModal();
    const sel = document.getElementById('mlr-ledger-select');
    if (sel) {
      const targetVal = 'ridercod:' + String(riderName || '').trim();
      if (Array.from(sel.options).some(o => o.value === targetVal)) {
        sel.value = targetVal;
        renderMultiLedgerReportView();
      }
    }
  };

  function renderAccountingModule() {
    renderAccountingExtras();
    renderWalletReconciliationStrip();
    const st = API.getState();
    const ledgers = st.ledgers || [];
    const entries = st.accountingEntries || [];

    const entryDateEl = document.getElementById('acc-entry-date');
    if (entryDateEl && !entryDateEl.value) entryDateEl.value = API.getLocalISODate(0);
    populateDynamicAccountDropdowns();
    const cbmModal = document.getElementById('modal-cash-bank-master');
    if (cbmModal && !cbmModal.classList.contains('hidden')) {
      renderCashBankMasterTable();
    }

    // Populate ledger dropdowns with Bold parent heads + indented child sub-ledgers
    const hierLedgersAcc = buildHierarchicalLedgersList(ledgers);
    const ldgSel = document.getElementById('acc-entry-ledger');
    const entryTypeEl = document.getElementById('acc-entry-type');
    const curTypeVal = entryTypeEl ? String(entryTypeEl.value || '').trim() : 'expense_dr';
    if (ldgSel) {
      const prevLdg = ldgSel.value;
      if (curTypeVal === 'contra') {
        const cbAccounts = getCashBankAccountsList();
        const hasOnlyCbOpts = ldgSel.options.length === cbAccounts.length &&
          Array.from(ldgSel.options).every(o => String(o.value || '').startsWith('cba:'));
        if (!hasOnlyCbOpts) {
          ldgSel.innerHTML = cbAccounts.map(a => {
            const icon = a.subType === 'Cash' ? '💵' : (a.subType === 'Bank' ? '🏦' : (a.subType === 'Card' ? '💳' : '📱'));
            return `<option value="cba:${API.escapeHTML(String(a.id))}">${icon} ${API.escapeHTML(a.name)} (${API.escapeHTML(a.subType)})</option>`;
          }).join('');
        }
        if (prevLdg && Array.from(ldgSel.options).some(o => o.value === prevLdg)) {
          ldgSel.value = prevLdg;
        }
      } else {
        ldgSel.innerHTML = hierLedgersAcc.map(item => {
          const l = item.ledger;
          if (item.isChild) {
            return `<option value="${API.escapeHTML(l.id)}" style="font-weight:400;">&nbsp;&nbsp;&nbsp;↳ ${API.escapeHTML(l.name)} (${API.escapeHTML(l.accountType)})</option>`;
          }
          return `<option value="${API.escapeHTML(l.id)}" style="font-weight:800;">${API.escapeHTML(l.name)} [${API.escapeHTML(l.id)} • ${API.escapeHTML(l.accountType)}]</option>`;
        }).join('');
        if (prevLdg && ledgers.some(l => String(l.id) === String(prevLdg))) ldgSel.value = prevLdg;
      }
    }

    // Populate Right-Side LEDGER WISE Filter (#acc-ledger-filter) synced with ACCOUNT HEAD TYPE (#acc-type-filter)
    const ldgFilterEl = document.getElementById('acc-ledger-filter');
    const typeFilterVal = (document.getElementById('acc-type-filter')?.value || 'All').trim();
    if (ldgFilterEl) {
      const prevFilter = String(ldgFilterEl.value || '').trim();
      const filteredHierLedgers = typeFilterVal === 'All'
        ? hierLedgersAcc
        : hierLedgersAcc.filter(item => String(item.ledger.accountType || '').trim() === typeFilterVal);

      const allOptLabel = typeFilterVal === 'All'
        ? 'All Ledgers'
        : `All ${typeFilterVal} Ledgers`;

      ldgFilterEl.innerHTML = `<option value="all">${API.escapeHTML(allOptLabel)}</option>` +
        filteredHierLedgers.map(item => {
          const l = item.ledger;
          if (item.isChild) {
            return `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:400;">&nbsp;&nbsp;&nbsp;↳ ${API.escapeHTML(l.name)} [${API.escapeHTML(String(l.id))}]</option>`;
          }
          return `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:800;">${API.escapeHTML(l.name)} [${API.escapeHTML(String(l.id))}]</option>`;
        }).join('');

      const hasPrev = prevFilter && Array.from(ldgFilterEl.options).some(o => o.value === prevFilter);
      ldgFilterEl.value = hasPrev ? prevFilter : 'all';
    }

    // Unified Ledger Balance Helper (supports CBA-* sub-ledgers under LDG-5 with zero double-counting)
    const cbAccountsMap = Object.fromEntries(getCashBankAccountsList().map(a => [String(a.id).trim(), a]));
    const riderSubLedgers = computeRiderCodSubLedgers();
    const parentLedgersOnly = ledgers.filter(isParentControlLedger);
    const childLedgersOnly = ledgers.filter(l => !isParentControlLedger(l));

    const computeSingleLedgerBal = (ldg) => {
      const lid = String(ldg.id || '').trim();
      const isCbaChild = lid.startsWith('CBA-') || String(ldg.parentLedgerId || '').trim() === 'LDG-5';
      if (isCbaChild) {
        const cbRef = cbAccountsMap[lid] || { id: lid, name: ldg.name, subType: lid === 'CBA-CASH-DEFAULT' ? 'Cash' : 'Bank', openingBalance: Number(ldg.openingBalance || 0) };
        return computeCashBankAccountClosing(cbRef);
      }
      let b = Number(ldg.openingBalance || 0);
      entries.filter(e => String(e.ledgerId || '').trim() === lid).forEach(e => {
        const amt = Number(e.amount || 0);
        if (ldg.accountType === 'Expense' || ldg.accountType === 'Asset') b += (e.entrySide === 'Cr' ? -amt : amt);
        else b += (e.entrySide === 'Dr' ? -amt : amt);
      });
      return Number(b.toFixed(2));
    };

    const computeParentRolledUpBal = (parentLdg) => {
      const pid = String(parentLdg.id || '').trim();
      const myChildren = childLedgersOnly.filter(c => String(c.parentLedgerId || '').trim() === pid);
      if (pid === 'LDG-5' && myChildren.length > 0) {
        // Avoid double-counting: LDG-5 closing comes from LDG-5 opening + LDG-5 direct entries (all CBA-* entries post with ledgerId = LDG-5)
        // plus any entries posted directly with ledgerId = CBA-*
        let l5Bal = Number(parentLdg.openingBalance || 0);
        const childIdSet = new Set(myChildren.map(c => String(c.id || '').trim()));
        entries.forEach(e => {
          const eid = String(e.ledgerId || '').trim();
          if (eid !== 'LDG-5' && !childIdSet.has(eid)) return;
          const amt = Number(e.amount || 0);
          l5Bal += (e.entrySide === 'Cr' ? -amt : amt);
        });
        return Number(l5Bal.toFixed(2));
      }
      const directBal = computeSingleLedgerBal(parentLdg);
      const childrenTotal = myChildren.reduce((s, c) => s + computeSingleLedgerBal(c), 0);
      return Number((directBal + childrenTotal).toFixed(2));
    };

    // Totals by Type (computed from parent control ledgers so child CBA-* opening balances are never double-counted)
    const sumByType = { Expense: 0, Income: 0, Asset: 0, Liability: 0, Capital: 0 };
    parentLedgersOnly.forEach(p => {
      const t = p.accountType || 'Expense';
      if (sumByType[t] !== undefined) {
        sumByType[t] = Number((sumByType[t] + computeParentRolledUpBal(p)).toFixed(2));
      }
    });

    document.getElementById('acc-summary-cards').innerHTML = `
      <div class="bg-white rounded-2xl border border-rose-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-rose-700">Expenses (Dr.)</div>
        <div class="text-xl font-mono font-extrabold text-rose-700 mt-0.5">₹${sumByType.Expense.toFixed(2)}</div>
      </div>
      <div class="bg-white rounded-2xl border border-emerald-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-emerald-700">Income (Cr.)</div>
        <div class="text-xl font-mono font-extrabold text-emerald-700 mt-0.5">₹${sumByType.Income.toFixed(2)}</div>
      </div>
      <div class="bg-white rounded-2xl border border-sky-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-sky-700">Assets</div>
        <div class="text-xl font-mono font-extrabold text-sky-800 mt-0.5">₹${sumByType.Asset.toFixed(2)}</div>
      </div>
      <div class="bg-white rounded-2xl border border-amber-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-amber-800">Liabilities${sumByType.Capital !== 0 ? ' &amp; Capital' : ''}</div>
        <div class="text-xl font-mono font-extrabold text-amber-900 mt-0.5">₹${sumByType.Liability.toFixed(2)}</div>
        ${sumByType.Capital !== 0 ? `<div class="text-[10px] font-mono font-bold text-purple-700 mt-0.5">Capital: ₹${sumByType.Capital.toFixed(2)}</div>` : ''}
      </div>
    `;

    // Ledger Balances List (Bold Parent Ledgers + Indented Child Sub-Ledgers underneath)
    document.getElementById('acc-ledger-balances').innerHTML = parentLedgersOnly.map(l => {
      const myChildren = childLedgersOnly.filter(c => String(c.parentLedgerId || '').trim() === String(l.id || '').trim());
      const bal = computeParentRolledUpBal(l);

      let subHtml = '';
      if (String(l.id) === 'LDG-7' && Array.isArray(st.suppliers) && st.suppliers.length > 0) {
        const supList = st.suppliers;
        subHtml = `
          <div class="mt-2 pt-2 border-t border-amber-200/80 space-y-1">
            <div class="text-[10px] font-extrabold uppercase text-amber-900">🤝 Supplier Sub-Ledgers (LDG-7 Payables)</div>
            ${supList.map(s => {
              const due = Number(s.balanceDue || 0);
              return `
                <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200/80 text-[11px]">
                  <div class="min-w-0">
                    <div class="font-bold text-stone-900 truncate">${API.escapeHTML(s.name)}</div>
                    <div class="text-[10px] text-stone-500">${API.escapeHTML(s.category || 'Vendor')}</div>
                  </div>
                  <div class="font-mono font-extrabold ${due > 0 ? 'text-rose-700' : 'text-emerald-700'} shrink-0">₹${due.toFixed(2)}</div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }
      if (String(l.id) === 'LDG-8' && riderSubLedgers.length > 0) {
        const activeRiders = riderSubLedgers.filter(r => r.orderCount > 0 || r.activeReceivable > 0 || r.verifiedSettledAmt > 0);
        if (activeRiders.length > 0) {
          subHtml = `
            <div class="mt-2 pt-2 border-t border-amber-200/80 space-y-1">
              <div class="text-[10px] font-extrabold uppercase text-amber-900">🛵 Delivery Boy Sub-Ledgers (COD Receivable)</div>
              ${activeRiders.map(r => `
                <div onclick="openRiderCodSubLedgerReport('${API.escapeHTML(r.name)}')" title="Click to view Rider COD Statement"
                  class="cursor-pointer flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-amber-200/70 text-[11px] transition">
                  <div class="min-w-0">
                    <div class="font-extrabold text-stone-900 truncate">🛵 ${API.escapeHTML(r.name)}</div>
                    <div class="text-[10px] text-stone-500">
                      With Rider: <strong class="text-rose-700">₹${r.pendingDepositAmt.toFixed(0)}</strong> •
                      At Counter: <strong class="text-amber-800">₹${r.handoverPendingAmt.toFixed(0)}</strong> •
                      Settled: <strong class="text-emerald-700">₹${r.verifiedSettledAmt.toFixed(0)}</strong>
                    </div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="font-mono font-extrabold ${r.activeReceivable > 0 ? 'text-rose-700' : 'text-emerald-700'}">₹${r.activeReceivable.toFixed(2)}</div>
                    <div class="text-[9px] text-stone-400">Baki Due</div>
                  </div>
                </div>
              `).join('')}
            </div>
          `;
        }
      }

      if (String(l.id) === 'LDG-15') {
        const allBuyersW = Array.isArray(st.buyers) ? st.buyers : [];
        const activeWalletBuyers = allBuyersW
          .filter(b => Number(b.current_balance || 0) > 0 || String(b.acstatus || '').toUpperCase() === 'FROZEN')
          .sort((a, b) => Number(b.current_balance || 0) - Number(a.current_balance || 0));
        if (activeWalletBuyers.length > 0) {
          subHtml += `
            <div class="mt-2 pt-2 border-t border-emerald-200/80 space-y-1">
              <div class="text-[10px] font-extrabold uppercase text-emerald-900">💰 Active Buyer Wallets (LDG-15 Sub-Accounts)</div>
              ${activeWalletBuyers.slice(0, 8).map(b => `
                <div onclick="openBuyerWalletSubLedgerReport('${API.escapeHTML(String(b.buyerId))}')" title="Click to open Buyer Wallet Statement"
                  class="cursor-pointer flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200/70 text-[11px] transition">
                  <div class="min-w-0">
                    <div class="font-extrabold text-stone-900 truncate">${API.escapeHTML(b.name || 'Buyer')} <span class="font-mono text-[9px] text-stone-400">(${API.escapeHTML(b.wallet_id || b.buyerId)})</span></div>
                    <div class="text-[10px] text-stone-500">Main: ₹${Number(b.main_balance || 0).toFixed(0)} • Promo: ₹${Number(b.promo_balance || 0).toFixed(0)}${String(b.acstatus || '').toUpperCase() === 'FROZEN' ? ' • <strong class="text-rose-700">FROZEN</strong>' : ''}</div>
                  </div>
                  <div class="font-mono font-extrabold text-emerald-800 shrink-0">₹${Number(b.current_balance || 0).toFixed(2)}</div>
                </div>
              `).join('')}
            </div>
          `;
        }
      }

      if (myChildren.length > 0) {
        subHtml += `
          <div class="mt-2 pt-2 border-t border-indigo-200/80 space-y-1 pl-2">
            <div class="text-[10px] font-extrabold uppercase text-indigo-800">Sub-Ledgers under ${API.escapeHTML(l.id)}</div>
            ${myChildren.map(c => {
              const cBal = computeSingleLedgerBal(c);
              return `
                <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200/90 text-[11px]">
                  <div class="min-w-0">
                    <div class="font-medium text-stone-800 truncate">↳ ${API.escapeHTML(c.name)}</div>
                    <div class="text-[10px] text-stone-400 font-mono">${API.escapeHTML(c.id)} • Parent: ${API.escapeHTML(l.id)}</div>
                  </div>
                  <div class="font-mono font-semibold text-stone-800 shrink-0">₹${cBal.toFixed(2)}</div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      return `
        <div class="px-3 py-2 rounded-xl ${String(l.id) === 'LDG-8' ? 'bg-amber-50/60 border-amber-200' : 'bg-stone-50 border-stone-200/90'} border text-xs">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="font-extrabold text-stone-950 truncate">${API.escapeHTML(l.name)}</div>
              <div class="text-[10px] font-bold text-stone-500">${API.escapeHTML(l.accountType)} • <span class="font-mono text-stone-800">${API.escapeHTML(l.id)}</span></div>
            </div>
            <span class="font-mono font-extrabold text-stone-950 shrink-0">₹${bal.toFixed(2)}</span>
          </div>
          ${subHtml}
        </div>
      `;
    }).join('');

    const filteredEntries = getFilteredAccountingEntries();
    renderRecentEntriesTableWithPagination(filteredEntries);
    renderDaybookSplitReport();
  }

  let recentEntriesPage = 1;
  const RECENT_ENTRIES_PAGE_SIZE = 6;

  window.setRecentEntriesPage = function (pageNum) {
    const total = getFilteredAccountingEntries().length;
    const totalPages = Math.max(1, Math.ceil(total / RECENT_ENTRIES_PAGE_SIZE));
    recentEntriesPage = Math.min(totalPages, Math.max(1, Number(pageNum) || 1));
    renderRecentEntriesTableWithPagination(getFilteredAccountingEntries());
  };

  function renderRecentEntriesTableWithPagination(filteredEntries) {
    const tbody = document.getElementById('acc-entries-tbody');
    const pagEl = document.getElementById('acc-entries-pagination');
    if (!tbody) return;

    const list = Array.isArray(filteredEntries) ? filteredEntries : [];
    const totalPages = Math.max(1, Math.ceil(list.length / RECENT_ENTRIES_PAGE_SIZE));
    if (recentEntriesPage > totalPages) recentEntriesPage = totalPages;
    const start = (recentEntriesPage - 1) * RECENT_ENTRIES_PAGE_SIZE;
    const pageRows = list.slice(start, start + RECENT_ENTRIES_PAGE_SIZE);

    if (!pageRows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-stone-400">No accounting entries found for selected filters.</td></tr>`;
    } else {
      tbody.innerHTML = pageRows.map(e => `
        <tr class="hover:bg-stone-50">
          <td class="py-2.5 px-3 font-mono whitespace-nowrap">${API.escapeHTML(e.date)}<div class="text-[10px] text-stone-400">${API.escapeHTML(e.voucherNo || '')}</div></td>
          <td class="py-2.5 px-3 font-bold text-stone-800">${API.escapeHTML(e.ledgerName || '')}</td>
          <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded bg-stone-100 text-[10px] font-bold">${API.escapeHTML(e.accountType || '')}</span></td>
          <td class="py-2.5 px-3 text-stone-600 max-w-xs truncate">${API.escapeHTML(e.narration || '')}</td>
          <td class="py-2.5 px-3 text-right font-mono font-bold text-rose-700">${e.entrySide === 'Dr' ? `₹${Number(e.amount).toFixed(2)}` : '—'}</td>
          <td class="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">${e.entrySide === 'Cr' ? `₹${Number(e.amount).toFixed(2)}` : '—'}</td>
          <td class="py-2.5 px-3 text-center">
            ${String(e.voucherNo || '').startsWith('REV-')
              ? `<span class="px-1.5 py-0.5 rounded bg-stone-100 text-stone-400 text-[9px] font-bold">REV</span>`
              : `<button type="button" title="Reverse Voucher (Audit Trail)" onclick="deleteAccountingEntryAction('${API.escapeHTML(e.id)}', '${API.escapeHTML(e.voucherNo || '')}')" class="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold">↩️</button>`}
          </td>
        </tr>
      `).join('');
    }

    if (pagEl) {
      if (list.length <= RECENT_ENTRIES_PAGE_SIZE) {
        pagEl.innerHTML = `<span class="text-stone-400 font-mono">Showing ${list.length} entr${list.length === 1 ? 'y' : 'ies'}</span>`;
      } else {
        const btns = [];
        for (let p = 1; p <= totalPages; p++) {
          btns.push(`<button type="button" onclick="setRecentEntriesPage(${p})" class="px-2 py-0.5 rounded font-mono font-bold ${p === recentEntriesPage ? 'bg-stone-900 text-white' : 'bg-stone-100 hover:bg-stone-200 text-stone-700'}">${p}</button>`);
        }
        pagEl.innerHTML = `
          <div class="flex flex-wrap items-center gap-1">
            <button type="button" onclick="setRecentEntriesPage(1)" ${recentEntriesPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">« First</button>
            <button type="button" onclick="setRecentEntriesPage(${recentEntriesPage - 1})" ${recentEntriesPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">‹ Prev</button>
            ${btns.join('')}
            <button type="button" onclick="setRecentEntriesPage(${recentEntriesPage + 1})" ${recentEntriesPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Next ›</button>
            <button type="button" onclick="setRecentEntriesPage(${totalPages})" ${recentEntriesPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Last »</button>
          </div>
          <span class="text-stone-500 font-mono">Page ${recentEntriesPage}/${totalPages} (${list.length})</span>
        `;
      }
    }
  }

  let daybookPage = 1;
  let daybookPageSize = 10;
  let daybookViewMode = 'detailed'; // 'detailed' (Journal style) | 'compact' (Tally 1-row style)

  function addDaysToIsoDate(isoStr, deltaDays) {
    const base = isoStr && /^\d{4}-\d{2}-\d{2}$/.test(isoStr)
      ? new Date(isoStr + 'T12:00:00')
      : new Date();
    base.setDate(base.getDate() + Number(deltaDays || 0));
    const y = base.getFullYear();
    const m = String(base.getMonth() + 1).padStart(2, '0');
    const d = String(base.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  window.setDaybookViewMode = function (mode) {
    daybookViewMode = mode === 'compact' ? 'compact' : 'detailed';
    const dBtn = document.getElementById('db-view-detailed-btn');
    const cBtn = document.getElementById('db-view-compact-btn');
    if (dBtn) {
      dBtn.className = daybookViewMode === 'detailed'
        ? 'px-2.5 py-1 rounded-lg bg-stone-900 text-white font-extrabold transition'
        : 'px-2.5 py-1 rounded-lg text-stone-700 hover:bg-white font-bold transition';
    }
    if (cBtn) {
      cBtn.className = daybookViewMode === 'compact'
        ? 'px-2.5 py-1 rounded-lg bg-stone-900 text-white font-extrabold transition'
        : 'px-2.5 py-1 rounded-lg text-stone-700 hover:bg-white font-bold transition';
    }
    renderDaybookUnifiedReport(false);
  };

  window.setDaybookQuickDate = function (which) {
    const fEl = document.getElementById('daybook-from-date');
    const tEl = document.getElementById('daybook-to-date');
    const todayIso = API.getLocalISODate(0);
    if (which === 'last7') {
      if (fEl) fEl.value = addDaysToIsoDate(todayIso, -6);
      if (tEl) tEl.value = todayIso;
    } else if (which === 'month') {
      if (fEl) fEl.value = todayIso.slice(0, 7) + '-01';
      if (tEl) tEl.value = todayIso;
    } else {
      if (fEl) fEl.value = todayIso;
      if (tEl) tEl.value = todayIso;
    }
    daybookPage = 1;
    renderDaybookUnifiedReport(true);
  };

  window.setDaybookUnifiedPage = function (p) {
    daybookPage = Math.max(1, Number(p) || 1);
    renderDaybookUnifiedReport(false);
  };

  window.setDaybookUnifiedPageSize = function (sz) {
    daybookPageSize = Math.max(5, Number(sz) || 10);
    daybookPage = 1;
    renderDaybookUnifiedReport(false);
  };

  function classifyDaybookVoucherType(voucherNo, lines) {
    const vUp = String(voucherNo || '').trim().toUpperCase();
    if (vUp.startsWith('CNT-')) return 'Contra';
    if (vUp.startsWith('SALE-')) return 'Sales';
    if (vUp.startsWith('PUR-')) return 'Purchase';
    if (vUp.startsWith('RCP-') || vUp.startsWith('COD-') || vUp.startsWith('CAP-')) return 'Receipt';
    if (vUp.startsWith('EXP-') || vUp.startsWith('PAY-SAL-') || vUp.startsWith('SAL-')) return 'Payment';
    if (vUp.startsWith('JRN-') || vUp.startsWith('CLS-') || vUp.startsWith('REV-')) return 'Journal';
    if (vUp.startsWith('SUP-')) {
      const hasCredit = (lines || []).some(l => String(l.paymentMode || '').toLowerCase() === 'credit');
      if (hasCredit) return 'Purchase';
      const hasCashDr = (lines || []).some(l => String(l.ledgerId || '') === 'LDG-5' && String(l.entrySide || '') === 'Dr');
      return hasCashDr ? 'Receipt' : 'Payment';
    }
    const types = new Set((lines || []).map(l => String(l.accountType || '').trim()));
    if (types.has('Income')) return 'Receipt';
    if (types.has('Expense')) return 'Payment';
    return 'Journal';
  }

  function classifyDaybookPaymentBucket(rawMode) {
    const m = String(rawMode || '').trim().toLowerCase();
    if (!m || m === 'credit' || m.includes('receivable') || m.includes('baki')) return 'Credit';
    if (m === 'cash' || m === 'cash in hand') return 'Cash';
    return 'Bank/UPI';
  }

  function computeUnifiedDaybookData() {
    const fEl = document.getElementById('daybook-from-date');
    const tEl = document.getElementById('daybook-to-date');
    const todayIso = API.getLocalISODate(0);
    if (fEl && !fEl.value) fEl.value = todayIso;
    if (tEl && !tEl.value) tEl.value = todayIso;

    const fromD = fEl ? fEl.value : '';
    const toD = tEl ? tEl.value : '';
    const vchTypeFilter = document.getElementById('daybook-vch-type-filter')?.value || 'All';
    const modeFilter = document.getElementById('daybook-mode-filter')?.value || 'All';
    const showReversed = Boolean(document.getElementById('daybook-show-reversed')?.checked);

    const st = API.getState();
    const allEntries = Array.isArray(st.accountingEntries) ? st.accountingEntries : [];

    // Filter by date range and reversed visibility
    const dateEntries = allEntries.filter(e => {
      const amt = Number(e.amount || 0);
      if (amt <= 0) return false;
      const d = String(e.date || '').trim();
      if (fromD && d && d < fromD) return false;
      if (toD && d && d > toD) return false;
      const vNo = String(e.voucherNo || '').trim().toUpperCase();
      if (!showReversed && vNo.startsWith('REV-')) return false;
      return true;
    });

    // Group chronologically by (date + voucherNo)
    const groupMap = new Map();
    dateEntries.forEach(e => {
      const d = String(e.date || '').trim();
      const vNo = String(e.voucherNo || e.id || 'JV').trim();
      const key = `${d}__${vNo}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, { key, date: d, voucherNo: vNo, lines: [] });
      }
      groupMap.get(key).lines.push(e);
    });

    const vouchers = [];
    groupMap.forEach(g => {
      // Order Dr lines first, then Cr lines
      const sortedLines = [...g.lines].sort((a, b) => {
        const sa = String(a.entrySide || '').trim() === 'Dr' ? 0 : 1;
        const sb = String(b.entrySide || '').trim() === 'Dr' ? 0 : 1;
        if (sa !== sb) return sa - sb;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
      const vchType = classifyDaybookVoucherType(g.voucherNo, sortedLines);
      const primaryMode = String((sortedLines.find(l => l.paymentMode) || {}).paymentMode || 'Cash in Hand').trim();
      const modeBucket = classifyDaybookPaymentBucket(primaryMode);

      if (vchTypeFilter !== 'All' && vchType !== vchTypeFilter) return;
      if (modeFilter !== 'All' && modeBucket !== modeFilter) return;

      let vDr = 0;
      let vCr = 0;
      sortedLines.forEach(l => {
        const a = Number(l.amount || 0);
        if (String(l.entrySide || '').trim() === 'Dr') vDr = Number((vDr + a).toFixed(2));
        else vCr = Number((vCr + a).toFixed(2));
      });
      const drLine = sortedLines.find(l => String(l.entrySide || '').trim() === 'Dr') || sortedLines[0];
      const crLine = sortedLines.find(l => String(l.entrySide || '').trim() === 'Cr') || sortedLines[sortedLines.length - 1];
      const primaryNar = String((drLine && drLine.narration) || (crLine && crLine.narration) || '').trim();

      vouchers.push({
        date: g.date,
        voucherNo: g.voucherNo,
        voucherType: vchType,
        paymentMode: primaryMode,
        modeBucket,
        narration: primaryNar,
        drLine,
        crLine,
        lines: sortedLines,
        totalDr: vDr,
        totalCr: vCr,
        isBalanced: Math.abs(vDr - vCr) <= 0.01
      });
    });

    // Chronological sort: date ASC, voucherNo ASC
    vouchers.sort((a, b) => {
      const dc = String(a.date || '').localeCompare(String(b.date || ''));
      if (dc !== 0) return dc;
      return String(a.voucherNo || '').localeCompare(String(b.voucherNo || ''));
    });

    const grandDr = Number(vouchers.reduce((s, v) => s + v.totalDr, 0).toFixed(2));
    const grandCr = Number(vouchers.reduce((s, v) => s + v.totalCr, 0).toFixed(2));
    const diff = Number(Math.abs(grandDr - grandCr).toFixed(2));

    return {
      fromD,
      toD,
      vchTypeFilter,
      modeFilter,
      showReversed,
      vouchers,
      grandDr,
      grandCr,
      diff,
      isBalanced: diff <= 0.01
    };
  }

  function getDaybookTypeBadgeHtml(vType) {
    const clsMap = {
      Sales: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      Purchase: 'bg-amber-100 text-amber-900 border-amber-200',
      Receipt: 'bg-sky-100 text-sky-800 border-sky-200',
      Payment: 'bg-rose-100 text-rose-800 border-rose-200',
      Contra: 'bg-teal-100 text-teal-800 border-teal-200',
      Journal: 'bg-purple-100 text-purple-800 border-purple-200'
    };
    return `<span class="px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${clsMap[vType] || 'bg-stone-100 text-stone-700 border-stone-200'}">${API.escapeHTML(vType)}</span>`;
  }

  window.renderDaybookUnifiedReport = function (resetPage = false) {
    const tbody = document.getElementById('daybook-unified-tbody');
    const tfoot = document.getElementById('daybook-unified-tfoot');
    const stripEl = document.getElementById('daybook-summary-strip');
    const pagEl = document.getElementById('daybook-pagination-bar');
    if (!tbody) return;

    if (resetPage) daybookPage = 1;
    const db = computeUnifiedDaybookData();

    const fDmy = document.getElementById('daybook-from-dmy');
    const tDmy = document.getElementById('daybook-to-dmy');
    if (fDmy) fDmy.textContent = formatIsoToDmy(db.fromD);
    if (tDmy) tDmy.textContent = formatIsoToDmy(db.toD);

    if (stripEl) {
      stripEl.innerHTML = `
        <div class="p-2.5 rounded-xl bg-stone-50 border border-stone-200 text-stone-900">
          <div class="text-[10px] font-sans font-bold uppercase text-stone-500">Vouchers in Period</div>
          <div class="text-sm font-extrabold">${db.vouchers.length} <span class="text-[10px] font-normal text-stone-500">(${daybookViewMode === 'compact' ? 'Compact' : 'Detailed'})</span></div>
        </div>
        <div class="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950">
          <div class="text-[10px] font-sans font-bold uppercase text-rose-700">Total Debit (Dr)</div>
          <div class="text-sm font-extrabold">₹${db.grandDr.toFixed(2)}</div>
        </div>
        <div class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950">
          <div class="text-[10px] font-sans font-bold uppercase text-emerald-700">Total Credit (Cr)</div>
          <div class="text-sm font-extrabold">₹${db.grandCr.toFixed(2)}</div>
        </div>
        <div class="p-2.5 rounded-xl border ${db.isBalanced ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-300 text-rose-900'}">
          <div class="text-[10px] font-sans font-bold uppercase">${db.isBalanced ? 'Golden Check' : 'Mismatch Alert'}</div>
          <div class="text-sm font-extrabold">${db.isBalanced ? '✅ Balanced (Dr == Cr)' : `⚠️ Diff: ₹${db.diff.toFixed(2)}`}</div>
        </div>
      `;
    }

    const totalVouchers = db.vouchers.length;
    const totalPages = Math.max(1, Math.ceil(totalVouchers / daybookPageSize));
    if (daybookPage > totalPages) daybookPage = totalPages;
    const vStart = (daybookPage - 1) * daybookPageSize;
    const pageVouchers = db.vouchers.slice(vStart, vStart + daybookPageSize);

    if (!pageVouchers.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-8 text-center text-stone-400">No vouchers found for selected date range and filters.</td></tr>`;
    } else if (daybookViewMode === 'compact') {
      // Compact View (Tally Style — 1 Row per Voucher)
      tbody.innerHTML = pageVouchers.map(v => {
        const drName = v.drLine ? `${v.drLine.ledgerName || v.drLine.ledgerId}` : '—';
        const crName = v.crLine && v.crLine !== v.drLine ? `To ${v.crLine.ledgerName || v.crLine.ledgerId}` : '';
        return `
          <tr class="hover:bg-amber-50/40 ${!v.isBalanced ? 'bg-rose-50/40' : ''}">
            <td class="py-2 px-2.5 font-mono whitespace-nowrap">${API.escapeHTML(formatIsoToDmy(v.date))}</td>
            <td class="py-2 px-2.5 font-mono font-bold text-stone-900 whitespace-nowrap">${API.escapeHTML(v.voucherNo)}</td>
            <td class="py-2 px-2.5 whitespace-nowrap">${getDaybookTypeBadgeHtml(v.voucherType)}</td>
            <td class="py-2 px-2.5">
              <div class="font-bold text-stone-900">${API.escapeHTML(drName)}</div>
              ${crName ? `<div class="text-[10px] text-stone-500 pl-3">${API.escapeHTML(crName)}</div>` : ''}
            </td>
            <td class="py-2 px-2.5 text-stone-700 whitespace-nowrap">${API.escapeHTML(v.paymentMode)}</td>
            <td class="py-2 px-2.5 text-stone-600 max-w-xs truncate" title="${API.escapeHTML(v.narration)}">${API.escapeHTML(v.narration)}</td>
            <td class="py-2 px-2.5 text-right font-mono font-bold text-rose-700 whitespace-nowrap">₹${v.totalDr.toFixed(2)}</td>
            <td class="py-2 px-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">₹${v.totalCr.toFixed(2)}</td>
          </tr>
        `;
      }).join('');
    } else {
      // Detailed View (Journal Style — Multi-Row per Voucher with indented "To <Ledger>" Cr line)
      tbody.innerHTML = pageVouchers.map((v, vIdx) => {
        const stripeCls = vIdx % 2 === 1 ? 'bg-stone-50/50' : 'bg-white';
        return v.lines.map((ln, lIdx) => {
          const isFirst = lIdx === 0;
          const isCr = String(ln.entrySide || '').trim() === 'Cr';
          const amt = Number(ln.amount || 0);
          const groupLbl = ln.accountType ? `[${ln.accountType}]` : '';
          return `
            <tr class="${stripeCls} ${isFirst ? 'border-t-2 border-stone-200' : ''} hover:bg-amber-50/30">
              <td class="py-1.5 px-2.5 font-mono whitespace-nowrap ${isFirst ? 'font-bold text-stone-900' : 'text-transparent select-none'}">${API.escapeHTML(formatIsoToDmy(v.date))}</td>
              <td class="py-1.5 px-2.5 font-mono whitespace-nowrap ${isFirst ? 'font-bold text-stone-900' : 'text-stone-300 text-[10px]'}">${isFirst ? API.escapeHTML(v.voucherNo) : '↳'}</td>
              <td class="py-1.5 px-2.5 whitespace-nowrap">${isFirst ? getDaybookTypeBadgeHtml(v.voucherType) : ''}</td>
              <td class="py-1.5 px-2.5 ${isCr ? 'pl-7 text-stone-700' : 'font-bold text-stone-900'}">
                ${isCr ? '<span class="text-emerald-700 font-extrabold mr-1">To</span>' : ''}${API.escapeHTML(ln.ledgerName || ln.ledgerId || '')}
                <span class="text-[10px] font-normal text-stone-500 ml-1">${API.escapeHTML(groupLbl)}</span>
              </td>
              <td class="py-1.5 px-2.5 text-stone-600 whitespace-nowrap">${API.escapeHTML(ln.paymentMode || v.paymentMode)}</td>
              <td class="py-1.5 px-2.5 text-stone-600 max-w-xs truncate" title="${API.escapeHTML(ln.narration || '')}">${API.escapeHTML(ln.narration || '')}</td>
              <td class="py-1.5 px-2.5 text-right font-mono font-bold text-rose-700 whitespace-nowrap">${!isCr ? `₹${amt.toFixed(2)}` : '—'}</td>
              <td class="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">${isCr ? `₹${amt.toFixed(2)}` : '—'}</td>
            </tr>
          `;
        }).join('');
      }).join('');
    }

    if (tfoot) {
      tfoot.innerHTML = `
        <tr>
          <td colspan="6" class="py-2.5 px-2.5 text-right uppercase text-stone-800">
            DAYBOOK GRAND TOTAL (${totalVouchers} VOUCHER${totalVouchers === 1 ? '' : 'S'}) &bull; ${db.isBalanced ? '✅ BALANCED (DR == CR)' : `⚠️ DIFF: ₹${db.diff.toFixed(2)}`}
          </td>
          <td class="py-2.5 px-2.5 text-right text-rose-800 whitespace-nowrap">₹${db.grandDr.toFixed(2)}</td>
          <td class="py-2.5 px-2.5 text-right text-emerald-800 whitespace-nowrap">₹${db.grandCr.toFixed(2)}</td>
        </tr>
      `;
    }

    if (pagEl) {
      const nums = [];
      for (let p = 1; p <= totalPages; p++) {
        nums.push(`<button type="button" onclick="setDaybookUnifiedPage(${p})" class="px-2 py-0.5 rounded font-mono font-bold ${p === daybookPage ? 'bg-stone-900 text-white' : 'bg-stone-200/70 hover:bg-stone-300 text-stone-700'}">${p}</button>`);
      }
      pagEl.innerHTML = `
        <div class="flex flex-wrap items-center gap-1">
          <button type="button" onclick="setDaybookUnifiedPage(1)" ${daybookPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-200/70 hover:bg-stone-300 disabled:opacity-40 font-mono font-bold">« First</button>
          <button type="button" onclick="setDaybookUnifiedPage(${daybookPage - 1})" ${daybookPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-200/70 hover:bg-stone-300 disabled:opacity-40 font-mono font-bold">‹ Prev</button>
          ${nums.join('')}
          <button type="button" onclick="setDaybookUnifiedPage(${daybookPage + 1})" ${daybookPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-200/70 hover:bg-stone-300 disabled:opacity-40 font-mono font-bold">Next ›</button>
          <button type="button" onclick="setDaybookUnifiedPage(${totalPages})" ${daybookPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-200/70 hover:bg-stone-300 disabled:opacity-40 font-mono font-bold">Last »</button>
        </div>
        <div class="flex items-center gap-2 font-mono text-stone-600">
          <label class="text-[11px]">Vouchers/Page:</label>
          <select onchange="setDaybookUnifiedPageSize(this.value)" class="px-2 py-0.5 rounded-lg border border-stone-300 bg-white font-bold text-xs">
            ${[10, 25, 50].map(sz => `<option value="${sz}" ${daybookPageSize === sz ? 'selected' : ''}>${sz}</option>`).join('')}
          </select>
          <span>Page ${daybookPage}/${totalPages} (${totalVouchers} vouchers)</span>
        </div>
      `;
    }
  };

  window.renderDaybookSplitReport = window.renderDaybookUnifiedReport;

  window.exportDaybookReportPdf = function () {
    const db = computeUnifiedDaybookData();
    const cafeName = API.getState().settings?.header_cms?.cafeName || 'DAILY2KART';
    let rowsHtml = '';
    if (!db.vouchers.length) {
      rowsHtml = `<tr><td colspan="8" style="text-align:center;padding:18px;color:#78716c;">No vouchers in selected date range.</td></tr>`;
    } else if (daybookViewMode === 'compact') {
      rowsHtml = db.vouchers.map(v => {
        const drName = v.drLine ? `${v.drLine.ledgerName || v.drLine.ledgerId}` : '—';
        const crName = v.crLine && v.crLine !== v.drLine ? `To ${v.crLine.ledgerName || v.crLine.ledgerId}` : '';
        return `
          <tr>
            <td style="white-space:nowrap;font-family:monospace;">${API.escapeHTML(formatIsoToDmy(v.date))}</td>
            <td style="font-family:monospace;font-weight:700;">${API.escapeHTML(v.voucherNo)}</td>
            <td>${API.escapeHTML(v.voucherType)}</td>
            <td><strong>${API.escapeHTML(drName)}</strong>${crName ? `<div style="padding-left:10px;color:#57534e;">${API.escapeHTML(crName)}</div>` : ''}</td>
            <td>${API.escapeHTML(v.paymentMode)}</td>
            <td>${API.escapeHTML(v.narration)}</td>
            <td class="num dr">&#8377;${v.totalDr.toFixed(2)}</td>
            <td class="num cr">&#8377;${v.totalCr.toFixed(2)}</td>
          </tr>
        `;
      }).join('');
    } else {
      rowsHtml = db.vouchers.map(v => v.lines.map((ln, idx) => {
        const isFirst = idx === 0;
        const isCr = String(ln.entrySide || '').trim() === 'Cr';
        const amt = Number(ln.amount || 0);
        return `
          <tr>
            <td style="white-space:nowrap;font-family:monospace;">${isFirst ? API.escapeHTML(formatIsoToDmy(v.date)) : ''}</td>
            <td style="font-family:monospace;font-weight:700;">${isFirst ? API.escapeHTML(v.voucherNo) : ''}</td>
            <td>${isFirst ? API.escapeHTML(v.voucherType) : ''}</td>
            <td style="${isCr ? 'padding-left:16px;' : 'font-weight:700;'}">${isCr ? 'To ' : ''}${API.escapeHTML(ln.ledgerName || ln.ledgerId || '')} [${API.escapeHTML(ln.accountType || '')}]</td>
            <td>${API.escapeHTML(ln.paymentMode || v.paymentMode)}</td>
            <td>${API.escapeHTML(ln.narration || '')}</td>
            <td class="num dr">${!isCr ? amt.toFixed(2) : '—'}</td>
            <td class="num cr">${isCr ? amt.toFixed(2) : '—'}</td>
          </tr>
        `;
      }).join('')).join('');
    }

    const html = `
      <div class="header">
        <div>
          <div class="title">${API.escapeHTML(cafeName)} — DAYBOOK REPORT (${daybookViewMode === 'compact' ? 'COMPACT' : 'DETAILED'})</div>
          <div class="meta">Period: <strong>${API.escapeHTML(formatIsoToDmy(db.fromD))}</strong> to <strong>${API.escapeHTML(formatIsoToDmy(db.toD))}</strong> &bull; Type: <strong>${API.escapeHTML(db.vchTypeFilter)}</strong> &bull; Mode: <strong>${API.escapeHTML(db.modeFilter)}</strong></div>
        </div>
        <div class="meta-right">
          <div>Vouchers: <strong>${db.vouchers.length}</strong></div>
          <div>Generated: ${API.escapeHTML(formatIsoToDmy(API.getLocalISODate(0)))}</div>
        </div>
      </div>
      <div class="${db.isBalanced ? 'badge-ok' : 'badge-warn'}">
        ${db.isBalanced ? `GOLDEN CHECK PASSED: Total Dr &#8377;${db.grandDr.toFixed(2)} == Total Cr &#8377;${db.grandCr.toFixed(2)}` : `UNBALANCED PERIOD: Diff &#8377;${db.diff.toFixed(2)}`}
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Voucher No.</th>
            <th>Type</th>
            <th>Particulars (Ledger &amp; Group)</th>
            <th>Payment Mode</th>
            <th>Narration / Reference</th>
            <th class="num">Debit (Dr &#8377;)</th>
            <th class="num">Credit (Cr &#8377;)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="tot-row">
            <td colspan="6" class="num">DAYBOOK GRAND TOTAL (${db.vouchers.length} VOUCHERS)</td>
            <td class="num dr">&#8377;${db.grandDr.toFixed(2)}</td>
            <td class="num cr">&#8377;${db.grandCr.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    `;
    openCleanA4PrintWindow(`${cafeName} — Daybook (${formatIsoToDmy(db.fromD)} to ${formatIsoToDmy(db.toD)})`, html);
  };

  window.exportDaybookReportCsv = function () {
    const db = computeUnifiedDaybookData();
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Date', 'Voucher No.', 'Voucher Type', 'Particulars (Ledger & Group)', 'Payment Mode', 'Narration / Reference', 'Debit (Dr)', 'Credit (Cr)'].map(esc).join(',')
    ];
    db.vouchers.forEach(v => {
      v.lines.forEach(ln => {
        const isCr = String(ln.entrySide || '').trim() === 'Cr';
        const amt = Number(ln.amount || 0);
        rows.push([
          formatIsoToDmy(v.date),
          v.voucherNo,
          v.voucherType,
          `${isCr ? 'To ' : ''}${ln.ledgerName || ln.ledgerId || ''} [${ln.accountType || ''}]`,
          ln.paymentMode || v.paymentMode,
          ln.narration || '',
          !isCr ? amt.toFixed(2) : '0.00',
          isCr ? amt.toFixed(2) : '0.00'
        ].map(esc).join(','));
      });
    });
    rows.push(['GRAND TOTAL', `${db.vouchers.length} Vouchers`, db.isBalanced ? 'BALANCED' : `DIFF ${db.diff.toFixed(2)}`, '', '', '', db.grandDr.toFixed(2), db.grandCr.toFixed(2)].map(esc).join(','));
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `daily2kart_daybook_${db.fromD || API.getLocalISODate(0)}_to_${db.toD || API.getLocalISODate(0)}.csv`;
    a.click();
    showToast('📊 Unified Daybook Excel (CSV) downloaded!', 'success');
  };

  function entryMatchesSelectedLedgerHierarchy(e, ldgId, st) {
    const target = String(ldgId || 'all').trim();
    if (!target || target === 'all') return true;
    const eLdgId = String(e.ledgerId || '').trim();
    const eSubId = String(e.subAccountId || '').trim();
    if (eLdgId === target) return true;

    const ledgers = Array.isArray(st.ledgers) ? st.ledgers : [];
    const targetObj = ledgers.find(l => String(l.id || '').trim() === target);
    const isCbaChild = target.startsWith('CBA-') || (targetObj && String(targetObj.parentLedgerId || '').trim() === 'LDG-5');
    if (isCbaChild) {
      if (eSubId && eSubId === target) return true;
      const cbAcc = getCashBankAccountsList().find(a => String(a.id || '').trim() === target) ||
        (targetObj ? { id: target, name: targetObj.name, subType: target === 'CBA-CASH-DEFAULT' ? 'Cash' : 'Bank' } : null);
      if (cbAcc) return entryMatchesCashBankAccount(e, cbAcc, st.orders || []);
      return false;
    }

    // Parent control ledger: also include entries posted to any of its child sub-ledgers
    const childIds = new Set(
      ledgers
        .filter(c => String(c.parentLedgerId || '').trim() === target)
        .map(c => String(c.id || '').trim())
    );
    if (childIds.size > 0 && childIds.has(eLdgId)) return true;
    return false;
  }

  function getFilteredAccountingEntries() {
    const st = API.getState();
    const fromDate = document.getElementById('acc-from-date')?.value || '';
    const toDate = document.getElementById('acc-to-date')?.value || '';
    const typeF = document.getElementById('acc-type-filter')?.value || 'All';
    const ldgF = document.getElementById('acc-ledger-filter')?.value || 'all';

    return (st.accountingEntries || []).filter(e => {
      if (fromDate && e.date < fromDate) return false;
      if (toDate && e.date > toDate) return false;
      if (typeF !== 'All' && String(e.accountType || '').trim() !== typeF) return false;
      if (!entryMatchesSelectedLedgerHierarchy(e, ldgF, st)) return false;
      return true;
    });
  }

  function getUnverifiedRiderCodOrders(riderFilter = 'all') {
    const st = API.getState();
    return (st.orders || []).filter(o => {
      if (String(o.mode || '').trim() !== 'Delivery') return false;
      if (String(o.paymentMethod || '').toUpperCase() !== 'CASH') return false;
      if (o.status === 'Cancelled' || o.status === 'Returned') return false;
      const stg = String(o.deliveryStage || '').trim();
      if (stg === 'Buyer Not Received' || stg === 'Cash Verified') return false;
      const isDone = (o.status === 'Delivered' || o.status === 'Completed' || stg === 'Delivered' || stg === 'Handover Pending');
      if (!isDone) return false;
      if (riderFilter !== 'all') {
        const rName = String(o.deliveryBoyName || '').trim() || 'Unassigned';
        if (rName !== riderFilter) return false;
      }
      return true;
    });
  }

  window.openCashCollectionVerifyModal = function () {
    const st = API.getState();
    const sel = document.getElementById('cc-verify-rider-filter');
    if (sel) {
      const prev = sel.value || 'all';
      const delCodAll = (st.orders || []).filter(o => String(o.mode || '').trim() === 'Delivery' && String(o.paymentMethod || '').toUpperCase() === 'CASH');
      const names = Array.from(new Set(delCodAll.map(o => String(o.deliveryBoyName || '').trim() || 'Unassigned')));
      sel.innerHTML = `<option value="all">All Delivery Boys (${names.length})</option>` +
        names.map(n => `<option value="${API.escapeHTML(n)}">${API.escapeHTML(n)}</option>`).join('');
      if (names.includes(prev)) sel.value = prev;
    }
    renderCashCollectionVerifyModal();
    openModal('modal-cash-collection');
  };

  function resolvePartialCodSelection(payableOrders, rawPartialVal) {
    const getNetCodAmt = o => (o.balancePayable !== '' && o.balancePayable !== undefined && o.balancePayable !== null) ? Number(o.balancePayable) : Math.max(0, Number((Number(o.totalAmount || 0) - Number(o.walletUsed || 0)).toFixed(2)));
    const sumPayable = Number(payableOrders.reduce((s, o) => s + getNetCodAmt(o), 0).toFixed(2));
    const parsed = Number(rawPartialVal);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= sumPayable) {
      return {
        isPartial: false,
        receiveAmt: sumPayable,
        remainingDue: 0,
        settledOrders: payableOrders,
        pendingOrders: []
      };
    }
    let acc = 0;
    const settledOrders = [];
    const pendingOrders = [];
    for (let i = 0; i < payableOrders.length; i++) {
      const ord = payableOrders[i];
      const amt = getNetCodAmt(ord);
      if (settledOrders.length === 0 || Number((acc + amt).toFixed(2)) <= parsed) {
        settledOrders.push(ord);
        acc = Number((acc + amt).toFixed(2));
      } else {
        pendingOrders.push(ord);
      }
    }
    const receiveAmt = settledOrders.length > 0 ? acc : Number(parsed.toFixed(2));
    const remainingDue = Number(Math.max(0, sumPayable - receiveAmt).toFixed(2));
    return {
      isPartial: true,
      receiveAmt: receiveAmt,
      remainingDue: remainingDue,
      settledOrders: settledOrders,
      pendingOrders: pendingOrders
    };
  }

  window.renderCashCollectionVerifyModal = function () {
    const st = API.getState();
    const riderFilter = document.getElementById('cc-verify-rider-filter')?.value || 'all';
    const rawPartial = document.getElementById('cc-partial-deposit-amt')?.value;
    const payableOrders = getUnverifiedRiderCodOrders(riderFilter);
    const undeliveredCod = (st.orders || []).filter(o => {
      if (String(o.mode || '').trim() !== 'Delivery') return false;
      if (String(o.paymentMethod || '').toUpperCase() !== 'CASH') return false;
      if (riderFilter !== 'all' && (String(o.deliveryBoyName || '').trim() || 'Unassigned') !== riderFilter) return false;
      return String(o.deliveryStage || '').trim() === 'Buyer Not Received' || o.status === 'Returned' || o.status === 'Cancelled';
    });

    const netCodOf = o => (o.balancePayable !== '' && o.balancePayable !== undefined && o.balancePayable !== null) ? Number(o.balancePayable) : Math.max(0, Number((Number(o.totalAmount || 0) - Number(o.walletUsed || 0)).toFixed(2)));
    const sumPayable = payableOrders.reduce((s, o) => s + netCodOf(o), 0);
    const sumUndel = undeliveredCod.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const selPlan = resolvePartialCodSelection(payableOrders, rawPartial);
    const settleIds = new Set(selPlan.settledOrders.map(o => o.id));

    const badgesEl = document.getElementById('cc-verify-summary-badges');
    if (badgesEl) {
      badgesEl.innerHTML = `
        <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-bold">Receiving Now: ₹${selPlan.receiveAmt.toFixed(2)} (Total COD: ₹${sumPayable.toFixed(2)})</span>
        ${selPlan.remainingDue > 0 ? `<span class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold">Remaining Due: ₹${selPlan.remainingDue.toFixed(2)}</span>` : ''}
        <span class="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold">Not Received: ₹${sumUndel.toFixed(2)} (${undeliveredCod.length})</span>
      `;
    }

    const listEl = document.getElementById('cc-verify-orders-list');
    if (!listEl) return;
    if (!payableOrders.length && !undeliveredCod.length) {
      listEl.innerHTML = `<div class="text-center text-stone-400 py-6">No pending COD orders to verify for this filter.</div>`;
      return;
    }

    listEl.innerHTML =
      payableOrders.map(o => {
        const willSettle = settleIds.has(o.id);
        return `
        <div class="p-2.5 rounded-xl ${willSettle ? 'bg-white border-emerald-200' : 'bg-amber-50/70 border-amber-300'} border flex items-center justify-between gap-2">
          <div>
            <div class="font-bold text-stone-900">Token #${API.escapeHTML(String(o.token || ''))} • ${API.escapeHTML(o.buyerName || 'Guest')}</div>
            <div class="text-[11px] text-stone-500">Rider: <strong>${API.escapeHTML(o.deliveryBoyName || 'Unassigned')}</strong> • ${willSettle ? 'Included in Deposit' : 'Held for Next Deposit'}</div>
          </div>
          <div class="font-mono font-extrabold ${willSettle ? 'text-emerald-700' : 'text-amber-800'}">₹${netCodOf(o).toFixed(2)}${Number(o.walletUsed || 0) > 0 ? `<div class="text-[9px] text-stone-400">Wallet ₹${Number(o.walletUsed).toFixed(0)}</div>` : ''}</div>
        </div>
      `;
      }).join('') +
      undeliveredCod.map(o => `
        <div class="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200 flex items-center justify-between gap-2 opacity-85">
          <div>
            <div class="font-bold text-rose-900">Token #${API.escapeHTML(String(o.token || ''))} • ${API.escapeHTML(o.buyerName || 'Guest')}</div>
            <div class="text-[11px] text-rose-700">Rider: <strong>${API.escapeHTML(o.deliveryBoyName || 'Unassigned')}</strong> • ${API.escapeHTML(o.deliveryStage || o.status)} (Excluded from Cash)</div>
          </div>
          <div class="font-mono font-bold text-rose-700 line-through">₹${Number(o.totalAmount || 0).toFixed(2)}</div>
        </div>
      `).join('');
  };

  window.confirmAndPostRiderCashCollection = async function () {
    const riderFilter = document.getElementById('cc-verify-rider-filter')?.value || 'all';
    const rawPartial = document.getElementById('cc-partial-deposit-amt')?.value;
    const payableOrders = getUnverifiedRiderCodOrders(riderFilter);
    const totalPayable = payableOrders.reduce((s, o) => s + ((o.balancePayable !== '' && o.balancePayable !== undefined && o.balancePayable !== null) ? Number(o.balancePayable) : Math.max(0, Number((Number(o.totalAmount || 0) - Number(o.walletUsed || 0)).toFixed(2)))), 0);
    if (!payableOrders.length || totalPayable <= 0) {
      showToast('No unverified COD cash to receive', 'info');
      return;
    }

    const selPlan = resolvePartialCodSelection(payableOrders, rawPartial);
    const receiveAmt = selPlan.receiveAmt;
    const ordersToMarkVerified = selPlan.isPartial ? selPlan.settledOrders : payableOrders;
    const tokenList = ordersToMarkVerified.map(o => `#${o.token}`).join(', ');
    const riderLabel = riderFilter === 'all' ? 'Delivery Boys' : riderFilter;
    const admin = getActiveAdmin();

    for (let i = 0; i < ordersToMarkVerified.length; i++) {
      await API.pushMutation('syncDeliveryDispatch', {
        orderId: ordersToMarkVerified[i].id,
        deliveryStage: 'Cash Verified'
      });
    }

    const todayStr = API.getLocalISODate(0);
    const expectedNarration = selPlan.isPartial
      ? `Partial COD Cash Received from ${riderLabel} • Tokens: ${tokenList} (Bal Due: ₹${selPlan.remainingDue.toFixed(2)})`
      : `COD Cash Received from ${riderLabel} • Tokens: ${tokenList}`;
    const existingEntries = (API.getState().accountingEntries || []);
    const alreadyRecorded = existingEntries.some(e =>
      String(e.date || '').trim() === todayStr &&
      Number(e.amount || 0).toFixed(2) === Number(receiveAmt).toFixed(2) &&
      String(e.narration || '').trim() === expectedNarration
    );

    if (!alreadyRecorded && receiveAmt > 0) {
      const codVchNo = 'COD-' + Date.now().toString().slice(-5);
      const codAmt = Number(receiveAmt.toFixed(2));
      await API.pushMutation('addAccountingEntry', {
        entry: {
          id: 'VCH-CODDR-' + Date.now().toString().slice(-6),
          date: todayStr,
          voucherNo: codVchNo,
          autoVoucherPrefix: 'COD',
          ledgerId: 'LDG-5',
          subAccountId: 'CBA-CASH-DEFAULT',
          ledgerName: 'Cash & Bank Balance',
          accountType: 'Asset',
          entrySide: 'Dr',
          amount: codAmt,
          paymentMode: 'Cash in Hand',
          narration: expectedNarration,
          createdBy: admin ? admin.name : 'Owner',
          pairedOffset: {
            id: 'VCH-CODCR-' + Date.now().toString().slice(-6),
            ledgerId: 'LDG-8',
            subAccountId: '',
            ledgerName: 'Sundry Debtors (COD Receivable)',
            accountType: 'Asset',
            entrySide: 'Cr',
            amount: codAmt,
            paymentMode: 'COD Receivable',
            narration: `COD Receivable Settled from ${riderLabel} • Tokens: ${tokenList}`
          }
        }
      });
    }

    const pInp = document.getElementById('cc-partial-deposit-amt');
    if (pInp) pInp.value = '';
    closeModal('modal-cash-collection');
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showSuccessOkPopup('Successful ✔', `Verified ₹${receiveAmt.toFixed(2)} COD cash from ${riderLabel}${selPlan.remainingDue > 0 ? ` (₹${selPlan.remainingDue.toFixed(2)} due next)` : ' & added to Admin Cash'}!`);
  };

  const MULTI_LEDGER_MODES = ['COD Receivable'];

  window.openMultiLedgerReportModal = function () {
    const st = API.getState();
    const ledgers = st.ledgers || [];
    const sel = document.getElementById('mlr-ledger-select');
    if (sel) {
      const prev = sel.value || 'all';
      const cbAccounts = getCashBankAccountsList();
      const cbOpts = cbAccounts.map(a => {
        const icon = a.subType === 'Cash' ? '💵' : (a.subType === 'Bank' ? '🏦' : (a.subType === 'Card' ? '💳' : '📱'));
        const label = a.isDefault ? `Cash (${a.name})` : `${a.name} (${a.subType})`;
        return `<option value="cba:${API.escapeHTML(String(a.id))}">${icon} ${API.escapeHTML(label)} [LDG-5 • Asset]</option>`;
      }).join('');
      const cbGroupHtml = cbOpts
        ? `<optgroup label="LDG-5 • Cash &amp; Bank Balance (Asset)">${cbOpts}</optgroup>`
        : '';

      const riderSubs = computeRiderCodSubLedgers();
      const riderOpts = riderSubs.map(r => `<option value="ridercod:${API.escapeHTML(r.name)}">🛵 LDG-8 Rider: ${API.escapeHTML(r.name)} [Asset]</option>`).join('');
      const codAssetGroupHtml =
        `<optgroup label="LDG-8 • Sundry Debtors / COD Receivable (Asset)">` +
        `<option value="mode:COD Receivable">💳 COD Receivable (All Riders) [LDG-8 • Asset]</option>` +
        riderOpts +
        `</optgroup>`;

      const supSubs = Array.isArray(st.suppliers) ? st.suppliers : [];
      const supOpts = supSubs.map(s => `<option value="sup:${API.escapeHTML(String(s.id))}">🤝 LDG-7 Vendor: ${API.escapeHTML(s.name)} (${API.escapeHTML(s.id)}) [Liability]</option>`).join('');
      const supGroupHtml = supOpts
        ? `<optgroup label="LDG-7 • Sundry Creditors Vendor Payables &amp; Dues (Liability)">${supOpts}</optgroup>`
        : '';

      const allWltBuyers = Array.isArray(st.buyers) ? [...st.buyers] : [];
      const wltTxnBuyersSet = new Set((st.walletTransactions || []).map(wt => String(wt.buyerId || '').trim()));
      allWltBuyers.sort((a, b) => {
        const aAct = (Number(a.current_balance || 0) > 0 || wltTxnBuyersSet.has(String(a.buyerId))) ? 1 : 0;
        const bAct = (Number(b.current_balance || 0) > 0 || wltTxnBuyersSet.has(String(b.buyerId))) ? 1 : 0;
        if (bAct !== aAct) return bAct - aAct;
        return Number(b.current_balance || 0) - Number(a.current_balance || 0);
      });
      const wltBuyerOpts = allWltBuyers.map(b =>
        `<option value="wlt:${API.escapeHTML(String(b.buyerId))}">💰 ${API.escapeHTML(b.buyerId)} • ${API.escapeHTML(b.name || 'Buyer')} (Bal: ₹${Number(b.current_balance || 0).toFixed(0)})</option>`
      ).join('');
      const wltGroupHtml =
        `<optgroup label="LDG-15 • Customer Wallet Liability (Liability)">` +
        `<option value="LDG-15" style="font-weight:800;">🏦 LDG-15 • Consolidated (All Buyer Wallets)</option>` +
        wltBuyerOpts +
        `</optgroup>`;

      const nonCodModes = MULTI_LEDGER_MODES.filter(m => String(m).toLowerCase() !== 'cod receivable');
      const modeOpts = nonCodModes.map(m => `<option value="mode:${API.escapeHTML(m)}">${API.escapeHTML(m)} (Mode)</option>`).join('');
      const modeGroupHtml = modeOpts
        ? `<optgroup label="Payment Modes">${modeOpts}</optgroup>`
        : '';

      const hierLedgers = buildHierarchicalLedgersList(ledgers);
      const ctrlLdgOpts = hierLedgers.map(item => {
        const l = item.ledger;
        if (item.isChild) {
          return `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:400;">&nbsp;&nbsp;&nbsp;↳ ${API.escapeHTML(l.name)} [${API.escapeHTML(String(l.id))} • ${API.escapeHTML(l.accountType)}]</option>`;
        }
        return `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:800;">${API.escapeHTML(l.name)} [${API.escapeHTML(String(l.id))} • ${API.escapeHTML(l.accountType)}]</option>`;
      }).join('');
      const ctrlLdgGroupHtml = ctrlLdgOpts
        ? `<optgroup label="Parent Control Ledgers (Asset / Liability / Income / Expense)">${ctrlLdgOpts}</optgroup>`
        : '';

      sel.innerHTML =
        `<option value="all">All Ledgers &amp; Modes</option>` +
        cbGroupHtml +
        codAssetGroupHtml +
        supGroupHtml +
        wltGroupHtml +
        modeGroupHtml +
        ctrlLdgGroupHtml;
      const validVals = ['all', ...cbAccounts.map(a => 'cba:' + a.id), ...MULTI_LEDGER_MODES.map(m => 'mode:' + m), ...supSubs.map(s => 'sup:' + String(s.id)), ...allWltBuyers.map(b => 'wlt:' + String(b.buyerId)), ...riderSubs.map(r => 'ridercod:' + r.name), ...ledgers.map(l => String(l.id))];
      if (prev && validVals.includes(prev)) sel.value = prev;
    }
    const fromEl = document.getElementById('mlr-from-date');
    const toEl = document.getElementById('mlr-to-date');
    if (fromEl && !fromEl.value) fromEl.value = API.getLocalISODate(-30);
    if (toEl && !toEl.value) toEl.value = API.getLocalISODate(0);

    renderMultiLedgerReportView();
    openModal('modal-multi-ledger-report');
  };

  function entryMatchesMultiLedgerFilter(e, ldgId, st) {
    if (ldgId === 'all') return true;
    if (String(ldgId).startsWith('wlt:')) {
      const targetBid = String(ldgId).slice(4).trim();
      if (String(e.ledgerId || '').trim() !== 'LDG-15') return false;
      return String(e.subAccountId || '').trim() === targetBid;
    }
    if (String(ldgId).startsWith('sup:')) {
      const targetSupId = String(ldgId).slice(4).trim();
      const supObj = (st.suppliers || []).find(s => String(s.id).trim() === targetSupId);
      const supNameLow = supObj ? String(supObj.name || '').trim().toLowerCase() : '';
      const narLow = String(e.narration || '').trim().toLowerCase();
      const subMatch = String(e.subAccountId || '').trim() === targetSupId;
      const nameMatch = Boolean(supNameLow && (narLow.includes(`vendor: ${supNameLow}`) || narLow.includes(`(${supNameLow})`) || narLow.includes(`from ${supNameLow}`) || narLow.includes(`vendor ${supNameLow}`)));
      if (!subMatch && !nameMatch) return false;
      if (String(e.ledgerId || '') === 'LDG-7') return true;
      if (String(e.ledgerId || '') === 'LDG-1' && narLow.startsWith('paid vendor')) return true;
      return false;
    }
    if (String(ldgId).startsWith('ridercod:')) {
      const targetRiderLow = String(ldgId).slice(9).trim().toLowerCase();
      if (String(e.ledgerId || '') !== 'LDG-8') return false;
      const narLow = String(e.narration || '').trim().toLowerCase();
      if (narLow.includes(`rider: ${targetRiderLow}`) || narLow.includes(`from ${targetRiderLow}`)) return true;
      const vch = String(e.voucherNo || '').trim();
      if (vch.startsWith('SALE-#') || vch.startsWith('REV-#')) {
        const tokNum = Number(vch.replace(/^SALE-#|^REV-#/, '').trim());
        const linkedOrd = (st.orders || []).find(o => Number(o.token) === tokNum);
        const ordRiderLow = (String(linkedOrd?.deliveryBoyName || '').trim() || 'unassigned').toLowerCase();
        return ordRiderLow === targetRiderLow;
      }
      return false;
    }
    if (String(ldgId).startsWith('cba:')) {
      const cbaId = String(ldgId).slice(4);
      const acc = getCashBankAccountsList().find(a => String(a.id) === cbaId);
      if (!acc) return false;
      return entryMatchesCashBankAccount(e, acc, st.orders || []);
    }
    if (String(ldgId).startsWith('mode:')) {
      const targetMode = String(ldgId).slice(5).trim().toLowerCase();
      const rowMode = String(e.paymentMode || '').trim().toLowerCase();
      const rowType = String(e.accountType || '').trim().toLowerCase();
      const normTarget = targetMode === 'bank transfer' ? 'bank' : targetMode;
      const normRow = rowMode === 'bank transfer' ? 'bank' : rowMode;
      if (normTarget === 'cod receivable') {
        const vch = String(e.voucherNo || '').trim();
        const isLegacyDelCod = vch.startsWith('SALE-#') && (() => {
          const tokNum = Number(vch.replace('SALE-#', '').trim());
          const linkedOrd = (st.orders || []).find(o => Number(o.token) === tokNum);
          return Boolean(linkedOrd && String(linkedOrd.mode || '').trim() === 'Delivery' && String(linkedOrd.paymentMethod || '').toUpperCase() === 'CASH');
        })();
        if (String(e.ledgerId || '') === 'LDG-8') return true;
        if (normRow !== 'cod receivable' && !isLegacyDelCod) return false;
        return true;
      }
      return normRow === normTarget || rowType === targetMode;
    }
    return entryMatchesSelectedLedgerHierarchy(e, ldgId, st);
  }

  function computeMultiLedgerReportData() {
    const st = API.getState();
    const sel = document.getElementById('mlr-ledger-select');
    const ldgVal = sel ? sel.value : 'all';
    const ledgerName = sel && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : 'All Ledgers';
    const fromD = document.getElementById('mlr-from-date')?.value || '';
    const toD = document.getElementById('mlr-to-date')?.value || '';
    const entries = Array.isArray(st.accountingEntries) ? [...st.accountingEntries] : [];

    // 1. Master Opening Balance of selected sub-account or ledger
    let baseOpening = 0;
    if (ldgVal && String(ldgVal).startsWith('cba:')) {
      const acc = getCashBankAccountsList().find(a => String(a.id) === String(ldgVal).slice(4));
      if (acc) baseOpening = Number(acc.openingBalance || 0);
    } else if (ldgVal && ldgVal !== 'all' && !String(ldgVal).startsWith('mode:')) {
      const lObj = (st.ledgers || []).find(l => String(l.id) === String(ldgVal));
      const cbMatch = String(ldgVal).startsWith('CBA-') ? getCashBankAccountsList().find(a => String(a.id) === String(ldgVal)) : null;
      if (lObj && Number(lObj.openingBalance || 0) !== 0) baseOpening = Number(lObj.openingBalance || 0);
      else if (cbMatch) baseOpening = Number(cbMatch.openingBalance || 0);
      else if (lObj) baseOpening = Number(lObj.openingBalance || 0);
    }

    const matchingAll = entries
      .filter(e => entryMatchesMultiLedgerFilter(e, ldgVal, st))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    const selectedLedgerObj = (ldgVal && String(ldgVal).startsWith('cba:'))
      ? { accountType: 'Asset' }
      : (ldgVal && (String(ldgVal).startsWith('wlt:') || String(ldgVal).startsWith('sup:'))
          ? { accountType: 'Liability' }
          : ((ldgVal && ldgVal !== 'all' && !String(ldgVal).startsWith('mode:'))
              ? (st.ledgers || []).find(l => String(l.id) === String(ldgVal))
              : null));

    const accCat = String((selectedLedgerObj && selectedLedgerObj.accountType) || '').trim();
    const isDrNormalAccount = (accCat === 'Asset' || accCat === 'Expense' || ldgVal === 'all' || String(ldgVal).startsWith('mode:'));

    function resolveRowDrCr(r) {
      const amt = Math.abs(Number(r.amount || 0));
      const sideRaw = String(r.entrySide || '').trim().toLowerCase();
      if (sideRaw === 'dr' || sideRaw === 'debit') {
        return { drAmt: amt, crAmt: 0 };
      }
      if (sideRaw === 'cr' || sideRaw === 'credit') {
        return { drAmt: 0, crAmt: amt };
      }
      // Fallback only if entrySide is completely blank
      const vCode = String(r.voucherNo || '').trim().toUpperCase();
      const narLow = String(r.narration || '').toLowerCase();
      if (vCode.startsWith('COD-') && narLow.includes('received')) return { drAmt: amt, crAmt: 0 };
      if (vCode.startsWith('SUP-') || vCode.startsWith('SAL-') || vCode.startsWith('EXP-') || vCode.startsWith('PUR-')) {
        return { drAmt: 0, crAmt: amt };
      }
      return { drAmt: amt, crAmt: 0 };
    }

    const isCashAssetView = Boolean(
      (ldgVal && String(ldgVal).startsWith('cba:')) ||
      String(ldgVal || '').trim() === 'LDG-5' ||
      (ldgVal && String(ldgVal).startsWith('mode:') && String(ldgVal).slice(5).trim().toLowerCase() === 'cash in hand')
    );
    const isExpenseHeadView = (accCat === 'Expense');

    function computeSignedDelta(drAmt, crAmt) {
      // Standard Double-Entry: Asset/Expense -> +DR -CR; Liability/Capital/Income -> +CR -DR
      return (isDrNormalAccount || isCashAssetView || isExpenseHeadView)
        ? Number((drAmt - crAmt).toFixed(2))
        : Number((crAmt - drAmt).toFixed(2));
    }

    // Brought-Forward (B/F) Opening Balance from entries strictly before `fromD`
    let priorNet = 0;
    if (fromD) {
      matchingAll.forEach(e => {
        if (String(e.date || '') < fromD) {
          const { drAmt, crAmt } = resolveRowDrCr(e);
          priorNet = Number((priorNet + computeSignedDelta(drAmt, crAmt)).toFixed(2));
        }
      });
    }

    const effectiveOpening = Number((baseOpening + priorNet).toFixed(2));
    const periodRows = matchingAll.filter(e => {
      if (fromD && String(e.date || '') < fromD) return false;
      if (toD && String(e.date || '') > toD) return false;
      return true;
    });

    let drSum = 0;
    let crSum = 0;
    let runBal = effectiveOpening;

    const enrichedRows = periodRows.map(r => {
      const { drAmt, crAmt } = resolveRowDrCr(r);
      drSum = Number((drSum + drAmt).toFixed(2));
      crSum = Number((crSum + crAmt).toFixed(2));
      runBal = Number((runBal + computeSignedDelta(drAmt, crAmt)).toFixed(2));
      return Object.assign({}, r, {
        drAmount: drAmt,
        crAmount: crAmt,
        netBalance: runBal
      });
    });

    const closingBal = Number((effectiveOpening + computeSignedDelta(drSum, crSum)).toFixed(2));

    return {
      ldgVal,
      ledgerName,
      fromD: fromD || 'Start',
      toD: toD || 'Today',
      baseOpening,
      priorNet: Number(priorNet.toFixed(2)),
      effectiveOpening,
      drSum,
      crSum,
      closingBal,
      rows: enrichedRows
    };
  }

  function getMultiLedgerFilteredRows() {
    return computeMultiLedgerReportData().rows;
  }

  window.renderMultiLedgerReportView = function () {
    const bodyEl = document.getElementById('mlr-printable-body');
    if (!bodyEl) return;
    const rep = computeMultiLedgerReportData();

    const tableRows = rep.rows.map(r => `
      <tr>
        <td class="border border-stone-300 py-1.5 px-2 font-mono whitespace-nowrap">${API.escapeHTML(r.date || '')}</td>
        <td class="border border-stone-300 py-1.5 px-2 font-mono">${API.escapeHTML(r.voucherNo || '')}</td>
        <td class="border border-stone-300 py-1.5 px-2 font-bold">${API.escapeHTML(r.ledgerName || '')}</td>
        <td class="border border-stone-300 py-1.5 px-2 text-stone-600">${API.escapeHTML(r.narration || r.paymentMode || '')}</td>
        <td class="border border-stone-300 py-1.5 px-2 text-right font-mono text-rose-700">${r.drAmount.toFixed(2)}</td>
        <td class="border border-stone-300 py-1.5 px-2 text-right font-mono text-emerald-700">${r.crAmount.toFixed(2)}</td>
        <td class="border border-stone-300 py-1.5 px-2 text-right font-mono font-bold">${r.netBalance.toFixed(2)}</td>
      </tr>
    `).join('');

    const bfHint = rep.priorNet !== 0
      ? `<span class="text-[10px] font-normal text-stone-500 ml-1">(B/F from prior dates)</span>`
      : '';

    let supSummaryBar = '';
    if (String(rep.ldgVal || '').startsWith('sup:')) {
      const targetSupId = String(rep.ldgVal).slice(4).trim();
      const supObj = (API.getState().suppliers || []).find(s => String(s.id).trim() === targetSupId);
      const liveSheetDue = supObj ? Number(supObj.balanceDue || 0) : rep.closingBal;
      supSummaryBar = `
        <div class="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-mono">
          <div><span class="text-[10px] font-sans font-bold uppercase text-stone-500 block">Total Purchase (Cr.)</span><strong class="text-amber-900">₹${rep.crSum.toFixed(2)}</strong></div>
          <div><span class="text-[10px] font-sans font-bold uppercase text-stone-500 block">Total Payment (Dr.)</span><strong class="text-emerald-700">₹${rep.drSum.toFixed(2)}</strong></div>
          <div><span class="text-[10px] font-sans font-bold uppercase text-stone-500 block">Net Due (LDG-7)</span><strong class="text-rose-700">₹${liveSheetDue.toFixed(2)}</strong></div>
        </div>
      `;
    }

    bodyEl.innerHTML = `
      <div class="p-3 rounded-xl bg-stone-50 border border-stone-200 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="font-extrabold text-sm text-stone-900">DAILY2KART ERP — ${API.escapeHTML(rep.ledgerName)}</div>
          <div class="text-[11px] text-stone-500">Period: <strong>${API.escapeHTML(rep.fromD)}</strong> to <strong>${API.escapeHTML(rep.toD)}</strong> • Entries: <strong>${rep.rows.length}</strong></div>
        </div>
        <div class="font-mono text-xs font-extrabold text-stone-900">
          Opening Balance: <span class="text-sky-800">${rep.effectiveOpening.toFixed(2)}</span>${bfHint}
        </div>
      </div>
      ${supSummaryBar}
      <div class="overflow-x-auto border border-stone-200 rounded-xl">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="bg-stone-100 text-[10px] uppercase">
            <tr>
              <th class="border border-stone-300 py-2 px-2">Date</th>
              <th class="border border-stone-300 py-2 px-2">Voucher</th>
              <th class="border border-stone-300 py-2 px-2">Ledger Name</th>
              <th class="border border-stone-300 py-2 px-2">Narration</th>
              <th class="border border-stone-300 py-2 px-2 text-right">DR</th>
              <th class="border border-stone-300 py-2 px-2 text-right">CR</th>
              <th class="border border-stone-300 py-2 px-2 text-right">NET BAL</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows || `<tr><td colspan="7" class="border border-stone-300 py-5 text-center text-stone-400">No ledger entries in selected range.</td></tr>`}
            <tr class="bg-stone-100 font-extrabold">
              <td colspan="4" class="border border-stone-300 py-2 px-2">Total (Closing Bal: ${rep.closingBal.toFixed(2)})</td>
              <td class="border border-stone-300 py-2 px-2 text-right font-mono text-rose-700">${rep.drSum.toFixed(2)}</td>
              <td class="border border-stone-300 py-2 px-2 text-right font-mono text-emerald-700">${rep.crSum.toFixed(2)}</td>
              <td class="border border-stone-300 py-2 px-2 text-right font-mono text-stone-900">${rep.closingBal.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  };

  function openCleanA4PrintWindow(docTitle, bodyHtml) {
    const win = window.open('', '_blank');
    if (!win) {
      showToast('Please allow pop-ups in browser to print/save clean single-copy PDF', 'error');
      return;
    }
    win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${API.escapeHTML(docTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Inter', 'Segoe UI', Arial, sans-serif; color: #1c1917; font-size: 11px; margin: 0; padding: 0; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #292524; padding-bottom: 8px; margin-bottom: 10px; }
    .title { font-size: 15px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px; }
    .meta { font-size: 10.5px; color: #57534e; margin-top: 2px; }
    .meta-right { text-align: right; font-family: 'Consolas', 'Courier New', monospace; font-size: 10.5px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10.5px; }
    thead { display: table-header-group; }
    tfoot { display: table-row-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th, td { border: 1px solid #d6d3d1; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #f5f5f4; font-size: 9.5px; text-transform: uppercase; font-weight: 800; color: #44403c; }
    .num { text-align: right; font-family: 'Consolas', 'Courier New', monospace; white-space: nowrap; }
    .dr { color: #be123c; font-weight: 700; }
    .cr { color: #047857; font-weight: 700; }
    .bold { font-weight: 800; }
    .tot-row { background: #f5f5f4; font-weight: 800; }
    .badge-ok { display: inline-block; padding: 4px 8px; border-radius: 6px; background: #dcfce7; color: #166534; font-weight: 800; margin-bottom: 8px; }
    .badge-warn { display: inline-block; padding: 4px 8px; border-radius: 6px; background: #fee2e2; color: #991b1b; font-weight: 800; margin-bottom: 8px; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 180);
  }

  window.downloadMultiLedgerPdf = function () {
    const rep = computeMultiLedgerReportData();
    const st = API.getState();
    const cafeName = st.settings?.header_cms?.cafeName || 'DAILY2KART';
    const rowsHtml = rep.rows.length
      ? rep.rows.map(r => `
          <tr>
            <td style="white-space:nowrap;font-family:monospace;">${API.escapeHTML(formatIsoToDmy(r.date || ''))}</td>
            <td style="font-family:monospace;">${API.escapeHTML(r.voucherNo || '')}</td>
            <td class="bold">${API.escapeHTML(r.ledgerName || '')}</td>
            <td>${API.escapeHTML(r.narration || r.paymentMode || '')}</td>
            <td class="num dr">${r.drAmount.toFixed(2)}</td>
            <td class="num cr">${r.crAmount.toFixed(2)}</td>
            <td class="num bold">&#8377;${r.netBalance.toFixed(2)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="7" style="text-align:center;padding:18px;color:#78716c;">No ledger entries in selected date range.</td></tr>`;

    const html = `
      <div class="header">
        <div>
          <div class="title">${API.escapeHTML(cafeName)} — MULTI-LEDGER STATEMENT</div>
          <div class="meta">Ledger: <strong>${API.escapeHTML(rep.ledgerName)}</strong> &bull; Period: <strong>${API.escapeHTML(formatIsoToDmy(rep.fromD))}</strong> to <strong>${API.escapeHTML(formatIsoToDmy(rep.toD))}</strong></div>
        </div>
        <div class="meta-right">
          <div>Opening Bal (B/F): <strong>&#8377;${rep.effectiveOpening.toFixed(2)}</strong></div>
          <div>Generated: ${API.escapeHTML(formatIsoToDmy(API.getLocalISODate(0)))}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Voucher</th>
            <th>Ledger Name</th>
            <th>Narration</th>
            <th class="num">DR (&#8377;)</th>
            <th class="num">CR (&#8377;)</th>
            <th class="num">NET BAL (&#8377;)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="tot-row">
            <td colspan="4" class="num">TOTAL (${rep.rows.length} entries) &bull; CLOSING BALANCE: &#8377;${rep.closingBal.toFixed(2)}</td>
            <td class="num dr">&#8377;${rep.drSum.toFixed(2)}</td>
            <td class="num cr">&#8377;${rep.crSum.toFixed(2)}</td>
            <td class="num">&#8377;${rep.closingBal.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    `;
    openCleanA4PrintWindow(`${cafeName} — ${rep.ledgerName}`, html);
  };

  window.downloadMultiLedgerExcel = function () {
    const rep = computeMultiLedgerReportData();
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const metaLines = [
      ['DAILY2KART ERP', rep.ledgerName, `Period: ${rep.fromD} to ${rep.toD}`, '', '', 'Opening Balance:', rep.effectiveOpening.toFixed(2)].map(esc).join(','),
      ['Date', 'Voucher', 'Ledger Name', 'Narration', 'DR', 'CR', 'NET BAL'].map(esc).join(',')
    ];
    const rowLines = rep.rows.map(r => [
      r.date || '', r.voucherNo || '', r.ledgerName || '', r.narration || r.paymentMode || '',
      r.drAmount.toFixed(2), r.crAmount.toFixed(2), r.netBalance.toFixed(2)
    ].map(esc).join(','));
    const totalLine = ['Total', '', '', '', rep.drSum.toFixed(2), rep.crSum.toFixed(2), rep.closingBal.toFixed(2)].map(esc).join(',');
    const csvLines = [...metaLines, ...rowLines, totalLine];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `daily2kart_multi_ledger_${API.getLocalISODate(0)}.csv`;
    a.click();
    showToast('📊 Multi-Ledger Excel (CSV) downloaded with Opening & Closing Balance!', 'success');
  };

  function isParentControlLedger(l) {
    if (!l) return false;
    const pId = String(l.parentLedgerId || '').trim();
    if (pId && pId !== '-') return false;
    return true;
  }

  function buildHierarchicalLedgersList(ledgers) {
    const list = Array.isArray(ledgers) ? ledgers : [];
    const parents = list.filter(isParentControlLedger);
    const children = list.filter(l => !isParentControlLedger(l));
    const ordered = [];
    const attachedChildIds = new Set();

    parents.forEach(p => {
      ordered.push({ ledger: p, isChild: false, parent: null });
      children
        .filter(c => String(c.parentLedgerId || '').trim() === String(p.id || '').trim())
        .forEach(c => {
          ordered.push({ ledger: c, isChild: true, parent: p });
          attachedChildIds.add(String(c.id || '').trim());
        });
    });

    children.forEach(c => {
      if (!attachedChildIds.has(String(c.id || '').trim())) {
        ordered.push({ ledger: c, isChild: true, parent: null });
      }
    });
    return ordered;
  }

  window.populateLedgerParentDropdown = function () {
    const accType = document.getElementById('ldg-new-type')?.value || 'Expense';
    const parSel = document.getElementById('ldg-new-parent');
    if (!parSel) return;
    const st = API.getState();
    const ledgers = Array.isArray(st.ledgers) ? st.ledgers : [];
    const matching = ledgers.filter(l => String(l.accountType || '').trim() === accType && isParentControlLedger(l));
    const hasLdg9 = matching.some(l => String(l.id || '').trim() === 'LDG-9');
    const extraOpt = (accType === 'Expense' && !hasLdg9)
      ? `<option value="LDG-9" style="font-weight:700;">LDG-9 • Staff Salary Paid (Expense)</option>`
      : '';
    const optsHtml = matching.map(l =>
      `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:700;">${API.escapeHTML(String(l.id))} • ${API.escapeHTML(String(l.name))} (${API.escapeHTML(accType)})</option>`
    ).join('') + extraOpt;

    parSel.innerHTML = optsHtml || `<option value="-">New ${API.escapeHTML(accType)} Control Head</option>`;
    if (accType === 'Expense') {
      const ldg9Opt = Array.from(parSel.options).find(o => o.value === 'LDG-9');
      if (ldg9Opt) parSel.value = 'LDG-9';
    }
  };

  window.toggleNewParentLedgerInput = function () {
    const inp = document.getElementById('ldg-new-parent-custom');
    if (!inp) return;
    inp.classList.toggle('hidden');
    if (!inp.classList.contains('hidden')) inp.focus();
  };

  window.openLedgerHeadModal = function () {
    document.getElementById('ldg-new-name').value = '';
    document.getElementById('ldg-new-type').value = 'Expense';
    document.getElementById('ldg-new-opening').value = '0';
    const custInp = document.getElementById('ldg-new-parent-custom');
    if (custInp) { custInp.value = ''; custInp.classList.add('hidden'); }
    populateLedgerParentDropdown();
    openModal('modal-ledger-head');
  };

  window.saveLedgerHeadForm = async function () {
    const name = document.getElementById('ldg-new-name').value.trim();
    const accountType = document.getElementById('ldg-new-type').value;
    const openingBalance = Number(document.getElementById('ldg-new-opening').value) || 0;
    const custParent = document.getElementById('ldg-new-parent-custom')?.value.trim() || '';
    const selParentId = document.getElementById('ldg-new-parent')?.value.trim() || '-';

    if (!name) { showToast('Enter ledger head name', 'error'); return; }

    let parentLedgerId = selParentId && selParentId !== '-' ? selParentId : '-';
    if (custParent) {
      const newParentId = 'LDG-' + Date.now().toString().slice(-5);
      await API.pushMutation('saveLedger', {
        ledger: { id: newParentId, name: custParent, accountType, openingBalance: 0, parentLedgerId: '-', isDefault: true }
      });
      parentLedgerId = newParentId;
    }

    const isChild = parentLedgerId !== '-';
    await API.pushMutation('saveLedger', {
      ledger: { name, accountType, openingBalance, parentLedgerId, isDefault: !isChild }
    });
    closeModal('modal-ledger-head');
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showSuccessOkPopup('Successful ✔', `Ledger "${name}" (${isChild ? parentLedgerId : 'Default Parent'}) saved & closing balance synced!`);
  };

  window.focusJournalEntryForm = function () {
    const card = document.getElementById('acc-journal-entry-card');
    if (card && card.scrollIntoView) {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const amtInp = document.getElementById('acc-entry-amount');
    if (amtInp) amtInp.focus();
  };

  window.handleJournalEntryTypeChange = function () {
    const typeVal = document.getElementById('acc-entry-type')?.value || 'expense_dr';
    const primaryLbl = document.getElementById('acc-primary-ledger-label');
    const modeLbl = document.getElementById('acc-account-mode-label');
    const ldgSel = document.getElementById('acc-entry-ledger');
    if (!primaryLbl || !modeLbl) return;

    populateDynamicAccountDropdowns();
    const st = API.getState();
    const ledgers = st.ledgers || [];

    const hierAll = buildHierarchicalLedgersList(ledgers);
    const renderHierOpts = (list) => list.map(item => {
      const l = item.ledger;
      if (item.isChild) {
        return `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:400;">&nbsp;&nbsp;&nbsp;↳ ${API.escapeHTML(l.name)} (${API.escapeHTML(l.accountType)})</option>`;
      }
      return `<option value="${API.escapeHTML(String(l.id))}" style="font-weight:800;">${API.escapeHTML(l.name)} [${API.escapeHTML(String(l.id))} • ${API.escapeHTML(l.accountType)}]</option>`;
    }).join('');

    if (typeVal === 'capital_cr') {
      primaryLbl.textContent = 'Owner Capital Ledger (Cr.)';
      modeLbl.textContent = 'Deposited Into (Cash / Bank / UPI)';
      if (ldgSel) {
        const capLedgers = hierAll.filter(i => String(i.ledger.accountType || '').trim() === 'Capital');
        ldgSel.innerHTML = renderHierOpts(capLedgers.length ? capLedgers : hierAll);
        const capDef = ledgers.find(l => String(l.id) === 'LDG-13' || String(l.accountType) === 'Capital');
        if (capDef) ldgSel.value = capDef.id;
      }
    } else if (typeVal === 'receipt_cr') {
      primaryLbl.textContent = 'Income / Ledger Head (Cr.)';
      modeLbl.textContent = 'Received In (Cash / Bank / UPI / Card)';
      if (ldgSel) {
        ldgSel.innerHTML = renderHierOpts(hierAll);
      }
    } else if (typeVal === 'contra') {
      primaryLbl.textContent = 'To Account (Deposit Into)';
      modeLbl.textContent = 'From Account (Transfer Out)';
      if (ldgSel) {
        const cbAccounts = getCashBankAccountsList();
        ldgSel.innerHTML = cbAccounts.map(a => {
          const icon = a.subType === 'Cash' ? '💵' : (a.subType === 'Bank' ? '🏦' : (a.subType === 'Card' ? '💳' : '📱'));
          return `<option value="cba:${API.escapeHTML(String(a.id))}">${icon} ${API.escapeHTML(a.name)} (${API.escapeHTML(a.subType)})</option>`;
        }).join('');
      }
    } else if (typeVal === 'journal_jv') {
      primaryLbl.textContent = 'Debit Ledger (Dr.) *';
      modeLbl.textContent = 'Credit Ledger (Cr.) *';
      if (ldgSel) {
        ldgSel.innerHTML = renderHierOpts(hierAll);
      }
      const modeSel = document.getElementById('acc-entry-mode');
      if (modeSel) {
        modeSel.innerHTML = renderHierOpts(hierAll);
      }
    } else {
      primaryLbl.textContent = 'Expense / Ledger Head (Dr.)';
      modeLbl.textContent = 'Paid From (Cash / Bank / UPI / Card)';
      if (ldgSel) {
        ldgSel.innerHTML = renderHierOpts(hierAll);
      }
    }
    toggleJournalWalletBuyerPicker();
  };

  window.saveAccountingEntryForm = async function () {
    const st = API.getState();
    const allLedgers = st.ledgers || [];
    const ldgId = document.getElementById('acc-entry-ledger').value;
    const ledger = allLedgers.find(l => String(l.id) === String(ldgId));
    const date = document.getElementById('acc-entry-date').value || API.getLocalISODate(0);
    const entryType = document.getElementById('acc-entry-type')?.value || 'expense_dr';
    const amount = Number(document.getElementById('acc-entry-amount').value);
    const paymentMode = document.getElementById('acc-entry-mode').value;
    const partyRef = (document.getElementById('acc-entry-party')?.value || '').trim();
    const noteText = (document.getElementById('acc-entry-narration')?.value || '').trim();
    const admin = getActiveAdmin();
    const createdByName = admin ? admin.name : 'Owner';
    const autoPrefix = entryType === 'journal_jv' ? 'JRN' : (entryType === 'capital_cr' ? 'CAP' : (entryType === 'receipt_cr' ? 'RCP' : (entryType === 'contra' ? 'CNT' : 'EXP')));
    const stampShort = Date.now().toString().slice(-6);
    const tmpVchNo = autoPrefix + '-' + stampShort.slice(-5);
    const partyTag = partyRef ? `[${partyRef}]` : '';
    const baseNarration = [partyTag, noteText].filter(Boolean).join(' ');
    const isLdg15Involved = String(ldgId || '').trim() === 'LDG-15' || (entryType === 'journal_jv' && String(paymentMode || '').trim() === 'LDG-15');
    const walletBuyerId = isLdg15Involved ? String(document.getElementById('acc-entry-wallet-buyer')?.value || '').trim() : '';
    const walletBucket = isLdg15Involved ? String(document.getElementById('acc-entry-wallet-bucket')?.value || 'MAIN').trim() : 'MAIN';
    if (isLdg15Involved && !walletBuyerId) {
      showToast('Audit Rule: Select a specific Buyer Wallet for LDG-15 entry', 'error');
      return;
    }
    let pushRes = null;

    if (entryType === 'journal_jv') {
      const crLedger = allLedgers.find(l => String(l.id) === String(paymentMode));
      if (!ledger || !crLedger || !amount || amount <= 0) {
        showToast('Select both Debit Ledger, Credit Ledger, and a positive amount', 'error');
        return;
      }
      if (String(ledger.id) === String(crLedger.id)) {
        showToast('Debit Ledger and Credit Ledger cannot be the same', 'error');
        return;
      }
      const drIsCba = String(ledger.id).startsWith('CBA-') || String(ledger.parentLedgerId || '') === 'LDG-5';
      const crIsCba = String(crLedger.id).startsWith('CBA-') || String(crLedger.parentLedgerId || '') === 'LDG-5';
      const jrnNar = [baseNarration || `Journal: ${ledger.name} Dr / To ${crLedger.name}`].join(' ');
      pushRes = await API.pushMutation('addAccountingEntry', {
        entry: {
          id: 'VCH-' + stampShort,
          date,
          voucherNo: tmpVchNo,
          autoVoucherPrefix: 'JRN',
          ledgerId: drIsCba ? 'LDG-5' : ledger.id,
          subAccountId: String(ledger.id) === 'LDG-15' ? walletBuyerId : (drIsCba ? ledger.id : String(ledger.id || '').trim()),
          walletBuyerId, walletBucket,
          ledgerName: ledger.name,
          accountType: ledger.accountType || 'Asset',
          entrySide: 'Dr',
          amount,
          paymentMode: crIsCba ? crLedger.name : (drIsCba ? ledger.name : 'Journal'),
          narration: jrnNar,
          createdBy: createdByName,
          pairedOffset: {
            id: 'VCH-' + stampShort + '-CR',
            ledgerId: crIsCba ? 'LDG-5' : crLedger.id,
            subAccountId: String(crLedger.id) === 'LDG-15' ? walletBuyerId : (crIsCba ? crLedger.id : String(crLedger.id || '').trim()),
            ledgerName: crLedger.name,
            accountType: crLedger.accountType || 'Asset',
            entrySide: 'Cr',
            amount,
            paymentMode: crIsCba ? crLedger.name : 'Journal',
            narration: jrnNar
          }
        }
      });
    } else if (entryType === 'contra') {
      const cbAccounts = getCashBankAccountsList();
      const toAcc = String(ldgId).startsWith('cba:') ? cbAccounts.find(a => String(a.id) === String(ldgId).slice(4)) : cbAccounts.find(a => String(a.ledgerId) === String(ldgId));
      if (!toAcc || !amount || amount <= 0) { showToast('Select a valid To Account and positive amount', 'error'); return; }
      if (String(toAcc.name).trim().toLowerCase() === String(paymentMode).trim().toLowerCase()) { showToast('To Account and From Account cannot be the same', 'error'); return; }
      const fromAcc = cbAccounts.find(a => String(a.name).trim().toLowerCase() === String(paymentMode).trim().toLowerCase());
      pushRes = await API.pushMutation('addAccountingEntry', { entry: { id: 'VCH-' + stampShort, date, voucherNo: tmpVchNo, autoVoucherPrefix: 'CNT', ledgerId: 'LDG-5', subAccountId: toAcc.id, ledgerName: toAcc.name, accountType: 'Asset', entrySide: 'Dr', amount, paymentMode: toAcc.name, narration: `Contra Deposit Into ${toAcc.name} from ${paymentMode}${baseNarration ? ' — ' + baseNarration : ''}`, createdBy: createdByName, pairedOffset: { id: 'VCH-' + stampShort + '-CR', ledgerId: 'LDG-5', subAccountId: fromAcc ? fromAcc.id : 'CBA-CASH-DEFAULT', ledgerName: paymentMode, accountType: 'Asset', entrySide: 'Cr', narration: `Contra Transfer Out (${paymentMode}) to ${toAcc.name}${baseNarration ? ' — ' + baseNarration : ''}` } } });
    } else if (entryType === 'receipt_cr' || entryType === 'capital_cr') {
      if (!ledger || !amount || amount <= 0) { showToast('Select a valid ledger and positive amount', 'error'); return; }
      const matchedSub = getCashBankAccountsList().find(a => String(a.name).trim().toLowerCase() === String(paymentMode).trim().toLowerCase());
      const fullNarration = [entryType === 'capital_cr' ? `Owner Capital Introduced (${paymentMode})` : `Received In ${paymentMode}`, baseNarration].filter(Boolean).join(' • ');
      pushRes = await API.pushMutation('addAccountingEntry', { entry: { id: 'VCH-' + stampShort, date, voucherNo: tmpVchNo, autoVoucherPrefix: autoPrefix, ledgerId: 'LDG-5', subAccountId: matchedSub ? matchedSub.id : 'CBA-CASH-DEFAULT', ledgerName: 'Cash & Bank Balance', accountType: 'Asset', entrySide: 'Dr', amount, paymentMode, narration: fullNarration, createdBy: createdByName, walletBuyerId, walletBucket, pairedOffset: { id: 'VCH-' + stampShort + '-CR', ledgerId: ledger.id, subAccountId: String(ledger.id) === 'LDG-15' ? walletBuyerId : String(ledger.id || '').trim(), ledgerName: ledger.name, accountType: ledger.accountType || (entryType === 'capital_cr' ? 'Capital' : 'Income'), entrySide: 'Cr', narration: fullNarration } } });
    } else {
      if (!ledger || !amount || amount <= 0) { showToast('Select a valid ledger and positive amount', 'error'); return; }
      const matchedSub = getCashBankAccountsList().find(a => String(a.name).trim().toLowerCase() === String(paymentMode).trim().toLowerCase());
      const cashSubId = matchedSub ? matchedSub.id : 'CBA-CASH-DEFAULT';
      const fullNarration = [`Paid From ${paymentMode}`, baseNarration].filter(Boolean).join(' • ');
      pushRes = await API.pushMutation('addAccountingEntry', { entry: { id: 'VCH-' + stampShort, date, voucherNo: tmpVchNo, autoVoucherPrefix: 'EXP', ledgerId: ledger.id, subAccountId: String(ledger.id) === 'LDG-15' ? walletBuyerId : String(ledger.id || '').trim(), walletBuyerId, walletBucket, ledgerName: ledger.name, accountType: ledger.accountType || 'Expense', entrySide: 'Dr', amount, paymentMode, narration: fullNarration, createdBy: createdByName, pairedOffset: { id: 'VCH-' + stampShort + '-CR', ledgerId: 'LDG-5', subAccountId: cashSubId, ledgerName: 'Cash & Bank Balance', accountType: 'Asset', entrySide: 'Cr', narration: fullNarration } } });
    }
    const finalVchNo = (pushRes && pushRes.result && pushRes.result.voucherNo) || tmpVchNo;
    document.getElementById('acc-entry-amount').value = '';
    if (document.getElementById('acc-entry-party')) document.getElementById('acc-entry-party').value = '';
    document.getElementById('acc-entry-narration').value = '';
    if (API.hasCloudEndpoint() && API.isAutoSyncEnabled()) { await API.pullFromCloud('syncAdmin'); }
    renderAllModules();
    showSuccessOkPopup('Successful ✔', `Double-Entry (${finalVchNo}) saved to AccountingEntries & synced!`);
  };

  window.deleteAccountingEntryAction = async function (entryId, voucherNo) {
    const vLabel = voucherNo || entryId;
    if (!confirm(`Pass a balanced Reversal Entry (REV-${vLabel}) for audit trail?\n\nOriginal entry stays preserved and Dr/Cr will be reversed cleanly.`)) return;
    const admin = getActiveAdmin();
    const res = await API.pushMutation('reverseAccountingVoucher', {
      entryId,
      voucherNo: voucherNo || '',
      createdBy: admin ? admin.name : 'Owner'
    });
    if (res && res.ok === false && res.error) {
      showToast(res.error, 'error');
      return;
    }
    if (API.hasCloudEndpoint() && API.isAutoSyncEnabled()) {
      await API.pullFromCloud('syncAdmin');
    }
    renderAllModules();
    showSuccessOkPopup('Reversed ✔', `Balanced Reversal Voucher (REV-${vLabel}) posted with full audit trail!`);
  };

  let ledgerModalPage = 1;
  const LEDGER_MODAL_PAGE_SIZE = 7;

  window.setLedgerModalPage = function (pageNum) {
    ledgerModalPage = Math.max(1, Number(pageNum) || 1);
    renderLedgerStatementModalContent();
  };

  window.openLedgerPdfReportModal = function () {
    const st = API.getState();
    const ledgers = st.ledgers || [];
    const fEl = document.getElementById('lr-modal-from-date');
    const tEl = document.getElementById('lr-modal-to-date');
    const lSel = document.getElementById('lr-modal-ledger');
    const mainFrom = document.getElementById('acc-from-date')?.value || API.getLocalISODate(-30);
    const mainTo = document.getElementById('acc-to-date')?.value || API.getLocalISODate(0);
    const mainLdg = document.getElementById('acc-ledger-filter')?.value || 'all';

    if (fEl) fEl.value = mainFrom;
    if (tEl) tEl.value = mainTo;
    if (lSel) {
      lSel.innerHTML = `<option value="all">All Ledgers</option>` +
        buildHierarchicalLedgersList(ledgers).map(item => {
          const l = item.ledger;
          return `<option value="${API.escapeHTML(String(l.id))}">${item.isChild ? '&nbsp;&nbsp;↳ ' : ''}${API.escapeHTML(l.name)} [${API.escapeHTML(l.id)}]</option>`;
        }).join('');
      lSel.value = mainLdg;
    }

    ledgerModalPage = 1;
    renderLedgerStatementModalContent();
    openModal('modal-ledger-pdf');
  };

  window.renderLedgerStatementModalContent = function () {
    const fEl = document.getElementById('lr-modal-from-date');
    const tEl = document.getElementById('lr-modal-to-date');
    const lSel = document.getElementById('lr-modal-ledger');
    const fromD = fEl ? fEl.value : '';
    const toD = tEl ? tEl.value : '';
    const ldgVal = lSel ? lSel.value : 'all';
    let ldgLabel = lSel && lSel.options[lSel.selectedIndex] ? lSel.options[lSel.selectedIndex].text.replace(/&nbsp;/g, ' ') : 'All Ledgers';
    const lrBSelLbl = document.getElementById('lr-modal-buyer-filter');
    if (String(ldgVal || '').trim() === 'LDG-15' && lrBSelLbl && lrBSelLbl.value && lrBSelLbl.value !== 'all' && lrBSelLbl.options[lrBSelLbl.selectedIndex]) {
      ldgLabel = 'LDG-15 Wallet Passbook — ' + lrBSelLbl.options[lrBSelLbl.selectedIndex].text;
    }

    const fDmyEl = document.getElementById('lr-modal-from-dmy');
    const tDmyEl = document.getElementById('lr-modal-to-dmy');
    if (fDmyEl) fDmyEl.textContent = formatIsoToDmy(fromD);
    if (tDmyEl) tDmyEl.textContent = formatIsoToDmy(toD);

    const st = API.getState();
    const cafeName = st.settings?.header_cms?.cafeName || 'DAILY2KART';
    const allEntries = Array.isArray(st.accountingEntries) ? [...st.accountingEntries] : [];
    const ldgObj = (ldgVal && ldgVal !== 'all') ? (st.ledgers || []).find(l => String(l.id) === String(ldgVal)) : null;
    const isCbaPdf = Boolean(ldgVal && (String(ldgVal).startsWith('CBA-') || (ldgObj && String(ldgObj.parentLedgerId || '').trim() === 'LDG-5')));
    const cbPdfObj = isCbaPdf ? getCashBankAccountsList().find(a => String(a.id || '').trim() === String(ldgVal).trim()) : null;
    const baseOpen = isCbaPdf
      ? Number((ldgObj && Number(ldgObj.openingBalance || 0) !== 0) ? ldgObj.openingBalance : (cbPdfObj ? cbPdfObj.openingBalance : 0))
      : (ldgObj ? Number(ldgObj.openingBalance || 0) : 0);
    const isAssetDr = ['LDG-5', 'LDG-6', 'LDG-8'].includes(String(ldgVal || '').trim()) || isCbaPdf;

    const lrBuyerWrap = document.getElementById('lr-modal-buyer-wrap');
    const lrBuyerSel = document.getElementById('lr-modal-buyer-filter');
    let selectedPdfBuyerId = 'all';
    if (lrBuyerWrap && lrBuyerSel) {
      const isLdg15Pdf = String(ldgVal || '').trim() === 'LDG-15';
      lrBuyerWrap.classList.toggle('hidden', !isLdg15Pdf);
      if (isLdg15Pdf) {
        const prevB = lrBuyerSel.value || 'all';
        const bList = Array.isArray(st.buyers) ? [...st.buyers] : [];
        bList.sort((a, b) => Number(b.current_balance || 0) - Number(a.current_balance || 0));
        lrBuyerSel.innerHTML = `<option value="all">🏦 Consolidated — All Buyer Wallets (LDG-15)</option>` +
          bList.map(b => `<option value="${API.escapeHTML(String(b.buyerId))}">💰 ${API.escapeHTML(b.buyerId)} • ${API.escapeHTML(b.name || 'Buyer')} (Bal: ₹${Number(b.current_balance || 0).toFixed(2)})</option>`).join('');
        if (prevB && Array.from(lrBuyerSel.options).some(o => o.value === prevB)) lrBuyerSel.value = prevB;
        selectedPdfBuyerId = lrBuyerSel.value || 'all';
      }
    }

    const matchingAll = allEntries
      .filter(r => {
        if (!entryMatchesSelectedLedgerHierarchy(r, ldgVal, st)) return false;
        if (String(ldgVal || '').trim() === 'LDG-15' && selectedPdfBuyerId && selectedPdfBuyerId !== 'all') {
          return String(r.subAccountId || '').trim() === selectedPdfBuyerId;
        }
        return true;
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    const pdfLdgType = String((ldgObj && ldgObj.accountType) || '').trim();
    const isDrPlusPdf = (ldgVal === 'all') || isAssetDr || String(ldgVal || '').trim() === 'LDG-5' ||
      String(ldgVal || '').trim() === 'LDG-1' || pdfLdgType === 'Asset' || pdfLdgType === 'Expense';

    function getPdfRowSides(r) {
      const amt = Math.abs(Number(r.amount || 0));
      const sideRaw = String(r.entrySide || '').trim().toLowerCase();
      let drAmt = 0;
      let crAmt = 0;
      if (sideRaw === 'dr' || sideRaw === 'debit') {
        drAmt = amt;
      } else if (sideRaw === 'cr' || sideRaw === 'credit') {
        crAmt = amt;
      } else {
        const vC = String(r.voucherNo || '').trim().toUpperCase();
        const narLow = String(r.narration || '').toLowerCase();
        if (vC.startsWith('COD-') && narLow.includes('received')) crAmt = amt;
        else drAmt = amt;
      }
      const delta = isDrPlusPdf
        ? Number((drAmt - crAmt).toFixed(2))
        : Number((crAmt - drAmt).toFixed(2));
      return { drAmt, crAmt, delta };
    }

    let bfNet = 0;
    if (fromD) {
      matchingAll.forEach(r => {
        if (String(r.date || '') < fromD) {
          bfNet = Number((bfNet + getPdfRowSides(r).delta).toFixed(2));
        }
      });
    }
    const openingBal = Number((baseOpen + bfNet).toFixed(2));

    const rows = matchingAll.filter(r => {
      const d = String(r.date || '').trim();
      if (fromD && d && d < fromD) return false;
      if (toD && d && d > toD) return false;
      return true;
    });

    let runBal = openingBal;
    const enriched = rows.map(r => {
      const sides = getPdfRowSides(r);
      runBal = Number((runBal + sides.delta).toFixed(2));
      return Object.assign({}, r, { drAmt: sides.drAmt, crAmt: sides.crAmt, runBal });
    });

    const drTotal = Number(enriched.reduce((s, r) => s + Number(r.drAmt || 0), 0).toFixed(2));
    const crTotal = Number(enriched.reduce((s, r) => s + Number(r.crAmt || 0), 0).toFixed(2));
    const closingBal = enriched.length ? enriched[enriched.length - 1].runBal : openingBal;

    window.__lastLedgerPdfStatementData = {
      cafeName,
      fromD,
      toD,
      ldgLabel,
      openingBal,
      drTotal,
      crTotal,
      closingBal,
      enriched
    };

    const totalPages = Math.max(1, Math.ceil(enriched.length / LEDGER_MODAL_PAGE_SIZE));
    if (ledgerModalPage > totalPages) ledgerModalPage = totalPages;
    const start = (ledgerModalPage - 1) * LEDGER_MODAL_PAGE_SIZE;
    const pageRows = enriched.slice(start, start + LEDGER_MODAL_PAGE_SIZE);

    document.getElementById('ledger-report-printable').innerHTML = `
      <div class="border-b border-stone-300 pb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-base font-extrabold uppercase">${API.escapeHTML(cafeName)} — LEDGER STATEMENT</h3>
          <div class="text-[11px] text-stone-600">Period: <strong>${API.escapeHTML(formatIsoToDmy(fromD))}</strong> to <strong>${API.escapeHTML(formatIsoToDmy(toD))}</strong> • Ledger: <strong>${API.escapeHTML(ldgLabel)}</strong></div>
        </div>
        <div class="text-right font-mono text-[11px] text-stone-600">
          <div>Opening Bal (B/F): <strong class="text-sky-800">₹${openingBal.toFixed(2)}</strong></div>
          <div>Generated: ${API.escapeHTML(formatIsoToDmy(API.getLocalISODate(0)))}</div>
        </div>
      </div>

      <div class="max-h-80 overflow-y-auto overflow-x-auto border border-stone-300 rounded-lg">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="bg-stone-100 text-[10px] uppercase sticky top-0">
            <tr>
              <th class="border border-stone-300 py-2 px-2.5">Date</th>
              <th class="border border-stone-300 py-2 px-2.5">Ledger</th>
              <th class="border border-stone-300 py-2 px-2.5">Type</th>
              <th class="border border-stone-300 py-2 px-2.5">Particulars</th>
              <th class="border border-stone-300 py-2 px-2.5 text-right">Dr. (₹)</th>
              <th class="border border-stone-300 py-2 px-2.5 text-right">Cr. (₹)</th>
              <th class="border border-stone-300 py-2 px-2.5 text-right">Balance (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${pageRows.length ? pageRows.map(r => `
              <tr>
                <td class="border border-stone-300 py-1.5 px-2.5 font-mono whitespace-nowrap">${API.escapeHTML(formatIsoToDmy(r.date))}</td>
                <td class="border border-stone-300 py-1.5 px-2.5 font-bold">${API.escapeHTML(r.ledgerName || '')}</td>
                <td class="border border-stone-300 py-1.5 px-2.5">${API.escapeHTML(r.accountType || '')}</td>
                <td class="border border-stone-300 py-1.5 px-2.5">${API.escapeHTML(r.narration || r.paymentMode || '')}</td>
                <td class="border border-stone-300 py-1.5 px-2.5 text-right font-mono text-rose-700">${Number(r.drAmt || 0).toFixed(2)}</td>
                <td class="border border-stone-300 py-1.5 px-2.5 text-right font-mono text-emerald-700">${Number(r.crAmt || 0).toFixed(2)}</td>
                <td class="border border-stone-300 py-1.5 px-2.5 text-right font-mono font-bold">₹${Number(r.runBal || 0).toFixed(2)}</td>
              </tr>
            `).join('') : `<tr><td colspan="7" class="py-6 text-center text-stone-400">No entries for selected period/ledger.</td></tr>`}
          </tbody>
          <tfoot class="bg-stone-100 font-extrabold font-mono">
            <tr>
              <td colspan="4" class="border border-stone-300 py-2 px-2.5 text-right uppercase">Total Dr. / Cr. (${rows.length} entries) • Closing: ₹${closingBal.toFixed(2)}</td>
              <td class="border border-stone-300 py-2 px-2.5 text-right text-rose-800">₹${drTotal.toFixed(2)}</td>
              <td class="border border-stone-300 py-2 px-2.5 text-right text-emerald-800">₹${crTotal.toFixed(2)}</td>
              <td class="border border-stone-300 py-2 px-2.5 text-right text-stone-900">₹${closingBal.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    const pagEl = document.getElementById('ledger-modal-pagination');
    if (pagEl) {
      if (rows.length <= LEDGER_MODAL_PAGE_SIZE) {
        pagEl.innerHTML = `<span class="text-stone-400 font-mono">Showing ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</span>`;
      } else {
        const btns = [];
        for (let p = 1; p <= totalPages; p++) {
          btns.push(`<button type="button" onclick="setLedgerModalPage(${p})" class="px-2 py-0.5 rounded font-mono font-bold ${p === ledgerModalPage ? 'bg-stone-900 text-white' : 'bg-stone-100 hover:bg-stone-200 text-stone-700'}">${p}</button>`);
        }
        pagEl.innerHTML = `
          <div class="flex flex-wrap items-center gap-1">
            <button type="button" onclick="setLedgerModalPage(1)" ${ledgerModalPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">« First</button>
            <button type="button" onclick="setLedgerModalPage(${ledgerModalPage - 1})" ${ledgerModalPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">‹ Prev</button>
            ${btns.join('')}
            <button type="button" onclick="setLedgerModalPage(${ledgerModalPage + 1})" ${ledgerModalPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Next ›</button>
            <button type="button" onclick="setLedgerModalPage(${totalPages})" ${ledgerModalPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Last »</button>
          </div>
          <span class="text-stone-500 font-mono">Page ${ledgerModalPage}/${totalPages}</span>
        `;
      }
    }
  };



  window.printFullLedgerStatementPdf = function () {
    renderLedgerStatementModalContent();
    const d = window.__lastLedgerPdfStatementData;
    if (!d) { showToast('Nothing to print', 'error'); return; }
    const rowsHtml = d.enriched.length
      ? d.enriched.map(r => `
          <tr>
            <td style="white-space:nowrap;font-family:monospace;">${API.escapeHTML(formatIsoToDmy(r.date))}</td>
            <td style="font-family:monospace;">${API.escapeHTML(r.voucherNo || '')}</td>
            <td class="bold">${API.escapeHTML(r.ledgerName || '')}</td>
            <td>${API.escapeHTML(r.accountType || '')}</td>
            <td>${API.escapeHTML(r.narration || r.paymentMode || '')}</td>
            <td class="num dr">${Number(r.drAmt || 0).toFixed(2)}</td>
            <td class="num cr">${Number(r.crAmt || 0).toFixed(2)}</td>
            <td class="num bold">&#8377;${Number(r.runBal || 0).toFixed(2)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="8" style="text-align:center;padding:18px;color:#78716c;">No entries for selected period/ledger.</td></tr>`;

    const html = `
      <div class="header">
        <div>
          <div class="title">${API.escapeHTML(d.cafeName)} — LEDGER STATEMENT</div>
          <div class="meta">Period: <strong>${API.escapeHTML(formatIsoToDmy(d.fromD))}</strong> to <strong>${API.escapeHTML(formatIsoToDmy(d.toD))}</strong> &bull; Ledger: <strong>${API.escapeHTML(d.ldgLabel)}</strong></div>
        </div>
        <div class="meta-right">
          <div>Opening Bal (B/F): <strong>&#8377;${d.openingBal.toFixed(2)}</strong></div>
          <div>Generated: ${API.escapeHTML(formatIsoToDmy(API.getLocalISODate(0)))}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Vch No</th>
            <th>Ledger</th>
            <th>Type</th>
            <th>Particulars</th>
            <th class="num">DR. (&#8377;)</th>
            <th class="num">CR. (&#8377;)</th>
            <th class="num">BALANCE (&#8377;)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="tot-row">
            <td colspan="5" class="num">TOTAL DR. / CR. (${d.enriched.length} ENTRIES) &bull; CLOSING: &#8377;${d.closingBal.toFixed(2)}</td>
            <td class="num dr">&#8377;${d.drTotal.toFixed(2)}</td>
            <td class="num cr">&#8377;${d.crTotal.toFixed(2)}</td>
            <td class="num">&#8377;${d.closingBal.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    `;
    openCleanA4PrintWindow(`${d.cafeName} — Ledger Statement (${d.ldgLabel})`, html);
  };

  function computeTrialBalanceSnapshot() {
    const st = API.getState();
    const ledgers = Array.isArray(st.ledgers) ? st.ledgers : [];
    const entries = Array.isArray(st.accountingEntries) ? st.accountingEntries : [];
    const parentLedgers = ledgers.filter(isParentControlLedger);
    const childLedgers = ledgers.filter(l => !isParentControlLedger(l));
    const cbMap = Object.fromEntries(getCashBankAccountsList().map(a => [String(a.id).trim(), a]));

    // 1. Voucher-level Golden Check audit (detects any legacy single-leg / unbalanced vouchers)
    const vchMap = {};
    let totalVoucherDr = 0;
    let totalVoucherCr = 0;
    entries.forEach(e => {
      const amt = Number(e.amount || 0);
      const side = String(e.entrySide || '').trim();
      const vKey = String(e.voucherNo || e.id || 'UNKNOWN').trim();
      if (!vchMap[vKey]) vchMap[vKey] = { voucherNo: vKey, date: e.date || '', dr: 0, cr: 0, count: 0 };
      vchMap[vKey].count += 1;
      if (side === 'Dr') {
        vchMap[vKey].dr = Number((vchMap[vKey].dr + amt).toFixed(2));
        totalVoucherDr = Number((totalVoucherDr + amt).toFixed(2));
      } else {
        vchMap[vKey].cr = Number((vchMap[vKey].cr + amt).toFixed(2));
        totalVoucherCr = Number((totalVoucherCr + amt).toFixed(2));
      }
    });
    const unbalancedVouchers = Object.values(vchMap).filter(v => Math.abs(v.dr - v.cr) > 0.01);

    // 2. Ledger-level Trial Balance rows (Parent control ledgers, avoiding double-counting child CBA-*)
    const rows = parentLedgers.map(p => {
      const pid = String(p.id || '').trim();
      const accType = String(p.accountType || 'Expense').trim();
      const isDrNature = (accType === 'Asset' || accType === 'Expense');
      const myKids = childLedgers.filter(c => String(c.parentLedgerId || '').trim() === pid);
      const kidIds = new Set(myKids.map(c => String(c.id || '').trim()));

      let opening = Number(p.openingBalance || 0);
      if (pid !== 'LDG-5') {
        myKids.forEach(c => { opening = Number((opening + Number(c.openingBalance || 0)).toFixed(2)); });
      }

      let drSum = 0;
      let crSum = 0;
      entries.forEach(e => {
        const eid = String(e.ledgerId || '').trim();
        if (eid !== pid && !kidIds.has(eid)) return;
        const amt = Number(e.amount || 0);
        if (String(e.entrySide || '').trim() === 'Dr') drSum = Number((drSum + amt).toFixed(2));
        else crSum = Number((crSum + amt).toFixed(2));
      });

      const signedNet = isDrNature
        ? Number((opening + drSum - crSum).toFixed(2))
        : Number((opening + crSum - drSum).toFixed(2));

      let closeDr = 0;
      let closeCr = 0;
      if (isDrNature) {
        if (signedNet >= 0) closeDr = signedNet;
        else closeCr = Math.abs(signedNet);
      } else {
        if (signedNet >= 0) closeCr = signedNet;
        else closeDr = Math.abs(signedNet);
      }

      return {
        id: pid,
        name: p.name,
        accountType: accType,
        opening,
        drSum,
        crSum,
        closeDr,
        closeCr,
        children: myKids.map(c => {
          const cid = String(c.id || '').trim();
          const isCba = cid.startsWith('CBA-') || pid === 'LDG-5';
          const cOpen = isCba && cbMap[cid] ? Number(cbMap[cid].openingBalance || c.openingBalance || 0) : Number(c.openingBalance || 0);
          let cDr = 0;
          let cCr = 0;
          if (isCba) {
            const cbRef = cbMap[cid] || { id: cid, name: c.name, subType: cid === 'CBA-CASH-DEFAULT' ? 'Cash' : 'Bank' };
            entries.forEach(e => {
              if (!entryMatchesCashBankAccount(e, cbRef, st.orders || [])) return;
              const a = Number(e.amount || 0);
              if (e.entrySide === 'Dr') cDr = Number((cDr + a).toFixed(2));
              else cCr = Number((cCr + a).toFixed(2));
            });
          } else {
            entries.forEach(e => {
              if (String(e.ledgerId || '').trim() !== cid) return;
              const a = Number(e.amount || 0);
              if (e.entrySide === 'Dr') cDr = Number((cDr + a).toFixed(2));
              else cCr = Number((cCr + a).toFixed(2));
            });
          }
          const cNet = isDrNature ? Number((cOpen + cDr - cCr).toFixed(2)) : Number((cOpen + cCr - cDr).toFixed(2));
          return { id: cid, name: c.name, opening: cOpen, drSum: cDr, crSum: cCr, net: cNet };
        })
      };
    });

    const grandCloseDr = Number(rows.reduce((s, r) => s + r.closeDr, 0).toFixed(2));
    const grandCloseCr = Number(rows.reduce((s, r) => s + r.closeCr, 0).toFixed(2));
    const voucherDiff = Number(Math.abs(totalVoucherDr - totalVoucherCr).toFixed(2));
    const closeDiff = Number(Math.abs(grandCloseDr - grandCloseCr).toFixed(2));

    return {
      rows,
      totalVoucherDr,
      totalVoucherCr,
      voucherDiff,
      grandCloseDr,
      grandCloseCr,
      closeDiff,
      unbalancedVouchers
    };
  }

  window.openTrialBalanceModal = function () {
    renderTrialBalanceModal();
    openModal('modal-trial-balance');
  };

  window.renderTrialBalanceModal = function () {
    const tb = computeTrialBalanceSnapshot();
    const banner = document.getElementById('trial-balance-golden-banner');
    const body = document.getElementById('trial-balance-body');
    if (!banner || !body) return;

    const isMatched = tb.voucherDiff <= 0.01;
    banner.className = isMatched
      ? 'p-3 rounded-2xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-extrabold flex flex-wrap items-center justify-between gap-2'
      : 'p-3 rounded-2xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-extrabold flex flex-wrap items-center justify-between gap-2';
    const wRecon = computeWalletReconciliationSnapshot();
    const wBadge = wRecon.matched
      ? `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-mono text-[10px]">💰 Wallet Sync ✅ (Buyers ₹${wRecon.buyersSum.toFixed(2)} == LDG-15 ₹${wRecon.ldg15Bal.toFixed(2)})</span>`
      : `<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-mono text-[10px]">⚠️ Wallet Diff ₹${wRecon.diff.toFixed(2)} (Buyers ₹${wRecon.buyersSum.toFixed(2)} vs LDG-15 ₹${wRecon.ldg15Bal.toFixed(2)})</span>`;
    banner.innerHTML = (isMatched
      ? `<span>✅ GOLDEN CHECK PASSED: Voucher Total Dr (₹${tb.totalVoucherDr.toFixed(2)}) == Total Cr (₹${tb.totalVoucherCr.toFixed(2)})</span><span class="font-mono">Closing Dr: ₹${tb.grandCloseDr.toFixed(2)} | Cr: ₹${tb.grandCloseCr.toFixed(2)}</span>`
      : `<span>⚠️ LEGACY UNBALANCED VOUCHERS FOUND (${tb.unbalancedVouchers.length}): Voucher Dr ₹${tb.totalVoucherDr.toFixed(2)} vs Cr ₹${tb.totalVoucherCr.toFixed(2)} (Diff: ₹${tb.voucherDiff.toFixed(2)})</span><span class="font-mono text-[11px]">New V6.20.98 vouchers enforce Dr == Cr</span>`) + `<div class="w-full pt-1">${wBadge}</div>`;

    body.innerHTML = `
      <div class="overflow-x-auto border border-stone-200 rounded-xl">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="bg-stone-100 text-[10px] uppercase text-stone-600 sticky top-0">
            <tr>
              <th class="border border-stone-200 py-2 px-2.5">Ledger Head</th>
              <th class="border border-stone-200 py-2 px-2.5">Group</th>
              <th class="border border-stone-200 py-2 px-2.5 text-right">Opening (₹)</th>
              <th class="border border-stone-200 py-2 px-2.5 text-right">Total Dr (₹)</th>
              <th class="border border-stone-200 py-2 px-2.5 text-right">Total Cr (₹)</th>
              <th class="border border-stone-200 py-2 px-2.5 text-right">Closing Dr (₹)</th>
              <th class="border border-stone-200 py-2 px-2.5 text-right">Closing Cr (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${tb.rows.map(r => `
              <tr class="bg-white font-bold">
                <td class="border border-stone-200 py-2 px-2.5">${API.escapeHTML(r.name)} <span class="font-mono text-[10px] text-stone-400">[${API.escapeHTML(r.id)}]</span></td>
                <td class="border border-stone-200 py-2 px-2.5"><span class="px-1.5 py-0.5 rounded bg-stone-100 text-[10px]">${API.escapeHTML(r.accountType)}</span></td>
                <td class="border border-stone-200 py-2 px-2.5 text-right font-mono">${r.opening.toFixed(2)}</td>
                <td class="border border-stone-200 py-2 px-2.5 text-right font-mono text-rose-700">${r.drSum.toFixed(2)}</td>
                <td class="border border-stone-200 py-2 px-2.5 text-right font-mono text-emerald-700">${r.crSum.toFixed(2)}</td>
                <td class="border border-stone-200 py-2 px-2.5 text-right font-mono text-rose-800">${r.closeDr > 0 ? r.closeDr.toFixed(2) : '—'}</td>
                <td class="border border-stone-200 py-2 px-2.5 text-right font-mono text-emerald-800">${r.closeCr > 0 ? r.closeCr.toFixed(2) : '—'}</td>
              </tr>
              ${r.children.map(c => `
                <tr class="bg-stone-50/60 text-stone-600 text-[11px]">
                  <td class="border border-stone-200 py-1.5 pl-6 pr-2.5">↳ ${API.escapeHTML(c.name)} <span class="font-mono text-[9px] text-stone-400">[${API.escapeHTML(c.id)}]</span></td>
                  <td class="border border-stone-200 py-1.5 px-2.5 text-[10px]">Sub-Ledger</td>
                  <td class="border border-stone-200 py-1.5 px-2.5 text-right font-mono">${c.opening.toFixed(2)}</td>
                  <td class="border border-stone-200 py-1.5 px-2.5 text-right font-mono">${c.drSum.toFixed(2)}</td>
                  <td class="border border-stone-200 py-1.5 px-2.5 text-right font-mono">${c.crSum.toFixed(2)}</td>
                  <td colspan="2" class="border border-stone-200 py-1.5 px-2.5 text-right font-mono">Net: ₹${c.net.toFixed(2)}</td>
                </tr>
              `).join('')}
            `).join('')}
          </tbody>
          <tfoot class="bg-stone-100 font-extrabold font-mono">
            <tr>
              <td colspan="3" class="border border-stone-200 py-2.5 px-2.5 text-right uppercase">GRAND TOTAL</td>
              <td class="border border-stone-200 py-2.5 px-2.5 text-right text-rose-700">₹${tb.totalVoucherDr.toFixed(2)}</td>
              <td class="border border-stone-200 py-2.5 px-2.5 text-right text-emerald-700">₹${tb.totalVoucherCr.toFixed(2)}</td>
              <td class="border border-stone-200 py-2.5 px-2.5 text-right text-rose-900">₹${tb.grandCloseDr.toFixed(2)}</td>
              <td class="border border-stone-200 py-2.5 px-2.5 text-right text-emerald-900">₹${tb.grandCloseCr.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      ${tb.unbalancedVouchers.length ? `
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] space-y-1">
          <div class="font-extrabold text-amber-950">Historical Single-Leg / Unbalanced Vouchers (Pre-V6.20.98):</div>
          <div class="font-mono text-stone-700 max-h-28 overflow-y-auto">
            ${tb.unbalancedVouchers.slice(0, 20).map(v => `<div>${API.escapeHTML(v.date)} • <strong>${API.escapeHTML(v.voucherNo)}</strong> — Dr: ₹${v.dr.toFixed(2)} | Cr: ₹${v.cr.toFixed(2)}</div>`).join('')}
          </div>
        </div>
      ` : ''}
    `;
  };

  window.printTrialBalancePdf = function () {
    const tb = computeTrialBalanceSnapshot();
    const cafeName = API.getState().settings?.header_cms?.cafeName || 'DAILY2KART';
    const isMatched = tb.voucherDiff <= 0.01;
    const html = `
      <div class="header">
        <div>
          <div class="title">${API.escapeHTML(cafeName)} — TRIAL BALANCE</div>
          <div class="meta">Double-Entry Accounting Verification &bull; As on <strong>${API.escapeHTML(formatIsoToDmy(API.getLocalISODate(0)))}</strong></div>
        </div>
        <div class="meta-right">
          <div>Voucher Dr: <strong>&#8377;${tb.totalVoucherDr.toFixed(2)}</strong></div>
          <div>Voucher Cr: <strong>&#8377;${tb.totalVoucherCr.toFixed(2)}</strong></div>
        </div>
      </div>
      <div class="${isMatched ? 'badge-ok' : 'badge-warn'}">
        ${isMatched ? 'GOLDEN CHECK PASSED: Total Dr == Total Cr' : `LEGACY MISMATCH: Diff &#8377;${tb.voucherDiff.toFixed(2)} (${tb.unbalancedVouchers.length} pre-V6.20.98 vouchers)`}
      </div>
      <table>
        <thead>
          <tr>
            <th>Ledger Head</th>
            <th>Group</th>
            <th class="num">Opening (&#8377;)</th>
            <th class="num">Total Dr (&#8377;)</th>
            <th class="num">Total Cr (&#8377;)</th>
            <th class="num">Closing Dr (&#8377;)</th>
            <th class="num">Closing Cr (&#8377;)</th>
          </tr>
        </thead>
        <tbody>
          ${tb.rows.map(r => `
            <tr>
              <td class="bold">${API.escapeHTML(r.name)} [${API.escapeHTML(r.id)}]</td>
              <td>${API.escapeHTML(r.accountType)}</td>
              <td class="num">${r.opening.toFixed(2)}</td>
              <td class="num dr">${r.drSum.toFixed(2)}</td>
              <td class="num cr">${r.crSum.toFixed(2)}</td>
              <td class="num dr">${r.closeDr > 0 ? r.closeDr.toFixed(2) : '—'}</td>
              <td class="num cr">${r.closeCr > 0 ? r.closeCr.toFixed(2) : '—'}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot>
          <tr class="tot-row">
            <td colspan="3" class="num">GRAND TOTAL</td>
            <td class="num dr">&#8377;${tb.totalVoucherDr.toFixed(2)}</td>
            <td class="num cr">&#8377;${tb.totalVoucherCr.toFixed(2)}</td>
            <td class="num dr">&#8377;${tb.grandCloseDr.toFixed(2)}</td>
            <td class="num cr">&#8377;${tb.grandCloseCr.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    `;
    openCleanA4PrintWindow(`${cafeName} — Trial Balance`, html);
  };

  function formatCleanOrderDate(rawDate) {
    const s = String(rawDate || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }
    return s;
  }

  function formatCleanOrderTime(rawTime) {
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

  function renderOrderDeliveryDispatchBlock(o, st) {
    if (o.mode !== 'Delivery') return '';
    if (o.status === 'Cancelled' || o.status === 'Returned') return '';
    const riders = (st.deliveryRiders || []).filter(r => r.active !== false);
    const dCfg = st.settings.delivery_config || {};
    const stages = Array.isArray(dCfg.stages) && dCfg.stages.length
      ? dCfg.stages
      : ['Waiting for Pickup', 'Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'];
    const etas = Array.isArray(dCfg.etaPresets) && dCfg.etaPresets.length
      ? dCfg.etaPresets
      : ['5 min', '10 min', '15 min', 'Arriving Now'];

    const curRiderName = o.deliveryBoyName || '';
    const curRiderPhone = o.deliveryBoyPhone || '';
    const curStage = o.deliveryStage || 'Waiting for Pickup';
    const curEta = o.deliveryEta || '';

    const riderOptions = riders.map(r => {
      const sel = (r.name === curRiderName && String(r.phone || '') === String(curRiderPhone || '')) ? 'selected' : '';
      return `<option value="${API.escapeHTML(r.name)}|${API.escapeHTML(r.phone || '')}" ${sel}>${API.escapeHTML(r.name)} ${r.phone ? `(${API.escapeHTML(r.phone)})` : ''}</option>`;
    }).join('');

    return `
      <div class="bg-sky-50/80 border border-sky-200 rounded-xl p-2.5 text-xs space-y-2">
        <div class="flex items-center justify-between gap-1">
          <span class="font-extrabold text-sky-950">🛵 Delivery Boy Dispatch</span>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-800">
            ${API.escapeHTML(curStage)}${curEta ? ` • ${API.escapeHTML(curEta)}` : ''}
          </span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <select onchange="assignDeliveryRiderFromSelect('${API.escapeHTML(o.id)}', this.value)"
            class="px-2 py-1.5 rounded-lg border border-sky-300 bg-white text-[11px] font-bold">
            <option value="">-- Select Delivery Boy --</option>
            ${riderOptions}
          </select>
          <input type="text" id="disp-rider-custom-${API.escapeHTML(o.id)}" value="${API.escapeHTML(curRiderName)}"
            placeholder="Or Rider Name" class="px-2 py-1.5 rounded-lg border border-sky-300 bg-white text-[11px]" />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <input type="tel" id="disp-phone-custom-${API.escapeHTML(o.id)}" value="${API.escapeHTML(curRiderPhone)}"
            placeholder="Rider Phone" class="px-2 py-1 rounded-lg border border-sky-300 bg-white font-mono text-[11px]" />
          <input type="text" id="disp-route-custom-${API.escapeHTML(o.id)}" value="${API.escapeHTML(o.routeName || '')}"
            placeholder="Route / Location Zone" class="px-2 py-1 rounded-lg border border-sky-300 bg-white text-[11px]" />
        </div>
        <div class="flex gap-1.5">
          <input type="text" id="disp-eta-custom-${API.escapeHTML(o.id)}" value="${API.escapeHTML(curEta)}"
            placeholder="ETA (e.g. 5 min)" class="flex-1 px-2 py-1 rounded-lg border border-sky-300 bg-white font-mono text-[11px]" />
          <button type="button" onclick="saveOrderDispatchDetails('${API.escapeHTML(o.id)}')"
            class="px-3 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold shrink-0">Save</button>
        </div>

        <div class="flex flex-wrap gap-1">
          ${stages.map(stName => `
            <button type="button" onclick="quickSetDeliveryStage('${API.escapeHTML(o.id)}', '${API.escapeHTML(stName)}')"
              class="px-2 py-0.5 rounded-md border text-[10px] font-bold transition ${curStage === stName ? 'bg-sky-700 text-white border-sky-800' : 'bg-white text-sky-900 border-sky-200 hover:bg-sky-100'}">
              ${API.escapeHTML(stName)}
            </button>
          `).join('')}
        </div>

        <div class="flex flex-wrap gap-1 pt-0.5">
          ${etas.map(etaVal => `
            <button type="button" onclick="quickSetDeliveryEta('${API.escapeHTML(o.id)}', '${API.escapeHTML(etaVal)}')"
              class="px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold transition ${curEta === etaVal ? 'bg-amber-600 text-white border-amber-700' : 'bg-white text-stone-700 border-stone-200 hover:bg-amber-50'}">
              ⏱️ ${API.escapeHTML(etaVal)}
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }

  window.assignDeliveryRiderFromSelect = async function (orderId, val) {
    const [namePart, phonePart] = String(val || '').split('|');
    const order = API.getState().orders.find(o => String(o.id) === String(orderId));
    const curStage = order?.deliveryStage || 'Pickup Done';
    const curEta = order?.deliveryEta || '10 min';
    await API.pushMutation('syncDeliveryDispatch', {
      orderId,
      deliveryBoyName: namePart || '',
      deliveryBoyPhone: phonePart || '',
      deliveryStage: namePart ? curStage : 'Waiting for Pickup',
      deliveryEta: namePart ? curEta : ''
    });
    showToast(namePart ? `Assigned ${namePart}` : 'Delivery boy unassigned', 'success');
  };

  window.saveOrderDispatchDetails = async function (orderId) {
    const nameEl = document.getElementById(`disp-rider-custom-${orderId}`);
    const phoneEl = document.getElementById(`disp-phone-custom-${orderId}`);
    const routeEl = document.getElementById(`disp-route-custom-${orderId}`);
    const etaEl = document.getElementById(`disp-eta-custom-${orderId}`);
    const deliveryBoyName = nameEl ? nameEl.value.trim() : '';
    const deliveryBoyPhone = phoneEl ? phoneEl.value.trim() : '';
    const routeName = routeEl ? routeEl.value.trim() : '';
    const deliveryEta = etaEl ? etaEl.value.trim() : '';
    await API.pushMutation('syncDeliveryDispatch', {
      orderId,
      deliveryBoyName,
      deliveryBoyPhone,
      routeName,
      deliveryEta
    });
    showSuccessOkPopup('Successful ✔', 'Delivery dispatch & route synced!');
  };

  window.quickSetDeliveryStage = async function (orderId, stageName) {
    await API.pushMutation('syncDeliveryDispatch', {
      orderId,
      deliveryStage: stageName
    });
    showToast(`Delivery stage: ${stageName}`, 'success');
  };

  window.quickSetDeliveryEta = async function (orderId, etaVal) {
    await API.pushMutation('syncDeliveryDispatch', {
      orderId,
      deliveryEta: etaVal
    });
    showToast(`Delivery ETA updated: ${etaVal}`, 'success');
  };

  window.resetDeliveryRiderForm = function () {
    document.getElementById('rider-edit-id').value = '';
    document.getElementById('rider-name-input').value = '';
    document.getElementById('rider-phone-input').value = '';
    document.getElementById('rider-vehicle-input').value = 'Bike';
    const pinEl = document.getElementById('rider-pin-input');
    if (pinEl) { pinEl.value = 'Nir@2026'; pinEl.placeholder = '8-Char Passcode (e.g. Nir@2026)'; }
    document.getElementById('rider-active-check').checked = true;
  };

  window.editDeliveryRider = function (riderId) {
    const r = (API.getState().deliveryRiders || []).find(x => String(x.id) === String(riderId));
    if (!r) return;
    document.getElementById('rider-edit-id').value = r.id;
    document.getElementById('rider-name-input').value = r.name || '';
    document.getElementById('rider-phone-input').value = r.phone || '';
    document.getElementById('rider-vehicle-input').value = r.vehicle || 'Bike';
    const pinEl = document.getElementById('rider-pin-input');
    if (pinEl) { pinEl.value = ''; pinEl.placeholder = 'Blank = keep existing • Or set new (e.g. Nir@2026)'; }
    document.getElementById('rider-active-check').checked = r.active !== false;
  };

  window.saveDeliveryRiderForm = async function () {
    const id = document.getElementById('rider-edit-id').value.trim();
    const name = document.getElementById('rider-name-input').value.trim();
    const phone = document.getElementById('rider-phone-input').value.trim();
    const vehicle = document.getElementById('rider-vehicle-input').value.trim() || 'Bike';
    const pin = (document.getElementById('rider-pin-input')?.value || '').trim();
    const active = document.getElementById('rider-active-check').checked;
    if (!name || !phone) {
      showToast('Enter delivery boy name and phone', 'error');
      return;
    }
    if (!id && (!pin || pin.length < 6 || /\s/.test(pin))) {
      showToast('Enter a strong 6–24 char Rider Passcode (e.g. Nir@2026)', 'error');
      return;
    }
    if (pin && (pin.length < 6 || /\s/.test(pin))) {
      showToast('Rider Passcode must be 6–24 characters with no spaces (e.g. Nir@2026)', 'error');
      return;
    }
    const res = await API.pushMutation('saveDeliveryRider', { rider: { id, name, phone, vehicle, pin, active } });
    if (res && res.ok === false && res.error) {
      showToast(res.error, 'error');
      return;
    }
    resetDeliveryRiderForm();
    renderSettingsModule(true);
    showSuccessOkPopup('Successful ✔', 'Delivery boy & hashed Passcode saved & synced!');
  };

  window.deleteDeliveryRiderAction = async function (riderId) {
    await API.pushMutation('deleteDeliveryRider', { riderId });
    renderSettingsModule(true);
    showToast('Delivery boy removed', 'info');
  };

  window.saveDeliveryConfigForm = async function () {
    const feeAmount = Math.max(0, Number(document.getElementById('del-fee-amount').value) || 0);
    const freeAboveAmount = Math.max(0, Number(document.getElementById('del-free-above').value) || 0);
    const packagingAmount = Math.max(0, Number(document.getElementById('del-pkg-amount')?.value) || 0);
    const stages = (document.getElementById('del-stages-input').value || '')
      .split(',').map(s => s.trim()).filter(Boolean);
    const etaPresets = (document.getElementById('del-eta-input').value || '')
      .split(',').map(s => s.trim()).filter(Boolean);

    await API.pushMutation('saveSetting', {
      key: 'delivery_config',
      value: {
        feeAmount,
        freeAboveAmount,
        packagingAmount,
        stages: stages.length ? stages : ['Waiting for Pickup', 'Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'],
        etaPresets: etaPresets.length ? etaPresets : ['5 min', '10 min', '15 min', 'Arriving Now']
      }
    });
    showSuccessOkPopup('Successful ✔', 'Delivery fee, packaging charges, stages & ETA synced!');
  };


  function renderDashboard() {
    const st = API.getState();
    const today = API.getLocalISODate(0);
    const todayOrders = st.orders.filter(o => o.date === today && o.status !== 'Cancelled' && o.status !== 'Returned');

    const onlineRev = todayOrders.filter(o => o.source !== 'Inhouse').reduce((s, o) => s + Number(o.totalAmount), 0);
    const inhouseRev = todayOrders.filter(o => o.source === 'Inhouse').reduce((s, o) => s + Number(o.totalAmount), 0);
    const totalRev = onlineRev + inhouseRev;
    const activeQueue = st.orders.filter(o => ['Pending', 'Preparing', 'Ready', 'Out for Delivery'].includes(o.status));

    document.getElementById('dashboard-kpi-cards').innerHTML = `
      <div class="bg-white rounded-2xl border border-stone-200 p-4 shadow-sm">
        <div class="text-[11px] font-bold uppercase text-stone-500">Today's Total Sales</div>
        <div class="text-2xl font-mono font-extrabold text-emerald-700 mt-1">₹${totalRev.toFixed(2)}</div>
        <div class="text-[11px] text-stone-500 mt-1">${todayOrders.length} valid orders today</div>
      </div>
      <div class="bg-white rounded-2xl border border-stone-200 p-4 shadow-sm">
        <div class="text-[11px] font-bold uppercase text-stone-500">Online Storefront Sales</div>
        <div class="text-2xl font-mono font-extrabold text-amber-700 mt-1">₹${onlineRev.toFixed(2)}</div>
        <div class="text-[11px] text-stone-500 mt-1">${todayOrders.filter(o => o.source !== 'Inhouse').length} web orders</div>
      </div>
      <div class="bg-white rounded-2xl border border-stone-200 p-4 shadow-sm">
        <div class="text-[11px] font-bold uppercase text-stone-500">Inhouse Counter POS</div>
        <div class="text-2xl font-mono font-extrabold text-stone-900 mt-1">₹${inhouseRev.toFixed(2)}</div>
        <div class="text-[11px] text-stone-500 mt-1">${todayOrders.filter(o => o.source === 'Inhouse').length} counter bills</div>
      </div>
      <div onclick="switchAdminModule('orders')" class="cursor-pointer bg-amber-50 hover:bg-amber-100/80 rounded-2xl border border-amber-300 p-4 shadow-sm transition">
        <div class="text-[11px] font-bold uppercase text-amber-900">Active Kitchen Queue</div>
        <div class="text-2xl font-mono font-extrabold text-rose-700 mt-1">${activeQueue.length}</div>
        <div class="text-[11px] text-amber-800 mt-1">Click to process orders →</div>
      </div>
    `;

    const qEl = document.getElementById('dashboard-active-queue');
    if (!activeQueue.length) {
      qEl.innerHTML = `<div class="p-6 text-center text-xs text-stone-400 bg-stone-50 rounded-xl">All caught up! No pending orders right now.</div>`;
    } else {
      qEl.innerHTML = activeQueue.slice(0, 5).map(o => `
        <div class="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-mono font-extrabold text-sm">#${o.token}</span>
              ${renderStatusBadge(o.status)}
              <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-stone-200">${API.escapeHTML(o.source || 'Online')}</span>
            </div>
            <p class="text-xs text-stone-600 truncate mt-0.5">${API.escapeHTML(o.items.map(i => `${i.qty}× ${i.name}`).join(', '))}</p>
          </div>
          <span class="font-mono font-bold text-xs shrink-0">₹${Number(o.totalAmount).toFixed(0)}</span>
        </div>
      `).join('');
    }

    const alertItems = st.items.filter(i => i.stock === 'low_stock' || i.stock === 'sold_out');
    const stockEl = document.getElementById('dashboard-stock-alerts');
    if (!alertItems.length) {
      stockEl.innerHTML = `<div class="p-4 text-center text-xs text-emerald-700 bg-emerald-50 rounded-xl font-semibold">✅ All menu items are In Stock</div>`;
    } else {
      stockEl.innerHTML = alertItems.map(i => `
        <div class="flex items-center justify-between text-xs p-2.5 rounded-xl ${i.stock === 'sold_out' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900'}">
          <span class="font-bold truncate">${API.escapeHTML(i.name)}</span>
          <span class="font-extrabold uppercase text-[10px] shrink-0">${i.stock === 'sold_out' ? '⛔ Sold Out' : '⚠️ Low Stock'}</span>
        </div>
      `).join('');
    }

    const wait = st.settings.wait_settings || { estimate: '10–15 mins', highRush: false };
    document.getElementById('dash-wait-select').value = wait.estimate;
    document.getElementById('dash-rush-check').checked = Boolean(wait.highRush);
  }

  window.quickSaveWaitFromDash = async function () {
    const estimate = document.getElementById('dash-wait-select').value;
    const highRush = document.getElementById('dash-rush-check').checked;
    await API.pushMutation('saveSetting', { key: 'wait_settings', value: { estimate, highRush } });
    showToast('Wait time & rush status synced', 'success');
  };


  let posPresetsLoaded = false;
  function applyPosDefaultPresets() {
    if (posPresetsLoaded) return;
    const st = API.getState();
    const pr = st.settings.pos_defaults || { mode: 'Dine-In', payment: 'Cash' };
    const modeSel = document.getElementById('pos-order-mode');
    const pModeSel = document.getElementById('pos-preset-mode');
    const pPaySel = document.getElementById('pos-preset-pay');
    if (pModeSel) pModeSel.value = pr.mode || 'Dine-In';
    if (pPaySel) pPaySel.value = pr.payment || 'Cash';
    if (modeSel && (pr.mode === 'Dine-In' || pr.mode === 'Takeaway')) modeSel.value = pr.mode;
    if (pr.payment) setPosPayment(pr.payment);
    posPresetsLoaded = true;
  }

  window.savePosPresets = async function () {
    const mode = document.getElementById('pos-preset-mode')?.value || 'Dine-In';
    const payment = document.getElementById('pos-preset-pay')?.value || 'Cash';
    const modeSel = document.getElementById('pos-order-mode');
    if (modeSel) modeSel.value = mode;
    setPosPayment(payment);
    renderInhouseCart();
    await API.pushMutation('saveSetting', { key: 'pos_defaults', value: { mode, payment } });
    showToast(`POS defaults saved (${mode} • ${payment})`, 'success');
  };

  function renderPosQuickCombosStrip() {
    const strip = document.getElementById('pos-quick-combos-strip');
    if (!strip) return;
    const st = API.getState();
    const items = st.items || [];
    const pairings = Array.isArray(st.settings.signature_pairings) ? st.settings.signature_pairings : [];
    const btns = [];

    pairings.filter(p => p && p.active !== false && Array.isArray(p.itemIds) && p.itemIds.length >= 2).slice(0, 4).forEach(p => {
      const resolved = p.itemIds.map(id => items.find(i => String(i.id) === String(id))).filter(Boolean);
      if (resolved.length < 2) return;
      const regSum = resolved.reduce((s, i) => s + Number(i.price || 0), 0);
      const customPrice = Number(p.comboPrice || 0);
      const finalPrice = (customPrice > 0 && customPrice < regSum) ? customPrice : regSum;
      const soldOut = resolved.some(i => i.stock === 'sold_out');
      btns.push(`
        <button type="button" ${soldOut ? 'disabled' : ''} onclick="addPosComboToCart('${API.escapeHTML(String(p.id))}')"
          class="px-3 py-1.5 rounded-xl border text-[11px] font-bold whitespace-nowrap shrink-0 ${soldOut ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed' : 'bg-amber-50 hover:bg-amber-100 text-amber-950 border-amber-300'}">
          ⚡ ${API.escapeHTML(p.title)} <span class="font-mono">₹${finalPrice}</span>
        </button>
      `);
    });

    items.filter(i => i.stock !== 'sold_out').slice(0, 5).forEach(it => {
      btns.push(`
        <button type="button" onclick="addToPosCart('${API.escapeHTML(String(it.id))}')"
          class="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 text-[11px] font-bold whitespace-nowrap shrink-0">
          + ${API.escapeHTML(it.name)} <span class="font-mono text-amber-800">₹${Number(it.price || 0)}</span>
        </button>
      `);
    });

    strip.innerHTML = btns.join('') || `<span class="text-[11px] text-stone-400">No quick items available</span>`;
  }

  window.addPosComboToCart = function (pairId) {
    const st = API.getState();
    const combo = (st.settings.signature_pairings || []).find(p => String(p.id) === String(pairId));
    if (!combo) return;
    const resolved = (combo.itemIds || []).map(id => st.items.find(i => String(i.id) === String(id))).filter(Boolean);
    if (resolved.length < 2 || resolved.some(i => i.stock === 'sold_out')) {
      showToast('Combo item is sold out', 'error');
      return;
    }
    resolved.forEach(it => addToPosCart(it.id));
    showToast(`Added ${combo.title} to POS bill`, 'success');
  };

  window.updatePairingPhotoPreview = function () {
    const p1 = API.normalizeGPhotoUrl((document.getElementById('pair-photo-1')?.value || '').trim());
    const p2 = API.normalizeGPhotoUrl((document.getElementById('pair-photo-2')?.value || '').trim());
    const prev1 = document.getElementById('pair-photo-preview-1');
    const prev2 = document.getElementById('pair-photo-preview-2');
    if (prev1) prev1.innerHTML = p1 && API.isImageUrl(p1) ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(p1)}" class="img-fit-square" onerror="this.outerHTML='1'" />` : '1';
    if (prev2) prev2.innerHTML = p2 && API.isImageUrl(p2) ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(p2)}" class="img-fit-square" onerror="this.outerHTML='2'" />` : '2';
  };

  function renderAccountingExtras() {
    const tplBox = document.getElementById('acc-quick-templates');
    const sumBox = document.getElementById('acc-ek-click-summary');
    if (!tplBox || !sumBox) return;

    const templates = [
      { label: '🥛 Milk / Dairy (Cash)', ledgerName: 'Milk, Tea & Raw Materials', mode: 'Cash', note: 'Daily milk & dairy purchase' },
      { label: '📦 Packaging / Cups (UPI)', ledgerName: 'Packaging & Consumables', mode: 'UPI', note: 'Cups, carry bags & packaging' },
      { label: '⚡ Rent / Electricity (Bank)', ledgerName: 'Shop Rent & Electricity', mode: 'Bank', note: 'Shop rent / electricity bill' }
    ];

    tplBox.innerHTML = templates.map((t, idx) => `
      <button type="button" onclick="applyQuickExpenseTemplate(${idx})"
        class="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 text-[11px] font-bold transition">
        ${API.escapeHTML(t.label)}
      </button>
    `).join('');

    window.applyQuickExpenseTemplate = function (idx) {
      const tpl = templates[idx];
      if (!tpl) return;
      const st = API.getState();
      const typeEl = document.getElementById('acc-entry-type');
      if (typeEl) {
        typeEl.value = 'expense_dr';
        handleJournalEntryTypeChange();
      }
      const matchedLdg = (st.ledgers || []).find(l => String(l.name || '').toLowerCase().includes(tpl.ledgerName.split(' ')[0].toLowerCase()) && l.accountType === 'Expense')
        || (st.ledgers || []).find(l => l.accountType === 'Expense');
      if (matchedLdg) document.getElementById('acc-entry-ledger').value = matchedLdg.id;
      const modeVal = tpl.mode === 'Bank' ? 'Bank Transfer' : tpl.mode;
      document.getElementById('acc-entry-mode').value = modeVal;
      document.getElementById('acc-entry-narration').value = tpl.note;
      document.getElementById('acc-entry-amount').focus();
      showToast(`Filled Expense (Dr.) template: ${tpl.label}`, 'info');
    };

    const st = API.getState();
    const today = API.getLocalISODate(0);
    const monthPrefix = today.slice(0, 7);
    const validOrders = (st.orders || []).filter(o => o.status !== 'Cancelled' && o.status !== 'Returned');
    const todaySales = validOrders.filter(o => o.date === today).reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const monthSales = validOrders.filter(o => String(o.date || '').startsWith(monthPrefix)).reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const entries = st.accountingEntries || [];
    const todayExp = entries.filter(e => e.date === today && e.accountType === 'Expense' && e.entrySide === 'Dr').reduce((s, e) => s + Number(e.amount || 0), 0);
    const monthExp = entries.filter(e => String(e.date || '').startsWith(monthPrefix) && e.accountType === 'Expense' && e.entrySide === 'Dr').reduce((s, e) => s + Number(e.amount || 0), 0);
    const netToday = todaySales - todayExp;
    const netMonth = monthSales - monthExp;
    const latestClosing = (st.cashClosings && st.cashClosings[0]) || null;

    sumBox.innerHTML = `
      <div class="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
        <div class="text-[10px] font-bold uppercase text-stone-500">Today Sales vs Exp</div>
        <div class="font-mono font-extrabold text-stone-900 mt-0.5">₹${todaySales.toFixed(0)} <span class="text-rose-700">/ ₹${todayExp.toFixed(0)}</span></div>
      </div>
      <div class="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
        <div class="text-[10px] font-bold uppercase text-stone-500">Monthly Sales vs Exp</div>
        <div class="font-mono font-extrabold text-stone-900 mt-0.5">₹${monthSales.toFixed(0)} <span class="text-rose-700">/ ₹${monthExp.toFixed(0)}</span></div>
      </div>
      <div class="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
        <div class="text-[10px] font-bold uppercase text-stone-500">Net P&amp;L (Today / Month)</div>
        <div class="font-mono font-extrabold mt-0.5 ${netMonth >= 0 ? 'text-emerald-700' : 'text-rose-700'}">₹${netToday.toFixed(0)} / ₹${netMonth.toFixed(0)}</div>
      </div>
      <div class="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
        <div class="text-[10px] font-bold uppercase text-stone-500">Last Cash Drawer Close</div>
        <div class="font-mono font-extrabold text-stone-900 mt-0.5">${latestClosing ? `${API.escapeHTML(latestClosing.status)} (₹${Number(latestClosing.actualCash || 0).toFixed(0)})` : 'Not closed yet'}</div>
      </div>
    `;
  }

  document.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    if (currentModule === 'inhouse') {
      const k = String(e.key || '').toLowerCase();
      if (k === 's') {
        e.preventDefault();
        document.getElementById('pos-search-input')?.focus();
      } else if (k === 'c') {
        e.preventDefault();
        clearInhouseCart();
        showToast('POS bill cleared (Alt+C)', 'info');
      } else if (k === 'p') {
        e.preventDefault();
        const btn = document.getElementById('btn-pos-checkout');
        if (btn && !btn.disabled) checkoutInhouseOrder();
      }
    }
  });

  function renderInhouseCatalog() {
    applyPosDefaultPresets();
    renderPosQuickCombosStrip();
    const st = API.getState();
    const cats = st.categories.sort((a, b) => Number(a.order) - Number(b.order));
    document.getElementById('pos-category-pills').innerHTML = `
      <button onclick="setPosCategory('all')" class="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${posSelectedCat === 'all' ? 'bg-amber-600 text-white' : 'bg-stone-100 text-stone-700'}">All</button>
    ` + cats.map(c => `
      <button onclick="setPosCategory('${c.id}')" class="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${posSelectedCat === c.id ? 'bg-amber-600 text-white' : 'bg-stone-100 text-stone-700'}">${API.escapeHTML(c.emoji)} ${API.escapeHTML(c.name)}</button>
    `).join('');

    const q = (document.getElementById('pos-search-input').value || '').trim().toLowerCase();
    const items = st.items.filter(i => {
      if (posSelectedCat !== 'all' && String(i.categoryId) !== String(posSelectedCat)) return false;
      if (q && !i.name.toLowerCase().includes(q)) return false;
      return true;
    });

    document.getElementById('pos-items-grid').innerHTML = items.map(item => {
      const variants = Array.isArray(item.variants) ? item.variants : [];
      const hasVars = variants.length > 0;
      const soldOut = item.stock === 'sold_out' || (hasVars && variants.every(v => v.stock === 'sold_out'));
      const totalInCart = posCart.filter(c => String(c.baseItemId || c.itemId) === String(item.id)).reduce((s, c) => s + Number(c.qty || 0), 0);

      if (hasVars) {
        return `
          <div class="bg-white rounded-2xl border ${totalInCart > 0 ? 'border-amber-500 ring-2 ring-amber-200' : 'border-stone-200'} p-3 shadow-sm flex flex-col justify-between gap-2 ${soldOut ? 'opacity-55' : ''}">
            <div class="flex items-start justify-between gap-2">
              <div class="w-9 h-9 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center text-base overflow-hidden shrink-0">${renderMediaThumb(item.icon)}</div>
              ${totalInCart > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-600 text-white font-mono text-[10px] font-extrabold">×${totalInCart}</span>` : `<span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-900 text-[9px] font-extrabold">${variants.length} Options</span>`}
            </div>
            <div class="font-bold text-xs text-stone-900 line-clamp-1">${API.escapeHTML(item.name)}</div>
            <div class="flex flex-wrap gap-1 pt-0.5">
              ${variants.map((v, vIdx) => {
                const vOut = item.stock === 'sold_out' || v.stock === 'sold_out';
                const vKey = `${item.id}::v${vIdx}`;
                const vInCart = posCart.find(c => String(c.itemId) === vKey);
                return `
                  <button type="button" ${vOut ? 'disabled' : ''} onclick="addToPosCart('${API.escapeHTML(String(item.id))}', ${vIdx})"
                    class="px-2 py-1 rounded-lg border text-[10px] font-bold transition ${vOut ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed line-through' : (vInCart ? 'bg-amber-600 text-white border-amber-700' : 'bg-amber-50 hover:bg-amber-100 text-amber-950 border-amber-300')}">
                    ${API.escapeHTML(v.name)} ₹${Number(v.price || item.price)}${vInCart ? ` (×${vInCart.qty})` : ''}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }

      return `
        <button type="button" onclick="addToPosCart('${item.id}')" ${soldOut ? 'disabled' : ''}
          class="text-left bg-white rounded-2xl border ${totalInCart > 0 ? 'border-amber-500 ring-2 ring-amber-200' : 'border-stone-200 hover:border-amber-400'} p-3 shadow-sm transition flex flex-col justify-between gap-2 ${soldOut ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'}">
          <div class="flex items-start justify-between gap-2">
            <div class="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center text-lg overflow-hidden shrink-0">${renderMediaThumb(item.icon)}</div>
            ${totalInCart > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-600 text-white font-mono text-[10px] font-extrabold">×${totalInCart}</span>` : ''}
          </div>
          <div>
            <div class="font-bold text-xs text-stone-900 line-clamp-2">${API.escapeHTML(item.name)}</div>
            <div class="font-mono font-extrabold text-sm text-amber-800 mt-1">₹${item.price}</div>
          </div>
        </button>
      `;
    }).join('');
  }

  window.setPosCategory = function (catId) { posSelectedCat = catId; renderInhouseCatalog(); };
  window.addToPosCart = function (itemId, variantIdx = null) {
    const item = API.getState().items.find(i => String(i.id) === String(itemId));
    if (!item || item.stock === 'sold_out') return;
    const variants = Array.isArray(item.variants) ? item.variants : [];
    const chosenVar = (variantIdx !== null && variantIdx !== undefined && variants[variantIdx]) ? variants[variantIdx] : null;
    if (chosenVar && chosenVar.stock === 'sold_out') return;

    const lineKey = chosenVar ? `${item.id}::v${variantIdx}` : String(item.id);
    const lineName = chosenVar ? `${item.name} (${chosenVar.name})` : item.name;
    const linePrice = chosenVar ? (Number(chosenVar.price) || Number(item.price)) : Number(item.price);

    const existing = posCart.find(c => String(c.itemId) === lineKey);
    if (existing) existing.qty += 1;
    else posCart.push({ itemId: lineKey, baseItemId: String(item.id), name: lineName, price: linePrice, qty: 1 });
    renderInhouseCatalog();
    renderInhouseCart();
  };
  window.updatePosCartQty = function (lineKey, delta) {
    const idx = posCart.findIndex(c => String(c.itemId) === String(lineKey));
    if (idx === -1) return;
    posCart[idx].qty += delta;
    if (posCart[idx].qty <= 0) posCart.splice(idx, 1);
    renderInhouseCatalog();
    renderInhouseCart();
  };
  window.clearInhouseCart = function () { posCart = []; renderInhouseCatalog(); renderInhouseCart(); };
  window.setPosPayment = function (method) {
    posPaymentMethod = (method === 'UPI') ? 'UPI' : 'Cash';
    ['Cash', 'UPI'].forEach(m => {
      const btn = document.getElementById(`pos-pay-${m}`);
      if (!btn) return;
      btn.className = m === posPaymentMethod
        ? 'py-2 rounded-xl border border-amber-500 bg-amber-50 text-amber-900 text-xs font-extrabold'
        : 'py-2 rounded-xl border border-stone-200 bg-white text-stone-600 text-xs font-bold';
    });
  };

  function renderInhouseCart() {
    const list = document.getElementById('pos-cart-list');
    const checkoutBtn = document.getElementById('btn-pos-checkout');
    const mode = document.getElementById('pos-order-mode').value;
    if (!posCart.length) {
      checkoutBtn.disabled = true;
      document.getElementById('pos-total-qty').textContent = '0';
      document.getElementById('pos-subtotal').textContent = '₹0.00';
      document.getElementById('pos-pkg-fee').textContent = '₹0.00';
      document.getElementById('pos-grand-total').textContent = '₹0.00';
      list.innerHTML = `<div class="py-6 text-center text-xs text-stone-400">Tap items on the left to build bill</div>`;
      return;
    }
    checkoutBtn.disabled = false;
    let totalQty = 0, subtotal = 0;
    list.innerHTML = posCart.map(c => {
      totalQty += c.qty; subtotal += c.price * c.qty;
      return `
        <div class="flex items-center justify-between gap-2 bg-stone-50 px-2.5 py-2 rounded-xl border border-stone-200/80 text-xs">
          <div class="min-w-0 flex-1">
            <div class="font-bold text-stone-800 truncate">${API.escapeHTML(c.name)}</div>
            <div class="font-mono text-[11px] text-stone-500">₹${c.price} × ${c.qty} = ₹${(c.price * c.qty).toFixed(0)}</div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button onclick="updatePosCartQty('${c.itemId}', -1)" class="w-6 h-6 rounded-lg bg-white border border-stone-300 font-bold">−</button>
            <span class="font-mono font-bold w-5 text-center">${c.qty}</span>
            <button onclick="updatePosCartQty('${c.itemId}', 1)" class="w-6 h-6 rounded-lg bg-amber-600 text-white font-bold">+</button>
          </div>
        </div>
      `;
    }).join('');
    const pkgFee = mode === 'Takeaway' ? Number((subtotal * 0.05).toFixed(2)) : 0;
    const grandTotal = Number((subtotal + pkgFee).toFixed(2));
    document.getElementById('pos-total-qty').textContent = totalQty;
    document.getElementById('pos-subtotal').textContent = `₹${subtotal.toFixed(2)}`;
    document.getElementById('pos-pkg-fee').textContent = mode === 'Takeaway' ? `₹${pkgFee.toFixed(2)}` : '₹0.00 (Free)';
    document.getElementById('pos-grand-total').textContent = `₹${grandTotal.toFixed(2)}`;
  }

  window.checkoutInhouseOrder = async function () {
    if (!posCart.length) return;
    const admin = getActiveAdmin();
    const mode = document.getElementById('pos-order-mode').value;
    const tableNo = document.getElementById('pos-table-no').value.trim();
    const buyerName = document.getElementById('pos-buyer-name').value.trim() || 'Walk-in Guest';
    const buyerPhone = document.getElementById('pos-buyer-phone').value.trim();
    const note = document.getElementById('pos-order-note').value.trim();
    const totalQty = posCart.reduce((s, i) => s + i.qty, 0);
    const subtotal = posCart.reduce((s, i) => s + i.price * i.qty, 0);
    const packagingFee = mode === 'Takeaway' ? Number((subtotal * 0.05).toFixed(2)) : 0;
    const totalAmount = Number((subtotal + packagingFee).toFixed(2));

    const orderPayload = {
      clientRequestId: 'REQ-POS-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000),
      source: 'Inhouse',
      date: API.getLocalISODate(0),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
      mode,
      items: posCart.map(c => ({ ...c })),
      totalQty,
      subtotal,
      packagingFee,
      deliveryFee: 0,
      discountAmount: 0,
      couponCode: '',
      totalAmount,
      paymentMethod: posPaymentMethod,
      status: 'Completed',
      note,
      buyerName,
      buyerPhone,
      address: '',
      tableNo,
      processedBy: admin ? admin.name : 'Counter'
    };

    const waCfg = getWhatsappSlipConfig();
    let preOpenedWaWin = null;
    if (waCfg.enabled && waCfg.triggerMode === 'direct') {
      const cleanP = String(buyerPhone || '').replace(/\D/g, '').slice(-10);
      if (cleanP.length === 10 || waCfg.allowBlankPhone) {
        // Synchronous pre-open inside click handler = 0% Chrome/Mobile popup blocker!
        preOpenedWaWin = window.open('about:blank', '_blank');
        if (preOpenedWaWin) {
          try { preOpenedWaWin.document.write('<div style="font-family:sans-serif;padding:24px;text-align:center;"><h3>Preparing WhatsApp Slip &amp; PDF Bill...</h3><p>Please wait 1–2 seconds...</p></div>'); } catch (_) {}
        }
      }
    }

    const res = await API.pushMutation('createOrder', { order: orderPayload });
    const savedOrder = (res && res.result) || orderPayload;
    posCart = [];
    document.getElementById('pos-table-no').value = '';
    document.getElementById('pos-buyer-name').value = '';
    document.getElementById('pos-buyer-phone').value = '';
    document.getElementById('pos-order-note').value = '';
    renderInhouseCatalog();
    renderInhouseCart();
    openOrderPdfReceipt(savedOrder);
    showToast(`Inhouse Bill #${savedOrder.token} saved!`, 'success');

    if (preOpenedWaWin) {
      await dispatchOrderToWhatsApp(savedOrder, preOpenedWaWin);
    }
  };

  window.setOrderStreamFilter = function (stream) {
    orderStreamFilter = stream;
    ['Online', 'Inhouse', 'All'].forEach(s => {
      document.getElementById(`stream-btn-${s}`).className = s === stream
        ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white shadow-sm'
        : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    });
    renderAllOrdersModule();
  };

  window.setOrderStatusFilter = function (st) { orderStatusFilter = st; renderAllOrdersModule(); };

  let ordersPage = 1;
  const ORDERS_PAGE_SIZE = 9;

  function renderStandardPaginationBar(containerId, onPageFnName, totalItems, curPage, pageSize) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(totalPages, Math.max(1, curPage));

    if (totalItems <= pageSize) {
      el.innerHTML = `<span class="text-stone-400 font-mono">Showing ${totalItems} item${totalItems === 1 ? '' : 's'}</span>`;
      return;
    }

    const nums = [];
    for (let p = 1; p <= totalPages; p++) {
      nums.push(
        `<button type="button" onclick="${onPageFnName}(${p})" class="px-2.5 py-1 rounded-lg font-mono font-bold ${p === safePage ? 'bg-stone-900 text-white' : 'bg-stone-100 hover:bg-stone-200 text-stone-700'}">${p}</button>`
      );
    }

    el.innerHTML = `
      <div class="flex flex-wrap items-center gap-1">
        <button type="button" onclick="${onPageFnName}(1)" ${safePage <= 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">« First</button>
        <button type="button" onclick="${onPageFnName}(${safePage - 1})" ${safePage <= 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">‹ Prev</button>
        ${nums.join('')}
        <button type="button" onclick="${onPageFnName}(${safePage + 1})" ${safePage >= totalPages ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Next ›</button>
        <button type="button" onclick="${onPageFnName}(${totalPages})" ${safePage >= totalPages ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Last »</button>
      </div>
      <span class="text-stone-500 font-mono">Page ${safePage}/${totalPages} (${totalItems})</span>
    `;
  }

  window.setOrdersPage = function (p) {
    ordersPage = Math.max(1, Number(p) || 1);
    renderAllOrdersModule();
  };

  function renderAllOrdersModule() {
    ['Online', 'Inhouse', 'All'].forEach(s => {
      const btn = document.getElementById(`stream-btn-${s}`);
      if (btn) {
        btn.className = s === orderStreamFilter
          ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white shadow-sm'
          : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
      }
    });

    const st = API.getState();
    const awaitingUpiCount = (st.orders || []).filter(o => o.status === 'Awaiting Payment').length;
    const statuses = ['All', 'Awaiting Payment', 'Pending', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered', 'Completed', 'Cancelled', 'Returned'];
    document.getElementById('orders-status-pills').innerHTML =
      (awaitingUpiCount > 0 ? `<button type="button" id="btn-reconcile-all-upi" onclick="reconcileAllAwaitingUpiFromAdmin()" class="px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap bg-sky-700 hover:bg-sky-800 text-white shadow-sm">🔄 Verify Cashfree (${awaitingUpiCount})</button>` : '') +
      statuses.map(s => `
      <button onclick="setOrderStatusFilter('${s}')" class="px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${orderStatusFilter === s ? 'bg-amber-600 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}">${s}${s === 'Awaiting Payment' && awaitingUpiCount > 0 ? ` (${awaitingUpiCount})` : ''}</button>
    `).join('');

    let orders = [...st.orders];
    if (orderStreamFilter !== 'All') orders = orders.filter(o => (o.source || 'Online') === orderStreamFilter);
    if (orderStatusFilter !== 'All') orders = orders.filter(o => o.status === orderStatusFilter);

    orders.sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return Number(b.token) - Number(a.token);
    });

    const totalPages = Math.max(1, Math.ceil(orders.length / ORDERS_PAGE_SIZE));
    if (ordersPage > totalPages) ordersPage = totalPages;
    const pStart = (ordersPage - 1) * ORDERS_PAGE_SIZE;
    const pageOrders = orders.slice(pStart, pStart + ORDERS_PAGE_SIZE);

    const grid = document.getElementById('all-orders-grid');
    if (!pageOrders.length) {
      grid.innerHTML = `<div class="md:col-span-2 lg:col-span-3 bg-white rounded-2xl border border-stone-200 p-10 text-center text-xs text-stone-500">No orders match this filter.</div>`;
      renderStandardPaginationBar('orders-pagination-bar', 'setOrdersPage', 0, 1, ORDERS_PAGE_SIZE);
      return;
    }

    grid.innerHTML = pageOrders.map(o => {
      let quickBtn = '';
      if (o.status === 'Awaiting Payment') {
        quickBtn = `<button type="button" onclick="verifyAwaitingOrderFromAdmin('${API.escapeHTML(String(o.id))}', this)" class="px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold shadow-sm transition">🔄 Verify Cashfree UPI</button>`;
      } else if (o.status === 'Pending') {
        quickBtn = `<button type="button" onclick="changeOrderStatusAction('${o.id}', 'Preparing')" class="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold transition">Start Preparing →</button>`;
      } else if (o.status === 'Preparing') {
        quickBtn = `<button type="button" onclick="changeOrderStatusAction('${o.id}', 'Ready')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition">Mark Ready 🔔</button>`;
      } else if (o.status === 'Ready' || o.status === 'Out for Delivery') {
        quickBtn = `<button type="button" onclick="changeOrderStatusAction('${o.id}', 'Completed')" class="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-extrabold transition">Complete ✅</button>`;
      }

      const b2bBadge = o.accountType === 'B2B'
        ? `<span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">B2B${o.gstin ? ` • ${API.escapeHTML(o.gstin)}` : ''}</span>`
        : '';

      return `
        <div class="bg-white rounded-2xl border ${o.pinned ? 'border-amber-400 ring-2 ring-amber-200' : 'border-stone-200'} p-4 shadow-sm flex flex-col justify-between gap-3">
          <div class="space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-mono font-extrabold text-lg text-stone-900">#${o.token}</span>
                  ${renderStatusBadge(o.status)}
                  <span class="px-2 py-0.5 rounded bg-stone-100 text-stone-700 text-[10px] font-bold">${API.escapeHTML(o.source || 'Online')}</span>
                  ${b2bBadge}
                  ${(o.mode === 'Delivery' && String(o.paymentMethod || '').toUpperCase() === 'CASH' && Number(o.totalAmount || 0) >= 1500)
                    ? `<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-extrabold">⚠️ High COD ₹${Number(o.totalAmount || 0).toFixed(0)}</span>`
                    : ''}
                </div>
                <div class="text-[11px] text-stone-500 mt-0.5">${API.escapeHTML(formatCleanOrderDate(o.date))} • ${API.escapeHTML(formatCleanOrderTime(o.time))} • <strong>${API.escapeHTML(o.mode)}</strong></div>
              </div>
              <button type="button" onclick="togglePinOrderAction('${o.id}')" class="px-2 py-1 rounded-lg border text-xs font-bold ${o.pinned ? 'bg-amber-100 border-amber-300 text-amber-900' : 'bg-stone-50 border-stone-200 text-stone-400'}">📌</button>
            </div>

            <div class="bg-amber-50/60 border border-amber-200/70 rounded-xl p-2.5 text-xs space-y-0.5">
              <div><strong>Buyer:</strong> ${API.escapeHTML(o.buyerName || 'Guest')} ${o.buyerPhone ? `(${API.escapeHTML(o.buyerPhone)})` : ''}</div>
              ${o.businessName ? `<div><strong>Firm:</strong> ${API.escapeHTML(o.businessName)}</div>` : ''}
              ${o.tableNo ? `<div><strong>Table No:</strong> ${API.escapeHTML(o.tableNo)}</div>` : ''}
              ${o.routeName ? `<div><strong>Route / Zone:</strong> <span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-bold">${API.escapeHTML(o.routeName)}</span></div>` : ''}
              ${o.address ? `<div><strong>Address:</strong> ${API.escapeHTML(o.address)}</div>` : ''}
              ${o.gpsLink ? `<div><a href="${API.escapeHTML(o.gpsLink)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-sky-700 font-extrabold underline">📍 Open Customer GPS Pin ↗</a></div>` : ''}
              ${o.utrNo ? `<div><strong>UTR / Ref No:</strong> <span class="font-mono text-emerald-800 font-bold">${API.escapeHTML(o.utrNo)}</span></div>` : ''}
            </div>
            ${renderOrderDeliveryDispatchBlock(o, st)}

            <div class="bg-stone-50 rounded-xl p-2.5 border border-stone-200/70 space-y-1 text-xs">
              ${(o.items || []).map(i => `
                <div class="flex justify-between">
                  <span>${i.qty}× ${API.escapeHTML(i.name)}</span>
                  <span class="font-mono text-stone-600">₹${(i.price * i.qty).toFixed(0)}</span>
                </div>
              `).join('')}
            </div>

            ${o.couponCode ? `<div class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg">🎟️ Coupon ${API.escapeHTML(o.couponCode)}: -₹${Number(o.discountAmount || 0).toFixed(0)}</div>` : ''}
            ${o.note ? `<div class="text-[11px] text-amber-900 bg-amber-50 px-2.5 py-1 rounded-lg">📝 ${API.escapeHTML(o.note)}</div>` : ''}
          </div>

          <div class="pt-2.5 border-t border-stone-100 space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="text-stone-500">Pay: <strong>${API.escapeHTML(o.paymentMethod)}</strong>${Number(o.walletUsed || 0) > 0 ? ` <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-mono text-[10px] font-extrabold">💰 Wlt ₹${Number(o.walletUsed).toFixed(0)}${Number(o.balancePayable || 0) > 0 ? ` + Bal ₹${Number(o.balancePayable).toFixed(0)}` : ''}</span>` : ''}</span>
              <span class="font-mono font-extrabold text-sm text-stone-900">₹${Number(o.totalAmount).toFixed(2)}</span>
            </div>
            ${Number(o.walletRefunded || 0) > 0 ? `<div class="text-[10px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">💰 Refunded ₹${Number(o.walletRefunded).toFixed(2)} to Buyer Wallet</div>` : (() => {
              const curAdm = getActiveAdmin();
              const isOwner = curAdm && String(curAdm.role || '').trim() === 'Owner';
              const hasPhone10 = String(o.buyerPhone || '').replace(/\D/g, '').slice(-10).length === 10;
              const isEligible = isOwner && hasPhone10 && o.status !== 'Awaiting Payment' && Number(o.totalAmount || 0) > 0;
              return isEligible
                ? `<div class="flex justify-end"><button type="button" onclick="refundOrderToWalletAction('${API.escapeHTML(String(o.id))}')" class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold">💰 Refund to Wallet</button></div>`
                : '';
            })()}

            ${quickBtn ? `<div class="flex">${quickBtn}</div>` : ''}

            <div class="flex items-center gap-2">
              <select onchange="changeOrderStatusAction('${o.id}', this.value)" class="flex-1 px-2.5 py-2 rounded-xl border border-stone-300 bg-stone-50 text-xs font-bold">
                ${['Awaiting Payment', 'Pending', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered', 'Completed', 'Cancelled', 'Returned'].map(stOpt => `
                  <option value="${stOpt}" ${o.status === stOpt ? 'selected' : ''}>Status: ${stOpt}</option>
                `).join('')}
              </select>
              <button type="button" onclick="sendOrderSlipToWhatsAppById('${API.escapeHTML(String(o.id))}')" title="Send WhatsApp Slip + Drive PDF" class="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0">💬 WA</button>
              <button type="button" onclick='openOrderPdfReceiptById("${o.id}")' title="Print / Save PDF Receipt" class="px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold shrink-0">🖨️ PDF</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    renderStandardPaginationBar('orders-pagination-bar', 'setOrdersPage', orders.length, ordersPage, ORDERS_PAGE_SIZE);
  }

  window.changeOrderStatusAction = async function (orderId, newStatus) {
    const admin = getActiveAdmin();
    await API.pushMutation('updateOrderStatus', { orderId, status: newStatus, processedBy: admin ? admin.name : 'Admin' });
    showToast(`Order marked ${newStatus}`, 'success');
  };

  window.verifyAwaitingOrderFromAdmin = async function (orderId, btnEl) {
    const ord = (API.getState().orders || []).find(o => String(o.id) === String(orderId));
    if (!ord) { showToast('Order not found', 'error'); return; }
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Checking Cashfree...'; }
    try {
      const res = await API.pushMutation('verifyPaymentSession', {
        orderId: ord.id,
        cfOrderId: ord.cfOrderId || ''
      });
      const info = (res && res.result) || res || {};
      if (info && info.verified) {
        await API.pullFromCloud('syncAdmin');
        renderAllModules();
        showSuccessOkPopup('UPI Verified ✔', `Token #${ord.token} confirmed PAID! Status updated to Pending${info.utrNo ? ` (UTR: ${info.utrNo})` : ''}.`);
      } else {
        const msg = info.reason || info.error || (info.orderStatus ? `Cashfree status: ${info.orderStatus}` : 'Not paid yet at Cashfree');
        showToast(`Token #${ord.token}: ${msg}`, 'info');
      }
    } catch (err) {
      showToast('Verify failed: ' + err.message, 'error');
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = '🔄 Verify Cashfree UPI'; }
    }
  };

  window.reconcileAllAwaitingUpiFromAdmin = async function () {
    const btn = document.getElementById('btn-reconcile-all-upi');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Checking...'; }
    try {
      const res = await API.pushMutation('reconcileAwaitingPayments', {});
      const info = (res && res.result) || res || {};
      await API.pullFromCloud('syncAdmin');
      renderAllModules();
      if (Number(info.confirmed || 0) > 0) {
        showSuccessOkPopup('Auto-Confirmed ✔', `Verified ${info.checked || 0} awaiting order(s) — ${info.confirmed} confirmed PAID & moved to Pending!`);
      } else {
        showToast(`Checked ${info.checked || 0} linked awaiting order(s): none paid at Cashfree yet.`, 'info');
      }
    } catch (err) {
      showToast('Reconcile error: ' + err.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; }
    }
  };

  window.copyCashfreeWebhookUrl = async function () {
    const url = (API.getGasUrl() || '').trim();
    if (!url) { showToast('Configure GAS Web App URL first', 'error'); return; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const inp = document.getElementById('bs-cf-webhook-url');
        if (inp) { inp.select(); document.execCommand('copy'); }
      }
      showToast('📋 Cashfree Webhook URL copied! Paste in Cashfree Developers → Webhooks.', 'success');
    } catch (_) {
      prompt('Copy Cashfree Webhook URL:', url);
    }
  };

  window.togglePinOrderAction = async function (orderId) { await API.pushMutation('togglePinOrder', { orderId }); };


  window.openOrderPdfReceiptById = function (orderId) {
    const order = API.getState().orders.find(o => String(o.id) === String(orderId));
    if (order) openOrderPdfReceipt(order);
  };

  let activeReceiptOrderForWa = null;
  const orderPdfLinkCache = {};

  function openOrderPdfReceipt(order) {
    activeReceiptOrderForWa = order;
    const waBtn = document.getElementById('btn-receipt-send-wa');
    const waCfg = getWhatsappSlipConfig();
    if (waBtn) {
      waBtn.classList.toggle('hidden', !waCfg.enabled);
      waBtn.textContent = waCfg.attachDrivePdf ? '💬 Send WhatsApp Slip + PDF' : '💬 Send WhatsApp Slip';
    }
    if (waCfg.enabled && waCfg.attachDrivePdf && order && order.id && !orderPdfLinkCache[order.id] && API.hasCloudEndpoint()) {
      API.pushMutation('generateOrderBillPdf', { orderId: order.id, order }).then(r => {
        const url = r && r.result && r.result.pdfUrl;
        if (url) orderPdfLinkCache[order.id] = url;
      }).catch(() => {});
    }
    const settings = API.getState().settings || {};
    const cafeName = settings.header_cms?.cafeName || 'DAILY2KART';
    const locationText = settings.footer_cms?.locationText || '';
    const phone = settings.footer_cms?.phone || '';

    document.getElementById('receipt-printable').innerHTML = `
      <div class="text-center border-b border-dashed border-stone-400 pb-2.5 space-y-0.5">
        <div class="font-extrabold text-sm uppercase">${API.escapeHTML(cafeName)}</div>
        ${locationText ? `<div class="text-[10px] text-stone-600">${API.escapeHTML(locationText)}</div>` : ''}
        ${phone ? `<div class="text-[10px] text-stone-600">Tel: ${API.escapeHTML(phone)}</div>` : ''}
        <div class="mt-2 inline-block px-3 py-1 rounded-lg bg-stone-900 text-white font-extrabold text-base">
          TOKEN #${order.token} (${API.escapeHTML(order.source || 'Online')})
        </div>
      </div>
      <div class="text-[11px] space-y-0.5 pt-1">
        <div class="flex justify-between"><span>Order ID:</span><strong>${API.escapeHTML(order.id)}</strong></div>
        <div class="flex justify-between"><span>Date/Time:</span><span>${API.escapeHTML(order.date)} ${API.escapeHTML(order.time)}</span></div>
        <div class="flex justify-between"><span>Mode:</span><strong>${API.escapeHTML(order.mode)} ${order.tableNo ? `(${API.escapeHTML(order.tableNo)})` : ''}</strong></div>
        <div class="flex justify-between"><span>Customer:</span><span>${API.escapeHTML(order.buyerName || 'Guest')}</span></div>
        ${order.accountType === 'B2B' ? `<div class="flex justify-between"><span>B2B GSTIN:</span><strong>${API.escapeHTML(order.gstin || '')}</strong></div>` : ''}
        ${order.address ? `<div><span>Address:</span> ${API.escapeHTML(order.address)}</div>` : ''}
      </div>
      <div class="border-y border-dashed border-stone-400 py-2 space-y-1 text-[11px]">
        ${(order.items || []).map(i => `<div class="flex justify-between"><span>${i.qty} × ${API.escapeHTML(i.name)}</span><span class="font-bold">₹${(i.price * i.qty).toFixed(2)}</span></div>`).join('')}
      </div>
      <div class="space-y-0.5 text-[11px]">
        <div class="flex justify-between"><span>Subtotal:</span><span>₹${Number(order.subtotal || 0).toFixed(2)}</span></div>
        ${Number(order.discountAmount || 0) > 0 ? `<div class="flex justify-between text-emerald-700"><span>Discount (${API.escapeHTML(order.couponCode || 'Promo')}):</span><span>-₹${Number(order.discountAmount).toFixed(2)}</span></div>` : ''}
        ${(Number(order.packagingFee || 0) > 0 || order.mode === 'Takeaway' || order.mode === 'Delivery') ? `<div class="flex justify-between"><span>Packaging Charges:</span><span>+₹${Number(order.packagingFee || 0).toFixed(2)}</span></div>` : ''}
        ${(Number(order.deliveryFee || 0) > 0 || order.mode === 'Delivery') ? `<div class="flex justify-between"><span>Delivery Fee:</span><span>${Number(order.deliveryFee || 0) > 0 ? `+₹${Number(order.deliveryFee).toFixed(2)}` : '₹0.00 (Free)'}</span></div>` : ''}
        <div class="flex justify-between text-sm font-extrabold pt-1 border-t border-dashed border-stone-400">
          <span>TOTAL (${API.escapeHTML(order.paymentMethod)}):</span>
          <span>₹${Number(order.totalAmount).toFixed(2)}</span>
        </div>
      </div>
      ${order.note ? `<div class="text-[10px] bg-stone-100 p-1.5 rounded">Note: ${API.escapeHTML(order.note)}</div>` : ''}
      <div class="text-center text-[10px] text-stone-500 pt-1">Thank you! Visit again.</div>
    `;
    openModal('modal-receipt');
  }

  window.switchCatalogSubTab = function (tab) {
    catalogSubTab = tab;
    document.getElementById('catalog-panel-items').classList.toggle('hidden', tab !== 'items');
    document.getElementById('catalog-panel-categories').classList.toggle('hidden', tab !== 'categories');
    document.getElementById('cat-sub-items').className = tab === 'items'
      ? 'px-4 py-1.5 rounded-lg text-xs font-extrabold bg-amber-600 text-white shadow-sm'
      : 'px-4 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    document.getElementById('cat-sub-categories').className = tab === 'categories'
      ? 'px-4 py-1.5 rounded-lg text-xs font-extrabold bg-amber-600 text-white shadow-sm'
      : 'px-4 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
  };

  function renderCatalogItems() {
    const st = API.getState();
    const cats = st.categories.sort((a, b) => Number(a.order) - Number(b.order));
    const catMap = Object.fromEntries(cats.map(c => [String(c.id), c]));

    const catFilterEl = document.getElementById('catalog-item-cat-filter');
    const prevVal = catFilterEl.value || 'all';
    catFilterEl.innerHTML = `<option value="all">All Categories</option>` +
      cats.map(c => `<option value="${c.id}">${API.escapeHTML(c.emoji)} ${API.escapeHTML(c.name)}</option>`).join('');
    catFilterEl.value = prevVal;

    const q = (document.getElementById('catalog-item-search').value || '').trim().toLowerCase();
    const items = st.items.filter(i => {
      if (prevVal !== 'all' && String(i.categoryId) !== String(prevVal)) return false;
      if (q && !i.name.toLowerCase().includes(q) && !(i.tag || '').toLowerCase().includes(q)) return false;
      return true;
    });

    const totalCatPages = Math.max(1, Math.ceil(items.length / CATALOG_PAGE_SIZE));
    if (catalogPage > totalCatPages) catalogPage = totalCatPages;
    const cStart = (catalogPage - 1) * CATALOG_PAGE_SIZE;
    const pageItems = items.slice(cStart, cStart + CATALOG_PAGE_SIZE);

    document.getElementById('catalog-items-grid').innerHTML = pageItems.map(item => `
      <div class="bg-white rounded-2xl border border-stone-200 p-4 shadow-sm flex flex-col justify-between gap-3">
        <div class="flex items-start gap-3">
          <div class="relative w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-2xl overflow-hidden shrink-0">
            ${renderMediaThumb(item.icon)}
            ${API.parseItemPhotos(item.icon).length > 1 ? `<span class="absolute bottom-0.5 right-0.5 px-1 rounded bg-stone-900/85 text-white font-mono text-[9px] font-bold">${API.parseItemPhotos(item.icon).length}📷</span>` : ''}
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-1">
              <h4 class="font-bold text-sm text-stone-900 truncate">${API.escapeHTML(item.name)}</h4>
              <span class="font-mono font-extrabold text-sm text-amber-800">₹${item.price}</span>
            </div>
            <div class="text-[11px] text-stone-500">${catMap[String(item.categoryId)] ? API.escapeHTML(catMap[String(item.categoryId)].name) : 'Uncategorized'} • <strong>${API.escapeHTML(item.tag)}</strong></div>
            <p class="text-xs text-stone-500 line-clamp-1 mt-0.5">${API.escapeHTML(item.desc || '')}</p>
            ${Array.isArray(item.variants) && item.variants.length ? `
              <div class="flex flex-wrap gap-1 mt-1">
                ${item.variants.map(v => `<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-950">${API.escapeHTML(v.name)} ₹${Number(v.price || 0)}${v.stock === 'sold_out' ? ' (Out)' : ''}</span>`).join('')}
              </div>
            ` : ''}
            ${item.updatedBy ? `<div class="text-[10px] text-stone-400 mt-1">Updated by ${API.escapeHTML(item.updatedBy)}</div>` : ''}
          </div>
        </div>
        <div class="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
          <select onchange="quickItemStockChange('${item.id}', this.value)" class="px-2.5 py-1 rounded-xl border border-stone-200 text-xs font-bold bg-stone-50">
            <option value="in_stock" ${item.stock === 'in_stock' ? 'selected' : ''}>✅ In Stock</option>
            <option value="low_stock" ${item.stock === 'low_stock' ? 'selected' : ''}>⚠️ Low Stock</option>
            <option value="sold_out" ${item.stock === 'sold_out' ? 'selected' : ''}>⛔ Sold Out</option>
          </select>
          <div class="flex gap-1.5">
            <button type="button" onclick="copyStorefrontDeepLink('item', '${API.escapeHTML(String(item.id))}', '${API.escapeHTML(item.name)}')" title="Copy Shareable Item Link" class="px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold">🔗 Link</button>
            <button type="button" onclick="shareCatalogItemToWhatsApp('${API.escapeHTML(String(item.id))}')" title="Broadcast Item on WhatsApp" class="px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold">💬 WA</button>
            <button onclick="openItemEditorModal('${item.id}')" class="px-2.5 py-1 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold">✏️ Edit</button>
            <button onclick="deleteItemAction('${item.id}')" class="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">🗑️</button>
          </div>
        </div>
      </div>
    `).join('');

    renderStandardPaginationBar('catalog-pagination-bar', 'setCatalogPage', items.length, catalogPage, CATALOG_PAGE_SIZE);
  }

  let catalogPage = 1;
  const CATALOG_PAGE_SIZE = 9;
  window.setCatalogPage = function (p) {
    catalogPage = Math.max(1, Number(p) || 1);
    renderCatalogItems();
  };

  let draftItemVariants = [];

  window.renderItemVariantDraftRows = function () {
    const listEl = document.getElementById('item-variants-editor-list');
    if (!listEl) return;
    if (!draftItemVariants.length) {
      listEl.innerHTML = `<div class="text-[11px] text-stone-400 italic">No variants added (uses main item price ₹${Number(document.getElementById('item-edit-price')?.value || 0)}).</div>`;
      return;
    }
    listEl.innerHTML = draftItemVariants.map((v, idx) => `
      <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-1.5 rounded-xl border border-sky-200">
        <input type="text" value="${API.escapeHTML(v.name || '')}" oninput="updateItemVariantDraft(${idx}, 'name', this.value)"
          placeholder="e.g. Veg Momo" class="col-span-5 px-2 py-1.5 rounded-lg border border-stone-300 text-xs font-bold" />
        <input type="number" min="1" value="${Number(v.price || 0) || ''}" oninput="updateItemVariantDraft(${idx}, 'price', this.value)"
          placeholder="Price ₹" class="col-span-3 px-2 py-1.5 rounded-lg border border-stone-300 font-mono text-xs font-bold" />
        <select onchange="updateItemVariantDraft(${idx}, 'stock', this.value)" class="col-span-3 px-1.5 py-1.5 rounded-lg border border-stone-300 text-[11px] font-bold bg-stone-50">
          <option value="in_stock" ${v.stock === 'in_stock' ? 'selected' : ''}>In Stock</option>
          <option value="low_stock" ${v.stock === 'low_stock' ? 'selected' : ''}>Low</option>
          <option value="sold_out" ${v.stock === 'sold_out' ? 'selected' : ''}>Sold Out</option>
        </select>
        <button type="button" onclick="removeItemVariantDraftRow(${idx})" class="col-span-1 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs">✕</button>
      </div>
    `).join('');
  };

  window.addItemVariantDraftRow = function () {
    const basePrice = Number(document.getElementById('item-edit-price')?.value || 0);
    draftItemVariants.push({ name: '', price: basePrice || '', stock: 'in_stock' });
    renderItemVariantDraftRows();
  };

  window.updateItemVariantDraft = function (idx, field, val) {
    if (!draftItemVariants[idx]) return;
    draftItemVariants[idx][field] = field === 'price' ? (Number(val) || 0) : val;
  };

  window.removeItemVariantDraftRow = function (idx) {
    draftItemVariants.splice(idx, 1);
    renderItemVariantDraftRows();
  };

  window.openItemEditorModal = function (itemId = null) {
    const st = API.getState();
    const catSelect = document.getElementById('item-edit-cat');
    catSelect.innerHTML = st.categories.map(c => `<option value="${c.id}">${API.escapeHTML(c.emoji)} ${API.escapeHTML(c.name)}</option>`).join('');

    if (itemId) {
      const item = st.items.find(i => String(i.id) === String(itemId));
      if (!item) return;
      document.getElementById('item-modal-heading').textContent = 'Edit Menu Item';
      document.getElementById('item-edit-id').value = item.id;
      document.getElementById('item-edit-name').value = item.name;
      document.getElementById('item-edit-cat').value = item.categoryId;
      document.getElementById('item-edit-price').value = item.price;
      document.getElementById('item-edit-tag').value = item.tag || 'Veg';
      document.getElementById('item-edit-stock').value = item.stock || 'in_stock';
      const photos = API.parseItemPhotos(item.icon);
      document.getElementById('item-edit-icon-1').value = photos[0] || '🍽️';
      document.getElementById('item-edit-icon-2').value = photos[1] || '';
      document.getElementById('item-edit-icon-3').value = photos[2] || '';
      document.getElementById('item-edit-desc').value = item.desc || '';
      draftItemVariants = Array.isArray(item.variants) ? item.variants.map(v => ({ ...v })) : [];
    } else {
      document.getElementById('item-modal-heading').textContent = 'Add Menu Item';
      document.getElementById('item-edit-id').value = '';
      document.getElementById('item-edit-name').value = '';
      document.getElementById('item-edit-price').value = '';
      document.getElementById('item-edit-tag').value = 'Veg';
      document.getElementById('item-edit-stock').value = 'in_stock';
      document.getElementById('item-edit-icon-1').value = '☕';
      document.getElementById('item-edit-icon-2').value = '';
      document.getElementById('item-edit-icon-3').value = '';
      document.getElementById('item-edit-desc').value = '';
      draftItemVariants = [];
    }
    renderItemVariantDraftRows();
    updateItemPhotoPreview();
    openModal('modal-item-editor');
  };

  window.updateItemPhotoPreview = function () {
    const p1 = document.getElementById('item-edit-icon-1').value.trim();
    const p2 = document.getElementById('item-edit-icon-2').value.trim();
    const p3 = document.getElementById('item-edit-icon-3').value.trim();
    document.getElementById('item-photo-preview-1').innerHTML = renderMediaThumb(p1 || '🍽️');
    document.getElementById('item-photo-preview-2').innerHTML = p2 ? renderMediaThumb(p2) : '2';
    document.getElementById('item-photo-preview-3').innerHTML = p3 ? renderMediaThumb(p3) : '3';
  };

  window.saveItemForm = async function () {
    const id = document.getElementById('item-edit-id').value;
    const name = document.getElementById('item-edit-name').value.trim();
    const categoryId = document.getElementById('item-edit-cat').value;
    const price = Number(document.getElementById('item-edit-price').value);
    const tag = document.getElementById('item-edit-tag').value;
    const stock = document.getElementById('item-edit-stock').value;
    const rawList = [
      document.getElementById('item-edit-icon-1').value.trim(),
      document.getElementById('item-edit-icon-2').value.trim(),
      document.getElementById('item-edit-icon-3').value.trim()
    ].map(u => API.normalizeGPhotoUrl(u)).filter(Boolean);
    const icon = rawList.length ? rawList.join(' | ') : '🍽️';
    const desc = document.getElementById('item-edit-desc').value.trim();

    if (!name || !categoryId || !price || price <= 0) {
      showToast('Enter valid item name, category, and price', 'error');
      return;
    }

    const cleanVariants = draftItemVariants
      .filter(v => v && String(v.name || '').trim() !== '')
      .map(v => ({
        name: String(v.name || '').trim(),
        price: Number(v.price) > 0 ? Number(v.price) : price,
        stock: v.stock || 'in_stock'
      }));

    const admin = getActiveAdmin();
    await API.pushMutation('saveItem', {
      item: { id, name, categoryId, price, tag, stock, icon, desc, variants: cleanVariants },
      adminName: admin ? admin.name : 'Admin'
    });
    closeModal('modal-item-editor');
    showSuccessOkPopup('Successful ✔', 'Menu item saved & synced!');
  };

  window.quickItemStockChange = async function (itemId, stock) {
    const item = API.getState().items.find(i => String(i.id) === String(itemId));
    if (!item) return;
    const admin = getActiveAdmin();
    await API.pushMutation('saveItem', { item: { ...item, stock }, adminName: admin ? admin.name : 'Admin' });
    showToast(`Stock updated for ${item.name}`, 'info');
  };

  window.deleteItemAction = async function (itemId) {
    await API.pushMutation('deleteItem', { itemId });
    showToast('Item deleted', 'info');
  };

  function renderCatalogCategories() {
    const st = API.getState();
    const cats = st.categories.sort((a, b) => Number(a.order) - Number(b.order));
    document.getElementById('catalog-panel-categories').innerHTML = cats.map(c => {
      const count = st.items.filter(i => String(i.categoryId) === String(c.id)).length;
      return `
        <div class="bg-white rounded-2xl border border-stone-200 p-4 shadow-sm flex flex-col justify-between gap-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-3">
              <div class="w-11 h-11 rounded-xl bg-stone-100 flex items-center justify-center text-2xl">${API.escapeHTML(c.emoji)}</div>
              <div>
                <h4 class="font-bold text-sm text-stone-900">${API.escapeHTML(c.name)}</h4>
                <div class="text-xs text-stone-500">Order #${c.order} • ${count} items</div>
              </div>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${c.visible ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-200 text-stone-600'}">${c.visible ? 'Visible' : 'Hidden'}</span>
          </div>
          <div class="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <button type="button" onclick="copyStorefrontDeepLink('cat', '${API.escapeHTML(String(c.id))}', '${API.escapeHTML(c.name)}')" title="Copy Shareable Category Link" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold">🔗 Link</button>
            <button onclick="openCategoryEditorModal('${c.id}')" class="px-3 py-1.5 rounded-xl bg-stone-100 text-xs font-bold">✏️ Edit</button>
            <button onclick="deleteCategoryAction('${c.id}')" class="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">🗑️ Delete</button>
          </div>
        </div>
      `;
    }).join('');
  }

  window.openCategoryEditorModal = function (catId = null) {
    if (catId) {
      const cat = API.getState().categories.find(c => String(c.id) === String(catId));
      if (!cat) return;
      document.getElementById('cat-modal-heading').textContent = 'Edit Category';
      document.getElementById('cat-edit-id').value = cat.id;
      document.getElementById('cat-edit-name').value = cat.name;
      document.getElementById('cat-edit-emoji').value = cat.emoji;
      document.getElementById('cat-edit-order').value = cat.order;
      document.getElementById('cat-edit-visible').value = String(cat.visible !== false);
    } else {
      document.getElementById('cat-modal-heading').textContent = 'Add Category';
      document.getElementById('cat-edit-id').value = '';
      document.getElementById('cat-edit-name').value = '';
      document.getElementById('cat-edit-emoji').value = '🍽️';
      document.getElementById('cat-edit-order').value = API.getState().categories.length + 1;
      document.getElementById('cat-edit-visible').value = 'true';
    }
    openModal('modal-cat-editor');
  };

  window.saveCategoryForm = async function () {
    const id = document.getElementById('cat-edit-id').value;
    const name = document.getElementById('cat-edit-name').value.trim();
    const emoji = document.getElementById('cat-edit-emoji').value.trim() || '🍽️';
    const order = Number(document.getElementById('cat-edit-order').value) || 1;
    const visible = document.getElementById('cat-edit-visible').value === 'true';
    if (!name) { showToast('Category name is required', 'error'); return; }
    await API.pushMutation('saveCategory', { category: { id, name, emoji, order, visible } });
    closeModal('modal-cat-editor');
    showSuccessOkPopup('Successful ✔', 'Category saved & synced!');
  };

  window.deleteCategoryAction = async function (catId) {
    const st = API.getState();
    const hasItems = st.items.some(i => String(i.categoryId) === String(catId));
    if (hasItems) {
      const fallback = st.categories.find(c => String(c.id) !== String(catId));
      if (!fallback) { showToast('Cannot delete the only category while items exist', 'error'); return; }
      await API.pushMutation('reassignAndDeleteCategory', { sourceId: catId, targetId: fallback.id });
      showToast(`Items moved to "${fallback.name}" & category deleted`, 'info');
    } else {
      await API.pushMutation('deleteCategory', { categoryId: catId });
      showToast('Category deleted', 'info');
    }
  };

  window.setReportDatePreset = function (preset) {
    const fromEl = document.getElementById('rep-from-date');
    const toEl = document.getElementById('rep-to-date');
    const today = API.getLocalISODate(0);
    if (preset === 'today') { fromEl.value = today; toEl.value = today; }
    else if (preset === 'last7') { fromEl.value = API.getLocalISODate(-6); toEl.value = today; }
    else { fromEl.value = ''; toEl.value = ''; }
    renderReportsModule();
  };

  function getFilteredReportOrders() {
    const fromDate = document.getElementById('rep-from-date').value;
    const toDate = document.getElementById('rep-to-date').value;
    const src = document.getElementById('rep-source-filter').value;
    const status = document.getElementById('rep-status-filter').value;
    const buyerQ = (document.getElementById('rep-buyer-search').value || '').trim().toLowerCase();

    return API.getState().orders.filter(o => {
      if (fromDate && o.date < fromDate) return false;
      if (toDate && o.date > toDate) return false;
      if (src !== 'All' && (o.source || 'Online') !== src) return false;
      if (status !== 'All') {
        if (status === 'Delivered' && o.status !== 'Delivered' && o.status !== 'Completed') return false;
        else if (status === 'Pending' && !['Pending', 'Preparing', 'Ready', 'Out for Delivery'].includes(o.status)) return false;
        else if (status !== 'Delivered' && status !== 'Pending' && o.status !== status) return false;
      }
      if (buyerQ) {
        const hay = `${o.buyerName || ''} ${o.buyerPhone || ''} ${o.gstin || ''} ${o.businessName || ''}`.toLowerCase();
        if (!hay.includes(buyerQ)) return false;
      }
      return true;
    });
  }

  function renderReportsModule() {
    const ovPanel = document.getElementById('rep-panel-overview');
    const delPanelWrap = document.getElementById('rep-panel-delivery');
    if (ovPanel) ovPanel.classList.toggle('hidden', reportSubTab === 'delivery');
    if (delPanelWrap) delPanelWrap.classList.toggle('hidden', reportSubTab !== 'delivery');
    const filtered = getFilteredReportOrders();
    const valid = filtered.filter(o => o.status !== 'Cancelled' && o.status !== 'Returned');
    const netRev = valid.reduce((s, o) => s + Number(o.totalAmount), 0);
    const cancelledCount = filtered.filter(o => o.status === 'Cancelled').length;
    const returnedCount = filtered.filter(o => o.status === 'Returned').length;

    document.getElementById('reports-summary-strip').innerHTML = `
      <div class="bg-white rounded-2xl border border-stone-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-stone-500">Filtered Orders</div>
        <div class="text-xl font-mono font-extrabold text-stone-900 mt-0.5">${filtered.length}</div>
      </div>
      <div class="bg-white rounded-2xl border border-stone-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-stone-500">Net Revenue (Valid)</div>
        <div class="text-xl font-mono font-extrabold text-emerald-700 mt-0.5">₹${netRev.toFixed(2)}</div>
      </div>
      <div class="bg-white rounded-2xl border border-stone-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-stone-500">Cancelled Orders</div>
        <div class="text-xl font-mono font-extrabold text-rose-600 mt-0.5">${cancelledCount}</div>
      </div>
      <div class="bg-white rounded-2xl border border-stone-200 p-3.5 shadow-sm">
        <div class="text-[10px] font-bold uppercase text-stone-500">Returned Orders</div>
        <div class="text-xl font-mono font-extrabold text-amber-700 mt-0.5">${returnedCount}</div>
      </div>
    `;

    const itemStats = {};
    valid.forEach(o => {
      (o.items || []).forEach(i => {
        const key = i.name;
        if (!itemStats[key]) itemStats[key] = { name: key, qty: 0, rev: 0 };
        itemStats[key].qty += Number(i.qty || 0);
        itemStats[key].rev += Number(i.price || 0) * Number(i.qty || 0);
      });
    });
    const topItems = Object.values(itemStats).sort((a, b) => b.rev - a.rev).slice(0, 4);
    document.getElementById('reports-top-items').innerHTML = topItems.length
      ? topItems.map((it, i) => `
          <div class="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
            <div class="text-[10px] font-extrabold uppercase text-amber-800">#${i + 1} Best Seller</div>
            <div class="font-bold text-xs text-stone-900 truncate mt-0.5">${API.escapeHTML(it.name)}</div>
            <div class="mt-1.5 flex items-center justify-between text-xs font-mono">
              <span class="text-stone-600">${it.qty} sold</span>
              <strong class="text-emerald-700">₹${it.rev.toFixed(0)}</strong>
            </div>
          </div>
        `).join('')
      : `<div class="sm:col-span-2 lg:col-span-4 text-xs text-stone-400">No item sales in selected filter.</div>`;

    const buyerMap = {};
    filtered.forEach(o => {
      const key = o.buyerPhone || o.buyerName || 'Walk-in Guest';
      if (!buyerMap[key]) buyerMap[key] = { label: o.buyerName || 'Walk-in Guest', phone: o.buyerPhone || '', count: 0, total: 0 };
      buyerMap[key].count += 1;
      if (o.status !== 'Cancelled' && o.status !== 'Returned') buyerMap[key].total += Number(o.totalAmount);
    });

    const allBuyerCards = Object.values(buyerMap).sort((a, b) => b.total - a.total);
    const totalBuyerPages = Math.max(1, Math.ceil(allBuyerCards.length / REPORT_BUYER_PAGE_SIZE));
    if (reportBuyerPage > totalBuyerPages) reportBuyerPage = totalBuyerPages;
    const bStart = (reportBuyerPage - 1) * REPORT_BUYER_PAGE_SIZE;
    const buyerCards = allBuyerCards.slice(bStart, bStart + REPORT_BUYER_PAGE_SIZE);
    document.getElementById('reports-buyer-cards').innerHTML = buyerCards.map(b => `
      <button type="button" onclick="filterReportByBuyer('${API.escapeHTML(b.phone || b.label)}')"
        class="text-left p-3 rounded-xl bg-stone-50 hover:bg-amber-50 border border-stone-200 transition">
        <div class="font-bold text-xs text-stone-900 truncate">${API.escapeHTML(b.label)}</div>
        ${b.phone ? `<div class="text-[10px] font-mono text-stone-500">${API.escapeHTML(b.phone)}</div>` : ''}
        <div class="mt-1.5 flex items-center justify-between text-xs font-mono">
          <span class="text-stone-600">${b.count} orders</span>
          <strong class="text-emerald-700">₹${b.total.toFixed(0)}</strong>
        </div>
      </button>
    `).join('');
    renderStandardPaginationBar('reports-buyer-pagination', 'setReportBuyerPage', allBuyerCards.length, reportBuyerPage, REPORT_BUYER_PAGE_SIZE);

    const allDelBase = filtered.filter(o => o.mode === 'Delivery');
    const boySel = document.getElementById('rep-del-boy-filter');
    const routeSel = document.getElementById('rep-del-route-filter');
    if (boySel) {
      const prevBoy = boySel.value || 'all';
      const boyNames = Array.from(new Set(allDelBase.map(o => String(o.deliveryBoyName || '').trim() || 'Unassigned Rider')));
      boySel.innerHTML = `<option value="all">All Delivery Boys (${boyNames.length})</option>` +
        boyNames.map(bn => `<option value="${API.escapeHTML(bn)}">${API.escapeHTML(bn)}</option>`).join('');
      boySel.value = boyNames.includes(prevBoy) ? prevBoy : 'all';
    }
    if (routeSel) {
      const prevRoute = routeSel.value || 'all';
      const routeNames = Array.from(new Set(allDelBase.map(o => String(o.routeName || '').trim()).filter(Boolean)));
      routeSel.innerHTML = `<option value="all">All Routes (${routeNames.length})</option>` +
        routeNames.map(rn => `<option value="${API.escapeHTML(rn)}">${API.escapeHTML(rn)}</option>`).join('');
      routeSel.value = routeNames.includes(prevRoute) ? prevRoute : 'all';
    }

    const selBoy = boySel ? boySel.value : 'all';
    const selRoute = routeSel ? routeSel.value : 'all';
    const delOrders = allDelBase.filter(o => {
      const rLabel = String(o.deliveryBoyName || '').trim() || 'Unassigned Rider';
      const rtLabel = String(o.routeName || '').trim();
      if (selBoy !== 'all' && rLabel !== selBoy) return false;
      if (selRoute !== 'all' && rtLabel !== selRoute) return false;
      return true;
    });

    const delPanel = document.getElementById('reports-delivery-boy-panel');
    if (delPanel) {
      if (!delOrders.length) {
        delPanel.innerHTML = `<div class="text-xs text-stone-400">No Delivery orders match the selected Delivery Boy / Route filter.</div>`;
      } else {
        const validDel = delOrders.filter(o => o.status !== 'Cancelled' && o.status !== 'Returned');
        const codTotal = validDel.filter(o => String(o.paymentMethod || '').toUpperCase() === 'CASH').reduce((s, o) => s + Number(o.totalAmount || 0), 0);
        const onlineTotal = validDel.filter(o => String(o.paymentMethod || '').toUpperCase() !== 'CASH').reduce((s, o) => s + Number(o.totalAmount || 0), 0);

        const riderSummary = {};
        delOrders.forEach(o => {
          const rKey = String(o.deliveryBoyName || '').trim() || 'Unassigned Rider';
          if (!riderSummary[rKey]) riderSummary[rKey] = { name: rKey, phone: o.deliveryBoyPhone || '', count: 0, cod: 0, online: 0, amt: 0 };
          riderSummary[rKey].count += 1;
          if (o.status !== 'Cancelled' && o.status !== 'Returned') {
            const pAmt = Number(o.totalAmount || 0);
            riderSummary[rKey].amt += pAmt;
            if (String(o.paymentMethod || '').toUpperCase() === 'CASH') riderSummary[rKey].cod += pAmt;
            else riderSummary[rKey].online += pAmt;
          }
        });

        delPanel.innerHTML = `
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs">
              <div class="text-[10px] font-extrabold uppercase text-amber-900">💵 COD / Cash to Collect</div>
              <div class="text-base font-mono font-extrabold text-amber-950 mt-0.5">₹${codTotal.toFixed(2)}</div>
            </div>
            <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
              <div class="text-[10px] font-extrabold uppercase text-emerald-900">📱 Online / UPI Paid</div>
              <div class="text-base font-mono font-extrabold text-emerald-800 mt-0.5">₹${onlineTotal.toFixed(2)}</div>
            </div>
            <div class="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs">
              <div class="text-[10px] font-extrabold uppercase text-sky-900">🛵 Route Orders Shown</div>
              <div class="text-base font-mono font-extrabold text-sky-950 mt-0.5">${delOrders.length} <span class="text-[11px] font-normal">(₹${(codTotal + onlineTotal).toFixed(0)})</span></div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            ${Object.values(riderSummary).map(rs => `
              <div class="p-3 rounded-xl bg-sky-50/70 border border-sky-200 text-xs space-y-1">
                <div class="font-extrabold text-sky-950 truncate">${API.escapeHTML(rs.name)}</div>
                ${rs.phone ? `<div class="text-[10px] font-mono text-sky-800">${API.escapeHTML(rs.phone)}</div>` : ''}
                <div class="flex justify-between font-mono text-[11px]">
                  <span>${rs.count} orders</span>
                  <strong class="text-stone-900">₹${rs.amt.toFixed(0)}</strong>
                </div>
                <div class="flex justify-between font-mono text-[10px] pt-1 border-t border-sky-200/70">
                  <span class="text-amber-900 font-bold">COD: ₹${rs.cod.toFixed(0)}</span>
                  <span class="text-emerald-800 font-bold">Online: ₹${rs.online.toFixed(0)}</span>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="overflow-x-auto border border-stone-200 rounded-xl">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="bg-stone-50 text-stone-600 uppercase text-[10px] border-b border-stone-200">
                <tr>
                  <th class="py-2 px-3">Token / Date</th>
                  <th class="py-2 px-3">Delivery Boy</th>
                  <th class="py-2 px-3">Payment / UTR</th>
                  <th class="py-2 px-3">Route &amp; GPS Location</th>
                  <th class="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stone-100">
                ${delOrders.map(o => {
                  const isCod = String(o.paymentMethod || '').toUpperCase() === 'CASH';
                  return `
                  <tr>
                    <td class="py-2 px-3 font-mono whitespace-nowrap">
                      <strong>#${o.token}</strong> <span class="text-[10px] text-stone-400">${API.escapeHTML(o.date)}</span>
                      <div class="text-[10px] font-sans text-stone-600">${API.escapeHTML(o.buyerName || 'Guest')} ${o.buyerPhone ? `(${API.escapeHTML(o.buyerPhone)})` : ''}</div>
                    </td>
                    <td class="py-2 px-3 font-bold text-stone-900">
                      ${API.escapeHTML(o.deliveryBoyName || 'Unassigned')} ${o.deliveryBoyPhone ? `<div class="text-[10px] font-mono text-stone-500">${API.escapeHTML(o.deliveryBoyPhone)}</div>` : ''}
                      <span class="inline-block mt-0.5 px-2 py-0.5 rounded bg-sky-100 text-sky-900 text-[10px] font-bold">${API.escapeHTML(o.deliveryStage || o.status)}</span>
                    </td>
                    <td class="py-2 px-3 text-[11px]">
                      <span class="px-2 py-0.5 rounded font-extrabold ${isCod ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}">${isCod ? '💵 COD' : '📱 Online'}</span>
                      ${o.utrNo ? `<div class="font-mono text-[10px] text-stone-600 mt-0.5">UTR: ${API.escapeHTML(o.utrNo)}</div>` : ''}
                    </td>
                    <td class="py-2 px-3 text-stone-700">
                      ${o.routeName ? `<div class="text-[10px] font-extrabold text-sky-900">${API.escapeHTML(o.routeName)}</div>` : ''}
                      <div>${API.escapeHTML(o.address || '—')}</div>
                      ${o.gpsLink ? `<a href="${API.escapeHTML(o.gpsLink)}" target="_blank" rel="noopener noreferrer" class="text-[10px] font-bold text-sky-700 underline">📍 Map Pin ↗</a>` : ''}
                    </td>
                    <td class="py-2 px-3 text-right font-mono font-bold">
                      <div>₹${Number(o.totalAmount || 0).toFixed(2)}</div>
                      ${(isCod && String(o.deliveryStage || '') !== 'Cash Verified' && o.status !== 'Cancelled' && o.status !== 'Returned')
                        ? `<button type="button" onclick="verifyRiderCodHandoverAction('${API.escapeHTML(String(o.id))}')" class="mt-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-sans text-[10px] font-extrabold">✅ Verify Cash</button>`
                        : (isCod && String(o.deliveryStage || '') === 'Cash Verified' ? `<div class="text-[9px] font-sans font-extrabold text-emerald-700">✅ Cash Verified</div>` : '')}
                    </td>
                  </tr>
                `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    const totalRepPages = Math.max(1, Math.ceil(filtered.length / REPORT_ORDERS_PAGE_SIZE));
    if (reportOrdersPage > totalRepPages) reportOrdersPage = totalRepPages;
    const rStart = (reportOrdersPage - 1) * REPORT_ORDERS_PAGE_SIZE;
    const pageRepOrders = filtered.slice(rStart, rStart + REPORT_ORDERS_PAGE_SIZE);

    const tbody = document.getElementById('reports-table-tbody');
    if (!pageRepOrders.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-stone-400">No orders found for selected report filters.</td></tr>`;
      renderStandardPaginationBar('reports-table-pagination', 'setReportOrdersPage', 0, 1, REPORT_ORDERS_PAGE_SIZE);
      return;
    }

    tbody.innerHTML = pageRepOrders.map(o => `
      <tr class="hover:bg-stone-50">
        <td class="py-2.5 px-3 font-mono whitespace-nowrap">${API.escapeHTML(o.date)} <strong>#${o.token}</strong></td>
        <td class="py-2.5 px-3 font-bold">${API.escapeHTML(o.source || 'Online')}</td>
        <td class="py-2.5 px-3">
          <div class="font-bold text-stone-800">${API.escapeHTML(o.buyerName || 'Guest')} ${o.accountType === 'B2B' ? `<span class="text-[10px] text-indigo-700">[B2B]</span>` : ''}</div>
          <div class="text-[10px] text-stone-500">${API.escapeHTML(o.gstin || o.tableNo || o.address || o.mode)}</div>
        </td>
        <td class="py-2.5 px-3 max-w-xs truncate">${API.escapeHTML((o.items || []).map(i => `${i.qty}× ${i.name}`).join(', '))}</td>
        <td class="py-2.5 px-3">${API.escapeHTML(o.paymentMethod)}</td>
        <td class="py-2.5 px-3">${renderStatusBadge(o.status)}</td>
        <td class="py-2.5 px-3 text-right font-mono font-bold">₹${Number(o.totalAmount).toFixed(2)}</td>
        <td class="py-2.5 px-3 text-center">
          <button onclick='openOrderPdfReceiptById("${o.id}")' class="px-2 py-1 rounded bg-stone-900 text-white text-[10px] font-bold">PDF</button>
        </td>
      </tr>
    `).join('');
    renderStandardPaginationBar('reports-table-pagination', 'setReportOrdersPage', filtered.length, reportOrdersPage, REPORT_ORDERS_PAGE_SIZE);
  }

  let reportBuyerPage = 1;
  const REPORT_BUYER_PAGE_SIZE = 4;
  let reportOrdersPage = 1;
  const REPORT_ORDERS_PAGE_SIZE = 10;

  window.setReportBuyerPage = function (p) {
    reportBuyerPage = Math.max(1, Number(p) || 1);
    renderReportsModule();
  };
  window.setReportOrdersPage = function (p) {
    reportOrdersPage = Math.max(1, Number(p) || 1);
    renderReportsModule();
  };

  let reportSubTab = 'overview';

  window.switchReportSubTab = function (tab) {
    reportSubTab = tab || 'overview';
    const srcSel = document.getElementById('rep-source-filter');
    if (srcSel) {
      if (reportSubTab === 'online') srcSel.value = 'Online';
      else if (reportSubTab === 'inhouse') srcSel.value = 'Inhouse';
      else if (reportSubTab === 'overview') srcSel.value = 'All';
    }
    ['overview', 'online', 'inhouse', 'delivery'].forEach(t => {
      const btn = document.getElementById(`rep-sub-${t}`);
      if (btn) {
        btn.className = t === reportSubTab
          ? 'px-3.5 py-2 rounded-xl text-xs font-extrabold bg-stone-900 text-white'
          : 'px-3.5 py-2 rounded-xl text-xs font-bold bg-stone-100 text-stone-700 hover:bg-stone-200';
      }
    });
    const ovPanel = document.getElementById('rep-panel-overview');
    const delPanel = document.getElementById('rep-panel-delivery');
    if (ovPanel) ovPanel.classList.toggle('hidden', reportSubTab === 'delivery');
    if (delPanel) delPanel.classList.toggle('hidden', reportSubTab !== 'delivery');
    renderReportsModule();
  };

  window.verifyRiderCodHandoverAction = async function (orderId) {
    const admin = getActiveAdmin();
    await API.pushMutation('syncDeliveryDispatch', {
      orderId: orderId,
      deliveryStage: 'Cash Verified'
    });
    if (admin) {
      await API.pushMutation('updateOrderStatus', {
        orderId: orderId,
        status: 'Delivered',
        processedBy: admin.name
      });
    }
    renderReportsModule();
    showSuccessOkPopup('Successful ✔', 'COD Cash verified & settled at Counter!');
  };

  window.openDeliveryBoyReportFocus = function () {
    window.switchReportSubTab('delivery');
  };

  window.filterReportByBuyer = function (val) { document.getElementById('rep-buyer-search').value = val; renderReportsModule(); };

  window.exportReportCSV = function () {
    const rows = getFilteredReportOrders();
    if (!rows.length) { showToast('No data to export', 'error'); return; }
    const headers = ['Date', 'Time', 'Token', 'Source', 'Mode', 'Buyer', 'Phone', 'AccountType', 'GSTIN', 'Items', 'Payment', 'Status', 'Total'];
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.join(',')].concat(rows.map(o => [
      o.date, o.time, `#${o.token}`, o.source || 'Online', o.mode,
      o.buyerName || 'Guest', o.buyerPhone || '', o.accountType || 'Public', o.gstin || '',
      (o.items || []).map(i => `${i.qty}x ${i.name}`).join('; '),
      o.paymentMethod, o.status, Number(o.totalAmount).toFixed(2)
    ].map(esc).join(',')));

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `daily2kart_report_${API.getLocalISODate(0)}.csv`;
    a.click();
    showToast('Report CSV downloaded!', 'success');
  };

  window.switchSettingsSubTab = function (tab) {
    settingsSubTab = tab;
    ['admins', 'themestudio', 'whatsapp', 'header', 'footer', 'ops', 'adminheader', 'pairings', 'delivery', 'buyersettings', 'homefeeds'].forEach(t => {
      document.getElementById(`settings-panel-${t}`).classList.toggle('hidden', t !== tab);
      document.getElementById(`set-tab-${t}`).className = t === tab
        ? 'px-3.5 py-2 rounded-xl text-xs font-extrabold bg-stone-900 text-white'
        : 'px-3.5 py-2 rounded-xl text-xs font-bold bg-stone-100 text-stone-700 hover:bg-stone-200';
    });
    if (tab === 'homefeeds') resetHomeFeedForm();
    renderSettingsModule(true);
  };

  function renderSettingsModule(forcePopulateInputs = false) {
    const st = API.getState();

    const ownerSel = document.getElementById('owner-pin-account-select');
    if (ownerSel) {
      const owners = (st.admins || []).filter(a => String(a.role || '').trim() === 'Owner');
      const prevOwner = ownerSel.value;
      ownerSel.innerHTML = owners.map(o => `<option value="${API.escapeHTML(String(o.id).trim())}">${API.escapeHTML(o.name)} (${API.escapeHTML(String(o.id).trim())})</option>`).join('');
      if (prevOwner && owners.some(o => String(o.id).trim() === prevOwner)) ownerSel.value = prevOwner;
    }
    const idleSel = document.getElementById('admin-idle-lock-select');
    if (idleSel && document.activeElement !== idleSel) {
      idleSel.value = String(getAdminIdleLockMinutes());
    }

    document.getElementById('settings-admins-list').innerHTML = (st.admins || []).map(a => {
      const safeId = API.escapeHTML(String(a.id).trim());
      return `
        <div class="p-4 rounded-2xl border border-stone-200 bg-stone-50 flex flex-col justify-between gap-3">
          <div class="flex items-start justify-between">
            <div>
              <h4 class="font-extrabold text-sm text-stone-900">${API.escapeHTML(a.name)}</h4>
              <div class="text-xs font-semibold text-amber-800">${API.escapeHTML(a.role)}</div>
              <div class="text-xs font-mono text-stone-500 mt-1">Passcode: <strong class="text-emerald-700">🔒 SHA-256 Protected</strong></div>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${a.active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${a.active ? 'Active' : 'Disabled'}</span>
          </div>
          <div class="flex justify-end gap-2 pt-2 border-t border-stone-200/70">
            <button type="button" onclick="openAdminAccountModal('${safeId}')" class="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-stone-300 text-xs font-bold transition">✏️ Edit</button>
            ${st.admins.length > 1 ? `<button type="button" onclick="deleteAdminAccountAction('${safeId}')" class="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition">🗑️</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    renderCouponsList();
    renderSignaturePairingsAdmin();
    renderHomeFeedsAdmin();

    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    if (!forcePopulateInputs && (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT')) return;

    const h = st.settings.header_cms || {};
    document.getElementById('cms-cafe-name').value = h.cafeName || 'DAILY2KART';
    document.getElementById('cms-cafe-tagline').value = h.tagline || '';
    document.getElementById('cms-logo-url').value = h.logoUrl || '';
    previewCmsLogo();

    if (forcePopulateInputs || (!draftBanners.length && Array.isArray(h.banners))) {
      draftBanners = JSON.parse(JSON.stringify(h.banners || []));
    }
    renderDraftBanners();

    const f = st.settings.footer_cms || {};
    document.getElementById('cms-footer-location').value = f.locationText || '';
    document.getElementById('cms-footer-map').value = f.mapLink || '';
    document.getElementById('cms-footer-phone').value = f.phone || '';
    document.getElementById('cms-footer-whatsapp').value = f.whatsapp || '';
    document.getElementById('cms-footer-email').value = f.email || '';
    document.getElementById('cms-footer-hours').value = f.hours || '';
    document.getElementById('cms-policy-return').value = f.returnPolicy || '';
    document.getElementById('cms-policy-terms').value = f.termsConditions || '';
    document.getElementById('cms-policy-delivery').value = f.deliveryPolicy || '';

    const n = st.settings.pinned_notice || {};
    document.getElementById('ops-notice-active').checked = Boolean(n.active);
    document.getElementById('ops-notice-tone').value = n.tone || 'Info';
    document.getElementById('ops-notice-text').value = n.text || '';



    const ah = st.settings.admin_header_cms || {};
    const admTitleInp = document.getElementById('cms-admin-title');
    const admLogoInp = document.getElementById('cms-admin-logo-url');
    if (admTitleInp) admTitleInp.value = ah.erpTitle || 'DAILY2KART ERP';
    if (admLogoInp) admLogoInp.value = ah.logoUrl || '';
    previewAdminHeaderLogo();

    const dc = st.settings.delivery_config || {};
    const feeEl = document.getElementById('del-fee-amount');
    const freeEl = document.getElementById('del-free-above');
    const pkgEl = document.getElementById('del-pkg-amount');
    const stgEl = document.getElementById('del-stages-input');
    const etaEl = document.getElementById('del-eta-input');
    if (feeEl) feeEl.value = Number(dc.feeAmount ?? 25);
    if (freeEl) freeEl.value = Number(dc.freeAboveAmount ?? 299);
    if (pkgEl) pkgEl.value = Number(dc.packagingAmount ?? 25);
    if (stgEl) stgEl.value = (dc.stages || ['Waiting for Pickup', 'Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered']).join(', ');
    if (etaEl) etaEl.value = (dc.etaPresets || ['5 min', '10 min', '15 min', 'Arriving Now']).join(', ');

    const ridersListEl = document.getElementById('settings-riders-list');
    if (ridersListEl) {
      const rList = st.deliveryRiders || [];
      ridersListEl.innerHTML = rList.length
        ? rList.map(r => `
            <div class="p-2.5 rounded-xl bg-white border border-stone-200 flex items-center justify-between text-xs">
              <div>
                <div class="font-bold text-stone-900">${API.escapeHTML(r.name)} <span class="text-[10px] text-stone-500">(${API.escapeHTML(r.vehicle || 'Bike')})</span></div>
                <div class="text-[10px] font-mono text-stone-500">${API.escapeHTML(r.phone || '')} • <strong class="${r.active !== false ? 'text-emerald-700' : 'text-rose-600'}">${r.active !== false ? 'Active' : 'Inactive'}</strong></div>
              </div>
              <div class="flex gap-1">
                <button type="button" onclick="editDeliveryRider('${API.escapeHTML(r.id)}')" class="px-2 py-1 rounded bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-bold">Edit</button>
                <button type="button" onclick="deleteDeliveryRiderAction('${API.escapeHTML(r.id)}')" class="px-2 py-1 rounded bg-rose-50 text-rose-700 text-[10px] font-bold">✕</button>
              </div>
            </div>
          `).join('')
        : `<div class="text-xs text-stone-400">No delivery boys added yet.</div>`;
    }

    const pm = st.settings.buyer_payment_methods || { upi: true, cash: true };
    const cashChk = document.getElementById('bs-pay-cash');
    if (cashChk) cashChk.checked = pm.cash !== false;

    const gwCfgCur = st.settings.payment_gateway_config || {};
    const cfModeSel = document.getElementById('bs-cf-mode');
    const normMode = /sandbox|test/i.test(String(gwCfgCur.mode || '')) ? 'Sandbox' : 'Live';
    if (cfModeSel && document.activeElement !== cfModeSel) {
      cfModeSel.value = normMode;
    }
    updateCashfreeModeUiHints(cfModeSel ? cfModeSel.value : normMode);
    const whUrlInp = document.getElementById('bs-cf-webhook-url');
    if (whUrlInp) whUrlInp.value = API.getGasUrl() || '';

    populateThemeStudioInputs(st);
    populateWhatsappAlertsInputs(st);
  }

  function updateCashfreeModeUiHints(modeVal) {
    const isSbx = /sandbox|test/i.test(String(modeVal || ''));
    const sbxAlert = document.getElementById('bs-cf-sandbox-alert');
    const subEl = document.getElementById('cf-health-subtitle');
    const badgeEl = document.getElementById('cf-health-status-badge');
    if (sbxAlert) sbxAlert.classList.toggle('hidden', !isSbx);
    if (subEl) {
      subEl.textContent = isSbx
        ? 'Verifies Sandbox Script Properties & Cashfree SANDBOX testing endpoint'
        : 'Verifies Script Properties credentials & Cashfree PRODUCTION endpoint';
    }
    if (badgeEl && badgeEl.className === 'cf-health-status-idle') {
      badgeEl.textContent = isSbx
        ? 'Ready to test Cashfree SANDBOX connection'
        : 'Ready to test Cashfree PRODUCTION connection';
    }
  }

  window.handleCashfreeModeDropdownChange = function (selEl) {
    if (!selEl) return;
    if (selEl.value === 'Sandbox') {
      const ok = confirm('⚠️ Switch Cashfree Gateway to SANDBOX (Testing) mode?\n\nReal customer UPI payments will be paused until you switch back to Production (Live). Test orders will be tagged [SANDBOX].\n\nClick OK to select Sandbox, then click Save & Sync Payment Settings.');
      if (!ok) {
        selEl.value = 'Live';
      }
    }
    updateCashfreeModeUiHints(selEl.value);
  };

  window.saveBuyerSettingsAll = async function () {
    const cash = Boolean(document.getElementById('bs-pay-cash')?.checked);
    const selectedMode = (document.getElementById('bs-cf-mode')?.value === 'Sandbox') ? 'Sandbox' : 'Live';
    const curGw = (API.getState().settings && API.getState().settings.payment_gateway_config) || {};
    const nextGw = {
      enabled: true,
      provider: 'Cashfree',
      merchantId: curGw.merchantId || '890403b7b32bf08b6a35629cd9304098',
      checkoutUrl: curGw.checkoutUrl || 'https://cfpe.me/nirmalkumarparida',
      buttonLabel: curGw.buttonLabel || 'PAY ONLINE',
      mode: selectedMode
    };
    const res = await API.pushMutation('saveSettings', {
      settings: {
        buyer_payment_methods: { upi: true, cash },
        payment_gateway_config: nextGw
      }
    });
    if (res && res.ok === false && res.error) {
      showToast(res.error, 'error');
      return;
    }
    renderAdminHeaderBranding();
    updateCashfreeModeUiHints(selectedMode);
    const modeTxt = selectedMode === 'Sandbox' ? '🧪 SANDBOX (Testing)' : '🟢 PRODUCTION (Live)';
    showSuccessOkPopup('Successful ✔', `Payment settings saved: ${modeTxt} • UPI & ${cash ? 'Cash' : 'UPI Only'}!`);
  };

  function renderSignaturePairingsAdmin() {
    const st = API.getState();
    const items = st.items || [];
    const itemMap = Object.fromEntries(items.map(i => [String(i.id), i]));
    const pairings = Array.isArray(st.settings.signature_pairings) ? st.settings.signature_pairings : [];

    const optsHtml = items.map(i => `<option value="${API.escapeHTML(String(i.id))}">${API.escapeHTML(i.name)} (₹${i.price})</option>`).join('');
    ['pair-item-1', 'pair-item-2', 'pair-item-3'].forEach((selId, idx) => {
      const el = document.getElementById(selId);
      if (!el) return;
      const prev = el.value;
      el.innerHTML = (idx === 2 ? `<option value="">-- None (2-Item Combo) --</option>` : `<option value="">-- Select Item ${idx + 1} --</option>`) + optsHtml;
      if (prev) el.value = prev;
    });
    updatePairingPricePreview();

    const listEl = document.getElementById('settings-pairings-list');
    if (!listEl) return;
    if (!pairings.length) {
      listEl.innerHTML = `<div class="md:col-span-2 p-6 rounded-2xl bg-stone-50 border border-stone-200 text-center text-xs text-stone-500">No signature pairings configured yet. Use the form above to add one!</div>`;
      return;
    }

    listEl.innerHTML = pairings.map(p => {
      const resolved = (p.itemIds || []).map(id => itemMap[String(id)]).filter(Boolean);
      const regSum = resolved.reduce((s, it) => s + Number(it.price || 0), 0);
      const finalPrice = (p.comboPrice && Number(p.comboPrice) > 0 && Number(p.comboPrice) < regSum) ? Number(p.comboPrice) : regSum;
      const savings = Math.max(0, regSum - finalPrice);
      const hasSoldOut = resolved.some(it => it.stock === 'sold_out');

      return `
        <div class="p-4 rounded-2xl border border-stone-200 bg-stone-50 flex flex-col justify-between gap-2.5">
          <div class="space-y-1">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2">
                ${(() => {
                  const pThumb = API.parseItemPhotos(p.photo1 || p.photo2 || '')[0] || '';
                  return API.isImageUrl(pThumb)
                    ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(pThumb)}" alt="" class="w-8 h-8 rounded-lg object-cover shrink-0 border border-amber-200" onerror="this.remove()" />`
                    : '';
                })()}
                <div class="font-extrabold text-sm text-stone-900">${API.escapeHTML(p.title)}</div>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${hasSoldOut ? `<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold">Item Sold Out</span>` : ''}
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${p.active !== false ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-200 text-stone-600'}">${p.active !== false ? 'Active' : 'Hidden'}</span>
              </div>
            </div>
            <div class="text-xs text-stone-600">${resolved.map(it => API.escapeHTML(it.name)).join(' + ') || 'Missing items'}</div>
            <div class="text-xs font-mono pt-1">
              <strong class="text-amber-800">Combo: ₹${finalPrice}</strong>
              ${savings > 0 ? `<span class="text-stone-400 line-through ml-1">₹${regSum}</span> <span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">Save ₹${savings}</span>` : ''}
            </div>
          </div>
          <div class="flex justify-end gap-2 pt-2 border-t border-stone-200/70">
            <button type="button" onclick="copyStorefrontDeepLink('combo', '${API.escapeHTML(String(p.id))}', '${API.escapeHTML(p.title)}')" class="px-3 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold">🔗 Copy Link</button>
            <button type="button" onclick="editSignaturePairing('${API.escapeHTML(String(p.id))}')" class="px-3 py-1 rounded-lg bg-white border border-stone-300 text-xs font-bold">✏️ Edit</button>
            <button type="button" onclick="deleteSignaturePairing('${API.escapeHTML(String(p.id))}')" class="px-3 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">🗑️</button>
          </div>
        </div>
      `;
    }).join('');
  }

  window.updatePairingPricePreview = function () {
    const items = API.getState().items || [];
    const ids = ['pair-item-1', 'pair-item-2', 'pair-item-3'].map(id => document.getElementById(id)?.value).filter(Boolean);
    const regSum = ids.reduce((s, id) => {
      const it = items.find(x => String(x.id) === String(id));
      return s + (it ? Number(it.price || 0) : 0);
    }, 0);
    const customVal = Number(document.getElementById('pair-combo-price')?.value || 0);
    const finalPrice = (customVal > 0 && customVal < regSum) ? customVal : regSum;
    const savings = Math.max(0, regSum - finalPrice);
    const box = document.getElementById('pair-price-preview');
    if (box) box.textContent = `Regular: ₹${regSum} • Final: ₹${finalPrice}${savings > 0 ? ` (Save ₹${savings})` : ''}`;
  };

  window.resetPairingForm = function () {
    document.getElementById('pair-edit-id').value = '';
    document.getElementById('pair-title').value = '';
    document.getElementById('pair-combo-price').value = '';
    document.getElementById('pair-item-1').value = '';
    document.getElementById('pair-item-2').value = '';
    document.getElementById('pair-item-3').value = '';
    document.getElementById('pair-active').checked = true;
    if (document.getElementById('pair-photo-1')) document.getElementById('pair-photo-1').value = '';
    if (document.getElementById('pair-photo-2')) document.getElementById('pair-photo-2').value = '';
    updatePairingPhotoPreview();
    updatePairingPricePreview();
  };

  window.editSignaturePairing = function (pairId) {
    const pairings = API.getState().settings.signature_pairings || [];
    const p = pairings.find(x => String(x.id) === String(pairId));
    if (!p) return;
    document.getElementById('pair-edit-id').value = p.id;
    document.getElementById('pair-title').value = p.title || '';
    document.getElementById('pair-combo-price').value = p.comboPrice || '';
    document.getElementById('pair-item-1').value = (p.itemIds && p.itemIds[0]) || '';
    document.getElementById('pair-item-2').value = (p.itemIds && p.itemIds[1]) || '';
    document.getElementById('pair-item-3').value = (p.itemIds && p.itemIds[2]) || '';
    document.getElementById('pair-active').checked = p.active !== false;
    if (document.getElementById('pair-photo-1')) document.getElementById('pair-photo-1').value = p.photo1 || '';
    if (document.getElementById('pair-photo-2')) document.getElementById('pair-photo-2').value = p.photo2 || '';
    updatePairingPhotoPreview();
    updatePairingPricePreview();
  };

  window.saveSignaturePairingForm = async function () {
    const id = document.getElementById('pair-edit-id').value.trim() || ('pair-' + Date.now());
    const title = document.getElementById('pair-title').value.trim();
    const itemIds = ['pair-item-1', 'pair-item-2', 'pair-item-3']
      .map(elId => document.getElementById(elId).value.trim())
      .filter(Boolean);
    const comboPrice = Number(document.getElementById('pair-combo-price').value) || 0;
    const active = document.getElementById('pair-active').checked;
    const photo1 = API.normalizeGPhotoUrl((document.getElementById('pair-photo-1')?.value || '').trim());
    const photo2 = API.normalizeGPhotoUrl((document.getElementById('pair-photo-2')?.value || '').trim());

    if (!title || itemIds.length < 2) {
      showToast('Enter a Combo Title and select at least 2 menu items', 'error');
      return;
    }

    const existing = [...(API.getState().settings.signature_pairings || [])];
    const obj = { id, title, itemIds, comboPrice, photo1, photo2, active };
    const idx = existing.findIndex(x => String(x.id) === String(id));
    if (idx !== -1) existing[idx] = obj;
    else existing.push(obj);

    await API.pushMutation('saveSetting', { key: 'signature_pairings', value: existing });
    resetPairingForm();
    renderSignaturePairingsAdmin();
    showSuccessOkPopup('Successful ✔', 'Signature Pairing saved & synced!');
  };

  window.deleteSignaturePairing = async function (pairId) {
    const filtered = (API.getState().settings.signature_pairings || []).filter(x => String(x.id) !== String(pairId));
    await API.pushMutation('saveSetting', { key: 'signature_pairings', value: filtered });
    renderSignaturePairingsAdmin();
    showToast('Signature Pairing removed', 'info');
  };

  window.resetHomeFeedForm = function () {
    const idEl = document.getElementById('feed-edit-id');
    if (idEl) idEl.value = '';
    if (document.getElementById('feed-platform')) document.getElementById('feed-platform').value = 'YouTube Shorts';
    if (document.getElementById('feed-badge')) document.getElementById('feed-badge').value = '';
    if (document.getElementById('feed-title')) document.getElementById('feed-title').value = '';
    if (document.getElementById('feed-reel-url')) document.getElementById('feed-reel-url').value = '';
    if (document.getElementById('feed-poster-url')) document.getElementById('feed-poster-url').value = '';
    if (document.getElementById('feed-caption')) document.getElementById('feed-caption').value = '';
    if (document.getElementById('feed-active')) document.getElementById('feed-active').checked = true;
  };

  window.editHomeFeed = function (feedId) {
    const list = API.getState().settings.buyer_home_feeds || [];
    const f = list.find(x => String(x.id) === String(feedId));
    if (!f) return;
    document.getElementById('feed-edit-id').value = f.id;
    document.getElementById('feed-platform').value = f.platform || 'YouTube Shorts';
    document.getElementById('feed-badge').value = f.badge || '';
    document.getElementById('feed-title').value = f.title || '';
    document.getElementById('feed-reel-url').value = f.reelUrl || '';
    document.getElementById('feed-poster-url').value = f.posterUrl || '';
    document.getElementById('feed-caption').value = f.caption || '';
    document.getElementById('feed-active').checked = f.active !== false;
  };

  window.saveHomeFeedForm = async function () {
    const id = (document.getElementById('feed-edit-id')?.value || '').trim() || ('feed-' + Date.now());
    const platform = document.getElementById('feed-platform')?.value || 'YouTube Shorts';
    const badge = (document.getElementById('feed-badge')?.value || '').trim() || '🔥 Outlet Offer';
    const title = (document.getElementById('feed-title')?.value || '').trim();
    const reelUrl = (document.getElementById('feed-reel-url')?.value || '').trim();
    const posterUrl = API.normalizeGPhotoUrl((document.getElementById('feed-poster-url')?.value || '').trim());
    const caption = (document.getElementById('feed-caption')?.value || '').trim();
    const active = Boolean(document.getElementById('feed-active')?.checked);

    if (!title || !reelUrl) {
      showToast('Enter Reel Title and YouTube Short / Instagram Reel URL', 'error');
      return;
    }

    const existing = [...(API.getState().settings.buyer_home_feeds || [])];
    const obj = { id, platform, badge, title, reelUrl, posterUrl, caption, active };
    const idx = existing.findIndex(x => String(x.id) === String(id));
    if (idx !== -1) existing[idx] = obj;
    else existing.push(obj);

    await API.pushMutation('saveSetting', { key: 'buyer_home_feeds', value: existing });
    resetHomeFeedForm();
    renderHomeFeedsAdmin();
    showSuccessOkPopup('Successful ✔', 'Buyer Home Feed saved & synced!');
  };

  window.deleteHomeFeed = async function (feedId) {
    const filtered = (API.getState().settings.buyer_home_feeds || []).filter(x => String(x.id) !== String(feedId));
    await API.pushMutation('saveSetting', { key: 'buyer_home_feeds', value: filtered });
    renderHomeFeedsAdmin();
    showToast('Buyer Home Feed removed', 'info');
  };

  function renderHomeFeedsAdmin() {
    const listEl = document.getElementById('settings-homefeeds-list');
    if (!listEl) return;
    const feeds = Array.isArray(API.getState().settings.buyer_home_feeds) ? API.getState().settings.buyer_home_feeds : [];
    if (!feeds.length) {
      listEl.innerHTML = `<div class="md:col-span-2 p-5 rounded-2xl bg-stone-50 border border-stone-200 text-center text-xs text-stone-500">No Buyer Home Reels added yet. Use the form above to add an Instagram or YouTube Short reel.</div>`;
      return;
    }
    listEl.innerHTML = feeds.map(f => `
      <div class="p-3.5 rounded-2xl border border-stone-200 bg-stone-50 flex flex-col justify-between gap-2.5 text-xs">
        <div class="space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold">${API.escapeHTML(f.platform || 'Reel')} • ${API.escapeHTML(f.badge || 'Offer')}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${f.active !== false ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-200 text-stone-600'}">${f.active !== false ? 'Active' : 'Hidden'}</span>
          </div>
          <div class="font-extrabold text-sm text-stone-900">${API.escapeHTML(f.title || '')}</div>
          ${f.caption ? `<p class="text-[11px] text-stone-600 line-clamp-2">${API.escapeHTML(f.caption)}</p>` : ''}
          <div class="text-[10px] font-mono text-sky-800 truncate">${API.escapeHTML(f.reelUrl || '')}</div>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-stone-200/70">
          <button type="button" onclick="editHomeFeed('${API.escapeHTML(String(f.id))}')" class="px-3 py-1 rounded-lg bg-white border border-stone-300 text-xs font-bold">✏️ Edit</button>
          <button type="button" onclick="deleteHomeFeed('${API.escapeHTML(String(f.id))}')" class="px-3 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">🗑️</button>
        </div>
      </div>
    `).join('');
  }

  function renderCouponsList() {
    const coupons = API.getState().settings.coupons || [];
    const el = document.getElementById('settings-coupons-list');
    if (!el) return;
    el.innerHTML = coupons.map((c, idx) => `
      <div class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs">
        <span><strong class="font-mono text-amber-900">${API.escapeHTML(c.code)}</strong> — ${c.type === 'percent' ? `${c.value}% OFF` : `₹${c.value} OFF`}</span>
        <button type="button" onclick="removeCouponCode(${idx})" class="text-rose-600 font-bold text-[11px]">Remove</button>
      </div>
    `).join('');
  }

  window.addCouponCode = async function () {
    const code = document.getElementById('new-coupon-code').value.trim().toUpperCase();
    const type = document.getElementById('new-coupon-type').value;
    const value = Number(document.getElementById('new-coupon-val').value);
    if (!code || !value || value <= 0) { showToast('Enter valid coupon code & discount value', 'error'); return; }
    const coupons = [...(API.getState().settings.coupons || [])].filter(c => c.code !== code);
    coupons.push({ code, type, value, active: true });
    await API.pushMutation('saveSetting', { key: 'coupons', value: coupons });
    document.getElementById('new-coupon-code').value = '';
    document.getElementById('new-coupon-val').value = '';
    renderCouponsList();
    renderSignaturePairingsAdmin();
    showToast(`Coupon ${code} saved!`, 'success');
  };

  window.removeCouponCode = async function (idx) {
    const coupons = [...(API.getState().settings.coupons || [])];
    coupons.splice(idx, 1);
    await API.pushMutation('saveSetting', { key: 'coupons', value: coupons });
    renderCouponsList();
    renderSignaturePairingsAdmin();
    showToast('Coupon removed', 'info');
  };

  window.updateOwnerPrivatePinAction = async function () {
    const ownerId = (document.getElementById('owner-pin-account-select')?.value || '').trim();
    const newPin = (document.getElementById('owner-new-private-pin')?.value || '').trim();
    const confirmPin = (document.getElementById('owner-confirm-private-pin')?.value || '').trim();

    if (!ownerId) {
      showToast('Select an Owner account first', 'error');
      return;
    }
    if (newPin.length < 6 || newPin.length > 24 || /\s/.test(newPin)) {
      showToast('Owner Passcode must be 6–24 characters with no spaces (e.g. Nir@2026)', 'error');
      return;
    }
    if (newPin !== confirmPin) {
      showToast('New PIN and Confirm PIN do not match', 'error');
      return;
    }

    const ownerRec = (API.getState().admins || []).find(a => String(a.id).trim() === ownerId);
    if (!ownerRec) {
      showToast('Owner record not found', 'error');
      return;
    }

    const saved = await API.pushMutation('saveAdmin', {
      admin: { ...ownerRec, role: 'Owner', pin: newPin, active: true }
    });
    const curSession = getActiveAdmin();
    if (curSession && saved && saved.result && String(curSession.id) === String(saved.result.id)) {
      sessionStorage.setItem(K.ACTIVE_ADMIN_SESSION, JSON.stringify(saved.result));
    }

    document.getElementById('owner-new-private-pin').value = '';
    document.getElementById('owner-confirm-private-pin').value = '';
    renderSettingsModule(true);
    showSuccessOkPopup('Successful ✔', 'Owner Private 4-Digit PIN updated & synced!');
  };

  window.openAdminAccountModal = function (admId = null) {
    if (admId) {
      const adm = API.getState().admins.find(a => String(a.id).trim() === String(admId).trim());
      if (!adm) { showToast('Admin record not found', 'error'); return; }
      document.getElementById('adm-modal-heading').textContent = 'Edit Admin / Staff';
      document.getElementById('adm-edit-id').value = String(adm.id).trim();
      document.getElementById('adm-edit-name').value = adm.name || '';
      document.getElementById('adm-edit-role').value = adm.role || 'Cashier';
      document.getElementById('adm-edit-pin').value = '';
      document.getElementById('adm-edit-active').value = String(adm.active !== false);
    } else {
      document.getElementById('adm-modal-heading').textContent = 'Add Admin / Staff';
      document.getElementById('adm-edit-id').value = '';
      document.getElementById('adm-edit-name').value = '';
      document.getElementById('adm-edit-role').value = 'Cashier';
      document.getElementById('adm-edit-pin').value = '';
      document.getElementById('adm-edit-active').value = 'true';
    }
    openModal('modal-admin-account');
  };

  window.saveAdminAccountForm = async function () {
    const id = document.getElementById('adm-edit-id').value.trim();
    const name = document.getElementById('adm-edit-name').value.trim();
    const role = document.getElementById('adm-edit-role').value;
    const pin = document.getElementById('adm-edit-pin').value.trim();
    const active = document.getElementById('adm-edit-active').value === 'true';

    if (!name) {
      showToast('Enter admin name', 'error');
      return;
    }
    if (!id && (!pin || pin.length < 6 || pin.length > 24 || /\s/.test(pin))) {
      showToast('Enter a strong 6–24 char passcode (e.g. Nir@2026)', 'error');
      return;
    }
    if (pin && (pin.length < 6 || pin.length > 24 || /\s/.test(pin))) {
      showToast('Passcode must be 6–24 characters with no spaces (e.g. Nir@2026)', 'error');
      return;
    }

    const existingAdmins = API.getState().admins || [];
    const activeOwnersAfter = existingAdmins.filter(a => {
      if (id && String(a.id).trim() === id) return role === 'Owner' && active;
      return String(a.role || '').trim() === 'Owner' && a.active;
    }).concat(!id && role === 'Owner' && active ? [{ id: 'new' }] : []);
    if (activeOwnersAfter.length === 0) {
      showToast('At least 1 active Owner account must remain enabled', 'error');
      return;
    }

    const saved = await API.pushMutation('saveAdmin', { admin: { id, name, role, pin, active } });
    const curSession = getActiveAdmin();
    if (curSession && saved && saved.result && String(curSession.id) === String(saved.result.id)) {
      sessionStorage.setItem(K.ACTIVE_ADMIN_SESSION, JSON.stringify(saved.result));
      applyAdminRolePermissions(saved.result);
    }

    closeModal('modal-admin-account');
    renderSettingsModule(true);
    showSuccessOkPopup('Successful ✔', 'Admin account saved & synced!');
  };

  window.deleteAdminAccountAction = async function (adminId) {
    const remainingOwners = (API.getState().admins || []).filter(a => String(a.id).trim() !== String(adminId).trim() && String(a.role || '').trim() === 'Owner' && a.active);
    if (remainingOwners.length === 0) {
      showToast('Cannot delete the last active Owner account', 'error');
      return;
    }
    await API.pushMutation('deleteAdmin', { adminId });
    renderSettingsModule(true);
    showToast('Admin account removed', 'info');
  };

  window.previewCmsLogo = function () {
    const url = API.normalizeGPhotoUrl(document.getElementById('cms-logo-url').value.trim());
    document.getElementById('cms-logo-preview').innerHTML = url ? renderMediaThumb(url) : '☕';
  };

  function renderDraftBanners() {
    const st = API.getState();
    const cats = (st.categories || []).slice().sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    const items = st.items || [];
    const pairings = Array.isArray(st.settings?.signature_pairings) ? st.settings.signature_pairings : [];
    const coupons = Array.isArray(st.settings?.coupons) ? st.settings.coupons.filter(c => c && c.active !== false) : [];

    document.getElementById('cms-banners-list').innerHTML = draftBanners.map((b, idx) => {
      const lType = b.linkType || 'none';
      const lTarget = b.linkTarget || '';
      let targetControlHtml = `<div class="px-2.5 py-1.5 rounded-lg bg-stone-100 text-[11px] text-stone-400">Display-only slide (no click action)</div>`;
      if (lType === 'category') {
        targetControlHtml = `<select onchange="updateDraftBanner(${idx}, 'linkTarget', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white text-xs font-bold">
          <option value="">-- Select Category --</option>
          ${cats.map(c => `<option value="${API.escapeHTML(String(c.id))}" ${String(lTarget) === String(c.id) ? 'selected' : ''}>${API.escapeHTML(c.emoji || '')} ${API.escapeHTML(c.name)}</option>`).join('')}
        </select>`;
      } else if (lType === 'item') {
        targetControlHtml = `<select onchange="updateDraftBanner(${idx}, 'linkTarget', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white text-xs font-bold">
          <option value="">-- Select Menu Item --</option>
          ${items.map(i => `<option value="${API.escapeHTML(String(i.id))}" ${String(lTarget) === String(i.id) ? 'selected' : ''}>${API.escapeHTML(i.name)} (₹${Number(i.price || 0)})</option>`).join('')}
        </select>`;
      } else if (lType === 'combo') {
        targetControlHtml = `<select onchange="updateDraftBanner(${idx}, 'linkTarget', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white text-xs font-bold">
          <option value="">-- Select Signature Combo --</option>
          ${pairings.map(p => `<option value="${API.escapeHTML(String(p.id))}" ${String(lTarget) === String(p.id) ? 'selected' : ''}>⚡ ${API.escapeHTML(p.title)} (₹${Number(p.comboPrice || 0)})</option>`).join('')}
        </select>`;
      } else if (lType === 'url') {
        targetControlHtml = `<input type="url" value="${API.escapeHTML(lTarget)}" onchange="updateDraftBanner(${idx}, 'linkTarget', this.value)" placeholder="https://daily2kart.online/?cat=cat-snacks" class="w-full px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white font-mono text-xs" />`;
      }

      return `
        <div class="p-3.5 rounded-2xl border border-stone-200 bg-stone-50 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
          <div class="md:col-span-3 h-24 rounded-xl bg-amber-100 overflow-hidden flex items-center justify-center text-xs text-stone-500">
            ${b.imageUrl ? `<img referrerpolicy="no-referrer" src="${API.escapeHTML(API.normalizeGPhotoUrl(b.imageUrl))}" class="img-fit-banner" onerror="this.outerHTML='Banner Preview'" />` : '1200×400 (3:1) Banner'}
          </div>
          <div class="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" value="${API.escapeHTML(b.title)}" onchange="updateDraftBanner(${idx}, 'title', this.value)" placeholder="Slide Headline" class="px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs font-bold bg-white" />
            <input type="text" value="${API.escapeHTML(b.subtitle || '')}" onchange="updateDraftBanner(${idx}, 'subtitle', this.value)" placeholder="Subtitle" class="px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs bg-white" />
            <input type="text" value="${API.escapeHTML(b.imageUrl || '')}" onchange="updateDraftBanner(${idx}, 'imageUrl', this.value)" placeholder="GPhoto / Drive Image URL" class="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs bg-white" />

            <!-- Clickable Items / Category / Combo Link Selector -->
            <div class="sm:col-span-2 p-2.5 rounded-xl bg-sky-50/70 border border-sky-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label class="block text-[10px] font-extrabold uppercase text-sky-900 mb-0.5">🔗 Banner Click Action</label>
                <select onchange="updateDraftBanner(${idx}, 'linkType', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white text-xs font-bold">
                  <option value="none" ${lType === 'none' ? 'selected' : ''}>No Link (Display Only)</option>
                  <option value="category" ${lType === 'category' ? 'selected' : ''}>🗂️ Category Link (Jump &amp; Filter)</option>
                  <option value="item" ${lType === 'item' ? 'selected' : ''}>🍽️ Single Item Link (1-Tap Order)</option>
                  <option value="combo" ${lType === 'combo' ? 'selected' : ''}>⚡ Signature Combo Link (1-Tap Add)</option>
                  <option value="url" ${lType === 'url' ? 'selected' : ''}>🌐 Custom URL / Deep Link</option>
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-extrabold uppercase text-sky-900 mb-0.5">Items / Category / Combo Target</label>
                ${targetControlHtml}
              </div>
              <div>
                <label class="block text-[10px] font-bold text-stone-600 mb-0.5">Auto-Apply Coupon (Optional)</label>
                <select onchange="updateDraftBanner(${idx}, 'couponCode', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-mono">
                  <option value="">-- No Auto Coupon --</option>
                  ${coupons.map(c => `<option value="${API.escapeHTML(c.code)}" ${String(b.couponCode || '').toUpperCase() === String(c.code).toUpperCase() ? 'selected' : ''}>🎟️ ${API.escapeHTML(c.code)} (${c.type === 'percent' ? c.value + '%' : '₹' + c.value} OFF)</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-bold text-stone-600 mb-0.5">Button Label (e.g. Order Now →)</label>
                <input type="text" value="${API.escapeHTML(b.ctaLabel || '')}" onchange="updateDraftBanner(${idx}, 'ctaLabel', this.value)" placeholder="Order Now →" class="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold" />
              </div>
            </div>
          </div>
          <div class="md:col-span-2 flex md:flex-col items-center justify-end gap-2">
            <label class="inline-flex items-center gap-1 text-xs font-bold">
              <input type="checkbox" ${b.active !== false ? 'checked' : ''} onchange="updateDraftBanner(${idx}, 'active', this.checked)" />
              <span>Active</span>
            </label>
            <button type="button" onclick="removeDraftBanner(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 text-xs font-bold">Remove</button>
          </div>
        </div>
      `;
    }).join('');
  }

  window.addBannerSlideRow = function () { draftBanners.push({ id: 'bnr-' + Date.now(), title: 'New Special Offer', subtitle: '', imageUrl: '', linkType: 'none', linkTarget: '', couponCode: '', ctaLabel: '', active: true }); renderDraftBanners(); };
  window.updateDraftBanner = function (idx, field, val) {
    if (!draftBanners[idx]) return;
    if (field === 'linkType') {
      draftBanners[idx].linkType = val;
      draftBanners[idx].linkTarget = '';
    } else {
      draftBanners[idx][field] = field === 'imageUrl' ? API.normalizeGPhotoUrl(val) : val;
    }
    renderDraftBanners();
  };
  window.removeDraftBanner = function (idx) { draftBanners.splice(idx, 1); renderDraftBanners(); };

  window.saveHeaderCmsSettings = async function () {
    const header_cms = {
      cafeName: document.getElementById('cms-cafe-name').value.trim() || 'DAILY2KART',
      tagline: document.getElementById('cms-cafe-tagline').value.trim(),
      logoUrl: API.normalizeGPhotoUrl(document.getElementById('cms-logo-url').value.trim()),
      banners: draftBanners
    };
    await API.pushMutation('saveSetting', { key: 'header_cms', value: header_cms });
    showSuccessOkPopup('Successful ✔', 'Header & Banner slides synced!');
  };

  window.saveFooterCmsSettings = async function () {
    const footer_cms = {
      locationText: document.getElementById('cms-footer-location').value.trim(),
      mapLink: document.getElementById('cms-footer-map').value.trim(),
      phone: document.getElementById('cms-footer-phone').value.trim(),
      whatsapp: document.getElementById('cms-footer-whatsapp').value.trim(),
      email: document.getElementById('cms-footer-email').value.trim(),
      hours: document.getElementById('cms-footer-hours').value.trim(),
      returnPolicy: document.getElementById('cms-policy-return').value.trim(),
      termsConditions: document.getElementById('cms-policy-terms').value.trim(),
      deliveryPolicy: document.getElementById('cms-policy-delivery').value.trim()
    };
    await API.pushMutation('saveSetting', { key: 'footer_cms', value: footer_cms });
    showSuccessOkPopup('Successful ✔', 'Footer & Policies synced!');
  };

  window.saveOpsNotice = async function () {
    const pinned_notice = {
      active: document.getElementById('ops-notice-active').checked,
      tone: document.getElementById('ops-notice-tone').value,
      text: document.getElementById('ops-notice-text').value.trim()
    };
    await API.pushMutation('saveSetting', { key: 'pinned_notice', value: pinned_notice });
    showSuccessOkPopup('Successful ✔', 'Pinned notice synced!');
  };



  window.resetDailyTokenCounter = async function () {
    await API.pushMutation('resetDailyToken', {});
    showToast('Next token counter reset to #101', 'success');
  };

  function renderMediaThumb(iconOrUrl) {
    const photos = API.parseItemPhotos(iconOrUrl);
    const first = photos[0] || '';
    if (API.isImageUrl(first)) return `<img referrerpolicy="no-referrer" loading="lazy" src="${API.escapeHTML(first)}" alt="" class="img-fit-square" onerror="this.outerHTML='🍽️'" />`;
    return API.escapeHTML(first || '🍽️');
  }

  function renderStatusBadge(status) {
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
    return `<span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${map[status] || 'bg-stone-100 text-stone-700'}">${API.escapeHTML(status)}</span>`;
  }

  window.openModal = function (id) { document.getElementById(id).classList.remove('hidden'); };
  window.closeModal = function (id) { document.getElementById(id).classList.add('hidden'); };


  window.showSuccessOkPopup = function (titleText, descText) {
    const tEl = document.getElementById('admin-success-ok-title');
    const dEl = document.getElementById('admin-success-ok-desc');
    if (tEl) tEl.textContent = titleText || 'Successful ✔';
    if (dEl) dEl.textContent = descText || 'Saved & synced with Google Sheet.';
    openModal('modal-admin-success-ok');
    const okBtn = document.getElementById('btn-admin-success-ok');
    if (okBtn) setTimeout(() => okBtn.focus(), 40);
  };

  window.closeAdminSuccessOkPopup = function () {
    closeModal('modal-admin-success-ok');
  };

  window.recalculateAllLedgerClosingBalancesAction = async function () {
    const res = await API.pushMutation('recalculateLedgerClosingBalances', {});
    if (API.hasCloudEndpoint() && API.isAutoSyncEnabled()) {
      await API.pullFromCloud('syncAdmin');
    }
    renderAllModules();
    const updCount = res && res.result && typeof res.result.updatedCount === 'number'
      ? res.result.updatedCount
      : (API.getState().ledgers || []).length;
    showSuccessOkPopup('Successful ✔', `All Ledger Closing Balances recalculated & synced (${updCount} updated)!`);
  };

  window.runLegacyCodCleanupAction = async function () {
    if (!API.hasCloudEndpoint()) {
      showToast('Configure Google Apps Script URL first to run Sheet COD Cleanup', 'error');
      return;
    }
    showToast('🔍 Scanning AccountingEntries for legacy COD duplicates (Dry Run)...', 'info');
    const previewRes = await API.pushMutation('cleanupLegacyCodDuplicates', { dryRun: true });
    const p = (previewRes && previewRes.result) || {};
    if (!previewRes || previewRes.ok === false) {
      showToast('Dry-Run failed: ' + ((previewRes && previewRes.error) || 'Check GAS deployment'), 'error');
      return;
    }
    const summaryMsg = p.message || `Found ${p.duplicatesFound || 0} duplicates, ${p.invertedFound || 0} inverted COD rows, ${p.missingOffsetsFound || 0} missing LDG-8 Cr offsets.`;
    if ((p.duplicatesFound || 0) === 0 && (p.invertedFound || 0) === 0 && (p.missingOffsetsFound || 0) === 0) {
      showSuccessOkPopup('Clean ✔', 'No legacy COD duplicates or inverted COD rows found! Your books are clean.');
      return;
    }
    if (!confirm(`🧹 Legacy COD Cleanup Preview:\n\n${summaryMsg}\n\nAn automatic backup tab (AccountingEntries_Backup_...) will be created first. Proceed with cleanup?`)) {
      return;
    }
    const execRes = await API.pushMutation('cleanupLegacyCodDuplicates', { dryRun: false });
    const r = (execRes && execRes.result) || {};
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showSuccessOkPopup('Cleanup Done ✔', r.message || 'Legacy COD duplicates cleaned & reconciled!');
  };

  function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    const cls = type === 'success' ? 'bg-stone-900 text-white border-emerald-500/50' :
                type === 'error' ? 'bg-rose-700 text-white border-rose-400' :
                'bg-stone-800 text-white border-stone-600';
    el.className = `pointer-events-auto rounded-2xl border px-4 py-3 shadow-xl text-xs font-bold ${cls}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 3200);
  }


  window.createNativeSheetFormulaTabs = async function () {
    const res = await API.pushMutation('setupFormulaTabs', {});
    if (res && res.ok) showToast('📊 ProfitLoss_Live & B2B_GST_Register tabs updated in Google Sheet!', 'success');
    else showToast('Updated locally; configure GAS URL to build Sheet formula tabs', 'info');
  };

  const DEFAULT_GST_SLABS = [
    { id: 'gst-0', label: '0% (Exempt / Nil)', igst: 0, cgst: 0, sgst: 0 },
    { id: 'gst-5', label: '5% GST (2.5% CGST + 2.5% SGST)', igst: 5, cgst: 2.5, sgst: 2.5 },
    { id: 'gst-12', label: '12% GST (6% CGST + 6% SGST)', igst: 12, cgst: 6, sgst: 6 },
    { id: 'gst-18', label: '18% GST (9% CGST + 9% SGST)', igst: 18, cgst: 9, sgst: 9 },
    { id: 'gst-24', label: '24% GST (12% CGST + 12% SGST)', igst: 24, cgst: 12, sgst: 12 },
    { id: 'gst-28', label: '28% GST (14% CGST + 14% SGST)', igst: 28, cgst: 14, sgst: 14 }
  ];

  function getGstSlabsList() {
    const st = API.getState();
    const raw = st.settings && st.settings.gst_slabs;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return DEFAULT_GST_SLABS;
  }

  function formatIsoToDmy(isoStr) {
    const parts = String(isoStr || '').split('-');
    if (parts.length !== 3) return 'dd/mm/yyyy';
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  window.openGstMasterModal = function () {
    resetGstMasterForm();
    renderGstMasterList();
    openModal('modal-gst-master');
  };

  window.renderGstMasterList = function () {
    const listEl = document.getElementById('gst-master-list');
    if (!listEl) return;
    const slabs = getGstSlabsList();
    listEl.innerHTML = slabs.map(s => `
      <div class="p-2 rounded-xl bg-white border border-stone-200 flex items-center justify-between gap-2">
        <div>
          <div class="font-bold text-stone-900">IGST ${Number(s.igst || 0)}% • CGST ${Number(s.cgst || 0)}% + SGST ${Number(s.sgst || 0)}%</div>
          <div class="text-[10px] text-stone-500">${API.escapeHTML(s.label || '')}</div>
        </div>
        <div class="flex gap-1">
          <button type="button" onclick="editGstSlab('${API.escapeHTML(String(s.id))}')" class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 text-[10px] font-bold">Edit</button>
          ${Number(s.igst || 0) > 0 ? `<button type="button" onclick="deleteGstSlab('${API.escapeHTML(String(s.id))}')" class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold">Del</button>` : ''}
        </div>
      </div>
    `).join('');
  };

  window.syncCgstSgstFromIgst = function () {
    const igst = Number(document.getElementById('gst-edit-igst')?.value || 0);
    const half = Number((igst / 2).toFixed(2));
    const cEl = document.getElementById('gst-edit-cgst');
    const sEl = document.getElementById('gst-edit-sgst');
    if (cEl) cEl.value = half;
    if (sEl) sEl.value = half;
  };

  window.resetGstMasterForm = function () {
    const idEl = document.getElementById('gst-edit-id');
    const iEl = document.getElementById('gst-edit-igst');
    const cEl = document.getElementById('gst-edit-cgst');
    const sEl = document.getElementById('gst-edit-sgst');
    if (idEl) idEl.value = '';
    if (iEl) iEl.value = '';
    if (cEl) cEl.value = '';
    if (sEl) sEl.value = '';
  };

  window.editGstSlab = function (slabId) {
    const slab = getGstSlabsList().find(s => String(s.id) === String(slabId));
    if (!slab) return;
    document.getElementById('gst-edit-id').value = slab.id;
    document.getElementById('gst-edit-igst').value = slab.igst;
    document.getElementById('gst-edit-cgst').value = slab.cgst;
    document.getElementById('gst-edit-sgst').value = slab.sgst;
  };

  window.saveGstMasterSlab = async function () {
    const editId = document.getElementById('gst-edit-id')?.value.trim() || '';
    const igst = Number(document.getElementById('gst-edit-igst')?.value);
    const cgst = Number(document.getElementById('gst-edit-cgst')?.value);
    const sgst = Number(document.getElementById('gst-edit-sgst')?.value);
    if (!Number.isFinite(igst) || igst < 0 || !Number.isFinite(cgst) || cgst < 0 || !Number.isFinite(sgst) || sgst < 0) {
      showToast('Enter valid IGST, CGST and SGST %', 'error');
      return;
    }
    const label = igst === 0 ? '0% (Exempt / Nil)' : `${igst}% GST (${cgst}% CGST + ${sgst}% SGST)`;
    const slabs = [...getGstSlabsList()];
    if (editId) {
      const idx = slabs.findIndex(s => String(s.id) === editId);
      if (idx !== -1) slabs[idx] = { id: editId, label, igst, cgst, sgst };
      else slabs.push({ id: editId, label, igst, cgst, sgst });
    } else {
      slabs.push({ id: 'gst-' + Date.now().toString().slice(-5), label, igst, cgst, sgst });
    }
    await API.pushMutation('saveSetting', { key: 'gst_slabs', value: slabs });
    resetGstMasterForm();
    renderGstMasterList();
    renderInventoryModule();
    showSuccessOkPopup('Successful ✔', 'GST Master slab saved!');
  };

  window.deleteGstSlab = async function (slabId) {
    const slabs = getGstSlabsList().filter(s => String(s.id) !== String(slabId));
    await API.pushMutation('saveSetting', { key: 'gst_slabs', value: slabs });
    renderGstMasterList();
    renderInventoryModule();
    showToast('GST slab removed', 'info');
  };

  let purchaseVoucherRows = [];

  function buildCashBankSelectOptions(selectedId) {
    const cbList = getCashBankAccountsList();
    return cbList.map(acc => {
      const icon = acc.subType === 'Cash' ? '💵' : (acc.subType === 'Bank' ? '🏦' : (acc.subType === 'Card' ? '💳' : '📱'));
      const selAttr = String(acc.id) === String(selectedId) ? ' selected' : '';
      return `<option value="${API.escapeHTML(String(acc.id))}"${selAttr}>${icon} ${API.escapeHTML(acc.name)} (${API.escapeHTML(acc.subType)}) [LDG-5]</option>`;
    }).join('');
  }

  function populatePurchaseAndVendorCashBankDropdowns() {
    const cbList = getCashBankAccountsList();
    const defaultId = cbList.length ? cbList[0].id : 'CBA-CASH-DEFAULT';

    const purPaySel = document.getElementById('pur-vch-paymode');
    if (purPaySel) {
      const prev = purPaySel.value || defaultId;
      purPaySel.innerHTML = buildCashBankSelectOptions(cbList.some(a => String(a.id) === String(prev)) ? prev : defaultId);
    }

    const supPaySel = document.getElementById('sup-tx-mode');
    if (supPaySel) {
      const prevSup = supPaySel.value || defaultId;
      supPaySel.innerHTML = buildCashBankSelectOptions(cbList.some(a => String(a.id) === String(prevSup)) ? prevSup : defaultId);
    }
  }

  window.toggleVendorPaymentAccountWrap = function () {
    const txType = document.getElementById('sup-tx-type')?.value || 'VendorPayment';
    const modeSel = document.getElementById('sup-tx-mode');
    if (modeSel) {
      modeSel.disabled = (txType === 'CreditPurchase');
      modeSel.classList.toggle('opacity-50', txType === 'CreditPurchase');
    }
  };

  window.togglePurchasePayMode = function () {
    const vType = document.getElementById('pur-vch-type')?.value || 'Credit';
    const wrap = document.getElementById('pur-vch-paymode-wrap');
    if (wrap) {
      if (vType === 'Credit') wrap.classList.add('hidden');
      else wrap.classList.remove('hidden');
    }
  };

  function ensurePurchaseVoucherRowsInitialized() {
    const invList = API.getState().inventory || [];
    const slabs = getGstSlabsList();
    const defaultItem = invList[0] || { id: '', unitCost: 0 };
    const defaultSlab = slabs[0] || { id: 'gst-0' };
    if (!Array.isArray(purchaseVoucherRows) || purchaseVoucherRows.length === 0) {
      purchaseVoucherRows = [{
        itemId: defaultItem.id || '',
        qtyReceived: 1,
        unitAmt: Number(defaultItem.unitCost || 0),
        gstSlabId: defaultSlab.id || 'gst-0'
      }];
    }
  }

  window.addPurchaseVoucherRow = function () {
    const invList = API.getState().inventory || [];
    const slabs = getGstSlabsList();
    const defaultItem = invList[0] || { id: '', unitCost: 0 };
    const defaultSlab = slabs[0] || { id: 'gst-0' };
    purchaseVoucherRows.push({
      itemId: defaultItem.id || '',
      qtyReceived: 1,
      unitAmt: Number(defaultItem.unitCost || 0),
      gstSlabId: defaultSlab.id || 'gst-0'
    });
    renderPurchaseVoucherRows();
    recalcPurchaseVoucherTotals();
  };

  window.removePurchaseVoucherRow = function (idx) {
    if (purchaseVoucherRows.length <= 1) {
      showToast('At least 1 item row is required in Purchase Bill', 'info');
      return;
    }
    purchaseVoucherRows.splice(idx, 1);
    renderPurchaseVoucherRows();
    recalcPurchaseVoucherTotals();
  };

  window.onPurchaseRowItemChange = function (idx, itemId) {
    if (!purchaseVoucherRows[idx]) return;
    purchaseVoucherRows[idx].itemId = itemId;
    const item = (API.getState().inventory || []).find(i => String(i.id) === String(itemId));
    if (item) {
      purchaseVoucherRows[idx].unitAmt = Number(item.unitCost || 0);
    }
    renderPurchaseVoucherRows();
    recalcPurchaseVoucherTotals();
  };

  window.onPurchaseRowFieldChange = function (idx, field, val) {
    if (!purchaseVoucherRows[idx]) return;
    if (field === 'qtyReceived') purchaseVoucherRows[idx].qtyReceived = Number(val || 0);
    else if (field === 'unitAmt') purchaseVoucherRows[idx].unitAmt = Number(val || 0);
    else if (field === 'gstSlabId') purchaseVoucherRows[idx].gstSlabId = String(val || 'gst-0');
    recalcPurchaseVoucherTotals();
  };

  window.renderPurchaseVoucherRows = function () {
    const tbody = document.getElementById('pur-vch-items-tbody');
    if (!tbody) return;
    ensurePurchaseVoucherRowsInitialized();
    const invList = API.getState().inventory || [];
    const slabs = getGstSlabsList();
    const gstMode = document.getElementById('pur-vch-gst-mode')?.value || 'CGST_SGST';

    tbody.innerHTML = purchaseVoucherRows.map((row, idx) => {
      const qty = Math.max(0, Number(row.qtyReceived || 0));
      const rate = Math.max(0, Number(row.unitAmt || 0));
      const taxable = Number((qty * rate).toFixed(2));
      const slab = slabs.find(s => String(s.id) === String(row.gstSlabId)) || slabs[0] || { igst: 0, cgst: 0, sgst: 0 };
      const effRate = gstMode === 'IGST' ? Number(slab.igst || 0) : (Number(slab.cgst || 0) + Number(slab.sgst || 0));
      const gstAmt = Number(((taxable * effRate) / 100).toFixed(2));
      const lineTotal = Number((taxable + gstAmt).toFixed(2));

      const itemOpts = invList.map(i => {
        const sel = String(i.id) === String(row.itemId) ? ' selected' : '';
        return `<option value="${API.escapeHTML(String(i.id))}"${sel}>${API.escapeHTML(i.name)} (${API.escapeHTML(i.unit)}) — Stk: ${i.currentStock}</option>`;
      }).join('');

      const slabOpts = slabs.map(s => {
        const sel = String(s.id) === String(row.gstSlabId) ? ' selected' : '';
        return `<option value="${API.escapeHTML(String(s.id))}"${sel}>${API.escapeHTML(s.label)}</option>`;
      }).join('');

      return `
        <tr>
          <td class="py-2 px-2.5 font-mono text-stone-400 font-bold">${idx + 1}</td>
          <td class="py-2 px-2.5">
            <select onchange="onPurchaseRowItemChange(${idx}, this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs font-bold bg-white">
              ${itemOpts}
            </select>
          </td>
          <td class="py-2 px-2.5">
            <input type="number" step="0.01" min="0.01" value="${qty}" oninput="onPurchaseRowFieldChange(${idx}, 'qtyReceived', this.value)"
              class="w-full px-2 py-1.5 rounded-lg border border-stone-300 font-mono text-xs font-bold" />
          </td>
          <td class="py-2 px-2.5">
            <input type="number" step="0.01" min="0" value="${rate}" oninput="onPurchaseRowFieldChange(${idx}, 'unitAmt', this.value)"
              class="w-full px-2 py-1.5 rounded-lg border border-stone-300 font-mono text-xs font-bold" />
          </td>
          <td id="pur-row-taxable-${idx}" class="py-2 px-2.5 text-right font-mono font-bold text-stone-700">${taxable.toFixed(2)}</td>
          <td class="py-2 px-2.5">
            <select onchange="onPurchaseRowFieldChange(${idx}, 'gstSlabId', this.value)" class="w-full px-2 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/40 text-[11px] font-bold text-stone-900">
              ${slabOpts}
            </select>
          </td>
          <td id="pur-row-total-${idx}" class="py-2 px-2.5 text-right font-mono font-extrabold text-emerald-800">₹${lineTotal.toFixed(2)}</td>
          <td class="py-2 px-2 text-center">
            <button type="button" onclick="removePurchaseVoucherRow(${idx})" class="w-6 h-6 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs">✕</button>
          </td>
        </tr>
      `;
    }).join('');
  };

  window.recalcPurchaseVoucherTotals = function () {
    const dateVal = document.getElementById('pur-vch-date')?.value || '';
    const dmyEl = document.getElementById('pur-vch-date-dmy');
    if (dmyEl) dmyEl.textContent = formatIsoToDmy(dateVal);

    ensurePurchaseVoucherRowsInitialized();
    const slabs = getGstSlabsList();
    const gstMode = document.getElementById('pur-vch-gst-mode')?.value || 'CGST_SGST';

    let totalTaxable = 0;
    let totalGst = 0;
    let grandTotal = 0;

    purchaseVoucherRows.forEach((row, idx) => {
      const qty = Math.max(0, Number(row.qtyReceived || 0));
      const rate = Math.max(0, Number(row.unitAmt || 0));
      const taxable = Number((qty * rate).toFixed(2));
      const slab = slabs.find(s => String(s.id) === String(row.gstSlabId)) || slabs[0] || { igst: 0, cgst: 0, sgst: 0 };
      const effRate = gstMode === 'IGST' ? Number(slab.igst || 0) : (Number(slab.cgst || 0) + Number(slab.sgst || 0));
      const gstAmt = Number(((taxable * effRate) / 100).toFixed(2));
      const lineTotal = Number((taxable + gstAmt).toFixed(2));

      totalTaxable = Number((totalTaxable + taxable).toFixed(2));
      totalGst = Number((totalGst + gstAmt).toFixed(2));
      grandTotal = Number((grandTotal + lineTotal).toFixed(2));

      const tCell = document.getElementById(`pur-row-taxable-${idx}`);
      if (tCell) tCell.textContent = taxable.toFixed(2);
      const lCell = document.getElementById(`pur-row-total-${idx}`);
      if (lCell) lCell.textContent = `₹${lineTotal.toFixed(2)}`;
    });

    const grandEl = document.getElementById('pur-vch-grand-box');
    if (grandEl) {
      grandEl.innerHTML = `
        <div class="text-[10px] font-normal text-emerald-800">Items: ${purchaseVoucherRows.length} • Taxable: ₹${totalTaxable.toFixed(2)} • ${gstMode === 'IGST' ? 'IGST' : 'CGST+SGST'}: ₹${totalGst.toFixed(2)}</div>
        <div class="text-sm">Bill Grand Total: ₹${grandTotal.toFixed(2)}</div>
      `;
    }
  };

  window.submitPurchaseVoucher = async function () {
    const dateVal = document.getElementById('pur-vch-date')?.value || API.getLocalISODate(0);
    const voucherType = document.getElementById('pur-vch-type')?.value || 'Credit';
    const subAccountId = voucherType === 'Credit' ? '' : (document.getElementById('pur-vch-paymode')?.value || 'CBA-CASH-DEFAULT');
    const cbAcc = voucherType === 'Credit' ? null : getCashBankAccountsList().find(a => String(a.id) === String(subAccountId));
    const paymentMode = voucherType === 'Credit' ? 'Credit' : (cbAcc ? cbAcc.name : 'Cash in Hand');
    const supplierId = document.getElementById('pur-vch-supplier')?.value || '';
    const billNo = document.getElementById('pur-vch-billno')?.value.trim() || '';
    const gstMode = document.getElementById('pur-vch-gst-mode')?.value || 'CGST_SGST';
    const narration = document.getElementById('pur-vch-narration')?.value.trim() || '';

    const st = API.getState();
    const sup = (st.suppliers || []).find(s => String(s.id) === String(supplierId));
    const slabs = getGstSlabsList();

    if (!sup) { showToast('Please select a Supplier (LDG-7)', 'error'); return; }

    const itemsPayload = [];
    for (let i = 0; i < purchaseVoucherRows.length; i++) {
      const r = purchaseVoucherRows[i];
      const item = (st.inventory || []).find(it => String(it.id) === String(r.itemId));
      const slab = slabs.find(s => String(s.id) === String(r.gstSlabId)) || slabs[0] || { igst: 0, cgst: 0, sgst: 0 };
      if (!item || Number(r.qtyReceived || 0) <= 0 || Number(r.unitAmt || 0) <= 0) {
        showToast(`Check row #${i + 1}: select valid item, qty > 0, and unit amt > 0`, 'error');
        return;
      }
      itemsPayload.push({
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        qtyReceived: Number(r.qtyReceived),
        unitAmt: Number(r.unitAmt),
        igstRate: Number(slab.igst || 0),
        cgstRate: Number(slab.cgst || 0),
        sgstRate: Number(slab.sgst || 0)
      });
    }

    const admin = getActiveAdmin();
    await API.pushMutation('recordPurchaseVoucher', {
      date: dateVal,
      voucherType,
      paymentMode,
      subAccountId,
      supplierId: sup.id,
      supplierName: sup.name,
      gstMode,
      billNo,
      narration,
      items: itemsPayload,
      createdBy: admin ? admin.name : 'Owner'
    });

    document.getElementById('pur-vch-billno').value = '';
    document.getElementById('pur-vch-narration').value = '';
    purchaseVoucherRows = [];
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showSuccessOkPopup('Successful ✔', `Purchase Bill (${itemsPayload.length} item${itemsPayload.length > 1 ? 's' : ''}) saved & Ledger Closing Balances updated!`);
  };

  window.openSupMultiLedgerReport = function (supplierId) {
    openMultiLedgerReportModal();
    const sel = document.getElementById('mlr-ledger-select');
    if (sel) {
      const targetVal = 'sup:' + String(supplierId || '').trim();
      if (Array.from(sel.options).some(o => o.value === targetVal)) {
        sel.value = targetVal;
        renderMultiLedgerReportView();
      }
    }
  };

  window.openEditInventoryModal = function (itemId) {
    const item = (API.getState().inventory || []).find(i => String(i.id) === String(itemId));
    if (!item) return;
    document.getElementById('inv-modal-title').textContent = 'Edit Raw Material Item';
    document.getElementById('inv-edit-id').value = item.id;
    document.getElementById('inv-new-name').value = item.name || '';
    document.getElementById('inv-new-unit').value = item.unit || 'Kg';
    document.getElementById('inv-new-cost').value = Number(item.unitCost || 0);
    document.getElementById('inv-new-cur').value = Number(item.currentStock || 0);
    document.getElementById('inv-new-min').value = Number(item.minStock || 0);
    openModal('modal-add-inventory');
  };

  let suppliersPage = 1;
  const SUPPLIERS_PAGE_SIZE = 4;

  window.setSuppliersPage = function (pageNum) {
    const total = (API.getState().suppliers || []).length;
    const totalPages = Math.max(1, Math.ceil(total / SUPPLIERS_PAGE_SIZE));
    suppliersPage = Math.min(totalPages, Math.max(1, Number(pageNum) || 1));
    renderInventoryModule();
  };

  function buildDrCrAccountSelectHtml(selectedVal) {
    const st = API.getState();
    const supList = Array.isArray(st.suppliers) ? st.suppliers : [];
    const cbList = getCashBankAccountsList();

    const supOpts = supList.map(s => {
      const val = 'sup:' + String(s.id);
      const sel = String(val) === String(selectedVal) ? ' selected' : '';
      return `<option value="${API.escapeHTML(val)}"${sel}>🤝 ${API.escapeHTML(s.name)} [LDG-7 • Due: ₹${Number(s.balanceDue || 0).toFixed(0)}]</option>`;
    }).join('');

    const cbOpts = cbList.map(acc => {
      const val = 'cba:' + String(acc.id);
      const icon = acc.subType === 'Cash' ? '💵' : (acc.subType === 'Bank' ? '🏦' : (acc.subType === 'Card' ? '💳' : '📱'));
      const sel = String(val) === String(selectedVal) ? ' selected' : '';
      return `<option value="${API.escapeHTML(val)}"${sel}>${icon} ${API.escapeHTML(acc.name)} (${API.escapeHTML(acc.subType)}) [LDG-5]</option>`;
    }).join('');

    return `<optgroup label="Vendors / Suppliers (LDG-7)">${supOpts}</optgroup><optgroup label="Cash &amp; Bank Accounts (LDG-5)">${cbOpts}</optgroup>`;
  }

  window.syncSupVoucherDirectionFromDrCr = function (changedSide) {
    const drEl = document.getElementById('sup-dr-account');
    const crEl = document.getElementById('sup-cr-account');
    if (!drEl || !crEl) return;
    const drVal = String(drEl.value || '');
    const crVal = String(crEl.value || '');
    const cbList = getCashBankAccountsList();
    const supList = API.getState().suppliers || [];
    const defCbVal = 'cba:' + (cbList[0] ? cbList[0].id : 'CBA-CASH-DEFAULT');
    const defSupVal = supList[0] ? ('sup:' + supList[0].id) : '';

    if (changedSide === 'cr') {
      if (crVal.startsWith('cba:') && drVal.startsWith('cba:') && defSupVal) {
        drEl.value = defSupVal;
      } else if (crVal.startsWith('sup:') && drVal.startsWith('sup:')) {
        drEl.value = defCbVal;
      }
    } else {
      if (drVal.startsWith('sup:') && crVal.startsWith('sup:')) {
        crEl.value = defCbVal;
      } else if (drVal.startsWith('cba:') && crVal.startsWith('cba:') && defSupVal) {
        crEl.value = defSupVal;
      }
    }
  };

  function renderSuppliersPaginationBar(totalItems) {
    const bar = document.getElementById('suppliers-pagination-bar');
    if (!bar) return;
    const totalPages = Math.max(1, Math.ceil(totalItems / SUPPLIERS_PAGE_SIZE));
    if (suppliersPage > totalPages) suppliersPage = totalPages;
    if (totalItems <= SUPPLIERS_PAGE_SIZE) {
      bar.innerHTML = `<span class="text-stone-400 font-mono">Showing ${totalItems} supplier${totalItems === 1 ? '' : 's'}</span>`;
      return;
    }

    const pageNums = [];
    for (let p = 1; p <= totalPages; p++) {
      pageNums.push(
        `<button type="button" onclick="setSuppliersPage(${p})" class="px-2 py-0.5 rounded-lg font-mono font-bold ${p === suppliersPage ? 'bg-stone-900 text-white' : 'bg-stone-100 hover:bg-stone-200 text-stone-700'}">${p}</button>`
      );
    }

    bar.innerHTML = `
      <div class="flex flex-wrap items-center gap-1">
        <button type="button" onclick="setSuppliersPage(1)" ${suppliersPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">« First</button>
        <button type="button" onclick="setSuppliersPage(${suppliersPage - 1})" ${suppliersPage <= 1 ? 'disabled' : ''} class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">‹ Prev</button>
        ${pageNums.join('')}
        <button type="button" onclick="setSuppliersPage(${suppliersPage + 1})" ${suppliersPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Next ›</button>
        <button type="button" onclick="setSuppliersPage(${totalPages})" ${suppliersPage >= totalPages ? 'disabled' : ''} class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 disabled:opacity-40 font-mono font-bold">Last »</button>
      </div>
      <span class="text-stone-500 font-mono">Page ${suppliersPage}/${totalPages}</span>
    `;
  }

  window.openEditSupplierModal = function (supplierId) {
    const sup = (API.getState().suppliers || []).find(s => String(s.id) === String(supplierId));
    if (!sup) return;
    document.getElementById('sup-modal-title').textContent = 'Edit Vendor / Supplier (LDG-7)';
    document.getElementById('sup-edit-id').value = sup.id;
    document.getElementById('sup-new-name').value = sup.name || '';
    document.getElementById('sup-new-phone').value = sup.phone || '';
    document.getElementById('sup-new-cat').value = sup.category || 'General';
    openModal('modal-add-supplier');
  };

  function renderInventoryModule() {
    const st = API.getState();
    const invList = st.inventory || [];
    const supList = st.suppliers || [];
    const cbList = getCashBankAccountsList();

    const pDateEl = document.getElementById('pur-vch-date');
    if (pDateEl && !pDateEl.value) pDateEl.value = API.getLocalISODate(0);
    if (pDateEl) {
      pDateEl.onchange = () => recalcPurchaseVoucherTotals();
    }

    const pSupSel = document.getElementById('pur-vch-supplier');
    if (pSupSel) {
      const prevPSup = pSupSel.value;
      pSupSel.innerHTML = supList.map(s => `<option value="${API.escapeHTML(s.id)}">${API.escapeHTML(s.name)} [LDG-7 • Due: ₹${Number(s.balanceDue || 0).toFixed(0)}]</option>`).join('');
      if (prevPSup && supList.some(s => String(s.id) === String(prevPSup))) pSupSel.value = prevPSup;
    }

    populatePurchaseAndVendorCashBankDropdowns();
    togglePurchasePayMode();
    renderPurchaseVoucherRows();
    recalcPurchaseVoucherTotals();

    document.getElementById('inventory-items-list').innerHTML = invList.map(item => {
      const isLow = Number(item.currentStock) <= Number(item.minStock);
      return `
        <div class="p-3.5 rounded-2xl border ${isLow ? 'bg-rose-50 border-rose-300' : 'bg-stone-50 border-stone-200'} space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="font-bold text-xs text-stone-900">${API.escapeHTML(item.name)}</div>
              <div class="text-[10px] text-stone-500">Min Alert: ${item.minStock} ${API.escapeHTML(item.unit)} • ₹${item.unitCost}/${API.escapeHTML(item.unit)}</div>
            </div>
            <div class="flex items-center gap-1">
              <button type="button" onclick="openEditInventoryModal('${API.escapeHTML(item.id)}')" class="px-2 py-0.5 rounded bg-white border border-stone-300 text-[10px] font-bold text-stone-700">Edit</button>
              <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${isLow ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-800'}">
                ${isLow ? '⚠️ LOW' : 'OK'}
              </span>
            </div>
          </div>
          <div class="flex items-center justify-between pt-1 border-t border-stone-200/70">
            <span class="font-mono font-extrabold text-sm">${item.currentStock} ${API.escapeHTML(item.unit)}</span>
            <div class="flex gap-1">
              <button type="button" onclick="adjustStockAction('${item.id}', -1)" class="px-2.5 py-1 rounded-lg bg-white border border-stone-300 font-bold text-xs">−1</button>
              <button type="button" onclick="adjustStockAction('${item.id}', 1)" class="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold text-xs">+1</button>
              <button type="button" onclick="adjustStockAction('${item.id}', 5)" class="px-2.5 py-1 rounded-lg bg-stone-900 text-white font-bold text-xs">+5</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const totalPages = Math.max(1, Math.ceil(supList.length / SUPPLIERS_PAGE_SIZE));
    if (suppliersPage > totalPages) suppliersPage = totalPages;
    const startIdx = (suppliersPage - 1) * SUPPLIERS_PAGE_SIZE;
    const pageSuppliers = supList.slice(startIdx, startIdx + SUPPLIERS_PAGE_SIZE);

    document.getElementById('suppliers-cards-list').innerHTML = pageSuppliers.map(s => `
      <div class="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-2 text-xs">
        <div class="min-w-0">
          <div class="font-bold text-stone-900 truncate">${API.escapeHTML(s.name)} <span class="text-[10px] font-mono text-amber-800">[${API.escapeHTML(s.ledgerId || 'LDG-7')}]</span></div>
          <div class="text-[10px] text-stone-500">${API.escapeHTML(s.category)} ${s.phone ? `• ${API.escapeHTML(s.phone)}` : ''}</div>
          <div class="flex gap-2 mt-1">
            <button type="button" onclick="openEditSupplierModal('${API.escapeHTML(s.id)}')" class="text-[10px] font-bold text-stone-700 underline">Edit</button>
            <button type="button" onclick="openSupMultiLedgerReport('${API.escapeHTML(s.id)}')" class="text-[10px] font-bold text-indigo-700 underline">Ledger Report</button>
          </div>
        </div>
        <div class="text-right font-mono shrink-0">
          <div class="text-[10px] text-stone-400">Due (LDG-7)</div>
          <strong class="${Number(s.balanceDue) > 0 ? 'text-rose-700' : 'text-emerald-700'}">₹${Number(s.balanceDue || 0).toFixed(2)}</strong>
        </div>
      </div>
    `).join('');
    renderSuppliersPaginationBar(supList.length);

    const drSel = document.getElementById('sup-dr-account');
    const crSel = document.getElementById('sup-cr-account');
    const defSupVal = supList[0] ? ('sup:' + String(supList[0].id)) : '';
    const defCbVal = 'cba:' + String(cbList[0] ? cbList[0].id : 'CBA-CASH-DEFAULT');

    if (drSel) {
      const prevDr = drSel.value || defSupVal || defCbVal;
      drSel.innerHTML = buildDrCrAccountSelectHtml(prevDr);
    }
    if (crSel) {
      const prevCr = crSel.value || defCbVal;
      crSel.innerHTML = buildDrCrAccountSelectHtml(prevCr);
    }
  }

  window.adjustStockAction = async function (itemId, delta) {
    await API.pushMutation('adjustInventoryStock', { itemId, delta });
    renderInventoryModule();
  };

  window.saveNewInventoryItem = async function () {
    const editId = document.getElementById('inv-edit-id')?.value.trim() || '';
    const name = document.getElementById('inv-new-name').value.trim();
    const unit = document.getElementById('inv-new-unit').value.trim() || 'Kg';
    const unitCost = Number(document.getElementById('inv-new-cost').value) || 0;
    const currentStock = Number(document.getElementById('inv-new-cur').value) || 0;
    const minStock = Number(document.getElementById('inv-new-min').value) || 0;
    if (!name) { showToast('Enter raw material name', 'error'); return; }
    const id = editId || ('INV-' + Date.now().toString().slice(-5));
    await API.pushMutation('saveInventoryItem', { item: { id, name, unit, unitCost, currentStock, minStock } });
    document.getElementById('inv-edit-id').value = '';
    document.getElementById('inv-modal-title').textContent = 'Add / Edit Raw Material Item';
    document.getElementById('inv-new-name').value = '';
    document.getElementById('inv-new-cost').value = '';
    closeModal('modal-add-inventory');
    renderInventoryModule();
    showSuccessOkPopup('Successful ✔', editId ? 'Raw material updated & synced!' : 'Raw material added & synced!');
  };

  window.saveNewSupplier = async function () {
    const editId = document.getElementById('sup-edit-id')?.value.trim() || '';
    const name = document.getElementById('sup-new-name').value.trim();
    const phone = document.getElementById('sup-new-phone').value.trim();
    const category = document.getElementById('sup-new-cat').value.trim() || 'General';
    if (!name) { showToast('Enter supplier name', 'error'); return; }
    const existing = editId ? (API.getState().suppliers || []).find(s => String(s.id) === editId) : null;
    const id = editId || ('SUP-' + Date.now().toString().slice(-5));
    const balanceDue = existing ? Number(existing.balanceDue || 0) : 0;
    await API.pushMutation('saveSupplier', { supplier: { id, name, phone, category, balanceDue, ledgerId: 'LDG-7' } });
    document.getElementById('sup-edit-id').value = '';
    document.getElementById('sup-modal-title').textContent = 'Add / Edit Vendor / Supplier (LDG-7)';
    document.getElementById('sup-new-name').value = '';
    document.getElementById('sup-new-phone').value = '';
    document.getElementById('sup-new-cat').value = '';
    closeModal('modal-add-supplier');
    renderInventoryModule();
    showSuccessOkPopup('Successful ✔', editId ? 'Supplier updated (LDG-7)!' : 'Supplier added (LDG-7) & synced!');
  };

  window.submitSupplierTransaction = async function () {
    const drVal = String(document.getElementById('sup-dr-account')?.value || '');
    const crVal = String(document.getElementById('sup-cr-account')?.value || '');
    const amount = Number(document.getElementById('sup-tx-amount')?.value || 0);
    const notes = document.getElementById('sup-tx-notes')?.value.trim() || '';

    if (!amount || amount <= 0) { showToast('Enter valid amount', 'error'); return; }
    if (!drVal || !crVal || drVal === crVal) { showToast('Select distinct Dr. and Cr. accounts', 'error'); return; }

    const st = API.getState();
    const supList = st.suppliers || [];
    const cbList = getCashBankAccountsList();
    const admin = getActiveAdmin();

    if (drVal.startsWith('sup:') && crVal.startsWith('cba:')) {
      const supId = drVal.slice(4).trim();
      const cbaId = crVal.slice(4).trim();
      const sup = supList.find(s => String(s.id).trim() === supId);
      const cbAcc = cbList.find(a => String(a.id).trim() === cbaId);
      if (!sup) { showToast('Vendor not found', 'error'); return; }
      await API.pushMutation('recordSupplierTransaction', {
        supplierId: sup.id,
        supplierName: sup.name,
        txType: 'VendorPayment',
        amount,
        paymentMode: cbAcc ? cbAcc.name : 'Cash in Hand',
        subAccountId: cbAcc ? cbAcc.id : 'CBA-CASH-DEFAULT',
        notes,
        date: API.getLocalISODate(0),
        createdBy: admin ? admin.name : 'Owner'
      });
    } else if (drVal.startsWith('cba:') && crVal.startsWith('sup:')) {
      const cbaId = drVal.slice(4).trim();
      const supId = crVal.slice(4).trim();
      const sup = supList.find(s => String(s.id).trim() === supId);
      const cbAcc = cbList.find(a => String(a.id).trim() === cbaId);
      if (!sup) { showToast('Vendor not found', 'error'); return; }
      await API.pushMutation('recordSupplierTransaction', {
        supplierId: sup.id,
        supplierName: sup.name,
        txType: 'VendorRefund',
        amount,
        paymentMode: cbAcc ? cbAcc.name : 'Cash in Hand',
        subAccountId: cbAcc ? cbAcc.id : 'CBA-CASH-DEFAULT',
        notes: 'Vendor Refund / Return' + (notes ? ' — ' + notes : ''),
        date: API.getLocalISODate(0),
        createdBy: admin ? admin.name : 'Owner'
      });
    } else {
      showToast('Select one Vendor (LDG-7) and one Cash/Bank (LDG-5) account', 'error');
      return;
    }

    document.getElementById('sup-tx-amount').value = '';
    document.getElementById('sup-tx-notes').value = '';
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showSuccessOkPopup('Successful ✔', 'Vendor Entry & Ledger Closing Balances synced!');
  };

  function getDayCashMetrics(dateStr) {
    const st = API.getState();
    const cashSales = (st.orders || [])
      .filter(o => o.date === dateStr && o.paymentMethod === 'Cash' && o.mode !== 'Delivery' && o.status !== 'Cancelled' && o.status !== 'Returned')
      .reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const verifiedRiderCod = (st.accountingEntries || [])
      .filter(e => e.date === dateStr && String(e.ledgerId || '') === 'LDG-5' && String(e.voucherNo || '').toUpperCase().startsWith('COD-'))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const cashExpenses = (st.accountingEntries || [])
      .filter(e => e.date === dateStr && e.accountType === 'Expense' && e.entrySide === 'Dr' && e.paymentMode === 'Cash')
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    return { cashSales, verifiedRiderCod, cashExpenses };
  }


  const CASH_DENOMINATIONS = [2000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
  let draftDenomCounts = {};
  let isActualCashLockedByDenom = false;

  window.openCashDenominationModal = function () {
    const tbody = document.getElementById('denom-rows-tbody');
    if (tbody) {
      tbody.innerHTML = CASH_DENOMINATIONS.map(d => {
        const cnt = Number(draftDenomCounts[d] || 0);
        const lineTot = d * cnt;
        return `
          <tr>
            <td class="py-2 px-3 font-mono font-extrabold text-stone-800 bg-stone-50/70">${d} X</td>
            <td class="py-1.5 px-3">
              <input type="number" min="0" step="1" id="denom-cnt-${d}" value="${cnt > 0 ? cnt : ''}" placeholder="0"
                oninput="recalcDenominationRow(${d}, this.value)"
                class="w-24 px-2.5 py-1.5 rounded-lg border border-stone-300 font-mono text-xs font-bold focus:border-indigo-500 focus:outline-none" />
            </td>
            <td id="denom-tot-${d}" class="py-2 px-3 text-right font-mono font-bold text-stone-900">₹${lineTot.toFixed(2)}</td>
          </tr>
        `;
      }).join('');
    }
    recalcDenominationGrandTotal();
    openModal('modal-cash-denomination');
  };

  window.recalcDenominationRow = function (denomVal, rawCount) {
    const cnt = Math.max(0, Math.floor(Number(rawCount) || 0));
    draftDenomCounts[denomVal] = cnt;
    const cell = document.getElementById(`denom-tot-${denomVal}`);
    if (cell) cell.textContent = `₹${(denomVal * cnt).toFixed(2)}`;
    recalcDenominationGrandTotal();
  };

  function recalcDenominationGrandTotal() {
    const grand = CASH_DENOMINATIONS.reduce((sum, d) => sum + (d * Math.max(0, Math.floor(Number(draftDenomCounts[d] || 0)))), 0);
    const disp = document.getElementById('denom-grand-total-display');
    if (disp) disp.textContent = `₹${grand.toFixed(2)}`;
    return Number(grand.toFixed(2));
  }

  window.resetCashDenominationInputs = function () {
    draftDenomCounts = {};
    CASH_DENOMINATIONS.forEach(d => {
      const inp = document.getElementById(`denom-cnt-${d}`);
      const cell = document.getElementById(`denom-tot-${d}`);
      if (inp) inp.value = '';
      if (cell) cell.textContent = '₹0.00';
    });
    recalcDenominationGrandTotal();
  };

  window.submitCashDenominationVerification = function () {
    const total = recalcDenominationGrandTotal();
    const actualInp = document.getElementById('cls-actual');
    const lockBadge = document.getElementById('cls-actual-lock-badge');
    const unlockRow = document.getElementById('cls-denom-unlock-row');
    if (actualInp) {
      actualInp.value = total.toFixed(2);
      actualInp.readOnly = true;
      actualInp.classList.add('bg-emerald-50/70', 'border-emerald-400', 'cursor-not-allowed', 'text-emerald-950');
      actualInp.classList.remove('bg-amber-50/40', 'border-amber-400');
    }
    if (lockBadge) lockBadge.classList.remove('hidden');
    if (unlockRow) unlockRow.classList.remove('hidden');
    isActualCashLockedByDenom = true;

    const breakdownParts = CASH_DENOMINATIONS
      .filter(d => Number(draftDenomCounts[d] || 0) > 0)
      .map(d => `${d}x${draftDenomCounts[d]}`);
    const notesInp = document.getElementById('cls-notes');
    if (notesInp && breakdownParts.length && !notesInp.value.trim()) {
      notesInp.value = `Denom Verified: ${breakdownParts.join(', ')}`;
    }

    recalcCashClosingPreview();
    closeModal('modal-cash-denomination');
    showToast(`✅ Denomination Total ₹${total.toFixed(2)} locked into Actual Cash!`, 'success');
  };

  window.unlockActualCashFromDenomination = function () {
    isActualCashLockedByDenom = false;
    const actualInp = document.getElementById('cls-actual');
    const lockBadge = document.getElementById('cls-actual-lock-badge');
    const unlockRow = document.getElementById('cls-denom-unlock-row');
    if (actualInp) {
      actualInp.readOnly = false;
      actualInp.classList.remove('bg-emerald-50/70', 'border-emerald-400', 'cursor-not-allowed', 'text-emerald-950');
      actualInp.classList.add('bg-amber-50/40', 'border-amber-400');
      actualInp.focus();
    }
    if (lockBadge) lockBadge.classList.add('hidden');
    if (unlockRow) unlockRow.classList.add('hidden');
    showToast('Actual Cash unlocked for manual edit', 'info');
  };

  function computeMappedCashOpeningForDate(dateStr, st) {
    const closings = Array.isArray(st.cashClosings) ? st.cashClosings : [];
    const priorClosed = closings
      .filter(c => c && String(c.date || '').trim() && String(c.date || '').trim() <= String(dateStr || '').trim())
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (priorClosed.length > 0 && priorClosed[0].actualCash !== undefined && priorClosed[0].actualCash !== '') {
      return Number(Number(priorClosed[0].actualCash || 0).toFixed(2));
    }
    const cbList = getCashBankAccountsList();
    const cashAcc = cbList.find(a => String(a.id || '').trim() === 'CBA-CASH-DEFAULT' || String(a.subType || '').trim().toLowerCase() === 'cash');
    if (cashAcc) {
      return computeCashBankAccountClosing(cashAcc);
    }
    const l5 = (st.ledgers || []).find(l => String(l.id || '').trim() === 'LDG-5');
    return l5 ? Number(l5.closingBalance ?? l5.openingBalance ?? 0) : 0;
  }

  let lastMappedCashClosingDate = '';

  window.onCashClosingDateChanged = function () {
    const dateEl = document.getElementById('cls-date');
    const openEl = document.getElementById('cls-opening');
    if (!dateEl || !openEl) return;
    const dStr = dateEl.value || API.getLocalISODate(0);
    const mappedVal = computeMappedCashOpeningForDate(dStr, API.getState());
    openEl.value = mappedVal.toFixed(2);
    lastMappedCashClosingDate = dStr;
    recalcCashClosingPreview();
  };

  window.recalcCashClosingPreview = function () {
    const dateStr = document.getElementById('cls-date').value || API.getLocalISODate(0);
    const opening = Number(document.getElementById('cls-opening').value || 0);
    const actual = Number(document.getElementById('cls-actual').value || 0);
    const { cashSales, verifiedRiderCod, cashExpenses } = getDayCashMetrics(dateStr);
    const expected = opening + cashSales + verifiedRiderCod - cashExpenses;
    const diff = actual - expected;

    document.getElementById('cls-live-breakdown').innerHTML = `
      <div class="flex justify-between"><span>+ Counter Cash Sales (${dateStr}):</span><strong class="text-emerald-700">₹${cashSales.toFixed(2)}</strong></div>
      <div class="flex justify-between"><span>+ Verified Rider COD (${dateStr}):</span><strong class="text-sky-700">₹${verifiedRiderCod.toFixed(2)}</strong></div>
      <div class="flex justify-between"><span>− Cash Expenses (${dateStr}):</span><strong class="text-rose-700">₹${cashExpenses.toFixed(2)}</strong></div>
      <div class="flex justify-between pt-1 border-t border-stone-300"><span>= Expected Drawer Cash:</span><strong>₹${expected.toFixed(2)}</strong></div>
      <div class="flex justify-between"><span>Shift Tally Diff (Actual − Expected):</span><strong class="${diff === 0 ? 'text-emerald-700' : (diff > 0 ? 'text-sky-700' : 'text-rose-700')}">${diff === 0 ? '✅ Matched (₹0.00)' : ((diff >= 0 ? '+' : '') + '₹' + diff.toFixed(2))}</strong></div>
    `;
  };

  function renderCashClosingModule() {
    const dateEl = document.getElementById('cls-date');
    const openEl = document.getElementById('cls-opening');
    if (dateEl && !dateEl.value) dateEl.value = API.getLocalISODate(0);
    const activeDate = dateEl ? dateEl.value : API.getLocalISODate(0);
    if (dateEl) dateEl.setAttribute('onchange', 'onCashClosingDateChanged()');
    if (openEl && document.activeElement !== openEl && lastMappedCashClosingDate !== activeDate) {
      const mappedCash = computeMappedCashOpeningForDate(activeDate, API.getState());
      openEl.value = mappedCash.toFixed(2);
      lastMappedCashClosingDate = activeDate;
    }
    recalcCashClosingPreview();

    const st = API.getState();
    const emailInp = document.getElementById('eod-report-email');
    if (emailInp && document.activeElement !== emailInp) {
      emailInp.value = st.settings.report_email?.email || st.settings.footer_cms?.email || '';
    }

    const closings = st.cashClosings || [];
    document.getElementById('cash-closings-list').innerHTML = closings.length
      ? closings.map(c => `
          <div class="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between text-xs">
            <div>
              <div class="font-bold text-stone-900">${API.escapeHTML(c.date)} • ${API.escapeHTML(c.shift)}</div>
              <div class="text-[11px] text-stone-500">Expected: ₹${Number(c.expectedCash).toFixed(0)} | Actual: ₹${Number(c.actualCash).toFixed(0)} ${c.notes ? `• ${API.escapeHTML(c.notes)}` : ''}</div>
            </div>
            <span class="px-2.5 py-1 rounded-lg font-mono font-extrabold ${c.status === 'Matched' ? 'bg-emerald-100 text-emerald-800' : (c.status === 'Excess' ? 'bg-sky-100 text-sky-800' : 'bg-rose-100 text-rose-700')}">
              ${c.status} (${Number(c.difference) >= 0 ? '+' : ''}₹${Number(c.difference).toFixed(0)})
            </span>
          </div>
        `).join('')
      : `<div class="text-xs text-stone-400 text-center py-4">No daily cash closings logged yet.</div>`;
  }

  window.saveCashClosingForm = async function () {
    const date = document.getElementById('cls-date').value || API.getLocalISODate(0);
    const shift = document.getElementById('cls-shift').value;
    const openingCash = Number(document.getElementById('cls-opening').value || 0);
    const actualCash = Number(document.getElementById('cls-actual').value);
    const notes = document.getElementById('cls-notes').value.trim();
    if (isNaN(actualCash) || actualCash < 0) { showToast('Enter counted physical cash in drawer', 'error'); return; }

    const { cashSales, cashExpenses } = getDayCashMetrics(date);
    const admin = getActiveAdmin();
    const expectedCash = Number((openingCash + cashSales - cashExpenses).toFixed(2));
    const diffAmt = Number((actualCash - expectedCash).toFixed(2));
    await API.pushMutation('saveDailyCashClosing', {
      closing: { date, shift, openingCash, cashSales, cashExpenses, actualCash, notes, closedBy: admin ? admin.name : 'Owner' }
    });
    if (Math.abs(diffAmt) > 0) {
      const isShort = diffAmt < 0;
      const absDiff = Number(Math.abs(diffAmt).toFixed(2));
      const clsVchNo = 'CLS-' + Date.now().toString().slice(-5);
      const clsNar = `Cash Closing ${isShort ? 'Short' : 'Excess'} (${shift}) on ${date}${notes ? ' — ' + notes : ''}`;
      if (isShort) {
        // Cash Short: Dr Others Expenses (LDG-11) | Cr Cash in Hand (LDG-5 / CBA-CASH-DEFAULT)
        await API.pushMutation('addAccountingEntry', {
          entry: {
            id: 'VCH-CLSS-' + Date.now().toString().slice(-6),
            date,
            voucherNo: clsVchNo,
            autoVoucherPrefix: 'CLS',
            ledgerId: 'LDG-11',
            ledgerName: 'Others Expenses',
            accountType: 'Expense',
            entrySide: 'Dr',
            amount: absDiff,
            paymentMode: 'Cash in Hand',
            narration: clsNar,
            createdBy: admin ? admin.name : 'Owner',
            pairedOffset: {
              id: 'VCH-CLSS-CR-' + Date.now().toString().slice(-6),
              ledgerId: 'LDG-5',
              subAccountId: 'CBA-CASH-DEFAULT',
              ledgerName: 'Cash & Bank Balance',
              accountType: 'Asset',
              entrySide: 'Cr',
              amount: absDiff,
              paymentMode: 'Cash in Hand',
              narration: clsNar
            }
          }
        });
      } else {
        // Cash Excess: Dr Cash in Hand (LDG-5 / CBA-CASH-DEFAULT) | Cr Others Income (LDG-10)
        await API.pushMutation('addAccountingEntry', {
          entry: {
            id: 'VCH-CLSE-' + Date.now().toString().slice(-6),
            date,
            voucherNo: clsVchNo,
            autoVoucherPrefix: 'CLS',
            ledgerId: 'LDG-5',
            subAccountId: 'CBA-CASH-DEFAULT',
            ledgerName: 'Cash & Bank Balance',
            accountType: 'Asset',
            entrySide: 'Dr',
            amount: absDiff,
            paymentMode: 'Cash in Hand',
            narration: clsNar,
            createdBy: admin ? admin.name : 'Owner',
            pairedOffset: {
              id: 'VCH-CLSE-CR-' + Date.now().toString().slice(-6),
              ledgerId: 'LDG-10',
              ledgerName: 'Others Income',
              accountType: 'Income',
              entrySide: 'Cr',
              amount: absDiff,
              paymentMode: 'Cash in Hand',
              narration: clsNar
            }
          }
        });
      }
    }
    unlockActualCashFromDenomination();
    draftDenomCounts = {};
    lastMappedCashClosingDate = '';
    document.getElementById('cls-actual').value = '';
    document.getElementById('cls-notes').value = '';
    renderCashClosingModule();
    showSuccessOkPopup('Successful ✔', 'Daily Cash Closing saved & synced!');
  };

  window.saveReportEmailSetting = async function () {
    const email = document.getElementById('eod-report-email').value.trim();
    await API.pushMutation('saveSetting', { key: 'report_email', value: { email, enabled: Boolean(email) } });
    showSuccessOkPopup('Successful ✔', 'Daily summary email saved!');
  };

  window.triggerDailySummaryEmailNow = async function () {
    const res = await API.pushMutation('sendDailySummaryNow', {});
    if (res && res.ok) showToast('📧 Daily summary email sent!', 'success');
    else showToast('Email trigger queued (requires online GAS deployment)', 'info');
  };


  // --------------------------------------------------------------------------
  // MODULE 11: HRM (STAFF MASTER, ATTENDANCE LOG & PAYROLL -> LDG-9 / LDG-5)
  // --------------------------------------------------------------------------
  function getOutletPositionOnce(opts) {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, opts);
    });
  }

  async function resolveOutletPositionSequential() {
    if (navigator.permissions && navigator.permissions.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm && perm.state === 'denied') {
          const e = new Error('Location permission blocked');
          e.code = 1;
          throw e;
        }
      } catch (permErr) {
        if (permErr && permErr.code === 1) throw permErr;
      }
    }
    try {
      return await getOutletPositionOnce({ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    } catch (err1) {
      if (err1 && err1.code === 1) throw err1;
      return await getOutletPositionOnce({ enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    }
  }

  window.captureOutletPinForHrm = async function () {
    if (!navigator.geolocation) {
      showToast('GPS not supported in this browser', 'error');
      return;
    }
    try {
      const pos = await resolveOutletPositionSequential();
      const lat = Number(pos.coords.latitude).toFixed(6);
      const lng = Number(pos.coords.longitude).toFixed(6);
      const inp = document.getElementById('hrm-outlet-coords');
      if (inp) inp.value = `${lat}, ${lng}`;
      showToast(`Outlet GPS Pin captured: ${lat}, ${lng}`, 'success');
    } catch (err) {
      if (err && err.code === 1) {
        showToast('🔒 Location blocked! Tap lock icon in address bar → Location → Allow.', 'error');
      } else if (err && err.code === 2) {
        showToast('📡 Device/Windows Location Service is OFF. Turn ON Location in Settings.', 'error');
      } else {
        showToast('⏱️ GPS timed out. Move near window or enter Outlet Lat, Lng manually.', 'error');
      }
    }
  };

  window.saveHrmSettingsForm = async function () {
    const pfEnabled = Boolean(document.getElementById('hrm-pf-enabled')?.checked);
    const pfEmployeePercent = Number(document.getElementById('hrm-pf-pct')?.value || 12);
    const esiEnabled = Boolean(document.getElementById('hrm-esi-enabled')?.checked);
    const esiEmployeePercent = Number(document.getElementById('hrm-esi-pct')?.value || 0.75);
    const coordsRaw = String(document.getElementById('hrm-outlet-coords')?.value || '').trim();
    const parts = coordsRaw.split(',').map(x => x.trim());
    const outletLat = parts[0] || '';
    const outletLng = parts[1] || '';

    await API.pushMutation('saveSetting', {
      key: 'hrm_config',
      value: {
        pfEnabled,
        pfEmployeePercent,
        esiEnabled,
        esiEmployeePercent,
        outletLat,
        outletLng,
        geoFenceMeters: 250
      }
    });
    renderHrmModule();
    showSuccessOkPopup('Successful ✔', 'HRM PF/ESI & Outlet Geo-Fence rules saved & synced!');
  };

  window.resetStaffMemberForm = function () {
    if (document.getElementById('hrm-stf-id')) document.getElementById('hrm-stf-id').value = '';
    if (document.getElementById('hrm-stf-name')) document.getElementById('hrm-stf-name').value = '';
    if (document.getElementById('hrm-stf-role')) document.getElementById('hrm-stf-role').value = '';
    if (document.getElementById('hrm-stf-phone')) document.getElementById('hrm-stf-phone').value = '';
    if (document.getElementById('hrm-stf-pin')) document.getElementById('hrm-stf-pin').value = '';
    if (document.getElementById('hrm-stf-salary')) document.getElementById('hrm-stf-salary').value = '';
    const hCfg = API.getState().settings?.hrm_config || {};
    if (document.getElementById('hrm-stf-pf')) document.getElementById('hrm-stf-pf').checked = Boolean(hCfg.pfEnabled);
    if (document.getElementById('hrm-stf-esi')) document.getElementById('hrm-stf-esi').checked = Boolean(hCfg.esiEnabled);
    if (document.getElementById('hrm-stf-active')) document.getElementById('hrm-stf-active').checked = true;
  };

  window.editStaffMemberAction = function (staffId) {
    const s = (API.getState().staffMembers || []).find(x => String(x.id) === String(staffId));
    if (!s) return;
    document.getElementById('hrm-stf-id').value = s.id;
    document.getElementById('hrm-stf-name').value = s.name || '';
    document.getElementById('hrm-stf-role').value = s.role || '';
    document.getElementById('hrm-stf-phone').value = s.phone || '';
    document.getElementById('hrm-stf-pin').value = s.pin || '';
    document.getElementById('hrm-stf-salary').value = Number(s.monthlySalary || 0);
    document.getElementById('hrm-stf-pf').checked = Boolean(s.pfEnabled);
    document.getElementById('hrm-stf-esi').checked = Boolean(s.esiEnabled);
    document.getElementById('hrm-stf-active').checked = s.active !== false;
  };

  window.saveStaffMemberForm = async function () {
    const id = document.getElementById('hrm-stf-id')?.value.trim() || '';
    const name = document.getElementById('hrm-stf-name')?.value.trim() || '';
    const role = document.getElementById('hrm-stf-role')?.value.trim() || 'Staff';
    const phone = document.getElementById('hrm-stf-phone')?.value.trim() || '';
    const pin = document.getElementById('hrm-stf-pin')?.value.trim() || '';
    const monthlySalary = Number(document.getElementById('hrm-stf-salary')?.value || 0);
    const pfEnabled = Boolean(document.getElementById('hrm-stf-pf')?.checked);
    const esiEnabled = Boolean(document.getElementById('hrm-stf-esi')?.checked);
    const active = Boolean(document.getElementById('hrm-stf-active')?.checked);

    if (!name || !/^\d{4}$/.test(pin)) {
      showToast('Enter staff name and 4-digit PIN', 'error');
      return;
    }

    const stCur = API.getState();
    const hCfg = stCur.settings?.hrm_config || {};
    const existingStf = id ? (stCur.staffMembers || []).find(x => String(x.id) === String(id)) : null;
    await API.pushMutation('saveStaffMember', {
      staff: {
        id,
        name,
        role,
        phone,
        pin,
        monthlySalary,
        pfEnabled,
        pfPercent: Number(hCfg.pfEmployeePercent ?? 12),
        esiEnabled,
        esiPercent: Number(hCfg.esiEmployeePercent ?? 0.75),
        ledgerId: 'LDG-9',
        subLedgerId: existingStf?.subLedgerId || '',
        active
      }
    });
    if (API.hasCloudEndpoint() && API.isAutoSyncEnabled()) {
      await API.pullFromCloud('syncAdmin');
    }
    resetStaffMemberForm();
    renderAllModules();
    showSuccessOkPopup('Successful ✔', `Staff "${name}" & Sub-Ledger under LDG-9 saved & synced!`);
  };

  window.adminQuickMarkStaffAttendance = async function (staffId, statusCode) {
    const st = API.getState();
    const staff = (st.staffMembers || []).find(s => String(s.id) === String(staffId));
    if (!staff) return;
    const dateStr = document.getElementById('hrm-att-filter-date')?.value || API.getLocalISODate(0);
    const admin = getActiveAdmin();
    await API.pushMutation('markStaffAttendance', {
      attendance: {
        date: dateStr,
        staffId: staff.id,
        staffName: staff.name,
        status: statusCode,
        markedBy: admin ? `${admin.name} (Admin)` : 'Admin'
      }
    });
    renderHrmModule();
    showToast(`Marked ${staff.name} → ${statusCode}`, 'success');
  };

  window.payStaffMonthlySalaryAction = async function (staffId) {
    const st = API.getState();
    const monthStr = document.getElementById('hrm-payroll-month')?.value || API.getLocalISODate(0).slice(0, 7);
    const rows = computeMonthlyPayrollRows(monthStr);
    const row = rows.find(r => String(r.staffId) === String(staffId));
    if (!row) return;
    if (row.netPayable <= 0) {
      showToast('Net payable amount is ₹0.00', 'error');
      return;
    }

    const subAccountId = document.getElementById('hrm-payroll-paymode')?.value || 'CBA-CASH-DEFAULT';
    const cbAcc = getCashBankAccountsList().find(a => String(a.id) === String(subAccountId));
    const paymentMode = cbAcc ? cbAcc.name : 'Cash in Hand';
    const admin = getActiveAdmin();

    await API.pushMutation('payStaffPayroll', {
      payroll: {
        ...row,
        paymentMode,
        subAccountId
      },
      paymentMode,
      subAccountId,
      createdBy: admin ? admin.name : 'Owner'
    });
    if (API.hasCloudEndpoint() && API.isAutoSyncEnabled()) {
      await API.pullFromCloud('syncAdmin');
    }
    renderAllModules();
    showSuccessOkPopup('Successful ✔', `Salary ₹${row.netPayable.toFixed(2)} paid to ${row.staffName} via ${paymentMode} (LDG-9 Dr. / LDG-5 Cr.)!`);
  };


  window.openStaffPayslipPdf = function (staffId) {
    const st = API.getState();
    const monthStr = document.getElementById('hrm-payroll-month')?.value || API.getLocalISODate(0).slice(0, 7);
    const rows = computeMonthlyPayrollRows(monthStr);
    const row = rows.find(r => String(r.staffId) === String(staffId));
    if (!row) {
      showToast('Payslip record not found for selected month', 'error');
      return;
    }
    const staffObj = (st.staffMembers || []).find(s => String(s.id) === String(staffId)) || {};
    const savedPay = (st.staffPayroll || []).find(p => String(p.id) === String(row.id)) || {};
    const cafeName = st.settings?.header_cms?.cafeName || 'DAILY2KART';
    const locationText = st.settings?.footer_cms?.locationText || '';
    const phone = st.settings?.footer_cms?.phone || '';
    const payModeLabel = savedPay.paymentMode || 'Cash in Hand';
    const paidDateLabel = savedPay.paidDate || API.getLocalISODate(0);

    const printable = document.getElementById('receipt-printable');
    if (!printable) return;

    printable.innerHTML = `
      <div class="text-center border-b border-dashed border-stone-400 pb-2.5 space-y-0.5">
        <div class="font-extrabold text-sm uppercase">${API.escapeHTML(cafeName)} — STAFF PAYSLIP</div>
        ${locationText ? `<div class="text-[10px] text-stone-600">${API.escapeHTML(locationText)}</div>` : ''}
        ${phone ? `<div class="text-[10px] text-stone-600">Tel: ${API.escapeHTML(phone)}</div>` : ''}
        <div class="mt-2 inline-block px-3 py-1 rounded-lg bg-stone-900 text-amber-300 font-extrabold text-xs">
          PAYSLIP • ${API.escapeHTML(monthStr)}
        </div>
      </div>

      <div class="text-[11px] space-y-1 pt-1">
        <div class="flex justify-between"><span>Staff Name:</span><strong>${API.escapeHTML(row.staffName)}</strong></div>
        <div class="flex justify-between"><span>Staff ID / Role:</span><strong>${API.escapeHTML(row.staffId)} • ${API.escapeHTML(row.role)}</strong></div>
        ${staffObj.phone ? `<div class="flex justify-between"><span>Mobile:</span><span>${API.escapeHTML(staffObj.phone)}</span></div>` : ''}
        <div class="flex justify-between"><span>Sub-Ledger / Control:</span><strong>${API.escapeHTML(row.subLedgerId || 'LDG-26244')} (LDG-9)</strong></div>
        <div class="flex justify-between"><span>Payment Status:</span><strong>${API.escapeHTML(row.payStatus)}${row.voucherNo ? ` (${API.escapeHTML(row.voucherNo)})` : ''}</strong></div>
        ${row.payStatus === 'Paid' ? `<div class="flex justify-between"><span>Paid Date / Mode:</span><span>${API.escapeHTML(paidDateLabel)} • ${API.escapeHTML(payModeLabel)}</span></div>` : ''}
      </div>

      <div class="border-y border-dashed border-stone-400 py-2 space-y-1 text-[11px]">
        <div class="font-bold uppercase text-[10px] text-stone-500">Attendance &amp; Payable Days</div>
        <div class="flex justify-between"><span>Present (P) / Paid Leave (PL):</span><strong>${row.presentDays}P + ${row.paidLeaveDays}PL</strong></div>
        <div class="flex justify-between"><span>Absent (A) / Unpaid Leave (L):</span><span>${row.absentDays}A / ${row.unpaidLeaveDays}L</span></div>
        <div class="flex justify-between"><span>Total Payable Days:</span><strong>${row.payableDays} / ${row.monthDays} days</strong></div>
      </div>

      <div class="space-y-1 text-[11px]">
        <div class="flex justify-between"><span>Monthly Base Salary:</span><span>₹${row.monthlySalary.toFixed(2)}</span></div>
        <div class="flex justify-between"><span>Gross Earned Salary:</span><strong>₹${row.grossEarned.toFixed(2)}</strong></div>
        <div class="flex justify-between text-rose-700"><span>PF Deduction:</span><span>-₹${row.pfDeduction.toFixed(2)}</span></div>
        <div class="flex justify-between text-rose-700"><span>ESI Deduction:</span><span>-₹${row.esiDeduction.toFixed(2)}</span></div>
        <div class="flex justify-between text-sm font-extrabold pt-1.5 border-t border-dashed border-stone-400">
          <span>NET PAYABLE:</span>
          <span>₹${row.netPayable.toFixed(2)}</span>
        </div>
      </div>

      <div class="text-center text-[10px] text-stone-500 pt-2">System-generated Salary Slip • ${API.escapeHTML(cafeName)} ERP</div>
    `;

    openModal('modal-receipt');
    setTimeout(() => {
      try { window.print(); } catch (_) {}
    }, 180);
  };

  function computeMonthlyPayrollRows(monthStr) {
    const st = API.getState();
    const hCfg = st.settings?.hrm_config || {};
    const staffList = (st.staffMembers || []).filter(s => s.active !== false);
    const allAtt = (st.staffAttendance || []).filter(a => String(a.date || '').startsWith(monthStr));
    const savedPayroll = st.staffPayroll || [];

    const parts = monthStr.split('-');
    const yearNum = Number(parts[0]) || new Date().getFullYear();
    const monNum = Number(parts[1]) || (new Date().getMonth() + 1);
    const monthDays = new Date(yearNum, monNum, 0).getDate() || 30;

    return staffList.map(s => {
      const sAtt = allAtt.filter(a => String(a.staffId) === String(s.id));
      const pDays = sAtt.filter(a => a.status === 'P').length;
      const aDays = sAtt.filter(a => a.status === 'A').length;
      const plDays = sAtt.filter(a => a.status === 'PL').length;
      const lDays = sAtt.filter(a => a.status === 'L').length;
      const payableDays = pDays + plDays;

      const monthlySal = Number(s.monthlySalary || 0);
      const grossEarned = Number(((monthlySal / monthDays) * payableDays).toFixed(2));
      const pfActive = Boolean(hCfg.pfEnabled && s.pfEnabled);
      const esiActive = Boolean(hCfg.esiEnabled && s.esiEnabled);
      const pfDed = pfActive ? Number(((grossEarned * Number(s.pfPercent ?? hCfg.pfEmployeePercent ?? 12)) / 100).toFixed(2)) : 0;
      const esiDed = esiActive ? Number(((grossEarned * Number(s.esiPercent ?? hCfg.esiEmployeePercent ?? 0.75)) / 100).toFixed(2)) : 0;
      const netPayable = Number(Math.max(0, grossEarned - pfDed - esiDed).toFixed(2));

      const payId = `PAY-${monthStr.replace('-', '')}-${s.id}`;
      const existingPay = savedPayroll.find(p => String(p.id) === payId);

      const isNirmalStaff = String(s.id || '').trim().toUpperCase() === 'STF-101' || String(s.name || '').toLowerCase().includes('nirmal');
      const matchedChildLdg = (st.ledgers || []).find(l => {
        if (String(l.parentLedgerId || '').trim().toUpperCase() !== 'LDG-9') return false;
        if (String(s.subLedgerId || '').trim() && String(l.id).trim() === String(s.subLedgerId).trim()) return true;
        if (isNirmalStaff && String(l.id).trim() === 'LDG-26244') return true;
        const sLow = String(s.name || '').trim().toLowerCase();
        return sLow && String(l.name || '').trim().toLowerCase().startsWith(sLow + ' ');
      });
      const resolvedSubLdg = String(s.subLedgerId || '').trim() ||
        (matchedChildLdg ? String(matchedChildLdg.id).trim() : (isNirmalStaff ? 'LDG-26244' : 'Auto (LDG-9)'));
      return {
        id: payId,
        month: monthStr,
        staffId: s.id,
        staffName: s.name,
        role: s.role,
        subLedgerId: resolvedSubLdg,
        monthDays,
        presentDays: pDays,
        absentDays: aDays,
        paidLeaveDays: plDays,
        unpaidLeaveDays: lDays,
        payableDays,
        monthlySalary: monthlySal,
        grossEarned,
        pfDeduction: pfDed,
        esiDeduction: esiDed,
        bonusOrAdvance: 0,
        netPayable,
        payStatus: existingPay && existingPay.payStatus === 'Paid' ? 'Paid' : 'Pending',
        voucherNo: existingPay?.voucherNo || ''
      };
    });
  }

  function renderHrmModule() {
    const st = API.getState();
    const hCfg = st.settings?.hrm_config || {};

    const pfChk = document.getElementById('hrm-pf-enabled');
    const pfPct = document.getElementById('hrm-pf-pct');
    const esiChk = document.getElementById('hrm-esi-enabled');
    const esiPct = document.getElementById('hrm-esi-pct');
    const coordsInp = document.getElementById('hrm-outlet-coords');
    if (pfChk && document.activeElement !== pfChk) pfChk.checked = Boolean(hCfg.pfEnabled);
    if (pfPct && document.activeElement !== pfPct) pfPct.value = Number(hCfg.pfEmployeePercent ?? 12);
    if (esiChk && document.activeElement !== esiChk) esiChk.checked = Boolean(hCfg.esiEnabled);
    if (esiPct && document.activeElement !== esiPct) esiPct.value = Number(hCfg.esiEmployeePercent ?? 0.75);
    if (coordsInp && document.activeElement !== coordsInp && hCfg.outletLat && hCfg.outletLng) {
      coordsInp.value = `${hCfg.outletLat}, ${hCfg.outletLng}`;
    }

    const attDateEl = document.getElementById('hrm-att-filter-date');
    if (attDateEl && !attDateEl.value) attDateEl.value = API.getLocalISODate(0);
    const attDate = attDateEl ? attDateEl.value : API.getLocalISODate(0);

    const payMonthEl = document.getElementById('hrm-payroll-month');
    if (payMonthEl && !payMonthEl.value) payMonthEl.value = API.getLocalISODate(0).slice(0, 7);
    const payMonth = payMonthEl ? payMonthEl.value : API.getLocalISODate(0).slice(0, 7);

    const payModeSel = document.getElementById('hrm-payroll-paymode');
    if (payModeSel) {
      const cbList = getCashBankAccountsList();
      const prev = payModeSel.value || (cbList[0] ? cbList[0].id : 'CBA-CASH-DEFAULT');
      payModeSel.innerHTML = buildCashBankSelectOptions(prev);
    }

    const staffList = st.staffMembers || [];
    const staffListEl = document.getElementById('hrm-staff-list');
    if (staffListEl) {
      staffListEl.innerHTML = staffList.map(s => `
        <div class="p-2.5 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-2 text-xs">
          <div>
            <div class="font-extrabold text-stone-900">${API.escapeHTML(s.name)} <span class="text-[10px] font-normal text-stone-500">(${API.escapeHTML(s.role)})</span></div>
            <div class="text-[10px] font-mono text-stone-500">₹${Number(s.monthlySalary || 0).toFixed(0)}/mo • PIN: ${API.escapeHTML(s.pin)} • <span class="text-indigo-800 font-bold">${API.escapeHTML(s.subLedgerId || 'Auto SubLedger')}</span> (LDG-9) • PF:${s.pfEnabled ? 'ON' : 'OFF'} • ESI:${s.esiEnabled ? 'ON' : 'OFF'}</div>
          </div>
          <button type="button" onclick="editStaffMemberAction('${API.escapeHTML(s.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-stone-300 text-[11px] font-bold">✏️</button>
        </div>
      `).join('');
    }

    const dayLogs = (st.staffAttendance || []).filter(a => String(a.date) === String(attDate));
    const logMap = Object.fromEntries(dayLogs.map(l => [String(l.staffId), l]));
    const attTbody = document.getElementById('hrm-attendance-tbody');
    if (attTbody) {
      attTbody.innerHTML = staffList.filter(s => s.active !== false).map(s => {
        const rec = logMap[String(s.id)];
        const curSt = rec ? rec.status : '';
        return `
          <tr>
            <td class="py-2 px-3 font-bold text-stone-900">${API.escapeHTML(s.name)}</td>
            <td class="py-2 px-3">
              <div class="flex flex-wrap gap-1">
                ${['P', 'A', 'PL', 'L'].map(code => `
                  <button type="button" onclick="adminQuickMarkStaffAttendance('${API.escapeHTML(s.id)}', '${code}')"
                    class="px-2 py-0.5 rounded font-mono text-[10px] font-extrabold border ${curSt === code ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'}">
                    ${code}
                  </button>
                `).join('')}
              </div>
            </td>
            <td class="py-2 px-3 font-mono text-stone-500">${rec ? API.escapeHTML(rec.checkInTime || '') : '—'}</td>
            <td class="py-2 px-3">
              ${rec && rec.gpsLink
                ? `<a href="${API.escapeHTML(rec.gpsLink)}" target="_blank" rel="noopener" class="text-sky-700 font-bold underline">📍 ${API.escapeHTML(rec.locationStatus || 'Google Pin')} ↗</a>`
                : `<span class="text-stone-400">${rec ? API.escapeHTML(rec.locationStatus || 'Manual') : 'Not marked'}</span>`}
            </td>
          </tr>
        `;
      }).join('');
    }

    const payrollRows = computeMonthlyPayrollRows(payMonth);
    const payTbody = document.getElementById('hrm-payroll-tbody');
    if (payTbody) {
      payTbody.innerHTML = payrollRows.length
        ? payrollRows.map(r => `
            <tr>
              <td class="py-2.5 px-3 font-bold text-stone-900">${API.escapeHTML(r.staffName)}<div class="text-[10px] font-normal text-stone-500">${API.escapeHTML(r.role)} • <span class="font-mono font-bold text-indigo-800">${API.escapeHTML(r.subLedgerId || 'LDG-26244')}</span> (LDG-9) • ${r.payableDays}/${r.monthDays} days</div></td>
              <td class="py-2.5 px-3 text-center font-mono">
                <span class="text-emerald-700 font-bold">${r.presentDays}P</span> /
                <span class="text-rose-700 font-bold">${r.absentDays}A</span> /
                <span class="text-sky-700 font-bold">${r.paidLeaveDays}PL</span> /
                <span class="text-amber-800 font-bold">${r.unpaidLeaveDays}L</span>
              </td>
              <td class="py-2.5 px-3 text-right font-mono">₹${r.monthlySalary.toFixed(2)}</td>
              <td class="py-2.5 px-3 text-right font-mono font-bold">₹${r.grossEarned.toFixed(2)}</td>
              <td class="py-2.5 px-3 text-right font-mono text-stone-600">₹${(r.pfDeduction + r.esiDeduction).toFixed(2)}</td>
              <td class="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-800">₹${r.netPayable.toFixed(2)}</td>
              <td class="py-2.5 px-3 text-center whitespace-nowrap">
                <div class="inline-flex items-center justify-center gap-1.5">
                  ${r.payStatus === 'Paid'
                    ? `<span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-mono text-[10px] font-extrabold">✅ Paid (${API.escapeHTML(r.voucherNo || 'LDG-9')})</span>`
                    : `<button type="button" onclick="payStaffMonthlySalaryAction('${API.escapeHTML(r.staffId)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shadow-sm">💸 Pay Salary</button>`}
                  <button type="button" onclick="openStaffPayslipPdf('${API.escapeHTML(r.staffId)}')" title="Download / Print Payslip PDF" class="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-extrabold">📄 PDF</button>
                </div>
              </td>
            </tr>
          `).join('')
        : `<tr><td colspan="7" class="py-6 text-center text-stone-400">Add active staff in Staff Master above to compute monthly payroll.</td></tr>`;
    }
  }


  // --------------------------------------------------------------------------
  // 🎨 BUYER THEME STUDIO + 🎬 LOTTIE LIVE PREVIEW + 💬 WHATSAPP SLIP + ALERTS
  // --------------------------------------------------------------------------
  const BUYER_THEME_PRESETS = {
    fresh_emerald:   { headerColor: '#064e3b', primaryColor: '#059669', accentColor: '#f59e0b', bgColor: '#f8faf9' },
    royal_cafe:      { headerColor: '#24120a', primaryColor: '#d97706', accentColor: '#f59e0b', bgColor: '#fffdf7' },
    fresh_food:      { headerColor: '#064e3b', primaryColor: '#059669', accentColor: '#10b981', bgColor: '#f0fdf4' },
    festive_saffron: { headerColor: '#7c2d12', primaryColor: '#ea580c', accentColor: '#eab308', bgColor: '#fffbeb' },
    berry_rose:      { headerColor: '#4c0519', primaryColor: '#e11d48', accentColor: '#fb7185', bgColor: '#fff1f2' },
    dark_navy:       { headerColor: '#0f172a', primaryColor: '#2563eb', accentColor: '#f59e0b', bgColor: '#f1f5f9' }
  };

  function getContrastTextColor(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return '#ffffff';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return yiq >= 150 ? '#1c1917' : '#ffffff';
  }

  function populateThemeStudioInputs(st) {
    const t = (st.settings && st.settings.buyer_theme) || BUYER_THEME_PRESETS.fresh_emerald;
    const l = (st.settings && st.settings.buyer_loader) || { enabled: true, lottieUrl: '', loadingText: 'Brewing DAILY2KART...' };
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.checked = Boolean(v); };

    setChk('theme-lottie-enabled', l.enabled !== false);
    setVal('theme-lottie-url', l.lottieUrl || '');
    setVal('theme-lottie-text', l.loadingText || 'Brewing DAILY2KART...');
    setVal('theme-color-header', t.headerColor || '#24120a');
    setVal('theme-color-primary', t.primaryColor || '#d97706');
    setVal('theme-color-accent', t.accentColor || '#f59e0b');
    setVal('theme-color-bg', t.bgColor || '#fffdf7');
    updateBuyerThemeMiniPreview();
  }

  window.updateBuyerThemeMiniPreview = function () {
    const hdr = document.getElementById('theme-color-header')?.value || '#24120a';
    const pri = document.getElementById('theme-color-primary')?.value || '#d97706';
    const acc = document.getElementById('theme-color-accent')?.value || '#f59e0b';
    const bg  = document.getElementById('theme-color-bg')?.value || '#fffdf7';

    const box = document.getElementById('theme-mini-preview-box');
    const hdrEl = document.getElementById('theme-prev-header');
    const bdgEl = document.getElementById('theme-prev-badge');
    const btnEl = document.getElementById('theme-prev-btn');
    if (box) { box.style.backgroundColor = bg; box.style.color = getContrastTextColor(bg); }
    if (hdrEl) { hdrEl.style.backgroundColor = hdr; hdrEl.style.color = getContrastTextColor(hdr); }
    if (bdgEl) { bdgEl.style.backgroundColor = acc; bdgEl.style.color = getContrastTextColor(acc); }
    if (btnEl) { btnEl.style.backgroundColor = pri; btnEl.style.color = getContrastTextColor(pri); }
  };

  window.applyBuyerThemePreset = function (presetKey) {
    const p = BUYER_THEME_PRESETS[presetKey] || BUYER_THEME_PRESETS.fresh_emerald;
    document.getElementById('theme-color-header').value = p.headerColor;
    document.getElementById('theme-color-primary').value = p.primaryColor;
    document.getElementById('theme-color-accent').value = p.accentColor;
    document.getElementById('theme-color-bg').value = p.bgColor;
    updateBuyerThemeMiniPreview();
  };

  window.resetBuyerThemeDefaults = function () {
    applyBuyerThemePreset('fresh_emerald');
    document.getElementById('theme-lottie-enabled').checked = true;
    document.getElementById('theme-lottie-url').value = '';
    document.getElementById('theme-lottie-text').value = 'Brewing DAILY2KART...';
    showToast('Reset to default Fresh Emerald & Ivory theme (Click Save to sync)', 'info');
  };

  window.exportBuyerThemeJson = function () {
    const payload = {
      buyer_theme: {
        headerColor: document.getElementById('theme-color-header')?.value || '#24120a',
        primaryColor: document.getElementById('theme-color-primary')?.value || '#d97706',
        accentColor: document.getElementById('theme-color-accent')?.value || '#f59e0b',
        bgColor: document.getElementById('theme-color-bg')?.value || '#fffdf7'
      },
      buyer_loader: {
        enabled: Boolean(document.getElementById('theme-lottie-enabled')?.checked),
        lottieUrl: (document.getElementById('theme-lottie-url')?.value || '').trim(),
        loadingText: (document.getElementById('theme-lottie-text')?.value || 'Brewing DAILY2KART...').trim()
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'daily2kart_buyer_theme.json';
    a.click();
    showToast('Theme JSON exported!', 'success');
  };

  window.importBuyerThemeJson = function () {
    const raw = prompt('Paste exported Theme JSON here:');
    if (!raw) return;
    try {
      const obj = JSON.parse(raw);
      const t = obj.buyer_theme || obj;
      if (t.headerColor) document.getElementById('theme-color-header').value = t.headerColor;
      if (t.primaryColor) document.getElementById('theme-color-primary').value = t.primaryColor;
      if (t.accentColor) document.getElementById('theme-color-accent').value = t.accentColor;
      if (t.bgColor) document.getElementById('theme-color-bg').value = t.bgColor;
      if (obj.buyer_loader) {
        document.getElementById('theme-lottie-enabled').checked = obj.buyer_loader.enabled !== false;
        document.getElementById('theme-lottie-url').value = obj.buyer_loader.lottieUrl || '';
        document.getElementById('theme-lottie-text').value = obj.buyer_loader.loadingText || 'Brewing DAILY2KART...';
      }
      updateBuyerThemeMiniPreview();
      showToast('Theme imported! Click Save to apply live.', 'success');
    } catch (_) {
      showToast('Invalid Theme JSON format', 'error');
    }
  };

  window.previewBuyerLottieLoader = async function () {
    const lottieUrl = (document.getElementById('theme-lottie-url')?.value || '').trim();
    const loadingText = (document.getElementById('theme-lottie-text')?.value || 'Brewing DAILY2KART...').trim();

    let ov = document.getElementById('admin-lottie-preview-overlay');
    if (ov) ov.remove();
    ov = document.createElement('div');
    ov.id = 'admin-lottie-preview-overlay';
    ov.className = 'fixed inset-0 z-[85] bg-stone-950/80 backdrop-blur-sm flex items-center justify-center p-4';
    ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
    ov.innerHTML = `
      <div class="bg-white rounded-3xl border border-amber-200 shadow-2xl px-7 py-6 max-w-xs w-full text-center space-y-3">
        <div id="admin-lottie-stage" class="w-32 h-32 mx-auto flex items-center justify-center text-4xl">☕</div>
        <div class="text-sm font-extrabold text-stone-900">${API.escapeHTML(loadingText)}</div>
        <div id="admin-lottie-status" class="text-[11px] text-stone-500">Checking animation source...</div>
        <button type="button" onclick="document.getElementById('admin-lottie-preview-overlay')?.remove()" class="w-full py-2 rounded-xl bg-stone-900 text-white text-xs font-extrabold">Close Preview</button>
      </div>
    `;
    document.body.appendChild(ov);

    const stg = document.getElementById('admin-lottie-stage');
    const stTxt = document.getElementById('admin-lottie-status');
    const candidates = lottieUrl ? [lottieUrl] : ['assets/Coffee love.lottie', 'assets/loader.lottie', 'assets/loader.json'];

    let played = false;
    let lastErr = '';
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      const res = await API.fetchLottieJson(cand);
      if (res && res.ok && stg) {
        if (res.format === 'dotlottie' && res.src) {
          stg.innerHTML = `<dotlottie-player src="${API.escapeHTML(res.src)}" background="transparent" speed="1" style="width:128px;height:128px;" loop autoplay></dotlottie-player>`;
          if (stTxt) stTxt.textContent = `✅ Playing .lottie: ${cand}`;
          played = true;
          break;
        } else if (res.lottie && typeof window.lottie !== 'undefined') {
          stg.innerHTML = '';
          window.lottie.loadAnimation({ container: stg, renderer: 'svg', loop: true, autoplay: true, animationData: res.lottie });
          if (stTxt) stTxt.textContent = `✅ Playing Lottie JSON: ${cand}`;
          played = true;
          break;
        }
      } else if (res && res.error) {
        lastErr = res.error;
      }
    }
    if (!played && stTxt) {
      stTxt.textContent = lottieUrl
        ? `⚠️ ${lastErr || 'Could not load animation'} (Falling back to built-in Chai Pour)`
        : '☕ Built-in DAILY2KART Chai Pour Animation (No file in assets/ yet)';
    }
  };

  window.saveBuyerThemeStudioSettings = async function () {
    const buyer_theme = {
      headerColor: document.getElementById('theme-color-header')?.value || '#24120a',
      primaryColor: document.getElementById('theme-color-primary')?.value || '#d97706',
      accentColor: document.getElementById('theme-color-accent')?.value || '#f59e0b',
      bgColor: document.getElementById('theme-color-bg')?.value || '#fffdf7'
    };
    const buyer_loader = {
      enabled: Boolean(document.getElementById('theme-lottie-enabled')?.checked),
      lottieUrl: (document.getElementById('theme-lottie-url')?.value || '').trim(),
      loadingText: (document.getElementById('theme-lottie-text')?.value || 'Brewing DAILY2KART...').trim()
    };
    const res = await API.pushMutation('saveSettings', { settings: { buyer_theme, buyer_loader } });
    if (res && res.ok === false && res.error) { showToast(res.error, 'error'); return; }
    showSuccessOkPopup('Successful ✔', 'Buyer Theme Studio & Lottie Loading settings synced live!');
  };

  function getWhatsappSlipConfig() {
    const st = API.getState();
    const raw = (st.settings && st.settings.whatsapp_slip_config) || {};
    return {
      enabled: raw.enabled !== false,
      triggerMode: raw.triggerMode === 'direct' ? 'direct' : 'popup',
      countryCode: String(raw.countryCode || '91').replace(/\D/g, '') || '91',
      allowBlankPhone: raw.allowBlankPhone !== false,
      language: raw.language || 'Hinglish',
      attachDrivePdf: raw.attachDrivePdf !== false,
      footerNote: raw.footerNote || 'Dhanyawad — DAILY2KART'
    };
  }

  function populateWhatsappAlertsInputs(st) {
    const wa = getWhatsappSlipConfig();
    const gm = (st.settings && st.settings.gmail_alerts_config) || { newOnlineOrder: true, counterBillPdf: false, deliveredPdfReceipt: true };
    const tg = (st.settings && st.settings.telegram_config) || { enabled: false, botToken: '', chatId: '', alertNewOrder: true, alertCodDeposit: true };

    const setVal = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.checked = Boolean(v); };

    setChk('wa-slip-enabled', wa.enabled);
    setVal('wa-slip-trigger-mode', wa.triggerMode);
    setVal('wa-slip-lang', wa.language);
    setVal('wa-slip-cc', wa.countryCode);
    setVal('wa-slip-footer', wa.footerNote);
    setChk('wa-slip-pdf-enabled', wa.attachDrivePdf);
    setChk('wa-slip-allow-blank', wa.allowBlankPhone);

    setChk('gmail-alert-new-order', gm.newOnlineOrder !== false);
    setChk('gmail-alert-counter-pdf', Boolean(gm.counterBillPdf));
    setChk('gmail-alert-delivered-pdf', gm.deliveredPdfReceipt !== false);

    setChk('tg-alert-enabled', Boolean(tg.enabled));
    setVal('tg-bot-token', tg.botToken || '');
    setVal('tg-chat-id', tg.chatId || '');
    setChk('tg-alert-new-order', tg.alertNewOrder !== false);
    setChk('tg-alert-cod', tg.alertCodDeposit !== false);
  }

  window.saveWhatsappAndAlertsSettings = async function () {
    const whatsapp_slip_config = {
      enabled: Boolean(document.getElementById('wa-slip-enabled')?.checked),
      triggerMode: document.getElementById('wa-slip-trigger-mode')?.value || 'popup',
      language: document.getElementById('wa-slip-lang')?.value || 'Hinglish',
      countryCode: String(document.getElementById('wa-slip-cc')?.value || '91').replace(/\D/g, '') || '91',
      footerNote: (document.getElementById('wa-slip-footer')?.value || 'Dhanyawad — DAILY2KART').trim(),
      attachDrivePdf: Boolean(document.getElementById('wa-slip-pdf-enabled')?.checked),
      allowBlankPhone: Boolean(document.getElementById('wa-slip-allow-blank')?.checked)
    };
    const gmail_alerts_config = {
      newOnlineOrder: Boolean(document.getElementById('gmail-alert-new-order')?.checked),
      counterBillPdf: Boolean(document.getElementById('gmail-alert-counter-pdf')?.checked),
      deliveredPdfReceipt: Boolean(document.getElementById('gmail-alert-delivered-pdf')?.checked)
    };
    const telegram_config = {
      enabled: Boolean(document.getElementById('tg-alert-enabled')?.checked),
      botToken: (document.getElementById('tg-bot-token')?.value || '').trim(),
      chatId: (document.getElementById('tg-chat-id')?.value || '').trim(),
      alertNewOrder: Boolean(document.getElementById('tg-alert-new-order')?.checked),
      alertCodDeposit: Boolean(document.getElementById('tg-alert-cod')?.checked)
    };
    const res = await API.pushMutation('saveSettings', {
      settings: { whatsapp_slip_config, gmail_alerts_config, telegram_config }
    });
    if (res && res.ok === false && res.error) { showToast(res.error, 'error'); return; }
    showSuccessOkPopup('Successful ✔', 'WhatsApp Slip, Gmail Quota Guard & Telegram Alerts saved!');
  };

  window.testTelegramAlertAction = async function () {
    await saveWhatsappAndAlertsSettings();
    const res = await API.pushMutation('testTelegramAlert', {});
    if (res && res.ok) showToast('✅ Telegram test alert sent!', 'success');
    else showToast('Telegram test failed: ' + ((res && res.error) || 'Check Bot Token & Chat ID'), 'error');
  };

  function buildWhatsAppSlipText(order, pdfUrl, cfg) {
    const cafeName = API.getState().settings?.header_cms?.cafeName || 'DAILY2KART';
    const itemsLines = (order.items || []).map(i => `• ${i.qty}× ${i.name} — ₹${(Number(i.price) * Number(i.qty)).toFixed(2)}`).join('\n');
    const tot = Number(order.totalAmount || 0).toFixed(2);
    const lang = cfg.language || 'Hinglish';

    let headerLine = `*${cafeName}* — Order Bill`;
    let greetLine = `Token *#${order.token}* (${order.id})`;
    let totalLabel = `Grand Total (${order.paymentMethod})`;
    let pdfLabel = '📄 PDF Bill Download:';

    if (lang === 'Hindi') {
      headerLine = `*${cafeName}* — बिल रसीद`;
      greetLine = `टोकन *#${order.token}* (${order.id}) • ग्राहक: ${order.buyerName || 'ग्राहक'}`;
      totalLabel = `कुल राशि (${order.paymentMethod})`;
      pdfLabel = '📄 PDF बिल डाउनलोड करें:';
    } else if (lang === 'Hinglish') {
      headerLine = `*${cafeName}* — Digital Bill`;
      greetLine = `Namaste ${order.buyerName || 'Ji'}! Aapka Token *#${order.token}* (${order.id})`;
      totalLabel = `Total Amount (${order.paymentMethod})`;
      pdfLabel = '📄 PDF Bill Download:';
    } else {
      greetLine = `Hello ${order.buyerName || 'Customer'}, Token *#${order.token}* (${order.id})`;
    }

    return [
      headerLine,
      greetLine,
      `Date: ${order.date || ''} ${order.time || ''} | Mode: ${order.mode || 'Dine-In'}`,
      '--------------------',
      itemsLines,
      '--------------------',
      `*${totalLabel}: ₹${tot}*`,
      pdfUrl ? `\n${pdfLabel}\n${pdfUrl}` : '',
      cfg.footerNote ? `\n${cfg.footerNote}` : ''
    ].filter(Boolean).join('\n');
  }

  async function dispatchOrderToWhatsApp(order, existingWin = null) {
    if (!order) return;
    const cfg = getWhatsappSlipConfig();
    const digits10 = String(order.buyerPhone || '').replace(/\D/g, '').slice(-10);
    if (digits10.length !== 10 && !cfg.allowBlankPhone) {
      if (existingWin) try { existingWin.close(); } catch (_) {}
      showToast('Customer 10-digit phone number missing — WhatsApp slip skipped', 'info');
      return;
    }

    // Open blank window synchronously if caller didn't pre-open it (0% popup blocker!)
    const targetWin = existingWin || window.open('about:blank', '_blank');
    if (targetWin && !existingWin) {
      try { targetWin.document.write('<div style="font-family:sans-serif;padding:24px;text-align:center;"><h3>Generating PDF &amp; Opening WhatsApp...</h3></div>'); } catch (_) {}
    }

    let pdfUrl = orderPdfLinkCache[order.id] || '';
    if (cfg.attachDrivePdf && !pdfUrl && API.hasCloudEndpoint()) {
      try {
        const pdfRes = await API.pushMutation('generateOrderBillPdf', { orderId: order.id, order });
        if (pdfRes && pdfRes.result && pdfRes.result.pdfUrl) {
          pdfUrl = pdfRes.result.pdfUrl;
          orderPdfLinkCache[order.id] = pdfUrl;
        }
      } catch (_) {}
    }

    const msg = buildWhatsAppSlipText(order, pdfUrl, cfg);
    const waBase = digits10.length === 10
      ? `https://wa.me/${cfg.countryCode}${digits10}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;

    if (targetWin) {
      targetWin.location.href = waBase;
    } else {
      window.open(waBase, '_blank', 'noopener');
    }
  }

  window.sendActiveReceiptToWhatsApp = function () {
    if (!activeReceiptOrderForWa) { showToast('No active bill selected', 'error'); return; }
    dispatchOrderToWhatsApp(activeReceiptOrderForWa, null);
  };

  window.sendOrderSlipToWhatsAppById = function (orderId) {
    const order = (API.getState().orders || []).find(o => String(o.id) === String(orderId));
    if (!order) { showToast('Order not found', 'error'); return; }
    dispatchOrderToWhatsApp(order, null);
  };


  // ==========================================================================
  // V6.20.98: BUYER WALLET MANAGER, LDG-15 RECONCILIATION, REFUND & DEEP-LINKS
  // ==========================================================================
  window.copyStorefrontDeepLink = async function (paramType, idVal, labelText) {
    const base = window.location.origin || 'https://daily2kart.online';
    const url = `${base}/?${encodeURIComponent(paramType)}=${encodeURIComponent(idVal)}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`🔗 Link copied for ${labelText || idVal}: ${url}`, 'success');
    } catch (_) {
      prompt('Copy shareable link:', url);
    }
  };

  window.shareCatalogItemToWhatsApp = function (itemId) {
    const st = API.getState();
    const item = (st.items || []).find(i => String(i.id) === String(itemId));
    if (!item) { showToast('Item not found', 'error'); return; }
    if (item.stock === 'sold_out') {
      if (!confirm(`⚠️ "${item.name}" is currently marked SOLD OUT.\n\nDo you still want to share it on WhatsApp?`)) return;
    }
    const base = window.location.origin || 'https://daily2kart.online';
    const url = `${base}/?item=${encodeURIComponent(item.id)}`;
    const cafeName = (st.settings && st.settings.header_cms && st.settings.header_cms.cafeName) || 'DAILY2KART';
    const variants = Array.isArray(item.variants) ? item.variants.filter(v => v && v.stock !== 'sold_out') : [];
    let priceLabel = `₹${Number(item.price || 0)}`;
    if (variants.length > 0) {
      const prices = [Number(item.price || 0), ...variants.map(v => Number(v.price || 0))].filter(p => p > 0);
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      priceLabel = minP === maxP ? `₹${minP}` : `₹${minP} – ₹${maxP}`;
    }
    const descLine = String(item.desc || '').trim();
    const msg = [
      `🍽️ *${item.name}* — *${priceLabel}*`,
      descLine ? descLine : '',
      `✨ ${cafeName} par abhi 1-tap mein order karein:`,
      url
    ].filter(Boolean).join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };

  function computeWalletReconciliationSnapshot() {
    const st = API.getState();
    const buyers = Array.isArray(st.buyers) ? st.buyers : [];
    const buyersSum = Number(buyers.reduce((s, b) => s + Number(b.current_balance || 0), 0).toFixed(2));
    const entries = Array.isArray(st.accountingEntries) ? st.accountingEntries : [];
    const ldg15 = (st.ledgers || []).find(l => String(l.id || '').trim() === 'LDG-15');
    let ldg15Bal = ldg15 ? Number(ldg15.openingBalance || 0) : 0;
    entries.forEach(e => {
      if (String(e.ledgerId || '').trim() !== 'LDG-15') return;
      const amt = Number(e.amount || 0);
      ldg15Bal += (String(e.entrySide || '').trim() === 'Cr' ? amt : -amt);
    });
    ldg15Bal = Number(ldg15Bal.toFixed(2));
    const diff = Number(Math.abs(buyersSum - ldg15Bal).toFixed(2));
    return {
      buyersCount: buyers.length,
      activeCount: buyers.filter(b => Number(b.current_balance || 0) > 0).length,
      buyersSum,
      ldg15Bal,
      diff,
      matched: diff <= 0.01
    };
  }

  function renderWalletReconciliationStrip() {
    const strip = document.getElementById('acc-wallet-recon-strip');
    if (!strip) return;
    const r = computeWalletReconciliationSnapshot();
    strip.className = r.matched
      ? 'bg-emerald-50/70 rounded-2xl border border-emerald-200 px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs'
      : 'bg-rose-50 rounded-2xl border border-rose-300 px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs';
    strip.innerHTML = `
      <div class="flex items-center gap-2 flex-wrap">
        <span class="font-extrabold ${r.matched ? 'text-emerald-950' : 'text-rose-900'}">💰 Daily Wallet Reconciliation (LDG-15):</span>
        <span class="font-mono font-bold text-stone-800">Sum(Buyers) ₹${r.buyersSum.toFixed(2)} vs LDG-15 Cr ₹${r.ldg15Bal.toFixed(2)}</span>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${r.matched ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">
          ${r.matched ? '✅ Matched' : `⚠️ Diff ₹${r.diff.toFixed(2)}`}
        </span>
      </div>
      <button type="button" onclick="openBuyerWalletsManagerModal()" class="px-3 py-1 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-extrabold">
        Manage Wallets &amp; Cashback →
      </button>
    `;
  }

  window.toggleJournalWalletBuyerPicker = function () {
    const ldgSel = document.getElementById('acc-entry-ledger');
    const modeSel = document.getElementById('acc-entry-mode');
    const entryType = document.getElementById('acc-entry-type')?.value || 'expense_dr';
    const wrap = document.getElementById('acc-entry-wallet-buyer-wrap');
    const buyerSel = document.getElementById('acc-entry-wallet-buyer');
    if (!wrap || !buyerSel) return;
    const isLdg15 = (ldgSel && String(ldgSel.value || '').trim() === 'LDG-15') ||
      (entryType === 'journal_jv' && modeSel && String(modeSel.value || '').trim() === 'LDG-15');
    wrap.classList.toggle('hidden', !isLdg15);
    if (isLdg15) {
      const prev = buyerSel.value;
      const buyers = (API.getState().buyers || []).slice().sort((a, b) => Number(b.current_balance || 0) - Number(a.current_balance || 0));
      buyerSel.innerHTML = `<option value="">-- Select Buyer Wallet (Mandatory) --</option>` +
        buyers.map(b => `<option value="${API.escapeHTML(String(b.buyerId))}">${API.escapeHTML(b.name || 'Buyer')} (${API.escapeHTML(b.phone || '')}) — Bal: ₹${Number(b.current_balance || 0).toFixed(2)}</option>`).join('');
      if (prev && buyers.some(b => String(b.buyerId) === prev)) buyerSel.value = prev;
    }
  };

  window.openBuyerWalletSubLedgerReport = function (buyerId) {
    closeModal('modal-buyer-wallets');
    openMultiLedgerReportModal();
    const sel = document.getElementById('mlr-ledger-select');
    if (sel) {
      const targetVal = 'wlt:' + String(buyerId || '').trim();
      if (Array.from(sel.options).some(o => o.value === targetVal)) {
        sel.value = targetVal;
        renderMultiLedgerReportView();
      }
    }
  };

  window.openBuyerWalletsManagerModal = function () {
    renderBuyerWalletsManagerModal();
    openModal('modal-buyer-wallets');
  };

  window.renderBuyerWalletsManagerModal = function () {
    const st = API.getState();
    const buyers = Array.isArray(st.buyers) ? [...st.buyers] : [];
    buyers.sort((a, b) => Number(b.current_balance || 0) - Number(a.current_balance || 0));

    const r = computeWalletReconciliationSnapshot();
    const banner = document.getElementById('wlt-mgr-recon-banner');
    if (banner) {
      banner.className = r.matched
        ? 'p-3 rounded-2xl border border-emerald-300 bg-emerald-50 text-emerald-950 text-xs font-extrabold flex flex-wrap items-center justify-between gap-2'
        : 'p-3 rounded-2xl border border-rose-300 bg-rose-50 text-rose-900 text-xs font-extrabold flex flex-wrap items-center justify-between gap-2';
      banner.innerHTML = `
        <span>${r.matched ? '✅ RECONCILED' : '⚠️ MISMATCH ALERT'}: Sum(Buyers!current_balance) = ₹${r.buyersSum.toFixed(2)} | LDG-15 Closing Cr. = ₹${r.ldg15Bal.toFixed(2)}</span>
        <span class="font-mono text-[11px]">${r.activeCount} funded / ${r.buyersCount} total wallets</span>
      `;
    }

    const cbkSel = document.getElementById('wlt-cbk-buyer');
    if (cbkSel) {
      const prev = cbkSel.value;
      cbkSel.innerHTML = `<option value="">-- Select Buyer --</option>` +
        buyers.map(b => `<option value="${API.escapeHTML(String(b.buyerId))}">${API.escapeHTML(b.name || 'Buyer')} (${API.escapeHTML(b.phone || '')}) • ₹${Number(b.current_balance || 0).toFixed(0)}</option>`).join('');
      if (prev && buyers.some(b => String(b.buyerId) === prev)) cbkSel.value = prev;
    }

    const q = String(document.getElementById('wlt-mgr-search')?.value || '').trim().toLowerCase();
    const filtered = buyers.filter(b => {
      if (!q) return true;
      return `${b.name || ''} ${b.phone || ''} ${b.buyerId || ''} ${b.wallet_id || ''}`.toLowerCase().includes(q);
    });

    const tbody = document.getElementById('wlt-mgr-tbody');
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-stone-400">No buyer wallets found.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(b => {
      const isFrozen = String(b.acstatus || 'ACTIVE').toUpperCase() === 'FROZEN';
      return `
        <tr class="hover:bg-stone-50">
          <td class="py-2 px-3">
            <div class="font-extrabold text-stone-900">${API.escapeHTML(b.name || 'Buyer')}</div>
            <div class="text-[10px] font-mono text-stone-500">${API.escapeHTML(b.wallet_id || ('WLT-' + (b.phone || '')))} • ${API.escapeHTML(b.phone || '')}</div>
          </td>
          <td class="py-2 px-3 text-right font-mono font-bold text-stone-800">₹${Number(b.main_balance || 0).toFixed(2)}</td>
          <td class="py-2 px-3 text-right font-mono font-bold text-amber-800">₹${Number(b.promo_balance || 0).toFixed(2)}</td>
          <td class="py-2 px-3 text-right font-mono font-extrabold text-emerald-800">₹${Number(b.current_balance || 0).toFixed(2)}</td>
          <td class="py-2 px-3 text-center">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isFrozen ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}">${isFrozen ? 'FROZEN' : 'ACTIVE'}</span>
          </td>
          <td class="py-2 px-3 text-right whitespace-nowrap space-x-1">
            <button type="button" onclick="openBuyerWalletSubLedgerReport('${API.escapeHTML(String(b.buyerId))}')" class="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-[10px] font-bold">📜 Passbook</button>
            <button type="button" onclick="toggleBuyerWalletStatusAction('${API.escapeHTML(String(b.buyerId))}', '${isFrozen ? 'ACTIVE' : 'FROZEN'}')" class="px-2 py-1 rounded-lg ${isFrozen ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'} border text-[10px] font-bold">${isFrozen ? '🔓 Unfreeze' : '❄️ Freeze'}</button>
          </td>
        </tr>
      `;
    }).join('');
  };

  window.submitIssueWalletCashback = async function () {
    const buyerId = String(document.getElementById('wlt-cbk-buyer')?.value || '').trim();
    const amount = Number(document.getElementById('wlt-cbk-amount')?.value || 0);
    const expiryDays = Math.max(1, Number(document.getElementById('wlt-cbk-days')?.value || 30));
    const note = String(document.getElementById('wlt-cbk-note')?.value || 'Promotional Cashback').trim();
    if (!buyerId || amount <= 0) {
      showToast('Select a Buyer and enter a positive cashback amount', 'error');
      return;
    }
    const res = await API.pushMutation('issueWalletCashback', { buyerId, amount, expiryDays, note });
    if (!res || res.ok === false) {
      showToast((res && res.error) || 'Failed to issue cashback', 'error');
      return;
    }
    document.getElementById('wlt-cbk-amount').value = '';
    document.getElementById('wlt-cbk-note').value = '';
    await API.pullFromCloud('syncAdmin');
    renderBuyerWalletsManagerModal();
    renderAccountingModule();
    showSuccessOkPopup('Cashback Credited ✔', `Credited ₹${amount.toFixed(2)} Promo Cashback (${expiryDays}d validity) & posted Dr. LDG-16 / Cr. LDG-15!`);
  };

  window.toggleBuyerWalletStatusAction = async function (buyerId, nextStatus) {
    if (!confirm(`Change wallet ${buyerId} status to ${nextStatus}?`)) return;
    const res = await API.pushMutation('toggleBuyerWalletStatus', { buyerId, status: nextStatus });
    if (!res || res.ok === false) {
      showToast((res && res.error) || 'Status update failed', 'error');
      return;
    }
    await API.pullFromCloud('syncAdmin');
    renderBuyerWalletsManagerModal();
    renderAccountingModule();
    showToast(`Wallet ${buyerId} marked ${nextStatus}`, 'success');
  };

  window.runExpireWalletCashbackAction = async function () {
    const res = await API.pushMutation('expireWalletCashbackNow', {});
    if (!res || res.ok === false) {
      showToast((res && res.error) || 'Expiry run failed', 'error');
      return;
    }
    const r = (res && res.result) || {};
    await API.pullFromCloud('syncAdmin');
    renderBuyerWalletsManagerModal();
    renderAccountingModule();
    showSuccessOkPopup('Promo Expiry Checked ✔', `Expired ${r.expiredCount || 0} overdue promo credit(s) totaling ₹${Number(r.expiredAmount || 0).toFixed(2)} (Dr. LDG-15 / Cr. LDG-16).`);
  };

  window.refundOrderToWalletAction = async function (orderId) {
    const ord = (API.getState().orders || []).find(o => String(o.id) === String(orderId));
    if (!ord) return;
    const defaultAmt = Number(ord.totalAmount || 0).toFixed(2);
    const reason = prompt(`Refund Order #${ord.token} (₹${defaultAmt}) to Buyer Wallet (${ord.buyerName || ord.buyerPhone})?\n\nEnter refund reason:`, 'Order Cancelled / Returned — Refunded to Wallet');
    if (reason === null) return;
    const res = await API.pushMutation('refundOrderToWallet', { orderId, reason });
    if (!res || res.ok === false) {
      showToast((res && res.error) || 'Wallet refund failed', 'error');
      return;
    }
    const r = (res && res.result) || {};
    await API.pullFromCloud('syncAdmin');
    renderAllModules();
    showSuccessOkPopup('Refunded to Wallet ✔', `Credited ₹${Number(r.refundedAmount || defaultAmt).toFixed(2)} to ${ord.buyerName || ord.buyerPhone}'s Main Wallet (${r.voucherNo || 'LDG-15 Cr.'})!`);
  };


  // Audit-Level Bug Fix (V6.20.98): Expose inline-referenced admin filter/search renderers to window
  window.renderAccountingModule = renderAccountingModule;
  window.renderCatalogItems = renderCatalogItems;
  window.renderHrmModule = renderHrmModule;
  window.renderInhouseCart = renderInhouseCart;
  window.renderInhouseCatalog = renderInhouseCatalog;
  window.renderReportsModule = renderReportsModule;

  window.addEventListener('DOMContentLoaded', () => {
    try {
      const mParam = new URLSearchParams(window.location.search || '').get('mod');
      const allowedMods = ['dashboard', 'inhouse', 'orders', 'catalog', 'reports', 'settings', 'accounting', 'inventory', 'cashclosing', 'support', 'hrm'];
      if (mParam && allowedMods.includes(mParam)) currentModule = mParam;
    } catch (_) {}
    updateSoundButtonUI();
    const activeAdmin = getActiveAdmin();
    if (activeAdmin && API.getAuthToken('admin')) {
      document.getElementById('admin-lock-screen').classList.add('hidden');
      applyAdminRolePermissions(activeAdmin);
      resetAdminInactivityTimer();
    } else if (activeAdmin) {
      sessionStorage.removeItem(K.ACTIVE_ADMIN_SESSION);
    }

    API.startAutoSync({
      role: 'syncAdmin',
      intervalMs: CFG.ADMIN_SYNC_INTERVAL_MS,
      onUpdate: (_state, meta) => {
        if (meta && meta.source === 'auth_required') {
          lockAdminPortal();
          return;
        }
        if (meta && meta.hasNewPendingOrder) {
          playOrderBell();
          showToast('🔔 New Online Order arrived!', 'success');
        }
        if (typeof window.checkNewSupportTicketAlert === 'function' && window.checkNewSupportTicketAlert()) {
          playOrderBell();
          showToast('🎧 New Support Ticket / Buyer Reply arrived!', 'info');
        }
        renderAllModules();
      },
      onStatusChange: handleSyncStatusChange
    });
  });
})();
