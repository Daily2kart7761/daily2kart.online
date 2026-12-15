/**
 * ============================================================================
 * modules/staff/staff.js — DEDICATED STAFF ATTENDANCE & GPS PORTAL (/staff) (V6.20.70)
 * ============================================================================
 */
(function () {
  const CFG = window.POS_CONFIG || {};
  const K = CFG.STORAGE_KEYS || {};
  const API = window.POS_API;

  let portalMode = 'self';
  let latestGps = { lat: '', lng: '', accuracy: '', gpsLink: '', address: '', routeName: '' };

  function getPositionOnce(opts) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation not supported'));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, opts);
    });
  }

  function refineHighAccuracyPosition(timeoutMs = 7000) {
    return new Promise((resolve) => {
      if (!navigator.geolocation || typeof navigator.geolocation.watchPosition !== 'function') {
        resolve(null);
        return;
      }
      let bestPos = null;
      let done = false;
      let watchId = null;

      const finish = () => {
        if (done) return;
        done = true;
        if (watchId !== null) {
          try { navigator.geolocation.clearWatch(watchId); } catch (_) {}
        }
        resolve(bestPos);
      };

      const timer = setTimeout(finish, timeoutMs);

      try {
        watchId = navigator.geolocation.watchPosition(
          pos => {
            if (!pos || !pos.coords) return;
            const acc = Number(pos.coords.accuracy || 999999);
            const bestAcc = bestPos && bestPos.coords ? Number(bestPos.coords.accuracy || 999999) : 999999;
            if (!bestPos || acc <= bestAcc) {
              bestPos = pos;
            }
            // If accuracy is <= 20m, we already have a crisp GPS pin
            if (acc > 0 && acc <= 20) {
              clearTimeout(timer);
              finish();
            }
          },
          () => {
            clearTimeout(timer);
            finish();
          },
          { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs }
        );
      } catch (_) {
        clearTimeout(timer);
        finish();
      }
    });
  }

  async function reverseGeocodeStaffPin(lat, lng) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
      const res = await fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
      if (!res.ok) return { address: '', routeName: '' };
      const data = await res.json();
      const a = (data && data.address) || {};
      const locality = a.suburb || a.neighbourhood || a.village || a.hamlet || a.residential || a.quarter || '';
      const road = a.road || a.pedestrian || a.footway || '';
      const city = a.city || a.town || a.municipality || a.city_district || a.county || '';
      const pin = a.postcode || '';
      const parts = Array.from(new Set([road, locality, city, pin].map(x => String(x || '').trim()).filter(Boolean)));
      const routeParts = [locality || road || city, pin ? `PIN ${pin}` : ''].filter(Boolean);
      return {
        address: parts.join(', ') || String(data.display_name || '').trim(),
        routeName: routeParts.join(' • ')
      };
    } catch (_) {
      return { address: '', routeName: '' };
    }
  }

  async function acquireAccurateStaffGpsPin(showFeedback = true) {
    const stEl = document.getElementById('stf-gps-status');
    const linkEl = document.getElementById('stf-gps-map-link');
    const btn = document.getElementById('btn-capture-staff-gps');

    if (!navigator.geolocation) {
      if (stEl) stEl.textContent = '⚠️ GPS not supported in this browser — attendance will be logged as Manual.';
      return latestGps;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Locking Accurate GPS Pin...';
    }
    if (showFeedback && stEl) {
      stEl.textContent = '📡 Locking high-accuracy Google GPS pin...';
    }

    try {
      let bestPos = null;
      try {
        bestPos = await getPositionOnce({ enableHighAccuracy: true, timeout: 6000, maximumAge: 0 });
      } catch (err1) {
        if (err1 && err1.code === 1) {
          throw err1;
        }
      }

      const refined = await refineHighAccuracyPosition(5500);
      if (refined && refined.coords) {
        const curAcc = bestPos && bestPos.coords ? Number(bestPos.coords.accuracy || 999999) : 999999;
        const refAcc = Number(refined.coords.accuracy || 999999);
        if (!bestPos || refAcc <= curAcc) bestPos = refined;
      }

      if (!bestPos || !bestPos.coords) {
        try {
          bestPos = await getPositionOnce({ enableHighAccuracy: false, timeout: 8000, maximumAge: 30000 });
        } catch (_) {}
      }

      if (!bestPos || !bestPos.coords) {
        throw new Error('GPS position unavailable');
      }

      const lat = Number(bestPos.coords.latitude).toFixed(6);
      const lng = Number(bestPos.coords.longitude).toFixed(6);
      const acc = Math.max(1, Math.round(Number(bestPos.coords.accuracy || 0)));
      const gpsLink = `https://www.google.com/maps?q=${lat},${lng}`;
      const geo = await reverseGeocodeStaffPin(lat, lng);

      latestGps = {
        lat,
        lng,
        accuracy: acc,
        gpsLink,
        address: geo.address || '',
        routeName: geo.routeName || ''
      };

      if (stEl) {
        const accBadge = acc <= 30 ? '🎯 High-Accuracy Pin' : `📍 Pin (±${acc}m)`;
        stEl.innerHTML = `✅ ${accBadge}: <strong>${lat}, ${lng}</strong> (±${acc}m)${geo.address ? ` • <span class="text-stone-700">${API.escapeHTML(geo.address)}</span>` : ''}`;
      }
      if (linkEl) {
        linkEl.href = gpsLink;
        linkEl.classList.remove('hidden');
      }
      if (btn) {
        btn.disabled = false;
        btn.textContent = '📡 Refresh GPS Pin';
      }
      if (showFeedback) {
        showToast(`Accurate Google GPS Pin captured (±${acc}m)!`, 'success');
      }
      return latestGps;
    } catch (err) {
      const msg = (err && err.code === 1)
        ? '⚠️ Location permission denied — enable browser/device Location for exact GPS Pin.'
        : '⚠️ Could not get GPS lock — attendance can still be marked (logged as Manual).';
      if (stEl) stEl.textContent = msg;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '📡 Retry GPS Pin';
      }
      if (showFeedback) {
        showToast(msg, 'error');
      }
      return latestGps;
    }
  }

  function showToast(msg, type = 'info') {
    const c = document.getElementById('toast-container');
    if (!c) return;
    const el = document.createElement('div');
    const cls = type === 'success' ? 'bg-stone-900 text-white border-emerald-500/50' :
                type === 'error' ? 'bg-rose-700 text-white border-rose-400' :
                'bg-stone-800 text-white border-stone-600';
    el.className = `pointer-events-auto rounded-2xl border px-4 py-3 shadow-xl text-xs font-bold ${cls}`;
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 3000);
  }

  window.forceStaffPortalSync = async function () {
    await API.pullFromCloud('syncStaff');
    renderStaffPortal();
    showToast('✅ Staff attendance synced!', 'success');
  };

  window.switchStaffPortalMode = function (mode) {
    portalMode = mode === 'all' ? 'all' : 'self';
    document.getElementById('stf-panel-self')?.classList.toggle('hidden', portalMode !== 'self');
    document.getElementById('stf-panel-all')?.classList.toggle('hidden', portalMode !== 'all');
    document.getElementById('stf-tab-self').className = portalMode === 'self'
      ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white'
      : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    document.getElementById('stf-tab-all').className = portalMode === 'all'
      ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white'
      : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    renderStaffPortal();
  };

  window.captureStaffGpsLocation = function () {
    return acquireAccurateStaffGpsPin(true);
  };

  window.submitSelfStaffAttendance = async function (statusCode) {
    const st = API.getState();
    const staffId = document.getElementById('stf-self-select')?.value || '';
    const pin = String(document.getElementById('stf-self-pin')?.value || '').trim();
    const note = String(document.getElementById('stf-self-note')?.value || '').trim();
    const dateStr = document.getElementById('stf-att-date')?.value || API.getLocalISODate(0);

    const staff = (st.staffMembers || []).find(s => String(s.id) === String(staffId));
    if (!staff) { showToast('Select a staff member first', 'error'); return; }
    if (String(staff.pin || '').trim() !== pin) {
      showToast('Invalid 4-digit Staff PIN', 'error');
      return;
    }

    if (!latestGps.lat || !latestGps.lng) {
      await acquireAccurateStaffGpsPin(false);
    }

    const existingDup = (st.staffAttendance || []).find(a => String(a.staffId) === String(staff.id) && String(a.date) === String(dateStr));
    if (existingDup && !confirm(`Attendance for ${staff.name} on ${dateStr} is already marked as "${existingDup.status}". Update to "${statusCode}"?`)) {
      return;
    }

    await API.pushMutation('markStaffAttendance', {
      attendance: {
        date: dateStr,
        staffId: staff.id,
        staffName: staff.name,
        status: statusCode,
        lat: latestGps.lat,
        lng: latestGps.lng,
        accuracy: latestGps.accuracy,
        gpsLink: latestGps.gpsLink,
        markedBy: 'Staff PIN Portal',
        note: note || latestGps.address || ''
      }
    });
    if (document.getElementById('stf-self-pin')) document.getElementById('stf-self-pin').value = '';
    if (document.getElementById('stf-self-note')) document.getElementById('stf-self-note').value = '';
    renderStaffPortal();
    showToast(`Attendance marked: ${staff.name} → ${statusCode}${latestGps.lat ? ` (${latestGps.lat}, ${latestGps.lng})` : ''}`, 'success');
  };

  window.saveAllStaffAttendanceBulk = async function () {
    const st = API.getState();
    const mgrPin = String(document.getElementById('stf-mgr-pin')?.value || '').trim();
    const dateStr = document.getElementById('stf-att-date')?.value || API.getLocalISODate(0);
    const activeAdmins = (st.admins || []).filter(a => a.active !== false && ['Owner', 'Manager'].includes(String(a.role || '').trim()));
    const validMgr = activeAdmins.some(a => String(a.pin || '').trim() === mgrPin) || mgrPin === String(CFG.DEFAULT_OWNER_PIN || '2026');
    if (!validMgr) {
      showToast('Valid Owner/Manager PIN required to bulk-save all staff attendance', 'error');
      return;
    }

    if (!latestGps.lat || !latestGps.lng) {
      await acquireAccurateStaffGpsPin(false);
    }

    const activeStaff = (st.staffMembers || []).filter(s => s.active !== false);
    const records = [];
    activeStaff.forEach(s => {
      const sel = document.getElementById(`stf-bulk-st-${s.id}`);
      const chosen = sel ? sel.value : '';
      if (chosen) {
        records.push({
          date: dateStr,
          staffId: s.id,
          staffName: s.name,
          status: chosen,
          lat: latestGps.lat,
          lng: latestGps.lng,
          accuracy: latestGps.accuracy,
          gpsLink: latestGps.gpsLink,
          markedBy: 'Manager Bulk Portal',
          note: latestGps.address || ''
        });
      }
    });

    if (!records.length) {
      showToast('Select status (P/A/PL/L) for at least one staff member', 'error');
      return;
    }

    await API.pushMutation('bulkMarkStaffAttendance', { records });
    renderStaffPortal();
    showToast(`Saved attendance for ${records.length} staff member(s)!`, 'success');
  };

  window.renderStaffPortal = function () {
    const st = API.getState();
    const brand = st.settings?.header_cms?.cafeName || 'DAILY2KART';
    const bEl = document.getElementById('staff-portal-brand');
    if (bEl) bEl.textContent = `${brand} STAFF`;

    const dateEl = document.getElementById('stf-att-date');
    if (dateEl && !dateEl.value) dateEl.value = API.getLocalISODate(0);
    const selDate = dateEl ? dateEl.value : API.getLocalISODate(0);

    const activeStaff = (st.staffMembers || []).filter(s => s.active !== false);
    const selfSel = document.getElementById('stf-self-select');
    if (selfSel && document.activeElement !== selfSel) {
      const prev = selfSel.value;
      selfSel.innerHTML = activeStaff.map(s => `<option value="${API.escapeHTML(s.id)}">${API.escapeHTML(s.name)} (${API.escapeHTML(s.role)})</option>`).join('');
      if (prev && activeStaff.some(s => String(s.id) === prev)) selfSel.value = prev;
    }

    const dayLogs = (st.staffAttendance || []).filter(a => String(a.date) === String(selDate));
    const logByStaff = Object.fromEntries(dayLogs.map(d => [String(d.staffId), d]));

    const tbody = document.getElementById('stf-all-tbody');
    if (tbody) {
      tbody.innerHTML = activeStaff.map(s => {
        const cur = logByStaff[String(s.id)];
        const curVal = cur ? cur.status : '';
        return `
          <tr>
            <td class="py-2.5 px-3 font-bold text-stone-900">${API.escapeHTML(s.name)}</td>
            <td class="py-2.5 px-3 text-stone-600">${API.escapeHTML(s.role)}</td>
            <td class="py-2.5 px-3">
              <select id="stf-bulk-st-${API.escapeHTML(s.id)}" class="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white font-bold text-xs">
                <option value="">-- Skip --</option>
                <option value="P" ${curVal === 'P' ? 'selected' : ''}>P • Present</option>
                <option value="A" ${curVal === 'A' ? 'selected' : ''}>A • Absent</option>
                <option value="PL" ${curVal === 'PL' ? 'selected' : ''}>PL • Paid Leave</option>
                <option value="L" ${curVal === 'L' ? 'selected' : ''}>L • Leave (Unpaid)</option>
              </select>
            </td>
            <td class="py-2.5 px-3 font-mono text-stone-500">${cur ? API.escapeHTML(cur.checkInTime || '') : '—'}</td>
            <td class="py-2.5 px-3">
              ${cur && cur.gpsLink
                ? `<a href="${API.escapeHTML(cur.gpsLink)}" target="_blank" rel="noopener" class="text-sky-700 font-bold underline">📍 ${API.escapeHTML(cur.locationStatus || 'Google Pin')} ↗</a>`
                : `<span class="text-stone-400">${cur ? API.escapeHTML(cur.locationStatus || 'Manual') : 'Pending'}</span>`}
            </td>
          </tr>
        `;
      }).join('');
    }

    const logList = document.getElementById('stf-today-log-list');
    if (logList) {
      logList.innerHTML = dayLogs.length
        ? dayLogs.map(l => `
            <div class="p-3 rounded-xl bg-stone-50 border border-stone-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="font-extrabold text-stone-900">${API.escapeHTML(l.staffName)}</span>
                <span class="ml-2 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-mono font-extrabold text-[10px]">${API.escapeHTML(l.status)}</span>
                <span class="text-[11px] text-stone-500 ml-1">• ${API.escapeHTML(l.checkInTime || '')}</span>
                ${l.note ? `<div class="text-[11px] text-stone-600 mt-0.5">📝 ${API.escapeHTML(l.note)}</div>` : ''}
              </div>
              <div class="text-right">
                ${l.gpsLink
                  ? `<a href="${API.escapeHTML(l.gpsLink)}" target="_blank" rel="noopener" class="text-sky-700 font-bold underline">📍 ${API.escapeHTML(l.locationStatus || 'Google Pin')} ↗</a>`
                  : `<span class="text-stone-400">${API.escapeHTML(l.locationStatus || 'Manual')}</span>`}
              </div>
            </div>
          `).join('')
        : `<div class="text-stone-400 text-center py-4">No attendance marked yet for ${API.escapeHTML(selDate)}.</div>`;
    }
  };

  window.addEventListener('DOMContentLoaded', () => {
    API.startAutoSync({
      role: 'syncStaff',
      intervalMs: CFG.ADMIN_SYNC_INTERVAL_MS || 3000,
      onUpdate: () => renderStaffPortal(),
      onStatusChange: (status, detail) => {
        const pill = document.getElementById('staff-sync-pill');
        if (!pill) return;
        if (status === 'synced') pill.textContent = '✅ Sheet Synced';
        else if (status === 'syncing') pill.textContent = '⏳ Syncing...';
        else pill.textContent = detail || 'Live';
      }
    });
    // Auto-capture high-accuracy GPS pin on load (silent fallback if blocked)
    setTimeout(() => { acquireAccurateStaffGpsPin(false); }, 350);
  });
})();
