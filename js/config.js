/**
 * ============================================================================
 * js/config.js — CENTRAL CONFIGURATION FOR BUYER & ADMIN PORTALS (V6.3)
 * ============================================================================
 */
window.POS_CONFIG = {
  // Deployed Google Apps Script Web App URL
  DEFAULT_GAS_URL: 'https://script.google.com/macros/s/AKfycbynbEdmgU72ARG0--CF7aTh_GvqRcielKq0HrwkEEec8uuoQBmliEAEz8FDx3SqZ7EL/exec',

  // Optional direct Google Sheet URL for quick-open button
  DEFAULT_SHEET_URL: 'https://docs.google.com/spreadsheets/d/17qZTXGvpJeq73e_a0KMsFYdJyxcuyM6qcEt77CDBWLg/edit',

  // 3-Second Real-Time Auto-Sync across Buyer, Admin & Google Sheets
  ADMIN_SYNC_INTERVAL_MS: 3000,
  BUYER_SYNC_INTERVAL_MS: 3000,

  // Default Admin Owner Passcode (4 digits max)
  DEFAULT_OWNER_PIN: '2026',

  // LocalStorage Keys (Shared across / and /admin)
  STORAGE_KEYS: {
    CUSTOM_GAS_URL: 'cc_erp_custom_gas_url_v6',
    CUSTOM_SHEET_URL: 'cc_erp_custom_sheet_url_v6',
    CATEGORIES: 'cc_erp_categories_v6',
    ITEMS: 'cc_erp_items_v6',
    ORDERS: 'cc_erp_orders_v6',
    ADMINS: 'cc_erp_admins_v6',
    SETTINGS: 'cc_erp_settings_v6',
    LEDGERS: 'cc_erp_ledgers_v6',
    ACCOUNTING_ENTRIES: 'cc_erp_accounting_entries_v6',
    INVENTORY: 'cc_erp_inventory_v6',
    SUPPLIERS: 'cc_erp_suppliers_v6',
    CASH_CLOSINGS: 'cc_erp_cash_closings_v6',
    ACTIVE_ADMIN_SESSION: 'cc_erp_active_admin_v6',
    AUTO_SYNC_ENABLED: 'cc_erp_autosync_on_v6',
    LAST_SYNC_TIME: 'cc_erp_last_sync_v6',
    PERSONAL_PIN: 'cc_buyer_personal_pin_v6',
    RECENT_TOKENS: 'cc_buyer_recent_tokens_v6',
    BUYERS_DB: 'cc_buyers_profiles_v6',
    ACTIVE_BUYER: 'cc_active_buyer_phone_v6',
    SOUND_ALERTS: 'cc_admin_sound_alerts_v6'
  }
};
