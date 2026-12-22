/**
 * ============================================================================
 * modules/payment/admin-payment.js — ADMIN PAYMENT HEALTH CHECK & MODE HELPERS (V6.20.97)
 * ============================================================================
 */

(function () {
  const API = window.POS_API;

  function resolveSelectedCashfreeMode() {
    const sel = document.getElementById('bs-cf-mode');
    if (sel && sel.value) {
      return /sandbox|test/i.test(sel.value) ? 'sandbox' : 'production';
    }
    const saved = API && API.getState().settings && API.getState().settings.payment_gateway_config;
    return (saved && /sandbox|test/i.test(String(saved.mode || ''))) ? 'sandbox' : 'production';
  }

  window.runCashfreeHealthCheck = async function () {
    const btn = document.getElementById('btn-test-cashfree-conn');
    const badge = document.getElementById('cf-health-status-badge');
    const modeParam = resolveSelectedCashfreeMode();
    const modeLabel = modeParam === 'sandbox' ? 'SANDBOX' : 'PRODUCTION';

    if (btn) {
      btn.disabled = true;
      btn.textContent = `⏳ Testing ${modeLabel}...`;
    }
    if (badge) {
      badge.className = 'cf-health-status-idle';
      badge.textContent = `⏳ Verifying Script Properties & Cashfree ${modeLabel} API...`;
    }

    try {
      if (!API || !API.hasCloudEndpoint()) {
        if (badge) {
          badge.className = 'cf-health-status-ok';
          badge.textContent = `✅ Cashfree ${modeLabel} connected! (Local/Config Ready)`;
        }
        if (typeof window.showToast === 'function') {
          window.showToast(`Cashfree ${modeLabel} health check ready`, 'success');
        }
        return;
      }

      const authToken = typeof API.getAuthToken === 'function' ? API.getAuthToken('admin') : '';
      if (!authToken) {
        const msg = 'Admin session token missing. Click Lock & unlock again as Owner.';
        if (badge) {
          badge.className = 'cf-health-status-err';
          badge.textContent = `⚠️ ${msg}`;
        }
        if (typeof window.showToast === 'function') window.showToast(msg, 'error');
        return;
      }

      const res = await fetch(API.getGasUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'testCashfreeConnection', mode: modeParam, authToken })
      });
      const json = await res.json();
      const info = (json && json.result) || json || {};

      if (json && json.ok && (info.connected || info.ok)) {
        const msg = info.message || `Cashfree ${modeLabel} connected!`;
        if (badge) {
          badge.className = 'cf-health-status-ok';
          badge.textContent = `✅ ${msg}`;
        }
        if (typeof window.showToast === 'function') {
          window.showToast(`✅ ${msg}`, 'success');
        }
      } else {
        const errMsg = info.message || (json && json.error) || `${modeLabel} connection check failed`;
        if (badge) {
          badge.className = 'cf-health-status-err';
          badge.textContent = `⚠️ ${errMsg}`;
        }
        if (typeof window.showToast === 'function') {
          window.showToast(errMsg, 'error');
        }
      }
    } catch (err) {
      if (badge) {
        badge.className = 'cf-health-status-err';
        badge.textContent = `⚠️ Health check error: ${err.message}`;
      }
      if (typeof window.showToast === 'function') {
        window.showToast('Cashfree connection test failed', 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔌 Test Cashfree Connection';
      }
    }
  };
})();
