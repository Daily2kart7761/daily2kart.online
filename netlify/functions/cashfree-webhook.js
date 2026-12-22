/**
 * ============================================================================
 * netlify/functions/cashfree-webhook.js — CASHFREE WEBHOOK 200 OK PROXY (V6.20.97)
 * Receives Cashfree Test Ping & PAYMENT_SUCCESS_WEBHOOK -> forwards to GAS Web App
 * -> ALWAYS returns clean HTTP 200 OK JSON (fixes GAS 302 redirect warning in Cashfree)
 * ============================================================================
 */

const GAS_WEBAPP_URL = process.env.GAS_WEBAPP_URL || 'https://script.google.com/macros/s/AKfycbzEbfPQof_w-2YDgPD1uOmgNadsP5wDVw9ux7ArMJxNpzVEJGPGhpxnccCUyPhnoIPB/exec';

exports.handler = async function (event) {
  const corsHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-webhook-signature, x-webhook-timestamp, x-webhook-version'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ ok: true }) };
  }

  // Allow Cashfree health / GET ping to pass immediately with 200 OK
  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({ ok: true, status: 'DAILY2KART_CASHFREE_WEBHOOK_ACTIVE', version: 'V6.20.97' })
    };
  }

  const rawBody = event.body
    ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body)
    : '{}';

  let parsed = {};
  try {
    parsed = JSON.parse(rawBody || '{}');
  } catch (_) {
    parsed = {};
  }

  const whType = String(parsed.type || '').trim().toUpperCase();
  const cfOrderId = String((parsed.data && parsed.data.order && parsed.data.order.order_id) || parsed.order_id || '').trim();

  // Fast 200 OK for Cashfree Dashboard "Test" button ping (no order_id or test_object)
  if (!cfOrderId || whType === 'WEBHOOK' || (parsed.data && parsed.data.test_object)) {
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        ok: true,
        verified: true,
        webhook: 'DAILY2KART_V62097_NETLIFY_PROXY_READY',
        receivedType: whType || 'TEST_PING'
      })
    };
  }

  // Live Payment Webhook: forward to Google Apps Script (follows 302 cleanly) & return 200 OK
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8500) : null;
    try {
      const gasRes = await fetch(GAS_WEBAPP_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: rawBody,
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      });
      const gasText = await gasRes.text();
      let gasJson = {};
      try { gasJson = JSON.parse(gasText); } catch (_) { gasJson = { rawStatus: gasRes.status }; }
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify({
          ok: true,
          forwarded: true,
          cfOrderId,
          gasResult: gasJson
        })
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    // Return 200 OK so Cashfree doesn't disable endpoint; server-side 20s auto-reconcile backs it up
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        ok: true,
        forwarded: false,
        cfOrderId,
        note: 'Accepted; fallback auto-reconcile active',
        error: err && err.message ? err.message : 'Forward timeout'
      })
    };
  }
};
