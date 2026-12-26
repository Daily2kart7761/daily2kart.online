/**
 * ============================================================================
 * js/config.js — CENTRAL CONFIGURATION FOR BUYER & ADMIN PORTALS (V6.20.98v1 - DOUBLE LOCK)
 * ============================================================================
 */
window.POS_CONFIG = {
  APP_VERSION: 'V6.20.98v1',
  // Code-Locked Payment Gateway Configuration (Managed in code, secrets in Apps Script Properties)
  PAYMENT_GATEWAY: {
    enabled: true,
    provider: 'Cashfree',
    mode: 'Live',
    merchantId: '890403b7b32bf08b6a35629cd9304098',
    checkoutUrl: 'https://cfpe.me/nirmalkumarparida',
    buttonLabel: 'PAY ONLINE'
  },

  // Deployed Google Apps Script Web App URL
  DEFAULT_GAS_URL: 'https://script.google.com/macros/s/AKfycbzEbfPQof_w-2YDgPD1uOmgNadsP5wDVw9ux7ArMJxNpzVEJGPGhpxnccCUyPhnoIPB/exec',

  // Optional direct Google Sheet URL for quick-open button
  DEFAULT_SHEET_URL: 'https://docs.google.com/spreadsheets/d/17qZTXGvpJeq73e_a0KMsFYdJyxcuyM6qcEt77CDBWLg/edit',

  // 3-Second Real-Time Auto-Sync across Buyer, Admin & Google Sheets
  ADMIN_SYNC_INTERVAL_MS: 3000,
  BUYER_SYNC_INTERVAL_MS: 3000,

  // LocalStorage / SessionStorage Keys (Shared across /, /admin, /delivery, /staff)
  STORAGE_KEYS: {
    CUSTOM_GAS_URL: 'cc_erp_custom_gas_url_v6',
    CUSTOM_SHEET_URL: 'cc_erp_custom_sheet_url_v6',
    CATEGORIES: 'cc_erp_categories_v6',
    ITEMS: 'cc_erp_items_v6',
    ORDERS: 'cc_erp_orders_v6',
    PUBLIC_ORDER_STATUS: 'cc_erp_public_order_status_v6',
    ADMINS: 'cc_erp_admins_v6',
    SETTINGS: 'cc_erp_settings_v6',
    LEDGERS: 'cc_erp_ledgers_v6',
    ACCOUNTING_ENTRIES: 'cc_erp_accounting_entries_v6',
    INVENTORY: 'cc_erp_inventory_v6',
    SUPPLIERS: 'cc_erp_suppliers_v6',
    CASH_CLOSINGS: 'cc_erp_cash_closings_v6',
    DELIVERY_RIDERS: 'cc_erp_delivery_riders_v6',
    ACTIVE_ADMIN_SESSION: 'cc_erp_active_admin_v6',
    AUTO_SYNC_ENABLED: 'cc_erp_autosync_on_v6',
    LAST_SYNC_TIME: 'cc_erp_last_sync_v6',
    PERSONAL_PIN: 'cc_buyer_personal_pin_v6',
    RECENT_TOKENS: 'cc_buyer_recent_tokens_v6',
    BUYERS_DB: 'cc_buyers_profiles_v6',
    ACTIVE_BUYER: 'cc_active_buyer_phone_v6',
    SOUND_ALERTS: 'cc_admin_sound_alerts_v6',
    SUPPORT_TICKETS: 'cc_erp_support_tickets_v6',
    ACTIVE_DELIVERY_RIDER: 'cc_erp_active_delivery_rider_v6',
    STAFF_MEMBERS: 'cc_erp_staff_members_v6',
    STAFF_ATTENDANCE: 'cc_erp_staff_attendance_v6',
    STAFF_PAYROLL: 'cc_erp_staff_payroll_v6',
    ACTIVE_STAFF_SESSION: 'cc_erp_active_staff_v6',
    AUTH_TOKEN_ADMIN: 'cc_erp_auth_token_admin_v6',
    AUTH_TOKEN_DELIVERY: 'cc_erp_auth_token_delivery_v6',
    AUTH_TOKEN_STAFF: 'cc_erp_auth_token_staff_v6',
    AUTH_TOKEN_BUYER: 'cc_erp_auth_token_buyer_v6',
    BUYER_THEME_CACHE: 'cc_erp_buyer_theme_cache_v6',
    LOTTIE_CACHE: 'cc_erp_lottie_json_cache_v6',
    WALLET_TRANSACTIONS: 'cc_erp_wallet_txns_v6',
    ADMIN_IDLE_LOCK_MINS: 'cc_admin_idle_lock_mins_v6',
    ADMIN_LAST_ACTIVITY: 'cc_admin_last_activity_v6',
    BUYER_WISHLIST: 'cc_buyer_wishlist_v6'
  }
};
