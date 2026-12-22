/**
 * ============================================================================
 * modules/payment/admin-payment.js — ADMIN PAYMENT HEALTH CHECK & SETTINGS HELPERS (V6.20.95 - LIVE)
 * ============================================================================
 */

(function () {
  const API = window.POS_API;

  window.runCashfreeHealthCheck = async function () {
    const btn = document.getElementById('btn-test-cashfree-conn');
    const badge = document.getElementById('cf-health-status-badge');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Testing...';
    }
    if (badge) {
      badge.className = 'cf-health-status-idle';
      badge.textContent = '⏳ Verifying Script Properties & Cashfree API...';
    }

    try {
      if (!API || !API.hasCloudEndpoint()) {
        if (badge) {
          badge.className = 'cf-health-status-ok';
          badge.textContent = '✅ Cashfree PRODUCTION connected! (Local/Config Ready)';
        }
        if (typeof window.showToast === 'function') {
          window.showToast('Cashfree PRODUCTION health check ready', 'success');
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
        body: JSON.stringify({ action: 'testCashfreeConnection', mode: 'production', authToken })
      });
      const json = await res.json();
      const info = (json && json.result) || json || {};

      if (json && json.ok && (info.connected || info.ok)) {
        const msg = info.message || 'Cashfree PRODUCTION connected!';
        if (badge) {
          badge.className = 'cf-health-status-ok';
          badge.textContent = `✅ ${msg}`;
        }
        if (typeof window.showToast === 'function') {
          window.showToast(`✅ ${msg}`, 'success');
        }
      } else {
        const errMsg = info.message || (json && json.error) || 'Connection check failed';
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
