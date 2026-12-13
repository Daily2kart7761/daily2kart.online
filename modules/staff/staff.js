(function () {
  const CFG = window.POS_CONFIG || {};
  const API = window.POS_API;

  let portalMode = 'self';
  let latestGps = { lat: '', lng: '', accuracy: '', gpsLink: '' };

  function showToast(msg, type = 'info') {
    const c = document.getElementById('toast-container');
    if (!c) return;
    const el = document.createElement('div');
    el.className = `pointer-events-auto rounded-2xl px-4 py-3 text-xs font-bold shadow-xl border ${type === 'error' ? 'bg-rose-700 text-white border-rose-400' : 'bg-stone-900 text-white border-emerald-400/50'}`;
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 3200);
  }

  window.switchStaffPortalMode = function (mode) {
    portalMode = mode === 'all' ? 'all' : 'self';
    document.getElementById('stf-panel-self').classList.toggle('hidden', portalMode !== 'self');
    document.getElementById('stf-panel-all').classList.toggle('hidden', portalMode !== 'all');
    document.getElementById('stf-tab-self').className = portalMode === 'self'
      ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white'
      : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    document.getElementById('stf-tab-all').className = portalMode === 'all'
      ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-stone-900 text-white'
      : 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:text-stone-900';
    renderStaffPortal();
  };

  window.captureStaffGpsLocation = function () {
    const stEl = document.getElementById('stf-gps-status');
    const linkEl = document.getElementById('stf-gps-map-link');
    const btn = document.getElementById('btn-capture-staff-gps');
    if (!navigator.geolocation) {
      if (stEl) stEl.textContent = 'GPS not supported in this browser — attendance will be logged as Manual.';
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Locating...'; }
    navigator.geolocation.getCurrentPosition(
      pos => {
        const lat = Number(pos.coords.latitude).toFixed(6);
        const lng = Number(pos.coords.longitude).toFixed(6);
        const acc = Math.round(Number(pos.coords.accuracy || 0));
        const gpsLink = `https://www.google.com/maps?q=${lat},${lng}`;
        latestGps = { lat, lng, accuracy: acc, gpsLink };
        if (stEl) stEl.innerHTML = `✅ Pin Captured: <strong>${lat}, ${lng}</strong> (±${acc}m)`;
        if (linkEl) { linkEl.href = gpsLink; linkEl.classList.remove('hidden'); }
        if (btn) { btn.disabled = false; btn.textContent = '📡 Refresh GPS Pin'; }
        showToast('Google Pin-Point Location captured!', 'success');
      },
      () => {
        if (stEl) stEl.textContent = '⚠️ GPS permission blocked/unavailable — attendance can still be marked (logged as Manual).';
        if (btn) { btn.disabled = false; btn.textContent = '📡 Retry GPS Pin'; }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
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
        markedBy: `${staff.name} (/staff)`,
        note
      }
    });

    document.getElementById('stf-self-pin').value = '';
    document.getElementById('stf-self-note').value = '';
    renderStaffPortal();
    showToast(`✅ Attendance marked: ${staff.name} → ${statusCode}`, 'success');
  };

  window.saveAllStaffAttendanceBulk = async function () {
    const st = API.getState();
    const mgrPin = String(document.getElementById('stf-mgr-pin')?.value || '').trim();
    const validAdmin = (st.admins || []).some(a => a.active !== false && String(a.pin).trim() === mgrPin) || mgrPin === String(CFG.DEFAULT_OWNER_PIN || '2026');
    if (!validAdmin) {
      showToast('Enter valid Owner / Manager 4-digit PIN', 'error');
      return;
    }

    const dateStr = document.getElementById('stf-att-date')?.value || API.getLocalISODate(0);
    const activeStaff = (st.staffMembers || []).filter(s => s.active !== false);
    const records = activeStaff.map(s => {
      const sel = document.getElementById(`stf-bulk-status-${s.id}`);
      const statusVal = sel ? sel.value : 'P';
      return {
        date: dateStr,
        staffId: s.id,
        staffName: s.name,
        status: statusVal,
        lat: latestGps.lat,
        lng: latestGps.lng,
        accuracy: latestGps.accuracy,
        gpsLink: latestGps.gpsLink,
        markedBy: 'All Staff Sheet (/staff)'
      };
    });

    await API.pushMutation('bulkMarkStaffAttendance', { records });
    document.getElementById('stf-mgr-pin').value = '';
    renderStaffPortal();
    showToast(`✅ Saved All Staff Attendance (${records.length} staff)!`, 'success');
  };

  window.forceStaffPortalSync = async function () {
    await API.pullFromCloud('syncAll');
    renderStaffPortal();
    showToast('✅ Synced with Google Sheet!', 'success');
  };

  window.renderStaffPortal = function () {
    const st = API.getState();
    const dateEl = document.getElementById('stf-att-date');
    if (dateEl && !dateEl.value) dateEl.value = API.getLocalISODate(0);
    const dateStr = dateEl ? dateEl.value : API.getLocalISODate(0);

    const activeStaff = (st.staffMembers || []).filter(s => s.active !== false);
    const selfSel = document.getElementById('stf-self-select');
    if (selfSel) {
      const prev = selfSel.value;
      selfSel.innerHTML = activeStaff.map(s => `<option value="${API.escapeHTML(s.id)}">${API.escapeHTML(s.name)} (${API.escapeHTML(s.role)})</option>`).join('');
      if (prev && activeStaff.some(s => String(s.id) === prev)) selfSel.value = prev;
    }

    const dayLogs = (st.staffAttendance || []).filter(a => String(a.date) === String(dateStr));
    const logByStaff = Object.fromEntries(dayLogs.map(l => [String(l.staffId), l]));

    const allTbody = document.getElementById('stf-all-tbody');
    if (allTbody) {
      allTbody.innerHTML = activeStaff.length
        ? activeStaff.map(s => {
            const existing = logByStaff[String(s.id)];
            const curSt = existing ? existing.status : 'P';
            return `
              <tr>
                <td class="py-2.5 px-3 font-bold text-stone-900">${API.escapeHTML(s.name)}<div class="text-[10px] font-mono text-stone-400">${API.escapeHTML(s.id)}</div></td>
                <td class="py-2.5 px-3">${API.escapeHTML(s.role)}</td>
                <td class="py-2.5 px-3">
                  <select id="stf-bulk-status-${API.escapeHTML(s.id)}" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-extrabold">
                    <option value="P" ${curSt === 'P' ? 'selected' : ''}>✅ P (Present)</option>
                    <option value="A" ${curSt === 'A' ? 'selected' : ''}>❌ A (Absent)</option>
                    <option value="PL" ${curSt === 'PL' ? 'selected' : ''}>🏖️ PL (Paid Leave)</option>
                    <option value="L" ${curSt === 'L' ? 'selected' : ''}>📝 L (Leave)</option>
                  </select>
                </td>
                <td class="py-2.5 px-3 font-mono text-stone-500">${existing ? API.escapeHTML(existing.checkInTime || '') : '—'}</td>
                <td class="py-2.5 px-3">
                  ${existing && existing.gpsLink
                    ? `<a href="${API.escapeHTML(existing.gpsLink)}" target="_blank" rel="noopener" class="text-sky-700 font-bold underline">📍 ${API.escapeHTML(existing.locationStatus || 'Map Pin')} ↗</a>`
                    : `<span class="text-stone-400">${existing ? API.escapeHTML(existing.locationStatus || 'Manual') : 'Not marked'}</span>`}
                </td>
              </tr>
            `;
          }).join('')
        : `<tr><td colspan="5" class="py-6 text-center text-stone-400">No active staff configured in Admin HRM.</td></tr>`;
    }

    const logList = document.getElementById('stf-today-log-list');
    if (logList) {
      logList.innerHTML = dayLogs.length
        ? dayLogs.map(l => `
            <div class="p-3 rounded-xl bg-stone-50 border border-stone-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="font-extrabold text-stone-900">${API.escapeHTML(l.staffName)}</span>
                <span class="ml-2 px-2 py-0.5 rounded font-mono font-extrabold text-[10px] ${l.status === 'P' ? 'bg-emerald-100 text-emerald-800' : (l.status === 'A' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900')}">${API.escapeHTML(l.status)}</span>
                <span class="ml-2 text-[11px] font-mono text-stone-500">${API.escapeHTML(l.checkInTime || '')}</span>
              </div>
              <div class="flex items-center gap-2 text-[11px]">
                ${l.gpsLink ? `<a href="${API.escapeHTML(l.gpsLink)}" target="_blank" rel="noopener" class="text-sky-700 font-extrabold underline">📍 ${API.escapeHTML(l.locationStatus || 'Google Pin')} ↗</a>` : `<span class="text-stone-500">${API.escapeHTML(l.locationStatus || 'Manual')}</span>`}
              </div>
            </div>
          `).join('')
        : `<div class="text-stone-400 text-center py-4">No attendance marked yet for ${API.escapeHTML(dateStr)}.</div>`;
    }
  };

  window.addEventListener('DOMContentLoaded', () => {
    captureStaffGpsLocation();
    API.startAutoSync({
      role: 'syncAll',
      intervalMs: CFG.ADMIN_SYNC_INTERVAL_MS || 3000,
      onUpdate: () => renderStaffPortal()
    });
  });
})();
