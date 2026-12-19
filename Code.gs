/**
 * ============================================================================
 * DAILY2KART ERP & POS BACKEND (GOOGLE APPS SCRIPT V6.20.88 - LIVE ONLY)
 * Includes:
 * 1. Auto-Posting Completed/Delivered Sales -> AccountingEntries (Cr.)
 * 2. Native Formula Tabs: ProfitLoss_Live & B2B_GST_Register (Orders!A1:AF)
 * 3. Inventory & Suppliers (Low-stock highlighting + Vendor Khata -> Accounting)
 * 4. Daily_Closing_Cashbook (Shift Reconciliation & Short/Excess tracking)
 * 5. Automated 10:30 PM Daily Summary Email Trigger (setupDailyEmailTrigger)
 * ============================================================================
 */

const SHEET_SCHEMA = {
  Orders: [
    'id', 'token', 'source', 'date', 'time', 'mode', 'items_json',
    'totalQty', 'subtotal', 'packagingFee', 'deliveryFee', 'discountAmount',
    'couponCode', 'totalAmount', 'paymentMethod', 'status', 'note',
    'buyerName', 'buyerPhone', 'accountType', 'gstin', 'businessName',
    'address', 'tableNo', 'cancelReason', 'pinned', 'processedBy',
    'deliveryBoyName', 'deliveryBoyPhone', 'deliveryStage', 'deliveryEta',
    'utrNo', 'gpsLink', 'deliveryMailSent', 'routeName', 'updatedAt'
  ],
  DeliveryRiders: [
    'id', 'name', 'phone', 'vehicle', 'active', 'updatedAt', 'codReceivable', 'ledgerId'
  ],
  Items: [
    'id', 'name', 'categoryId', 'price', 'desc', 'tag',
    'stock', 'icon', 'variants_json', 'updatedAt', 'updatedBy'
  ],
  Categories: [
    'id', 'name', 'emoji', 'order', 'visible', 'updatedAt'
  ],
  Admins: [
    'id', 'name', 'role', 'pin', 'active', 'updatedAt'
  ],
  PortalSettings: [
    'key', 'value_json', 'updatedAt'
  ],
  Buyers: [
    'buyerId', 'phone', 'email', 'name', 'pin', 'accountType', 'gstin', 'businessName',
    'favorites_json', 'prefs_json', 'updatedAt'
  ],
  AccountingLedgers: [
    'id', 'name', 'accountType', 'openingBalance', 'closingBalance', 'createdAt', 'updatedAt', 'parentLedgerId', 'isDefault'
  ],
  CASH_BANK: [
    'id', 'accountName', 'accountType', 'accountRef', 'openingBalance',
    'closingBalance', 'isDefault', 'ledgerId', 'updatedAt'
  ],
  AccountingEntries: [
    'id', 'date', 'voucherNo', 'ledgerId', 'ledgerName', 'accountType',
    'entrySide', 'amount', 'paymentMode', 'narration', 'createdBy', 'updatedAt', 'subAccountId'
  ],
  Inventory: [
    'id', 'name', 'unit', 'currentStock', 'minStock', 'unitCost',
    'supplierId', 'supplierName', 'updatedAt'
  ],
  Suppliers: [
    'id', 'name', 'phone', 'category', 'balanceDue', 'updatedAt', 'ledgerId'
  ],
  Daily_Closing_Cashbook: [
    'id', 'date', 'shift', 'openingCash', 'cashSales', 'cashExpenses',
    'expectedCash', 'actualCash', 'difference', 'status', 'closedBy', 'notes', 'updatedAt'
  ],
  Support_Tickets: [
    'id', 'buyerId', 'buyerName', 'buyerPhone', 'orderId', 'tokenNo',
    'subject', 'description', 'attachmentJpg', 'messagesJson', 'status',
    'lastReplyBy', 'adminRepliedAt', 'closedAt', 'reopenCount', 'rating',
    'createdAt', 'updatedAt'
  ],
  StaffMembers: [
    'id', 'name', 'phone', 'role', 'pin', 'monthlySalary',
    'pfEnabled', 'pfPercent', 'esiEnabled', 'esiPercent',
    'ledgerId', 'subLedgerId', 'active', 'joinedDate', 'updatedAt'
  ],
  StaffAttendance: [
    'id', 'date', 'staffId', 'staffName', 'status', 'checkInTime',
    'lat', 'lng', 'accuracy', 'gpsLink', 'distanceMeters',
    'locationStatus', 'markedBy', 'note', 'updatedAt'
  ],
  StaffPayroll: [
    'id', 'month', 'staffId', 'staffName', 'role', 'subLedgerId', 'monthDays',
    'presentDays', 'absentDays', 'paidLeaveDays', 'unpaidLeaveDays', 'payableDays',
    'monthlySalary', 'grossEarned', 'pfDeduction', 'esiDeduction', 'bonusOrAdvance',
    'netPayable', 'payStatus', 'paymentMode', 'subAccountId', 'voucherNo', 'paidDate', 'updatedAt'
  ]
};

function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date().toISOString();

  Object.keys(SHEET_SCHEMA).forEach(sheetName => {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      sheet.appendRow(SHEET_SCHEMA[sheetName]);
      sheet.getRange(1, 1, 1, SHEET_SCHEMA[sheetName].length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });

  const adminSheet = ss.getSheetByName('Admins');
  if (adminSheet.getLastRow() <= 1) {
    adminSheet.appendRow(['ADM-1', 'Main Owner', 'Owner', '2026', true, now]);
    adminSheet.appendRow(['ADM-2', 'Counter Staff', 'Cashier', '1111', true, now]);
  }

  const catSheet = ss.getSheetByName('Categories');
  if (catSheet.getLastRow() <= 1) {
    catSheet.appendRow(['cat-hot', 'Hot Beverages', '☕', 1, true, now]);
    catSheet.appendRow(['cat-cold', 'Cold Beverages', '🧊', 2, true, now]);
    catSheet.appendRow(['cat-snacks', 'Snacks & Momos', '🥟', 3, true, now]);
    catSheet.appendRow(['cat-bakery', 'Bakery & Sweets', '🥐', 4, true, now]);
  }

  const itemSheet = ss.getSheetByName('Items');
  if (itemSheet.getLastRow() <= 1) {
    const seedItems = [
      ['itm-1', 'Adrak Masala Chai', 'cat-hot', 30, 'Freshly brewed Assam tea with crushed ginger & cardamom', 'Bestseller', 'in_stock', '☕', now, 'System'],
      ['itm-2', 'Filter Kaapi', 'cat-hot', 45, 'Traditional South Indian frothy decoction coffee', 'Veg', 'in_stock', '🫖', now, 'System'],
      ['itm-3', 'Classic Cold Coffee', 'cat-cold', 85, 'Thick blended espresso with chilled milk & cocoa dust', 'Bestseller', 'in_stock', '🥤', now, 'System'],
      ['itm-4', 'Nimbu Masala Soda', 'cat-cold', 50, 'Zesty lime fizz with roasted cumin & black salt', 'Veg', 'low_stock', '🍋', now, 'System'],
      ['itm-5', 'Punjabi Aloo Samosa (2 pcs)', 'cat-snacks', 40, 'Crispy golden pastry stuffed with spiced potatoes & peas', 'Bestseller', 'in_stock', '🥠', now, 'System'],
      ['itm-6', 'Veg Steamed Momos (6 pcs)', 'cat-snacks', 75, 'Delicate dumplings served with fiery red garlic chutney', 'Spicy', 'in_stock', '🥟', now, 'System'],
      ['itm-7', 'Chicken Tikka Momos (6 pcs)', 'cat-snacks', 95, 'Juicy charred chicken filling with smoky tandoori dip', 'Non-Veg', 'in_stock', '🍗', now, 'System'],
      ['itm-8', 'Walnut Fudge Brownie', 'cat-bakery', 75, 'Warm dark chocolate brownie topped with roasted walnuts', 'Bestseller', 'in_stock', '🍫', now, 'System']
    ];
    seedItems.forEach(r => itemSheet.appendRow(r));
  }

  const ledSheet = ss.getSheetByName('AccountingLedgers');
  if (ledSheet.getLastRow() <= 1) {
    const seedLedgers = [
      ['LDG-1', 'Milk, Tea & Raw Materials', 'Expense', 0, 0, now, now, '-', true],
      ['LDG-2', 'Shop Rent & Electricity', 'Expense', 0, 0, now, now, '-', true],
      ['LDG-3', 'Packaging & Consumables', 'Expense', 0, 0, now, now, '-', true],
      ['LDG-4', 'Counter & B2B Sales Income', 'Income', 0, 0, now, now, '-', true],
      ['LDG-5', 'Cash & Bank Balance', 'Asset', 5000, 5000, now, now, '-', true],
      ['LDG-6', 'Kitchen Equipment', 'Asset', 25000, 25000, now, now, '-', true],
      ['LDG-7', 'Sundry Creditors Vendor Payables & Dues', 'Liability', 0, 0, now, now, '-', true],
      ['LDG-8', 'Sundry Debtors (COD Receivable)', 'Asset', 0, 0, now, now, '-', true],
      ['LDG-9', 'Staff Salary Paid', 'Expense', 0, 0, now, now, '-', true]
    ];
    seedLedgers.forEach(r => ledSheet.appendRow(r));
    const cbHeaders = SHEET_SCHEMA.CASH_BANK;
    let cbSheet = ss.getSheetByName('CASH_BANK');
    if (!cbSheet) {
      cbSheet = ss.insertSheet('CASH_BANK');
      cbSheet.getRange(1, 1, 1, cbHeaders.length).setValues([cbHeaders]).setFontWeight('bold');
    }
    if (cbSheet.getLastRow() <= 1) {
      cbSheet.appendRow(['CBA-CASH-DEFAULT', 'Cash in Hand', 'Cash', '-', 0, 0, true, 'LDG-5', now]);
    }
  }

  const supSheet = ss.getSheetByName('Suppliers');
  if (supSheet.getLastRow() <= 1) {
    supSheet.appendRow(['SUP-1', 'Nandini Fresh Dairy', '9876500101', 'Milk & Dairy', 0, now, 'LDG-7']);
    supSheet.appendRow(['SUP-2', 'Assam Gold Tea Traders', '9876500102', 'Tea & Spices', 0, now, 'LDG-7']);
    supSheet.appendRow(['SUP-3', 'Metro Eco Packaging', '9876500103', 'Cups & Boxes', 0, now, 'LDG-7']);
  }

  const invSheet = ss.getSheetByName('Inventory');
  if (invSheet.getLastRow() <= 1) {
    invSheet.appendRow(['INV-1', 'Full Cream Milk', 'Liters', 18, 10, 62, 'SUP-1', 'Nandini Fresh Dairy', now]);
    invSheet.appendRow(['INV-2', 'Assam CTC Tea Leaves', 'Kg', 6, 3, 380, 'SUP-2', 'Assam Gold Tea Traders', now]);
    invSheet.appendRow(['INV-3', 'Kulhad / Paper Cups (150ml)', 'Pcs', 140, 200, 1.5, 'SUP-3', 'Metro Eco Packaging', now]);
    invSheet.appendRow(['INV-4', 'Takeaway Food Boxes', 'Pcs', 85, 50, 4.5, 'SUP-3', 'Metro Eco Packaging', now]);
    refreshInventoryRowHighlights(invSheet);
  }

  const stfSheet = ss.getSheetByName('StaffMembers');
  if (stfSheet && stfSheet.getLastRow() <= 1) {
    stfSheet.appendRow(['STF-101', 'Nirmal Kumar Parida', '7205417761', 'Accountant', '2026', 18000, false, 12, false, 0.75, 'LDG-9', true, now.slice(0, 10), now]);
    stfSheet.appendRow(['STF-102', 'Counter Helper', '9876500201', 'Counter Staff', '1234', 12000, false, 12, false, 0.75, 'LDG-9', true, now.slice(0, 10), now]);
  }

  const setSheet = ss.getSheetByName('PortalSettings');
  if (setSheet.getLastRow() <= 1) {
    const defaults = {
      next_token_num: 101,
      wait_settings: { estimate: '10–15 mins', highRush: false },
      hrm_config: {
        pfEnabled: false,
        pfEmployeePercent: 12,
        esiEnabled: false,
        esiEmployeePercent: 0.75,
        outletLat: '',
        outletLng: '',
        geoFenceMeters: 250,
        outletLabel: 'DAILY2KART Main Outlet'
      },
      pinned_notice: { active: true, text: 'Fresh batch of hot samosas & steamed momos ready now! UPI & Cash accepted.', tone: 'Info' },
      upi_config: { upiId: 'daily2kart@upi', payeeName: 'DAILY2KART' },
      report_email: { email: '', enabled: false },
      coupons: [
        { code: 'WELCOME10', type: 'percent', value: 10, active: true },
        { code: 'CHAI20', type: 'flat', value: 20, active: true }
      ],
      gst_slabs: [
        { id: 'gst-0', label: '0% (Exempt / Nil)', igst: 0, cgst: 0, sgst: 0 },
        { id: 'gst-5', label: '5% GST (2.5% CGST + 2.5% SGST)', igst: 5, cgst: 2.5, sgst: 2.5 },
        { id: 'gst-12', label: '12% GST (6% CGST + 6% SGST)', igst: 12, cgst: 6, sgst: 6 },
        { id: 'gst-18', label: '18% GST (9% CGST + 9% SGST)', igst: 18, cgst: 9, sgst: 9 },
        { id: 'gst-24', label: '24% GST (12% CGST + 12% SGST)', igst: 24, cgst: 12, sgst: 12 },
        { id: 'gst-28', label: '28% GST (14% CGST + 14% SGST)', igst: 28, cgst: 14, sgst: 14 }
      ],
      item_ratings: {},
      admin_header_cms: {
        erpTitle: 'DAILY2KART ERP',
        logoUrl: ''
      },
      signature_pairings: [
        {
          id: 'pair-1',
          title: '☕ + 🥠 Chai & Samosa',
          itemIds: ['itm-1', 'itm-5'],
          comboPrice: 65,
          active: true
        },
        {
          id: 'pair-2',
          title: '🥤 + 🍫 Cold Coffee & Brownie',
          itemIds: ['itm-3', 'itm-8'],
          comboPrice: 150,
          active: true
        }
      ],
      header_cms: {
        cafeName: 'DAILY2KART',
        tagline: 'Fresh Chai, Crisp Snacks & Warm Bakes',
        logoUrl: '',
        banners: [
          {
            id: 'bnr-1',
            title: 'Evening Chai & Samosa Combo @ ₹65',
            subtitle: 'Freshly brewed ginger cardamom chai with 2 crispy samosas',
            imageUrl: '',
            active: true
          }
        ]
      },
      buyer_home_feeds: [
          {
            id: 'feed-1',
            platform: 'YouTube Shorts',
            badge: '🔥 Evening Offer',
            title: 'Outlet Discount & Evening Combo Reel',
            caption: 'Freshly brewed tea & crispy snacks — special outlet discount live now!',
            posterUrl: '',
            reelUrl: 'https://www.youtube.com/shorts/',
            active: true
          },
          {
            id: 'feed-2',
            platform: 'Instagram Reel',
            badge: '⚡ Daily Deal',
            title: 'Behind the Counter • DAILY2KART',
            caption: 'Watch how your order is packed fresh & fast on DAILY2KART.',
            posterUrl: '',
            reelUrl: 'https://www.instagram.com/reels/',
            active: true
          }
        ],
      footer_cms: {
        locationText: 'Station Road, Main Market, Near City Square',
        mapLink: 'https://maps.google.com',
        phone: '+91 98765 43210',
        whatsapp: '+91 98765 43210',
        email: 'hello@daily2kart.online',
        hours: '8:00 AM – 10:30 PM (Daily)',
        returnPolicy: 'Freshly prepared food and beverages cannot be returned once served. If an item is damaged, spilled in transit, or incorrect, please notify our counter within 15 minutes for a free replacement or instant refund.',
        termsConditions: 'All prices are inclusive of applicable taxes. Takeaway orders carry a nominal 5% eco-packaging charge. Token numbers are called sequentially at the pickup counter.',
        deliveryPolicy: 'Local delivery is available within 3 km for orders above ₹149. Estimated delivery time is 25–40 minutes depending on kitchen rush and traffic.'
      }
    };

    Object.keys(defaults).forEach(k => {
      setSheet.appendRow([k, JSON.stringify(defaults[k]), now]);
    });
  }

  setupNativeFormulaTabs(ss);
}


function authorizeExternalRequests() {
  // Run this function once in Apps Script Editor -> Click "Review permissions" -> Allow
  const res = UrlFetchApp.fetch('https://api.cashfree.com', { muteHttpExceptions: true });
  return { authorized: true, status: res.getResponseCode() };
}

function setupNativeFormulaTabs(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();

  let pl = ss.getSheetByName('ProfitLoss_Live');
  if (!pl) pl = ss.insertSheet('ProfitLoss_Live');
  pl.clear();
  pl.getRange('A1:D1').setValues([['DAILY2KART — LIVE PROFIT & LOSS SUMMARY (AUTO-FORMULA)', '', '', '']]).setFontWeight('bold').setFontSize(12);
  pl.getRange('A3:D3').setValues([['Particulars', 'Today (₹)', 'This Month (₹)', 'All-Time (₹)']]).setFontWeight('bold').setBackground('#fef3c7');
  pl.getRange('A4:D7').setValues([
    [
      'POS & Online Orders Revenue (Valid)',
      '=SUMIFS(Orders!N2:N, Orders!D2:D, TEXT(TODAY(),"yyyy-mm-dd"), Orders!P2:P, "<>Cancelled", Orders!P2:P, "<>Returned")',
      '=SUMIFS(Orders!N2:N, Orders!D2:D, ">="&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd"), Orders!P2:P, "<>Cancelled", Orders!P2:P, "<>Returned")',
      '=SUMIFS(Orders!N2:N, Orders!P2:P, "<>Cancelled", Orders!P2:P, "<>Returned")'
    ],
    [
      'Other Ledger Income (Cr.) [Non-Order]',
      '=SUMIFS(AccountingEntries!H2:H, AccountingEntries!B2:B, TEXT(TODAY(),"yyyy-mm-dd"), AccountingEntries!F2:F, "Income", AccountingEntries!G2:G, "Cr", AccountingEntries!C2:C, "<>SALE-*")',
      '=SUMIFS(AccountingEntries!H2:H, AccountingEntries!B2:B, ">="&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd"), AccountingEntries!F2:F, "Income", AccountingEntries!G2:G, "Cr", AccountingEntries!C2:C, "<>SALE-*")',
      '=SUMIFS(AccountingEntries!H2:H, AccountingEntries!F2:F, "Income", AccountingEntries!G2:G, "Cr", AccountingEntries!C2:C, "<>SALE-*")'
    ],
    [
      'Total Store Expenses (Dr.)',
      '=SUMIFS(AccountingEntries!H2:H, AccountingEntries!B2:B, TEXT(TODAY(),"yyyy-mm-dd"), AccountingEntries!F2:F, "Expense", AccountingEntries!G2:G, "Dr")',
      '=SUMIFS(AccountingEntries!H2:H, AccountingEntries!B2:B, ">="&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd"), AccountingEntries!F2:F, "Expense", AccountingEntries!G2:G, "Dr")',
      '=SUMIFS(AccountingEntries!H2:H, AccountingEntries!F2:F, "Expense", AccountingEntries!G2:G, "Dr")'
    ],
    [
      'NET PROFIT / (LOSS)',
      '=B4+B5-B6',
      '=C4+C5-C6',
      '=D4+D5-D6'
    ]
  ]);
  pl.getRange('A7:D7').setFontWeight('bold').setBackground('#dcfce7');
  pl.getRange('B4:D7').setNumberFormat('₹#,##0.00');
  pl.setFrozenRows(3);

  let gst = ss.getSheetByName('B2B_GST_Register');
  if (!gst) gst = ss.insertSheet('B2B_GST_Register');
  gst.clear();
  gst.getRange('A1').setValue('B2B & GSTIN INVOICE REGISTER (CA / GSTR-1 READY — AUTO QUERY A1:AB)').setFontWeight('bold').setFontSize(12);
  gst.getRange('A2').setValue('Filtered automatically from Orders!A1:AF whenever a B2B customer places an order:');
  gst.getRange('A3').setFormula(
    '=IFERROR(QUERY(Orders!A1:AF, "SELECT D, B, A, R, S, T, U, V, F, I, L, N, O, P WHERE P <> \'Cancelled\' AND P <> \'Returned\' AND (T = \'B2B\' OR U <> \'\')", 1), "No B2B orders recorded yet")'
  );
  gst.setFrozenRows(3);
}

function recalculateAllLedgerClosingBalances(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  const ldgSheet = ss.getSheetByName('AccountingLedgers');
  if (!ldgSheet || ldgSheet.getLastRow() <= 1) return { updatedCount: 0, ledgers: [] };

  const headers = resolveSheetWriteHeaders(ldgSheet, SHEET_SCHEMA.AccountingLedgers);
  const lastRow = ldgSheet.getLastRow();
  const rawRows = ldgSheet.getRange(2, 1, lastRow - 1, headers.length).getValues();

  const idIdx = headers.indexOf('id');
  const typeIdx = headers.indexOf('accountType');
  const openIdx = headers.indexOf('openingBalance');
  const closeIdx = headers.indexOf('closingBalance');
  const parentIdx = headers.indexOf('parentLedgerId');
  const updIdx = headers.indexOf('updatedAt');

  const entSheet = ss.getSheetByName('AccountingEntries');
  const entries = entSheet ? readSheetObjects(entSheet) : [];

  const directClosingById = {};
  const metaList = rawRows.map((row, rIdx) => {
    const id = String(row[idIdx] || '').trim();
    const accType = String(row[typeIdx] || 'Expense').trim();
    const opening = Number(row[openIdx] || 0);
    const parentId = parentIdx !== -1 ? (String(row[parentIdx] || '').trim() || '-') : '-';
    const isDrNature = (accType === 'Expense' || accType === 'Asset');

    let netDelta = 0;
    entries.forEach(e => {
      if (String(e.ledgerId || '').trim() !== id) return;
      const amt = Number(e.amount || 0);
      if (isDrNature) {
        netDelta += (String(e.entrySide || '').trim() === 'Cr' ? -amt : amt);
      } else {
        netDelta += (String(e.entrySide || '').trim() === 'Dr' ? -amt : amt);
      }
    });

    const directClosing = Number((opening + netDelta).toFixed(2));
    directClosingById[id] = directClosing;
    return { rIdx, id, accType, opening, parentId, directClosing };
  });

  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  metaList.forEach(m => {
    const isParent = !m.parentId || m.parentId === '-';
    let finalClosing = m.directClosing;
    if (isParent) {
      const childSum = metaList
        .filter(c => c.parentId && c.parentId !== '-' && c.parentId === m.id)
        .reduce((s, c) => s + Number(c.directClosing || 0), 0);
      finalClosing = Number((m.directClosing + childSum).toFixed(2));
    }
    const prevVal = Number(rawRows[m.rIdx][closeIdx]);
    if (!Number.isFinite(prevVal) || Number(prevVal.toFixed(2)) !== finalClosing) {
      rawRows[m.rIdx][closeIdx] = finalClosing;
      if (updIdx !== -1) rawRows[m.rIdx][updIdx] = nowIso;
      updatedCount++;
    }
  });

  if (updatedCount > 0 && closeIdx !== -1) {
    ldgSheet.getRange(2, 1, rawRows.length, headers.length).setValues(rawRows);
  }
  return { updatedCount: updatedCount, totalLedgers: metaList.length, updatedAt: nowIso };
}


function doGet(e) {
  try {
    ensureInitialized();
    const action = (e && e.parameter && e.parameter.action) || 'syncAll';
    if (action === 'ping') {
      return jsonResponse({ ok: true, serverTime: new Date().toISOString() });
    }
    const payload = buildSyncPayload(action);
    return jsonResponse({ ok: true, serverTime: new Date().toISOString(), data: payload });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function syncCashBankSheetIfPresent(settingsObj, now) {
  if (!settingsObj || !settingsObj.cash_bank_accounts) return;
  try {
    const parsed = typeof settingsObj.cash_bank_accounts === 'string'
      ? JSON.parse(settingsObj.cash_bank_accounts)
      : settingsObj.cash_bank_accounts;
    if (!Array.isArray(parsed)) return;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const cbHeaders = SHEET_SCHEMA.CASH_BANK;
    let cbSheet = ss.getSheetByName('CASH_BANK');
    if (!cbSheet) cbSheet = ss.insertSheet('CASH_BANK');
    cbSheet.clearContents();
    cbSheet.getRange(1, 1, 1, cbHeaders.length).setValues([cbHeaders]).setFontWeight('bold');
    if (parsed.length) {
      const rows = parsed.map(a => [
        a.id || '',
        a.accountName || a.name || '',
        a.accountType || a.subType || 'Cash',
        a.accountRef || '-',
        Number(a.openingBalance || 0),
        Number(a.closingBalance !== undefined ? a.closingBalance : (a.openingBalance || 0)),
        Boolean(a.isDefault),
        'LDG-5',
        a.updatedAt || now
      ]);
      cbSheet.getRange(2, 1, rows.length, cbHeaders.length).setValues(rows);
    }
  } catch (e) {}
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    ensureInitialized();

    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action;
    const cbSyncTime = new Date().toISOString();
    if (action === 'saveSettings' && body && body.settings) {
      syncCashBankSheetIfPresent(body.settings, cbSyncTime);
    }
    const now = new Date().toISOString();
    let result = {};

    switch (action) {
      case 'pushAll':
        result = handlePushAll(body.state || {}, now);
        break;
      case 'createOrder':
        result = handleCreateOrder(body.order, now);
        break;
      case 'updateOrderStatus':
        result = handleUpdateOrderStatus(body, now);
        break;
      case 'togglePinOrder':
        result = handleTogglePinOrder(body.orderId, now);
        break;
      case 'saveItem':
        result = handleSaveItem(body.item, body.adminName || 'Admin', now);
        break;
      case 'deleteItem':
        result = deleteRowById('Items', body.itemId);
        break;
      case 'saveCategory':
        result = handleSaveCategory(body.category, now);
        break;
      case 'reassignAndDeleteCategory':
        result = handleReassignAndDeleteCategory(body.sourceId, body.targetId, now);
        break;
      case 'deleteCategory':
        result = deleteRowById('Categories', body.categoryId);
        break;
      case 'saveAdmin':
        result = handleSaveAdmin(body.admin, now);
        break;
      case 'deleteAdmin': {
        const admRows = readSheetObjects(SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Admins'));
        const remainingOwners = admRows.filter(a => {
          const isAct = a.active === true || String(a.active).toLowerCase() === 'true';
          return String(a.id || '').trim() !== String(body.adminId || '').trim() && String(a.role || '').trim() === 'Owner' && isAct;
        });
        if (remainingOwners.length === 0) {
          throw new Error('Cannot delete the last active Owner account.');
        }
        result = deleteRowById('Admins', body.adminId);
        break;
      }
      case 'saveSettings': {
        const sObj = body.settings || {};
        Object.keys(sObj).forEach(k => upsertSetting(k, sObj[k], now));
        syncCashBankSheetIfPresent(sObj, now);
        result = { ok: true };
        break;
      }
      case 'saveSetting':
        result = upsertSetting(body.key, body.value, now);
        if (String(body.key || '').trim() === 'cash_bank_accounts') {
          syncCashBankSheetIfPresent({ cash_bank_accounts: body.value }, now);
        }
        break;
      case 'resetDailyToken':
        result = upsertSetting('next_token_num', 101, now);
        break;
      case 'upsertBuyer':
        result = handleUpsertBuyer(body.buyer, now);
        break;
      case 'sendBuyerResetOtp':
        result = handleSendBuyerResetOtp(body, now);
        break;
      case 'verifyBuyerResetOtp':
        result = handleVerifyBuyerResetOtp(body, now);
        break;
      case 'rateItem':
        result = handleRateItem(body.itemId, body.stars, now);
        break;
      case 'saveLedger':
        result = handleSaveLedger(body.ledger, now);
        break;
      case 'deleteLedger':
        result = deleteRowById('AccountingLedgers', body.ledgerId);
        break;
      case 'addAccountingEntry':
        result = handleAddAccountingEntry(body.entry, now);
        break;
      case 'deleteAccountingEntry':
        result = deleteRowById('AccountingEntries', body.entryId);
        recalculateAllLedgerClosingBalances(SpreadsheetApp.getActiveSpreadsheet());
        break;
      case 'recalculateLedgerClosingBalances':
        result = recalculateAllLedgerClosingBalances(SpreadsheetApp.getActiveSpreadsheet());
        break;
      case 'saveInventoryItem':
        result = handleSaveInventoryItem(body.item, now);
        break;
      case 'adjustInventoryStock':
        result = handleAdjustInventoryStock(body, now);
        break;
      case 'deleteInventoryItem':
        result = deleteRowById('Inventory', body.itemId);
        break;
      case 'saveSupplier':
        result = handleSaveSupplier(body.supplier, now);
        break;
      case 'recordSupplierTransaction':
        result = handleRecordSupplierTransaction(body, now);
        break;
      case 'recordPurchaseVoucher':
        result = handleRecordPurchaseVoucher(body, now);
        break;
      case 'saveDailyCashClosing':
        result = handleSaveDailyCashClosing(body.closing, now);
        break;
      case 'saveDeliveryRider':
        result = handleSaveDeliveryRider(body.rider, now);
        break;
      case 'deleteDeliveryRider':
        result = deleteRowById('DeliveryRiders', body.riderId);
        break;
      case 'syncDeliveryDispatch':
        result = handleSyncDeliveryDispatch(body, now);
        break;
      case 'createPaymentSession':
        result = handleCreatePaymentSession(body, now);
        break;
      case 'verifyPaymentSession':
        result = handleVerifyPaymentSession(body, now);
        break;
      case 'saveGatewaySecret':
        result = handleSaveGatewaySecret(body, now);
        break;
      case 'getGatewaySecretStatus':
        result = handleGetGatewaySecretStatus(body);
        break;
      case 'testCashfreeConnection':
        result = testCashfreeConnection(body);
        break;
      case 'sendDailySummaryNow':
        result = sendDailySummaryEmail();
        break;
      case 'cleanupExpiredAwaitingOrders':
        result = cleanupExpiredAwaitingOrders();
        break;
      case 'setupFormulaTabs':
        setupNativeFormulaTabs(SpreadsheetApp.getActiveSpreadsheet());
        result = { formulaTabsCreated: true };
        break;
      case 'createSupportTicket':
        result = handleCreateSupportTicket(body.ticket || body, now);
        break;
      case 'replySupportTicket':
        result = handleReplySupportTicket(body, now);
        break;
      case 'resolveSupportTicket':
        result = handleResolveSupportTicket(body, now);
        break;
      case 'reopenSupportTicket':
        result = handleReopenSupportTicket(body, now);
        break;
      case 'cleanupExpiredSupportTickets':
        result = cleanupExpiredSupportTickets();
        break;
      case 'saveStaffMember':
        result = handleSaveStaffMember(body.staff, now);
        break;
      case 'deleteStaffMember':
        result = deleteRowById('StaffMembers', body.staffId);
        break;
      case 'markStaffAttendance':
        result = handleMarkStaffAttendance(body.attendance, now);
        break;
      case 'bulkMarkStaffAttendance':
        result = handleBulkMarkStaffAttendance(body.records || [], now);
        break;
      case 'saveStaffPayroll':
        result = handleSaveStaffPayroll(body.payroll, now);
        break;
      case 'payStaffPayroll':
        result = handlePayStaffPayroll(body, now);
        break;
      default:
        throw new Error('Unknown POST action: ' + action);
    }

    return jsonResponse({ ok: true, serverTime: now, result: result });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

function ensureInitialized() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const requiredTabs = Object.keys(SHEET_SCHEMA);
  if (requiredTabs.some(name => !ss.getSheetByName(name))) {
    setupDatabase();
  }

  // Auto-heal any missing columns on existing tabs without touching existing rows
  requiredTabs.forEach(sheetName => {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    const expected = SHEET_SCHEMA[sheetName];
    const lastCol = Math.max(1, sheet.getLastColumn());
    let headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h).trim());

    if (sheetName === 'Orders' && headers.indexOf('accountType') === -1) {
      const phoneIdx = headers.indexOf('buyerPhone');
      if (phoneIdx !== -1 && sheet.getLastRow() > 1) {
        sheet.insertColumnsAfter(phoneIdx + 1, 3);
        sheet.getRange(1, phoneIdx + 2, 1, 3).setValues([['accountType', 'gstin', 'businessName']]).setFontWeight('bold');
        headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      }
    }

    expected.forEach(colName => {
      if (headers.indexOf(colName) === -1) {
        const nextCol = sheet.getLastColumn() + 1;
        sheet.getRange(1, nextCol).setValue(colName).setFontWeight('bold');
        headers.push(colName);
      }
    });
  });

  // Auto-enforce ledgerId = 'LDG-5' on all CASH_BANK rows & 'LDG-7' on all Suppliers rows
  const cbInitSheet = ss.getSheetByName('CASH_BANK');
  if (cbInitSheet && cbInitSheet.getLastRow() > 1) {
    const cbHdrs = cbInitSheet.getRange(1, 1, 1, cbInitSheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const cbLdgIdx = cbHdrs.indexOf('ledgerId');
    if (cbLdgIdx !== -1) {
      const cbLast = cbInitSheet.getLastRow();
      const cbVals = cbInitSheet.getRange(2, cbLdgIdx + 1, cbLast - 1, 1).getValues();
      let cbDirty = false;
      for (let r = 0; r < cbVals.length; r++) {
        if (String(cbVals[r][0] || '').trim() !== 'LDG-5') {
          cbVals[r][0] = 'LDG-5';
          cbDirty = true;
        }
      }
      if (cbDirty) cbInitSheet.getRange(2, cbLdgIdx + 1, cbLast - 1, 1).setValues(cbVals);
    }
  }

  const supInitSheet = ss.getSheetByName('Suppliers');
  if (supInitSheet && supInitSheet.getLastRow() > 1) {
    const supHdrs = supInitSheet.getRange(1, 1, 1, supInitSheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const supLdgIdx = supHdrs.indexOf('ledgerId');
    if (supLdgIdx !== -1) {
      const supLast = supInitSheet.getLastRow();
      const supVals = supInitSheet.getRange(2, supLdgIdx + 1, supLast - 1, 1).getValues();
      let supDirty = false;
      for (let r = 0; r < supVals.length; r++) {
        if (String(supVals[r][0] || '').trim() !== 'LDG-7') {
          supVals[r][0] = 'LDG-7';
          supDirty = true;
        }
      }
      if (supDirty) supInitSheet.getRange(2, supLdgIdx + 1, supLast - 1, 1).setValues(supVals);
    }
  }

  const rdrInitSheet = ss.getSheetByName('DeliveryRiders');
  if (rdrInitSheet && rdrInitSheet.getLastRow() > 1) {
    const rdrHdrs = rdrInitSheet.getRange(1, 1, 1, rdrInitSheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const rdrLdgIdx = rdrHdrs.indexOf('ledgerId');
    if (rdrLdgIdx !== -1) {
      const rdrLast = rdrInitSheet.getLastRow();
      const rdrVals = rdrInitSheet.getRange(2, rdrLdgIdx + 1, rdrLast - 1, 1).getValues();
      let rdrDirty = false;
      for (let r = 0; r < rdrVals.length; r++) {
        if (String(rdrVals[r][0] || '').trim() !== 'LDG-8') {
          rdrVals[r][0] = 'LDG-8';
          rdrDirty = true;
        }
      }
      if (rdrDirty) rdrInitSheet.getRange(2, rdrLdgIdx + 1, rdrLast - 1, 1).setValues(rdrVals);
    }
  }

  const ldgInitSheet = ss.getSheetByName('AccountingLedgers');
  if (ldgInitSheet && ldgInitSheet.getLastRow() > 1) {
    const ldgHdrs = ldgInitSheet.getRange(1, 1, 1, ldgInitSheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const pIdx = ldgHdrs.indexOf('parentLedgerId');
    const dIdx = ldgHdrs.indexOf('isDefault');
    if (pIdx !== -1 && dIdx !== -1) {
      const ldgLast = ldgInitSheet.getLastRow();
      const ldgRows = ldgInitSheet.getRange(2, 1, ldgLast - 1, ldgHdrs.length).getValues();
      let ldgDirty = false;
      for (let r = 0; r < ldgRows.length; r++) {
        const curParent = String(ldgRows[r][pIdx] || '').trim();
        const isChild = curParent !== '' && curParent !== '-';
        if (!curParent) {
          ldgRows[r][pIdx] = '-';
          ldgDirty = true;
        }
        const expectedDef = !isChild;
        const curDefRaw = ldgRows[r][dIdx];
        if (curDefRaw === '' || curDefRaw === null || curDefRaw === undefined || Boolean(curDefRaw === true || String(curDefRaw).toLowerCase() === 'true') !== expectedDef) {
          ldgRows[r][dIdx] = expectedDef;
          ldgDirty = true;
        }
      }
      if (ldgDirty) {
        ldgInitSheet.getRange(2, 1, ldgLast - 1, ldgHdrs.length).setValues(ldgRows);
      }
    }
  }

  try { ensureAllStaffSubLedgersInSheet(ss); } catch (_) {}
  try { recalculateAllLedgerClosingBalances(ss); } catch (_) {}

  // Ensure Admins tab has default Owner PIN (2026) & Cashier PIN (1111)
  const adminSheet = ss.getSheetByName('Admins');
  if (adminSheet && adminSheet.getLastRow() <= 1) {
    const now = new Date().toISOString();
    adminSheet.appendRow(['ADM-1', 'Main Owner', 'Owner', '2026', true, now]);
    adminSheet.appendRow(['ADM-2', 'Counter Staff', 'Cashier', '1111', true, now]);
  }
}

function updateBrandToDaily2KartInSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date().toISOString();
  ensureInitialized();
  const map = getSettingsMap();

  const curAdminHdr = (map.admin_header_cms && typeof map.admin_header_cms === 'object') ? map.admin_header_cms : {};
  upsertSetting('admin_header_cms', {
    ...curAdminHdr,
    erpTitle: 'DAILY2KART ERP'
  }, now);

  const curHdr = (map.header_cms && typeof map.header_cms === 'object') ? map.header_cms : {};
  upsertSetting('header_cms', {
    ...curHdr,
    cafeName: 'DAILY2KART'
  }, now);

  const curUpi = (map.upi_config && typeof map.upi_config === 'object') ? map.upi_config : {};
  upsertSetting('upi_config', {
    ...curUpi,
    payeeName: 'DAILY2KART'
  }, now);

  setupNativeFormulaTabs(ss);
  return { ok: true, brand: 'DAILY2KART', updatedAt: now };
}

function migrateOrdersUpdatedAtAfterRoute() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  if (!sheet) return { ok: false, reason: 'Orders sheet missing' };

  const targetHeaders = SHEET_SCHEMA.Orders;
  const lastRow = Math.max(1, sheet.getLastRow());
  const lastCol = Math.max(1, sheet.getLastColumn());
  const currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());

  if (lastRow <= 1) {
    sheet.getRange(1, 1, 1, targetHeaders.length).setValues([targetHeaders]).setFontWeight('bold');
    return { ok: true, migratedRows: 0 };
  }

  const rawRows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const remapped = rawRows.map(r => {
    const obj = {};
    currentHeaders.forEach((h, idx) => {
      if (h) obj[h] = r[idx];
    });
    return targetHeaders.map(th => (obj[th] !== undefined ? obj[th] : ''));
  });

  sheet.clearContents();
  sheet.getRange(1, 1, 1, targetHeaders.length).setValues([targetHeaders]).setFontWeight('bold');
  sheet.getRange(2, 1, remapped.length, targetHeaders.length).setValues(remapped);
  sheet.setFrozenRows(1);
  return { ok: true, migratedRows: remapped.length, headers: targetHeaders };
}

function fixOrdersNewColumnsAlignment() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  if (!sheet || sheet.getLastRow() <= 1) return { ok: true, alignedRows: 0 };

  ensureInitialized();
  const headers = resolveSheetWriteHeaders(sheet, SHEET_SCHEMA.Orders);
  const utrIdx = headers.indexOf('utrNo');
  const gpsIdx = headers.indexOf('gpsLink');
  const mailIdx = headers.indexOf('deliveryMailSent');
  const routeIdx = headers.indexOf('routeName');
  const updIdx = headers.indexOf('updatedAt');

  const lastRow = sheet.getLastRow();
  const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  let alignedRows = 0;

  for (let r = 0; r < data.length; r++) {
    const row = data[r];
    const utrVal = utrIdx !== -1 ? String(row[utrIdx] || '').trim() : '';
    const gpsVal = gpsIdx !== -1 ? String(row[gpsIdx] || '').trim() : '';
    const updVal = updIdx !== -1 ? String(row[updIdx] || '').trim() : '';
    const looksLikeIsoDate = /^\d{4}-\d{2}-\d{2}T/.test(utrVal);

    if (looksLikeIsoDate && !gpsVal) {
      if (!updVal && updIdx !== -1) {
        row[updIdx] = utrVal;
      }
      row[utrIdx] = '';
      if (mailIdx !== -1 && String(row[mailIdx] || '').trim() === '') {
        row[mailIdx] = false;
      }
      if (routeIdx !== -1 && row[routeIdx] === undefined) {
        row[routeIdx] = '';
      }
      alignedRows++;
    }
  }

  if (alignedRows > 0) {
    sheet.getRange(2, 1, data.length, headers.length).setValues(data);
  }
  return { ok: true, alignedRows: alignedRows, totalRows: data.length };
}

function protectCriticalSheetRanges() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const protectedTabs = ['ProfitLoss_Live', 'B2B_GST_Register', 'PortalSettings', 'AccountingEntries', 'Admins'];
  const summary = [];

  protectedTabs.forEach(tabName => {
    const sh = ss.getSheetByName(tabName);
    if (!sh) return;
    const existing = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    existing.forEach(p => { try { p.remove(); } catch (_) {} });
    const prot = sh.protect().setDescription('DAILY2KART ERP Protected Tab: ' + tabName);
    prot.setWarningOnly(true);
    summary.push(tabName + ' (Warning-Protected)');
  });

  const ordSheet = ss.getSheetByName('Orders');
  if (ordSheet) {
    const existingRanges = ordSheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
    existingRanges.forEach(p => { try { p.remove(); } catch (_) {} });
    const hdrRange = ordSheet.getRange(1, 1, 1, Math.max(1, ordSheet.getLastColumn()));
    const rProt = hdrRange.protect().setDescription('Orders Header Row Protected');
    rProt.setWarningOnly(true);
    summary.push('Orders!1:1 (Header Protected)');
  }

  return { ok: true, protected: summary };
}

function repairAllSheetHeaders() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date().toISOString();
  setupDatabase();
  ensureInitialized();

  const map = getSettingsMap();
  if (!map.admin_header_cms) {
    upsertSetting('admin_header_cms', { erpTitle: 'DAILY2KART ERP', logoUrl: '' }, now);
  }
  if (!map.signature_pairings) {
    upsertSetting('signature_pairings', [
      { id: 'pair-1', title: '☕ + 🥠 Chai & Samosa', itemIds: ['itm-1', 'itm-5'], comboPrice: 65, active: true },
      { id: 'pair-2', title: '🥤 + 🍫 Cold Coffee & Brownie', itemIds: ['itm-3', 'itm-8'], comboPrice: 150, active: true }
    ], now);
  }
  if (!map.buyer_home_feeds) {
    upsertSetting('buyer_home_feeds', [
          {
            id: 'feed-1',
            platform: 'YouTube Shorts',
            badge: '🔥 Evening Offer',
            title: 'Outlet Discount & Evening Combo Reel',
            caption: 'Freshly brewed tea & crispy snacks — special outlet discount live now!',
            posterUrl: '',
            reelUrl: 'https://www.youtube.com/shorts/',
            active: true
          },
          {
            id: 'feed-2',
            platform: 'Instagram Reel',
            badge: '⚡ Daily Deal',
            title: 'Behind the Counter • DAILY2KART',
            caption: 'Watch how your order is packed fresh & fast on DAILY2KART.',
            posterUrl: '',
            reelUrl: 'https://www.instagram.com/reels/',
            active: true
          }
        ], now);
  }
  if (!map.buyer_payment_methods) {
    upsertSetting('buyer_payment_methods', { upi: true, cash: true }, now);
  }
  if (!map.payment_gateway_config) {
    upsertSetting('payment_gateway_config', {
      enabled: true,
      provider: 'Cashfree',
      merchantId: '890403b7b32bf08b6a35629cd9304098',
      mode: 'Live',
      checkoutUrl: 'https://cfpe.me/nirmalkumarparida',
      buttonLabel: 'PAY ONLINE'
    }, now);
  }
  setupNativeFormulaTabs(ss);
  return { repaired: true, tabs: Object.keys(SHEET_SCHEMA).concat(['ProfitLoss_Live', 'B2B_GST_Register']) };
}


const AWAITING_PAYMENT_TIMEOUT_HOURS = 6;
const AWAITING_PAYMENT_TIMEOUT_MS = AWAITING_PAYMENT_TIMEOUT_HOURS * 60 * 60 * 1000;

function parseOrderCreatedMillis(o) {
  if (o && o.updatedAt) {
    const dt = new Date(o.updatedAt);
    if (!isNaN(dt.getTime())) return dt.getTime();
  }
  const dateStr = String((o && o.date) || '').trim();
  const timeStr = String((o && o.time) || '').trim();
  if (dateStr) {
    const combined = timeStr ? (dateStr + ' ' + timeStr) : (dateStr + ' 00:00:00');
    const parsed = new Date(combined);
    if (!isNaN(parsed.getTime())) return parsed.getTime();
  }
  return 0;
}

function cleanupExpiredAwaitingOrders() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  if (!sheet || sheet.getLastRow() <= 1) return { cancelledCount: 0 };

  const headers = SHEET_SCHEMA.Orders;
  const data = sheet.getDataRange().getValues();
  const statusIdx = headers.indexOf('status');
  const cancelIdx = headers.indexOf('cancelReason');
  const updIdx = headers.indexOf('updatedAt');
  const dateIdx = headers.indexOf('date');
  const timeIdx = headers.indexOf('time');

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let cancelledCount = 0;

  for (let r = 1; r < data.length; r++) {
    const st = String(data[r][statusIdx] || '').trim();
    if (st === 'Awaiting Payment') {
      const createdMs = parseOrderCreatedMillis({
        updatedAt: data[r][updIdx],
        date: data[r][dateIdx],
        time: data[r][timeIdx]
      });
      if (createdMs > 0 && (nowMs - createdMs) >= AWAITING_PAYMENT_TIMEOUT_MS) {
        sheet.getRange(r + 1, statusIdx + 1).setValue('Cancelled');
        if (cancelIdx !== -1) {
          sheet.getRange(r + 1, cancelIdx + 1).setValue('Auto-cancelled: Payment not completed within 6 hours');
        }
        if (updIdx !== -1) {
          sheet.getRange(r + 1, updIdx + 1).setValue(nowIso);
        }
        cancelledCount++;
      }
    }
  }
  return { cancelledCount: cancelledCount, checkedAt: nowIso };
}

function setupAwaitingPaymentCleanupTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(t => {
    if (t.getHandlerFunction() === 'cleanupExpiredAwaitingOrders') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('cleanupExpiredAwaitingOrders')
    .timeBased()
    .everyMinutes(30)
    .create();
  return { scheduled: 'Every 30 minutes (6-hour Awaiting Payment auto-cancel)' };
}

function buildSyncPayload(action) {
  try { cleanupExpiredAwaitingOrders(); } catch (_) {}
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const categories = readSheetObjects(ss.getSheetByName('Categories')).map(c => ({
    ...c,
    id: String(c.id).trim(),
    order: Number(c.order) || 1,
    visible: c.visible === true || String(c.visible).toLowerCase() === 'true'
  }));

  const items = readSheetObjects(ss.getSheetByName('Items')).map(i => ({
    ...i,
    id: String(i.id).trim(),
    categoryId: String(i.categoryId).trim(),
    price: Number(i.price) || 0,
    variants: Array.isArray(i.variants) ? i.variants : safeJsonParse(i.variants_json, [])
  }));

  const settingsRows = readSheetObjects(ss.getSheetByName('PortalSettings'));
  const settings = {};
  settingsRows.forEach(r => {
    settings[String(r.key).trim()] = safeJsonParse(r.value_json, r.value_json);
  });

  const orders = readSheetObjects(ss.getSheetByName('Orders')).map(o => ({
    ...o,
    id: String(o.id).trim(),
    token: Number(o.token) || 0,
    items: safeJsonParse(o.items_json, []),
    totalQty: Number(o.totalQty) || 0,
    subtotal: Number(o.subtotal) || 0,
    packagingFee: Number(o.packagingFee) || 0,
    deliveryFee: Number(o.deliveryFee) || 0,
    discountAmount: Number(o.discountAmount) || 0,
    totalAmount: Number(o.totalAmount) || 0,
    buyerPhone: String(o.buyerPhone || '').trim(),
    accountType: o.accountType || 'Public',
    gstin: String(o.gstin || '').trim(),
    businessName: String(o.businessName || '').trim(),
    utrNo: String(o.utrNo || '').trim(),
    gpsLink: String(o.gpsLink || '').trim(),
    deliveryMailSent: o.deliveryMailSent === true || String(o.deliveryMailSent).toLowerCase() === 'true' || String(o.deliveryMailSent).toUpperCase() === 'SENT',
    routeName: String(o.routeName || '').trim(),
    pinned: o.pinned === true || String(o.pinned).toLowerCase() === 'true'
  }));

  try { cleanupExpiredSupportTickets(); } catch (_) {}
  const supportTickets = readSheetObjects(ss.getSheetByName('Support_Tickets')).map(t => ({
    ...t,
    id: String(t.id || '').trim(),
    buyerId: String(t.buyerId || t.buyerPhone || '').trim(),
    buyerName: String(t.buyerName || '').trim(),
    buyerPhone: String(t.buyerPhone || '').trim(),
    orderId: String(t.orderId || '').trim(),
    tokenNo: String(t.tokenNo || '').trim(),
    subject: String(t.subject || '').trim(),
    description: String(t.description || '').trim(),
    attachmentJpg: String(t.attachmentJpg || '').trim(),
    messages: safeJsonParse(t.messagesJson, []),
    status: String(t.status || 'Open').trim(),
    lastReplyBy: String(t.lastReplyBy || '').trim(),
    adminRepliedAt: String(t.adminRepliedAt || '').trim(),
    closedAt: String(t.closedAt || '').trim(),
    reopenCount: Number(t.reopenCount) || 0,
    rating: Number(t.rating) || 0
  }));

  const buyersRaw = readSheetObjects(ss.getSheetByName('Buyers')).map(b => {
    const p10 = String(b.phone || '').replace(/\D/g, '').slice(-10);
    return {
      ...b,
      phone: p10 || String(b.phone || '').trim(),
      email: String(b.email || '').trim().toLowerCase(),
      buyerId: String(b.buyerId || '').trim() || buildBuyerIdFromPhone(p10 || b.phone)
    };
  });

  if (action === 'syncBuyer') {
    return { categories, items, orders, settings, supportTickets, buyers: buyersRaw };
  }

  if (action === 'syncDelivery') {
    const deliveryRiders = readSheetObjects(ss.getSheetByName('DeliveryRiders')).map(r => ({
      ...r,
      id: String(r.id).trim(),
      name: String(r.name || '').trim(),
      phone: String(r.phone || '').trim(),
      vehicle: String(r.vehicle || 'Bike').trim(),
      active: r.active === true || String(r.active).toLowerCase() === 'true'
    }));
    const deliveryOrders = orders.filter(o => String(o.mode || '').trim() === 'Delivery');
    return {
      orders: deliveryOrders,
      deliveryRiders: deliveryRiders,
      settings: {
        header_cms: settings.header_cms || {},
        delivery_config: settings.delivery_config || {}
      }
    };
  }

  const admins = readSheetObjects(ss.getSheetByName('Admins')).map(a => ({
    ...a,
    id: String(a.id).trim(),
    pin: String(a.pin).trim(),
    active: a.active === true || String(a.active).toLowerCase() === 'true'
  }));

  const ledgers = readSheetObjects(ss.getSheetByName('AccountingLedgers')).map(l => {
    const pId = String(l.parentLedgerId || '').trim() || '-';
    const isChild = pId !== '' && pId !== '-';
    return {
      ...l,
      id: String(l.id).trim(),
      openingBalance: Number(l.openingBalance) || 0,
      closingBalance: Number(l.closingBalance !== undefined && l.closingBalance !== '' ? l.closingBalance : (l.openingBalance || 0)),
      parentLedgerId: pId,
      isDefault: isChild ? false : (l.isDefault === true || String(l.isDefault).toLowerCase() === 'true' || l.isDefault === '' || l.isDefault === undefined)
    };
  });

  const accountingEntries = readSheetObjects(ss.getSheetByName('AccountingEntries')).map(e => ({
    ...e,
    id: String(e.id).trim(),
    ledgerId: String(e.ledgerId || '').trim(),
    subAccountId: String(e.subAccountId || '').trim(),
    amount: Number(e.amount) || 0
  }));

  const inventory = readSheetObjects(ss.getSheetByName('Inventory')).map(inv => ({
    ...inv,
    id: String(inv.id).trim(),
    currentStock: Number(inv.currentStock) || 0,
    minStock: Number(inv.minStock) || 0,
    unitCost: Number(inv.unitCost) || 0
  }));

  const suppliers = readSheetObjects(ss.getSheetByName('Suppliers')).map(sup => ({
    ...sup,
    id: String(sup.id).trim(),
    balanceDue: Number(sup.balanceDue) || 0,
    ledgerId: String(sup.ledgerId || 'LDG-7').trim() || 'LDG-7'
  }));

  const cashClosings = readSheetObjects(ss.getSheetByName('Daily_Closing_Cashbook')).map(cc => ({
    ...cc,
    id: String(cc.id).trim(),
    openingCash: Number(cc.openingCash) || 0,
    cashSales: Number(cc.cashSales) || 0,
    cashExpenses: Number(cc.cashExpenses) || 0,
    expectedCash: Number(cc.expectedCash) || 0,
    actualCash: Number(cc.actualCash) || 0,
    difference: Number(cc.difference) || 0
  }));

  const deliveryRiders = enrichDeliveryRidersWithCod(
    readSheetObjects(ss.getSheetByName('DeliveryRiders')).map(r => ({
      ...r,
      id: String(r.id).trim(),
      name: String(r.name || '').trim(),
      phone: String(r.phone || '').trim(),
      vehicle: String(r.vehicle || 'Bike').trim(),
      active: r.active === true || String(r.active).toLowerCase() === 'true',
      codReceivable: Number(r.codReceivable || 0),
      ledgerId: String(r.ledgerId || 'LDG-8').trim() || 'LDG-8'
    })),
    orders
  );

  const cbSheetObj = ss.getSheetByName('CASH_BANK');
  const cashBankAccounts = cbSheetObj
    ? readSheetObjects(cbSheetObj)
        .filter(r => String(r.accountName || r.name || '').trim() !== '')
        .map(r => ({
          id: String(r.id || '').trim() || ('CBA-' + String(r.accountName || '').replace(/\W+/g, '').slice(0, 8)),
          accountName: String(r.accountName || r.name || '').trim(),
          name: String(r.accountName || r.name || '').trim(),
          accountType: String(r.accountType || r.subType || 'Cash').trim(),
          subType: String(r.accountType || r.subType || 'Cash').trim(),
          accountRef: String(r.accountRef || '-').trim() || '-',
          openingBalance: Number(r.openingBalance) || 0,
          closingBalance: Number(r.closingBalance) || 0,
          isDefault: r.isDefault === true || String(r.isDefault).toLowerCase() === 'true' || String(r.id || '').trim() === 'CBA-CASH-DEFAULT',
          ledgerId: 'LDG-5',
          updatedAt: r.updatedAt || ''
        }))
    : [];

  if (cashBankAccounts.length > 0) {
    settings.cash_bank_accounts = cashBankAccounts;
  }

  const staffMembers = readSheetObjects(ss.getSheetByName('StaffMembers')).map(s => ({
    ...s,
    id: String(s.id || '').trim(),
    name: String(s.name || '').trim(),
    phone: String(s.phone || '').trim(),
    role: String(s.role || 'Staff').trim(),
    pin: String(s.pin || '').trim(),
    monthlySalary: Number(s.monthlySalary) || 0,
    pfEnabled: s.pfEnabled === true || String(s.pfEnabled).toLowerCase() === 'true',
    pfPercent: Number(s.pfPercent ?? 12),
    esiEnabled: s.esiEnabled === true || String(s.esiEnabled).toLowerCase() === 'true',
    esiPercent: Number(s.esiPercent ?? 0.75),
    ledgerId: String(s.ledgerId || 'LDG-9').trim() || 'LDG-9',
    subLedgerId: String(s.subLedgerId || '').trim(),
    active: s.active !== false && String(s.active).toLowerCase() !== 'false'
  }));

  const staffAttendance = readSheetObjects(ss.getSheetByName('StaffAttendance')).map(a => ({
    ...a,
    id: String(a.id || '').trim(),
    date: String(a.date || '').trim(),
    staffId: String(a.staffId || '').trim(),
    staffName: String(a.staffName || '').trim(),
    status: String(a.status || 'P').trim(),
    distanceMeters: a.distanceMeters !== '' && a.distanceMeters !== null && a.distanceMeters !== undefined ? Number(a.distanceMeters) : null
  }));

  const staffPayroll = readSheetObjects(ss.getSheetByName('StaffPayroll')).map(p => ({
    ...p,
    id: String(p.id || '').trim(),
    month: String(p.month || '').trim(),
    staffId: String(p.staffId || '').trim(),
    monthDays: Number(p.monthDays) || 30,
    presentDays: Number(p.presentDays) || 0,
    absentDays: Number(p.absentDays) || 0,
    paidLeaveDays: Number(p.paidLeaveDays) || 0,
    unpaidLeaveDays: Number(p.unpaidLeaveDays) || 0,
    payableDays: Number(p.payableDays) || 0,
    monthlySalary: Number(p.monthlySalary) || 0,
    grossEarned: Number(p.grossEarned) || 0,
    pfDeduction: Number(p.pfDeduction) || 0,
    esiDeduction: Number(p.esiDeduction) || 0,
    bonusOrAdvance: Number(p.bonusOrAdvance) || 0,
    netPayable: Number(p.netPayable) || 0
  }));

  if (action === 'syncStaff') {
    return {
      staffMembers,
      staffAttendance,
      settings: {
        header_cms: settings.header_cms || {},
        hrm_config: settings.hrm_config || {}
      }
    };
  }

  return { categories, items, orders, settings, admins, ledgers, accountingEntries, inventory, suppliers, cashClosings, deliveryRiders, supportTickets, buyers: buyersRaw, cashBankAccounts, staffMembers, staffAttendance, staffPayroll };
}

function handleOrderReversalIfNeeded(orderObj, now) {
  if (!orderObj || !orderObj.id) return;
  const st = String(orderObj.status || '').trim();
  if (st !== 'Cancelled' && st !== 'Returned') return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('AccountingEntries');
  if (!sheet || sheet.getLastRow() <= 1) return;

  const saleId = 'VCH-SALE-' + String(orderObj.id).trim();
  const revId = 'VCH-REV-' + String(orderObj.id).trim();
  const data = sheet.getDataRange().getValues();
  let saleAmount = Number(orderObj.totalAmount || 0);
  let hasSaleVoucher = false;
  let hasRevVoucher = false;

  for (let r = 1; r < data.length; r++) {
    const vid = String(data[r][0] || '').trim();
    if (vid === saleId) {
      hasSaleVoucher = true;
      const amt = Number(data[r][7] || 0);
      if (amt > 0) saleAmount = amt;
    } else if (vid === revId) {
      hasRevVoucher = true;
    }
  }

  if (hasSaleVoucher && !hasRevVoucher && saleAmount > 0) {
    const isDeliveryCod = String(orderObj.mode || '').trim() === 'Delivery' && String(orderObj.paymentMethod || '').toUpperCase() === 'CASH';
    const isUpiOrder = !isDeliveryCod && String(orderObj.paymentMethod || '').toUpperCase() === 'UPI';
    const riderTag = String(orderObj.deliveryBoyName || '').trim() || 'Unassigned';
    const upiResolved = isUpiOrder ? resolveCashBankSubAccountForMode(ss, 'UPI') : { subAccountId: '', paymentMode: orderObj.paymentMethod || 'Cash' };
    const revObj = {
      id: revId,
      date: now.slice(0, 10),
      voucherNo: 'REV-#' + (orderObj.token || ''),
      ledgerId: 'LDG-4',
      ledgerName: 'Counter & B2B Sales Income',
      accountType: 'Income',
      entrySide: 'Dr',
      amount: saleAmount,
      paymentMode: isDeliveryCod ? 'COD Receivable' : (upiResolved.paymentMode || orderObj.paymentMethod || 'Cash'),
      narration: `Auto-reversal for ${st} Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`,
      createdBy: orderObj.processedBy || 'Auto-POS',
      updatedAt: now,
      subAccountId: isUpiOrder ? (upiResolved.subAccountId || '') : ''
    };
    appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, revObj);

    if (isUpiOrder) {
      const upiRevId = 'VCH-UPIREV-' + String(orderObj.id).trim();
      let hasUpiRev = false;
      for (let r = 1; r < data.length; r++) {
        if (String(data[r][0]).trim() === upiRevId) {
          hasUpiRev = true;
          break;
        }
      }
      if (!hasUpiRev) {
        appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, {
          id: upiRevId,
          date: now.slice(0, 10),
          voucherNo: 'REV-#' + (orderObj.token || ''),
          ledgerId: 'LDG-5',
          ledgerName: upiResolved.paymentMode || 'Online ~Inhouse Sales UPI Gateway',
          accountType: 'Asset',
          entrySide: 'Dr',
          amount: saleAmount,
          paymentMode: upiResolved.paymentMode || 'Online ~Inhouse Sales UPI Gateway',
          narration: `UPI / Cashfree Refund Reversal (${st}) Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`,
          createdBy: orderObj.processedBy || 'Auto-POS',
          updatedAt: now,
          subAccountId: upiResolved.subAccountId || ''
        });
      }
    }

    if (isDeliveryCod) {
      const codRevId = 'VCH-CODREV-' + String(orderObj.id).trim();
      let hasCodRev = false;
      for (let r = 1; r < data.length; r++) {
        if (String(data[r][0]).trim() === codRevId) {
          hasCodRev = true;
          break;
        }
      }
      if (!hasCodRev) {
        appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, {
          id: codRevId,
          date: now.slice(0, 10),
          voucherNo: 'REV-#' + (orderObj.token || ''),
          ledgerId: 'LDG-8',
          ledgerName: 'Sundry Debtors (COD Receivable)',
          accountType: 'Asset',
          entrySide: 'Cr',
          amount: saleAmount,
          paymentMode: 'COD Receivable',
          narration: `COD Receivable Reversal (${st}) Order #${orderObj.token} • Rider: ${riderTag}`,
          createdBy: orderObj.processedBy || 'Auto-POS',
          updatedAt: now
        });
      }
    }
  }
}

function resolveCashBankSubAccountForMode(ss, rawMode, explicitSubId) {
  const modeLow = String(rawMode || '').trim().toLowerCase();
  const subClean = String(explicitSubId || '').trim();
  const cbSheet = ss.getSheetByName('CASH_BANK');
  const cbRows = cbSheet ? readSheetObjects(cbSheet) : [];
  if (subClean) {
    const byId = cbRows.find(r => String(r.id || '').trim() === subClean);
    if (byId) {
      return {
        subAccountId: String(byId.id || subClean).trim(),
        paymentMode: String(byId.accountName || rawMode || 'Cash in Hand').trim()
      };
    }
  }
  if (modeLow === 'cash' || modeLow === 'cash in hand') {
    const defCash = cbRows.find(r => String(r.id || '').trim() === 'CBA-CASH-DEFAULT' || String(r.accountType || '').trim().toLowerCase() === 'cash');
    return {
      subAccountId: defCash ? String(defCash.id || 'CBA-CASH-DEFAULT').trim() : 'CBA-CASH-DEFAULT',
      paymentMode: defCash ? String(defCash.accountName || 'Cash in Hand').trim() : 'Cash in Hand'
    };
  }
  if (modeLow === 'upi') {
    const upiAcc = cbRows.find(r => String(r.accountType || '').trim().toLowerCase().includes('upi') || String(r.accountType || '').trim().toLowerCase().includes('wallet'));
    if (upiAcc) {
      return {
        subAccountId: String(upiAcc.id || '').trim(),
        paymentMode: String(upiAcc.accountName || 'UPI').trim()
      };
    }
  }
  if (modeLow === 'card') {
    const cardAcc = cbRows.find(r => String(r.accountType || '').trim().toLowerCase() === 'card');
    if (cardAcc) {
      return {
        subAccountId: String(cardAcc.id || '').trim(),
        paymentMode: String(cardAcc.accountName || 'Card').trim()
      };
    }
  }
  if (modeLow === 'bank' || modeLow === 'bank transfer') {
    const bankAcc = cbRows.find(r => String(r.accountType || '').trim().toLowerCase() === 'bank');
    if (bankAcc) {
      return {
        subAccountId: String(bankAcc.id || '').trim(),
        paymentMode: String(bankAcc.accountName || 'Bank Transfer').trim()
      };
    }
  }
  const exactAcc = cbRows.find(r => String(r.accountName || '').trim().toLowerCase() === modeLow);
  if (exactAcc) {
    return {
      subAccountId: String(exactAcc.id || '').trim(),
      paymentMode: String(exactAcc.accountName || rawMode).trim()
    };
  }
  return { subAccountId: '', paymentMode: rawMode || 'UPI' };
}

function autoPostOrderSaleToAccounting(orderObj, now) {
  const status = String(orderObj.status || '');
  if (status !== 'Completed' && status !== 'Delivered') return;
  const amount = Number(orderObj.totalAmount || 0);
  if (amount <= 0) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('AccountingEntries');
  const autoId = 'VCH-SALE-' + String(orderObj.id).trim();
  const data = sheet.getDataRange().getValues();
  for (let r = 1; r < data.length; r++) {
    if (String(data[r][0]).trim() === autoId) return;
  }

  const isDeliveryCod = String(orderObj.mode || '').trim() === 'Delivery' && String(orderObj.paymentMethod || '').toUpperCase() === 'CASH';
  const resolvedCb = isDeliveryCod
    ? { subAccountId: '', paymentMode: 'COD Receivable' }
    : resolveCashBankSubAccountForMode(ss, orderObj.paymentMethod || 'UPI');
  const effectivePayMode = resolvedCb.paymentMode;
  const sourceLabel = String(orderObj.source || 'Online').trim();
  const narrationText = isDeliveryCod
    ? `Auto-posted COD Credit Sale Order #${orderObj.token} (${orderObj.buyerName || 'Guest'}) [Baki / Receivable]`
    : `Auto-posted ${sourceLabel} Order #${orderObj.token} (${orderObj.buyerName || 'Guest'})`;

  const rowObj = {
    id: autoId,
    date: orderObj.date || now.slice(0, 10),
    voucherNo: 'SALE-#' + (orderObj.token || ''),
    ledgerId: 'LDG-4',
    ledgerName: 'Counter & B2B Sales Income',
    accountType: 'Income',
    entrySide: 'Cr',
    amount: amount,
    paymentMode: effectivePayMode,
    narration: narrationText,
    createdBy: orderObj.processedBy || 'Auto-POS',
    updatedAt: now,
    subAccountId: resolvedCb.subAccountId || ''
  };
  appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, rowObj);

  // True Double-Entry Asset/Receivable leg for Delivery COD (Sundry Debtors Dr.)
  if (isDeliveryCod) {
    const recId = 'VCH-CODREC-' + String(orderObj.id).trim();
    const freshData = sheet.getDataRange().getValues();
    let recExists = false;
    for (let r = 1; r < freshData.length; r++) {
      if (String(freshData[r][0]).trim() === recId) {
        recExists = true;
        break;
      }
    }
    if (!recExists) {
      const riderTag = String(orderObj.deliveryBoyName || '').trim() || 'Unassigned';
      appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, {
        id: recId,
        date: orderObj.date || now.slice(0, 10),
        voucherNo: 'SALE-#' + (orderObj.token || ''),
        ledgerId: 'LDG-8',
        ledgerName: 'Sundry Debtors (COD Receivable)',
        accountType: 'Asset',
        entrySide: 'Dr',
        amount: amount,
        paymentMode: 'COD Receivable',
        narration: `COD Receivable (Baki) Order #${orderObj.token} • Rider: ${riderTag} (${orderObj.buyerName || 'Guest'})`,
        createdBy: orderObj.processedBy || 'Auto-POS',
        updatedAt: now,
        subAccountId: ''
      });
    }
  }
}

function handleSaveInventoryItem(item, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Inventory');
  const rowObj = {
    id: item.id || ('INV-' + Date.now().toString().slice(-5)),
    name: String(item.name || '').trim(),
    unit: item.unit || 'Kg',
    currentStock: Number(item.currentStock) || 0,
    minStock: Number(item.minStock) || 0,
    unitCost: Number(item.unitCost) || 0,
    supplierId: item.supplierId || '',
    supplierName: item.supplierName || '',
    updatedAt: now
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.Inventory, rowObj);
  refreshInventoryRowHighlights(sheet);
  return rowObj;
}

function handleAdjustInventoryStock(body, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Inventory');
  const headers = SHEET_SCHEMA.Inventory;
  const data = sheet.getDataRange().getValues();
  const idIdx = headers.indexOf('id');
  const curIdx = headers.indexOf('currentStock');
  const updIdx = headers.indexOf('updatedAt');

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idIdx]).trim() === String(body.itemId).trim()) {
      const nextStock = Math.max(0, Number(data[r][curIdx] || 0) + Number(body.delta || 0));
      sheet.getRange(r + 1, curIdx + 1).setValue(nextStock);
      sheet.getRange(r + 1, updIdx + 1).setValue(now);
      refreshInventoryRowHighlights(sheet);
      return { id: body.itemId, currentStock: nextStock };
    }
  }
  throw new Error('Inventory item not found');
}

function refreshInventoryRowHighlights(sheet) {
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return;
  const data = sheet.getRange(2, 1, lastRow - 1, SHEET_SCHEMA.Inventory.length).getValues();
  data.forEach((row, idx) => {
    const cur = Number(row[3] || 0);
    const min = Number(row[4] || 0);
    const range = sheet.getRange(idx + 2, 1, 1, SHEET_SCHEMA.Inventory.length);
    if (cur <= min) {
      range.setBackground('#fee2e2');
    } else {
      range.setBackground('#ffffff');
    }
  });
}

function handleSaveSupplier(supplier, now) {
  const safeSup = (supplier && typeof supplier === 'object') ? supplier : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Suppliers');
  const rowObj = {
    id: safeSup.id || ('SUP-' + Date.now().toString().slice(-5)),
    name: String(safeSup.name || '').trim(),
    phone: String(safeSup.phone || '').trim(),
    category: safeSup.category || 'General',
    balanceDue: Number(safeSup.balanceDue) || 0,
    updatedAt: ts,
    ledgerId: String(safeSup.ledgerId || 'LDG-7').trim() || 'LDG-7'
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.Suppliers, rowObj);
  return rowObj;
}

function handleRecordSupplierTransaction(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const supSheet = ss.getSheetByName('Suppliers');
  const headers = SHEET_SCHEMA.Suppliers;
  const data = supSheet.getDataRange().getValues();
  const idIdx = headers.indexOf('id');
  const nameIdx = headers.indexOf('name');
  const balIdx = headers.indexOf('balanceDue');
  const updIdx = headers.indexOf('updatedAt');

  const rawAmt = Number(safeBody.amount);
  const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Number(rawAmt.toFixed(2)) : 0;
  if (amount <= 0) {
    return { recorded: false, skipped: true, reason: 'Missing or zero supplier amount' };
  }

  let supName = safeBody.supplierName || 'Vendor';
  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idIdx]).trim() === String(safeBody.supplierId || '').trim()) {
      supName = String(data[r][nameIdx]);
      const curBal = Number(data[r][balIdx] || 0);
      const nextBal = safeBody.txType === 'CreditPurchase' ? (curBal + amount) : Math.max(0, curBal - amount);
      supSheet.getRange(r + 1, balIdx + 1).setValue(nextBal);
      supSheet.getRange(r + 1, updIdx + 1).setValue(ts);
      break;
    }
  }

  const supIdClean = String(safeBody.supplierId || '').trim();
  const isCreditTx = safeBody.txType === 'CreditPurchase';
  const resolvedCb = isCreditTx
    ? { subAccountId: '', paymentMode: 'Credit' }
    : resolveCashBankSubAccountForMode(ss, safeBody.paymentMode || 'Cash', safeBody.subAccountId || '');
  const vchCode = 'SUP-' + Date.now().toString().slice(-5);

  const entryObj = {
    id: 'VCH-SUP-' + Date.now().toString().slice(-6),
    date: safeBody.date || ts.slice(0, 10),
    voucherNo: vchCode,
    ledgerId: 'LDG-7',
    ledgerName: 'Vendor Payables & Dues',
    accountType: 'Liability',
    entrySide: isCreditTx ? 'Cr' : 'Dr',
    amount: amount,
    paymentMode: isCreditTx ? 'Credit' : (resolvedCb.paymentMode || safeBody.paymentMode || 'Cash in Hand'),
    narration: `${isCreditTx ? 'Credit Purchase from' : 'Paid Vendor'} ${supName}${!isCreditTx && resolvedCb.paymentMode ? ' via ' + resolvedCb.paymentMode : ''}${safeBody.notes ? ' — ' + safeBody.notes : ''}`,
    createdBy: safeBody.createdBy || 'Owner',
    updatedAt: ts,
    subAccountId: supIdClean
  };
  const accSheet = ss.getSheetByName('AccountingEntries');
  appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, entryObj);

  if (!isCreditTx) {
    const bankCrObj = {
      id: 'VCH-SUPCB-' + Date.now().toString().slice(-6),
      date: safeBody.date || ts.slice(0, 10),
      voucherNo: vchCode,
      ledgerId: 'LDG-5',
      ledgerName: 'Cash & Bank Balance',
      accountType: 'Asset',
      entrySide: 'Cr',
      amount: amount,
      paymentMode: resolvedCb.paymentMode || 'Cash in Hand',
      narration: `Vendor Payment to ${supName} (${resolvedCb.paymentMode || 'Cash in Hand'})${safeBody.notes ? ' — ' + safeBody.notes : ''}`,
      createdBy: safeBody.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: resolvedCb.subAccountId || 'CBA-CASH-DEFAULT'
    };
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, bankCrObj);
  }

  recalculateAllLedgerClosingBalances(ss);
  return { recorded: true, entry: entryObj };
}

function handleRecordPurchaseVoucher(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const voucherType = String(safeBody.voucherType || 'Credit').trim();
  const supplierId = String(safeBody.supplierId || '').trim();
  const gstMode = String(safeBody.gstMode || 'CGST_SGST').trim();
  const billNo = String(safeBody.billNo || '').trim();
  const narrationNote = String(safeBody.narration || '').trim();
  const vchDate = String(safeBody.date || ts.slice(0, 10)).trim();

  // Support both multi-item array (`items: [...]`) and single-item payload
  const rawItems = Array.isArray(safeBody.items) && safeBody.items.length > 0
    ? safeBody.items
    : [{
        itemId: safeBody.itemId,
        itemName: safeBody.itemName,
        unit: safeBody.unit,
        qtyReceived: safeBody.qtyReceived,
        unitAmt: safeBody.unitAmt,
        igstRate: safeBody.igstRate,
        cgstRate: safeBody.cgstRate,
        sgstRate: safeBody.sgstRate
      }];

  const validLines = [];
  let totalTaxable = 0;
  let totalGst = 0;
  let grandTotal = 0;

  rawItems.forEach(line => {
    if (!line || typeof line !== 'object') return;
    const qty = Number(line.qtyReceived || 0);
    const rate = Number(line.unitAmt || 0);
    if (qty <= 0 || rate <= 0) return;
    const taxable = Number((qty * rate).toFixed(2));
    const igstR = Number(line.igstRate !== undefined ? line.igstRate : (safeBody.igstRate || 0));
    const cgstR = Number(line.cgstRate !== undefined ? line.cgstRate : (safeBody.cgstRate || 0));
    const sgstR = Number(line.sgstRate !== undefined ? line.sgstRate : (safeBody.sgstRate || 0));
    const effRate = gstMode === 'IGST' ? igstR : (cgstR + sgstR);
    const gstAmt = Number(((taxable * effRate) / 100).toFixed(2));
    const lineTotal = Number((taxable + gstAmt).toFixed(2));
    totalTaxable = Number((totalTaxable + taxable).toFixed(2));
    totalGst = Number((totalGst + gstAmt).toFixed(2));
    grandTotal = Number((grandTotal + lineTotal).toFixed(2));
    validLines.push({
      itemId: String(line.itemId || '').trim(),
      itemName: String(line.itemName || 'Raw Material').trim(),
      unit: String(line.unit || 'Unit').trim(),
      qtyReceived: qty,
      unitAmt: rate,
      taxable: taxable,
      effRate: effRate,
      gstAmt: gstAmt,
      lineTotal: lineTotal
    });
  });

  if (validLines.length === 0 || grandTotal <= 0) {
    return { recorded: false, skipped: true, reason: 'No valid purchase items or zero total' };
  }

  const resolvedCb = voucherType === 'Credit'
    ? { subAccountId: '', paymentMode: 'Credit' }
    : resolveCashBankSubAccountForMode(ss, safeBody.paymentMode || 'Cash in Hand', safeBody.subAccountId || '');
  const paymentMode = voucherType === 'Credit' ? 'Credit' : (resolvedCb.paymentMode || 'Cash in Hand');

  // 1. Resolve Supplier & update balanceDue if Credit
  const supSheet = ss.getSheetByName('Suppliers');
  const supHeaders = resolveSheetWriteHeaders(supSheet, SHEET_SCHEMA.Suppliers);
  const supData = supSheet.getDataRange().getValues();
  const sIdIdx = supHeaders.indexOf('id');
  const sNameIdx = supHeaders.indexOf('name');
  const sBalIdx = supHeaders.indexOf('balanceDue');
  const sUpdIdx = supHeaders.indexOf('updatedAt');
  const sLdgIdx = supHeaders.indexOf('ledgerId');

  let supName = String(safeBody.supplierName || 'Vendor').trim() || 'Vendor';
  let nextSupplierBal = 0;
  for (let r = 1; r < supData.length; r++) {
    if (String(supData[r][sIdIdx]).trim() === supplierId) {
      supName = String(supData[r][sNameIdx]).trim() || supName;
      const curBal = Number(supData[r][sBalIdx] || 0);
      nextSupplierBal = voucherType === 'Credit' ? Number((curBal + grandTotal).toFixed(2)) : curBal;
      if (voucherType === 'Credit' && sBalIdx !== -1) {
        supSheet.getRange(r + 1, sBalIdx + 1).setValue(nextSupplierBal);
      }
      if (sUpdIdx !== -1) supSheet.getRange(r + 1, sUpdIdx + 1).setValue(ts);
      if (sLdgIdx !== -1 && !String(supData[r][sLdgIdx] || '').trim()) {
        supSheet.getRange(r + 1, sLdgIdx + 1).setValue('LDG-7');
      }
      break;
    }
  }

  // 2. Update Inventory stock & latest unitCost for ALL line items
  const invSheet = ss.getSheetByName('Inventory');
  const invHeaders = resolveSheetWriteHeaders(invSheet, SHEET_SCHEMA.Inventory);
  const invData = invSheet.getDataRange().getValues();
  const iIdIdx = invHeaders.indexOf('id');
  const iNameIdx = invHeaders.indexOf('name');
  const iUnitIdx = invHeaders.indexOf('unit');
  const iCurIdx = invHeaders.indexOf('currentStock');
  const iCostIdx = invHeaders.indexOf('unitCost');
  const iSupIdIdx = invHeaders.indexOf('supplierId');
  const iSupNameIdx = invHeaders.indexOf('supplierName');
  const iUpdIdx = invHeaders.indexOf('updatedAt');

  validLines.forEach(ln => {
    for (let r = 1; r < invData.length; r++) {
      if (String(invData[r][iIdIdx]).trim() === ln.itemId) {
        ln.itemName = String(invData[r][iNameIdx]).trim() || ln.itemName;
        ln.unit = String(invData[r][iUnitIdx]).trim() || ln.unit;
        const curStk = Number(invData[r][iCurIdx] || 0);
        const nxtStk = Number((curStk + ln.qtyReceived).toFixed(3));
        invData[r][iCurIdx] = nxtStk;
        if (iCurIdx !== -1) invSheet.getRange(r + 1, iCurIdx + 1).setValue(nxtStk);
        if (iCostIdx !== -1) invSheet.getRange(r + 1, iCostIdx + 1).setValue(ln.unitAmt);
        if (iSupIdIdx !== -1 && supplierId) invSheet.getRange(r + 1, iSupIdIdx + 1).setValue(supplierId);
        if (iSupNameIdx !== -1 && supName) invSheet.getRange(r + 1, iSupNameIdx + 1).setValue(supName);
        if (iUpdIdx !== -1) invSheet.getRange(r + 1, iUpdIdx + 1).setValue(ts);
        break;
      }
    }
  });
  refreshInventoryRowHighlights(invSheet);

  // 3. Post Consolidated Double-Entry AccountingEntries
  const accSheet = ss.getSheetByName('AccountingEntries');
  const vchNo = billNo ? ('PUR-' + billNo) : ('PUR-' + Date.now().toString().slice(-5));
  const itemsSummary = validLines
    .map(ln => `${ln.qtyReceived} ${ln.unit} ${ln.itemName} @ ₹${ln.unitAmt.toFixed(2)}`)
    .join(', ');
  const gstDesc = totalGst > 0
    ? `${gstMode === 'IGST' ? 'IGST' : 'CGST+SGST'} ₹${totalGst.toFixed(2)}`
    : 'No GST';
  const fullNarration = `Purchase [${voucherType} • ${validLines.length} item${validLines.length > 1 ? 's' : ''}]: ${itemsSummary} + ${gstDesc} | Vendor: ${supName}${billNo ? ' | Bill: ' + billNo : ''}${narrationNote ? ' — ' + narrationNote : ''}`;

  const expEntry = {
    id: 'VCH-PUR-' + Date.now().toString().slice(-6),
    date: vchDate,
    voucherNo: vchNo,
    ledgerId: 'LDG-1',
    ledgerName: 'Milk, Tea & Raw Materials',
    accountType: 'Expense',
    entrySide: 'Dr',
    amount: grandTotal,
    paymentMode: paymentMode,
    narration: fullNarration,
    createdBy: safeBody.createdBy || 'Owner',
    updatedAt: ts,
    subAccountId: supplierId
  };
  appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, expEntry);

  if (voucherType === 'Credit') {
    const crEntry = {
      id: 'VCH-PURCR-' + Date.now().toString().slice(-6),
      date: vchDate,
      voucherNo: vchNo,
      ledgerId: 'LDG-7',
      ledgerName: 'Vendor Payables & Dues',
      accountType: 'Liability',
      entrySide: 'Cr',
      amount: grandTotal,
      paymentMode: 'Credit',
      narration: `Credit Purchase Payable (${supName} • ${validLines.length} items)${billNo ? ' • Bill #' + billNo : ''}${narrationNote ? ' — ' + narrationNote : ''}`,
      createdBy: safeBody.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: supplierId
    };
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, crEntry);
  } else {
    const payEntry = {
      id: 'VCH-PURPD-' + Date.now().toString().slice(-6),
      date: vchDate,
      voucherNo: vchNo,
      ledgerId: 'LDG-5',
      ledgerName: 'Cash & Bank Balance',
      accountType: 'Asset',
      entrySide: 'Cr',
      amount: grandTotal,
      paymentMode: paymentMode,
      narration: `Instant Purchase Payment to ${supName} via ${paymentMode}${billNo ? ' • Bill #' + billNo : ''}${narrationNote ? ' — ' + narrationNote : ''}`,
      createdBy: safeBody.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: resolvedCb.subAccountId || 'CBA-CASH-DEFAULT'
    };
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, payEntry);

    const tsNum = Date.now();
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, {
      id: 'VCH-PURVCR-' + String(tsNum).slice(-6),
      date: vchDate,
      voucherNo: vchNo,
      ledgerId: 'LDG-7',
      ledgerName: 'Vendor Payables & Dues',
      accountType: 'Liability',
      entrySide: 'Cr',
      amount: grandTotal,
      paymentMode: paymentMode,
      narration: `Instant Purchase Bill (${supName})${billNo ? ' • Bill #' + billNo : ''}`,
      createdBy: safeBody.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: supplierId
    });
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, {
      id: 'VCH-PURVDR-' + String(tsNum + 1).slice(-6),
      date: vchDate,
      voucherNo: vchNo,
      ledgerId: 'LDG-7',
      ledgerName: 'Vendor Payables & Dues',
      accountType: 'Liability',
      entrySide: 'Dr',
      amount: grandTotal,
      paymentMode: paymentMode,
      narration: `Same-Day Cash Settlement to ${supName} via ${paymentMode}${billNo ? ' • Bill #' + billNo : ''}`,
      createdBy: safeBody.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: supplierId
    });
  }

  recalculateAllLedgerClosingBalances(ss);
  return {
    recorded: true,
    voucherNo: vchNo,
    itemCount: validLines.length,
    grandTotal: grandTotal,
    nextSupplierBal: nextSupplierBal,
    entry: expEntry
  };
}

function handleSaveDailyCashClosing(closing, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Daily_Closing_Cashbook');
  const openingCash = Number(closing.openingCash) || 0;
  const cashSales = Number(closing.cashSales) || 0;
  const cashExpenses = Number(closing.cashExpenses) || 0;
  const expectedCash = Number((openingCash + cashSales - cashExpenses).toFixed(2));
  const actualCash = Number(closing.actualCash) || 0;
  const difference = Number((actualCash - expectedCash).toFixed(2));
  const status = difference === 0 ? 'Matched' : (difference > 0 ? 'Excess' : 'Short');

  const rowObj = {
    id: closing.id || ('CLS-' + Date.now().toString().slice(-6)),
    date: closing.date || now.slice(0, 10),
    shift: closing.shift || 'Full Day',
    openingCash,
    cashSales,
    cashExpenses,
    expectedCash,
    actualCash,
    difference,
    status,
    closedBy: closing.closedBy || 'Owner',
    notes: closing.notes || '',
    updatedAt: now
  };
  appendObjectRow(sheet, SHEET_SCHEMA.Daily_Closing_Cashbook, rowObj);
  return rowObj;
}

function setupDailyEmailTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(t => {
    if (t.getHandlerFunction() === 'sendDailySummaryEmail') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('sendDailySummaryEmail')
    .timeBased()
    .everyDays(1)
    .atHour(22)
    .nearMinute(30)
    .create();
  return { scheduled: '10:30 PM Daily' };
}

function sendDailySummaryEmail() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settings = getSettingsMap();
  const recipient = (settings.report_email && settings.report_email.email) || (settings.footer_cms && settings.footer_cms.email) || Session.getActiveUser().getEmail();
  if (!recipient) return { sent: false, reason: 'No recipient email configured' };

  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Kolkata', 'yyyy-MM-dd');
  const orders = readSheetObjects(ss.getSheetByName('Orders')).filter(o => String(o.date) === today && o.status !== 'Cancelled' && o.status !== 'Returned');
  const entries = readSheetObjects(ss.getSheetByName('AccountingEntries')).filter(e => String(e.date) === today);

  const totalSales = orders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const cashSales = orders.filter(o => o.paymentMethod === 'Cash').reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const upiSales = orders.filter(o => o.paymentMethod === 'UPI').reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const totalExpenses = entries.filter(e => e.accountType === 'Expense' && e.entrySide === 'Dr').reduce((s, e) => s + Number(e.amount || 0), 0);

  const cafeName = (settings.header_cms && settings.header_cms.cafeName) || 'DAILY2KART';
  const subject = `${cafeName} — Daily Sales & Expense Summary (${today})`;
  const body = [
    `${cafeName} — End of Day Summary (${today})`,
    `================================================`,
    `Total Valid Orders : ${orders.length}`,
    `Total Sales Revenue: ₹${totalSales.toFixed(2)}`,
    `  • Cash Sales     : ₹${cashSales.toFixed(2)}`,
    `  • UPI Sales      : ₹${upiSales.toFixed(2)}`,
    `Total Expenses (Dr): ₹${totalExpenses.toFixed(2)}`,
    `Net Day Surplus    : ₹${(totalSales - totalExpenses).toFixed(2)}`,
    `================================================`,
    `Open Google Sheet: ${ss.getUrl()}`
  ].join('\n');

  MailApp.sendEmail(recipient, subject, body);
  return { sent: true, recipient, date: today };
}

function handleSaveLedger(ledger, now) {
  const safeLdg = (ledger && typeof ledger === 'object') ? ledger : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('AccountingLedgers');
  const accType = safeLdg.accountType || 'Expense';
  const rawParent = String(safeLdg.parentLedgerId || '').trim();
  const parentLedgerId = rawParent && rawParent !== '-' ? rawParent : '-';
  const isChild = parentLedgerId !== '-';
  const rowObj = {
    id: safeLdg.id || ('LDG-' + Date.now().toString().slice(-5)),
    name: String(safeLdg.name || '').trim(),
    accountType: accType,
    openingBalance: Number(safeLdg.openingBalance) || 0,
    createdAt: safeLdg.createdAt || ts,
    updatedAt: ts,
    parentLedgerId: parentLedgerId,
    isDefault: isChild ? false : (safeLdg.isDefault !== false)
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.AccountingLedgers, rowObj);
  recalculateAllLedgerClosingBalances(ss);
  return rowObj;
}

function handleAddAccountingEntry(entry, now) {
  const safeEntry = (entry && typeof entry === 'object') ? entry : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('AccountingEntries');
  const entryDate = safeEntry.date || ts.slice(0, 10);
  const entryAmt = Number(safeEntry.amount) || 0;
  const entryNar = String(safeEntry.narration || '').trim();
  const vchNo = safeEntry.voucherNo || ('JV-' + Date.now().toString().slice(-5));
  const primaryId = safeEntry.id || ('VCH-' + Date.now().toString().slice(-6));

  const existingRows = readSheetObjects(sheet);
  if (entryNar.indexOf('COD Cash Received from ') === 0 && entryAmt > 0) {
    const dup = existingRows.find(r =>
      String(r.date || '').trim() === String(entryDate).trim() &&
      Number(r.amount || 0).toFixed(2) === entryAmt.toFixed(2) &&
      String(r.narration || '').trim() === entryNar
    );
    if (dup) return dup;
  }

  const rowObj = {
    id: primaryId,
    date: entryDate,
    voucherNo: vchNo,
    ledgerId: safeEntry.ledgerId || '',
    ledgerName: safeEntry.ledgerName || '',
    accountType: safeEntry.accountType || 'Expense',
    entrySide: safeEntry.entrySide === 'Cr' ? 'Cr' : 'Dr',
    amount: entryAmt,
    paymentMode: safeEntry.paymentMode || 'Cash',
    narration: safeEntry.narration || '',
    createdBy: safeEntry.createdBy || 'Owner',
    updatedAt: ts,
    subAccountId: String(safeEntry.subAccountId || '').trim()
  };

  if (!existingRows.some(r => String(r.id || '').trim() === String(rowObj.id).trim())) {
    appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, rowObj);
  }

  if (safeEntry.pairedOffset && typeof safeEntry.pairedOffset === 'object' && entryAmt > 0) {
    const off = safeEntry.pairedOffset;
    const offId = String(off.id || (primaryId + '-OFFSET')).trim();
    const offObj = {
      id: offId,
      date: entryDate,
      voucherNo: vchNo,
      ledgerId: off.ledgerId || 'LDG-5',
      ledgerName: off.ledgerName || 'Cash & Bank Balance',
      accountType: off.accountType || 'Asset',
      entrySide: off.entrySide === 'Dr' ? 'Dr' : 'Cr',
      amount: entryAmt,
      paymentMode: safeEntry.paymentMode || 'Cash in Hand',
      narration: off.narration || safeEntry.narration || '',
      createdBy: safeEntry.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: String(off.subAccountId || 'CBA-CASH-DEFAULT').trim()
    };
    if (!existingRows.some(r => String(r.id || '').trim() === offId)) {
      appendObjectRow(sheet, SHEET_SCHEMA.AccountingEntries, offObj);
    }
  }

  recalculateAllLedgerClosingBalances(ss);
  return rowObj;
}

function handleRateItem(itemId, stars, now) {
  const s = Number(stars);
  if (!itemId || !s || s < 1 || s > 5) throw new Error('Invalid rating');
  const map = getSettingsMap();
  const ratings = map.item_ratings && typeof map.item_ratings === 'object' ? map.item_ratings : {};
  const cur = ratings[itemId] || { sum: 0, count: 0 };
  ratings[itemId] = { sum: Number(cur.sum || 0) + s, count: Number(cur.count || 0) + 1 };
  upsertSetting('item_ratings', ratings, now);
  return { itemId, rating: ratings[itemId] };
}

function handlePushAll(state, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (Array.isArray(state.categories)) {
    overwriteSheetRows(ss.getSheetByName('Categories'), SHEET_SCHEMA.Categories, state.categories.map(c => ({ ...c, updatedAt: c.updatedAt || now })));
  }
  if (Array.isArray(state.items)) {
    overwriteSheetRows(ss.getSheetByName('Items'), SHEET_SCHEMA.Items, state.items.map(i => ({ ...i, variants_json: JSON.stringify(Array.isArray(i.variants) ? i.variants : []), updatedAt: i.updatedAt || now })));
  }
  if (Array.isArray(state.admins)) {
    overwriteSheetRows(ss.getSheetByName('Admins'), SHEET_SCHEMA.Admins, state.admins.map(a => ({ ...a, pin: String(a.pin).trim().slice(0, 4), updatedAt: a.updatedAt || now })));
  }
  if (Array.isArray(state.orders)) {
    overwriteSheetRows(ss.getSheetByName('Orders'), SHEET_SCHEMA.Orders, state.orders.map(o => ({ ...o, items_json: JSON.stringify(o.items || []), updatedAt: o.updatedAt || now })));
  }
  if (Array.isArray(state.ledgers)) {
    overwriteSheetRows(ss.getSheetByName('AccountingLedgers'), SHEET_SCHEMA.AccountingLedgers, state.ledgers.map(l => ({ ...l, createdAt: l.createdAt || now, updatedAt: l.updatedAt || now })));
  }
  if (Array.isArray(state.accountingEntries)) {
    overwriteSheetRows(ss.getSheetByName('AccountingEntries'), SHEET_SCHEMA.AccountingEntries, state.accountingEntries.map(e => ({ ...e, updatedAt: e.updatedAt || now })));
  }
  if (Array.isArray(state.inventory)) {
    overwriteSheetRows(ss.getSheetByName('Inventory'), SHEET_SCHEMA.Inventory, state.inventory.map(inv => ({ ...inv, updatedAt: inv.updatedAt || now })));
    refreshInventoryRowHighlights(ss.getSheetByName('Inventory'));
  }
  if (Array.isArray(state.suppliers)) {
    overwriteSheetRows(ss.getSheetByName('Suppliers'), SHEET_SCHEMA.Suppliers, state.suppliers.map(sup => ({
      ...sup,
      ledgerId: String((sup && sup.ledgerId) || 'LDG-7').trim() || 'LDG-7',
      updatedAt: (sup && sup.updatedAt) || now
    })));
  }
  if (Array.isArray(state.cashClosings)) {
    overwriteSheetRows(ss.getSheetByName('Daily_Closing_Cashbook'), SHEET_SCHEMA.Daily_Closing_Cashbook, state.cashClosings.map(cc => ({ ...cc, updatedAt: cc.updatedAt || now })));
  }
  if (Array.isArray(state.deliveryRiders)) {
    overwriteSheetRows(ss.getSheetByName('DeliveryRiders'), SHEET_SCHEMA.DeliveryRiders, state.deliveryRiders.map(r => ({
      ...r,
      ledgerId: String((r && r.ledgerId) || 'LDG-8').trim() || 'LDG-8',
      updatedAt: (r && r.updatedAt) || now
    })));
  }
  if (state.settings && state.settings.cash_bank_accounts) {
    syncCashBankSheetIfPresent(state.settings, now);
  }
  if (Array.isArray(state.supportTickets)) {
    overwriteSheetRows(ss.getSheetByName('Support_Tickets'), SHEET_SCHEMA.Support_Tickets, state.supportTickets.map(t => ({
      ...t,
      messagesJson: JSON.stringify(t.messages || safeJsonParse(t.messagesJson, [])),
      updatedAt: t.updatedAt || now
    })));
  }
  if (state.settings && typeof state.settings === 'object') {
    Object.keys(state.settings).forEach(k => upsertSetting(k, state.settings[k], now));
  }
  recalculateAllLedgerClosingBalances(ss);
  setupNativeFormulaTabs(ss);
  return { pushedAll: true, formulaTabsRefreshed: true };
}

function resolveSheetWriteHeaders(sheet, fallbackHeaders) {
  if (!sheet) return fallbackHeaders || [];
  const lastCol = Math.max(1, sheet.getLastColumn());
  if (sheet.getLastRow() >= 1 && lastCol >= 1) {
    const rawRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
    const valid = rawRow.filter(Boolean);
    if (valid.length > 0) {
      (fallbackHeaders || []).forEach(exp => {
        if (rawRow.indexOf(exp) === -1) {
          const nextCol = sheet.getLastColumn() + 1;
          sheet.getRange(1, nextCol).setValue(exp).setFontWeight('bold');
          rawRow.push(exp);
        }
      });
      return rawRow;
    }
  }
  return fallbackHeaders || [];
}

function overwriteSheetRows(sheet, headers, list) {
  if (!sheet) return;
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, headers);
  const lastRow = sheet.getLastRow();
  const clearCols = Math.max(effectiveHeaders.length, sheet.getLastColumn(), 1);
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, clearCols).clearContent();
  if (!list.length) return;
  const matrix = list.map(obj => effectiveHeaders.map(h => (h && obj[h] !== undefined) ? obj[h] : ''));
  sheet.getRange(2, 1, matrix.length, effectiveHeaders.length).setValues(matrix);
}

function handleCreateOrder(order, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const orderSheet = ss.getSheetByName('Orders');

  const settingsMap = getSettingsMap();
  const nextToken = Number(settingsMap.next_token_num || 101);
  upsertSetting('next_token_num', nextToken + 1, now);

  const orderId = order.id || ('ORD-' + Date.now().toString().slice(-6));
  const status = order.status || (order.source === 'Inhouse' ? 'Completed' : 'Pending');
  const rowObj = {
    id: orderId,
    token: nextToken,
    source: order.source || 'Online',
    date: order.date || now.slice(0, 10),
    time: order.time || '',
    mode: order.mode || 'Dine-In',
    items_json: JSON.stringify(order.items || []),
    totalQty: Number(order.totalQty) || 0,
    subtotal: Number(order.subtotal) || 0,
    packagingFee: Number(order.packagingFee) || 0,
    deliveryFee: Number(order.deliveryFee) || 0,
    discountAmount: Number(order.discountAmount) || 0,
    couponCode: order.couponCode || '',
    totalAmount: Number(order.totalAmount) || 0,
    paymentMethod: order.paymentMethod || 'UPI',
    status: status,
    note: order.note || '',
    buyerName: order.buyerName || '',
    buyerPhone: String(order.buyerPhone || '').trim(),
    accountType: order.accountType || 'Public',
    gstin: order.gstin || '',
    businessName: order.businessName || '',
    address: order.address || '',
    tableNo: order.tableNo || '',
    cancelReason: '',
    pinned: Boolean(order.pinned),
    processedBy: order.processedBy || '',
    deliveryBoyName: order.deliveryBoyName || '',
    deliveryBoyPhone: order.deliveryBoyPhone || '',
    deliveryStage: order.deliveryStage || '',
    deliveryEta: order.deliveryEta || '',
    utrNo: String(order.utrNo || '').trim(),
    gpsLink: String(order.gpsLink || (order.gpsMeta && order.gpsMeta.gpsLink) || '').trim(),
    deliveryMailSent: Boolean(order.deliveryMailSent),
    routeName: String(order.routeName || (order.gpsMeta && order.gpsMeta.routeName) || '').trim(),
    updatedAt: now
  };

  appendObjectRow(orderSheet, SHEET_SCHEMA.Orders, rowObj);

  if (status === 'Completed' || status === 'Delivered') {
    autoPostOrderSaleToAccounting(rowObj, now);
  }

  return { ...rowObj, items: order.items || [] };
}

function handleUpdateOrderStatus(body, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  const headers = SHEET_SCHEMA.Orders;
  const data = sheet.getDataRange().getValues();
  const idIdx = headers.indexOf('id');
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, headers);
  const statusIdx = effectiveHeaders.indexOf('status');
  const cancelIdx = effectiveHeaders.indexOf('cancelReason');
  const procIdx = effectiveHeaders.indexOf('processedBy');
  const utrIdx = effectiveHeaders.indexOf('utrNo');
  const updIdx = effectiveHeaders.indexOf('updatedAt');

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idIdx]).trim() === String(body.orderId).trim()) {
      sheet.getRange(r + 1, statusIdx + 1).setValue(body.status);
      if (body.cancelReason !== undefined && cancelIdx !== -1) sheet.getRange(r + 1, cancelIdx + 1).setValue(body.cancelReason);
      if (body.processedBy && procIdx !== -1) sheet.getRange(r + 1, procIdx + 1).setValue(body.processedBy);
      if (body.utrNo !== undefined && String(body.utrNo).trim() && utrIdx !== -1) sheet.getRange(r + 1, utrIdx + 1).setValue(String(body.utrNo).trim());
      if (updIdx !== -1) sheet.getRange(r + 1, updIdx + 1).setValue(now);

      const orderObj = {};
      headers.forEach((h, idx) => { orderObj[h] = data[r][idx]; });
      orderObj.status = body.status;
      if (body.processedBy) orderObj.processedBy = body.processedBy;
      if (body.status === 'Completed' || body.status === 'Delivered') {
        autoPostOrderSaleToAccounting(orderObj, now);
      } else if (body.status === 'Cancelled' || body.status === 'Returned') {
        handleOrderReversalIfNeeded(orderObj, now);
      }

      return { updated: true, orderId: body.orderId, status: body.status };
    }
  }
  throw new Error('Order not found: ' + body.orderId);
}

function handleTogglePinOrder(orderId, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  const headers = SHEET_SCHEMA.Orders;
  const data = sheet.getDataRange().getValues();
  const idIdx = headers.indexOf('id');
  const pinIdx = headers.indexOf('pinned');
  const updIdx = headers.indexOf('updatedAt');

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idIdx]).trim() === String(orderId).trim()) {
      const cur = data[r][pinIdx] === true || String(data[r][pinIdx]).toLowerCase() === 'true';
      sheet.getRange(r + 1, pinIdx + 1).setValue(!cur);
      sheet.getRange(r + 1, updIdx + 1).setValue(now);
      return { orderId, pinned: !cur };
    }
  }
  throw new Error('Order not found');
}

function normalizeMultiPhotoField(rawIcon) {
  if (!rawIcon) return '🍽️';
  var parts = Array.isArray(rawIcon) ? rawIcon : String(rawIcon).split('|');
  var cleaned = parts.map(function (p) {
    var s = String(p || '').trim();
    if (!s) return '';
    var m1 = s.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m1 && m1[1]) return 'https://lh3.googleusercontent.com/d/' + m1[1] + '=w1200';
    var m2 = s.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([a-zA-Z0-9_-]+)/);
    if (m2 && m2[1]) return 'https://lh3.googleusercontent.com/d/' + m2[1] + '=w1200';
    return s;
  }).filter(Boolean).slice(0, 3);
  return cleaned.length ? cleaned.join(' | ') : '🍽️';
}

function handleSaveItem(item, adminName, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Items');
  const cleanVariants = Array.isArray(item.variants)
    ? item.variants.filter(v => v && String(v.name || '').trim() !== '').map(v => ({
        name: String(v.name || '').trim(),
        price: Number(v.price) || 0,
        stock: v.stock || 'in_stock'
      }))
    : [];
  const rowObj = {
    id: item.id || ('itm-' + Date.now()),
    name: String(item.name || '').trim(),
    categoryId: String(item.categoryId || '').trim(),
    price: Number(item.price) || 0,
    desc: String(item.desc || '').trim(),
    tag: item.tag || 'Veg',
    stock: item.stock || 'in_stock',
    icon: normalizeMultiPhotoField(item.icon),
    variants_json: JSON.stringify(cleanVariants),
    updatedAt: now,
    updatedBy: adminName
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.Items, rowObj);
  return { ...rowObj, variants: cleanVariants };
}

function handleSaveCategory(cat, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Categories');
  const rowObj = {
    id: cat.id || ('cat-' + Date.now()),
    name: cat.name,
    emoji: cat.emoji || '🍽️',
    order: Number(cat.order) || 1,
    visible: cat.visible !== false,
    updatedAt: now
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.Categories, rowObj);
  return rowObj;
}

function handleReassignAndDeleteCategory(sourceId, targetId, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const itemSheet = ss.getSheetByName('Items');
  const headers = SHEET_SCHEMA.Items;
  const data = itemSheet.getDataRange().getValues();
  const catIdx = headers.indexOf('categoryId');
  const updIdx = headers.indexOf('updatedAt');

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][catIdx]).trim() === String(sourceId).trim()) {
      itemSheet.getRange(r + 1, catIdx + 1).setValue(targetId);
      itemSheet.getRange(r + 1, updIdx + 1).setValue(now);
    }
  }
  deleteRowById('Categories', sourceId);
  return { reassignedTo: targetId, deleted: sourceId };
}

function handleSaveAdmin(admin, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Admins');
  const existing = readSheetObjects(sheet);
  const targetId = String(admin.id || ('ADM-' + Date.now().toString().slice(-4))).trim();
  const nextActive = admin.active !== false;
  const nextRole = admin.role || 'Cashier';

  const activeOwnersAfter = existing.filter(a => {
    const aid = String(a.id || '').trim();
    if (aid === targetId) return nextRole === 'Owner' && nextActive;
    const isAct = a.active === true || String(a.active).toLowerCase() === 'true';
    return String(a.role || '').trim() === 'Owner' && isAct;
  });

  if (activeOwnersAfter.length === 0) {
    throw new Error('At least 1 active Owner account must remain enabled.');
  }

  const cleanPin = String(admin.pin || '').trim().slice(0, 4);
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new Error('Passcode must be a valid 4-digit number.');
  }

  const rowObj = {
    id: targetId,
    name: String(admin.name || '').trim(),
    role: nextRole,
    pin: cleanPin,
    active: nextActive,
    updatedAt: now
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.Admins, rowObj);
  return rowObj;
}

function buildBuyerIdFromPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const p10 = digits.length >= 10 ? digits.slice(-10) : digits;
  return p10 ? ('BUY-' + p10) : ('BUY-' + Date.now().toString().slice(-6));
}

function backfillBuyersIdInSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Buyers');
  if (!sheet || sheet.getLastRow() <= 1) return { updatedRows: 0 };
  const rows = readSheetObjects(sheet);
  const now = new Date().toISOString();
  let updatedRows = 0;
  const enriched = rows.map(r => {
    const cleanPhone = String(r.phone || '').replace(/\D/g, '').slice(-10);
    const computedId = String(r.buyerId || '').trim() || buildBuyerIdFromPhone(cleanPhone);
    if (String(r.buyerId || '').trim() !== computedId) updatedRows++;
    return {
      ...r,
      buyerId: computedId,
      phone: cleanPhone || r.phone,
      email: String(r.email || '').trim().toLowerCase(),
      updatedAt: r.updatedAt || now
    };
  });
  overwriteSheetRows(sheet, SHEET_SCHEMA.Buyers, enriched);
  return { ok: true, updatedRows, totalRows: enriched.length };
}

function handleUpsertBuyer(buyer, now) {
  const safeBuyer = (buyer && typeof buyer === 'object') ? buyer : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Buyers');
  if (!sheet) {
    ensureInitialized();
    sheet = ss.getSheetByName('Buyers');
  }
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, SHEET_SCHEMA.Buyers);
  const data = sheet.getDataRange().getValues();
  const phoneIdx = effectiveHeaders.indexOf('phone');
  const emailIdx = effectiveHeaders.indexOf('email');
  const cleanPhone = String(safeBuyer.phone || '').replace(/\D/g, '').slice(-10) || String(safeBuyer.phone || '').trim();
  const resolvedBuyerId = String(safeBuyer.buyerId || '').trim() || buildBuyerIdFromPhone(cleanPhone);
  let cleanEmail = String(safeBuyer.email || '').trim().toLowerCase();

  let matchedRow = -1;
  if (phoneIdx !== -1) {
    for (let r = 1; r < data.length; r++) {
      const existingPhone = String(data[r][phoneIdx] || '').replace(/\D/g, '').slice(-10);
      if (existingPhone && cleanPhone && existingPhone === cleanPhone) {
        matchedRow = r;
        if (!cleanEmail && emailIdx !== -1) {
          cleanEmail = String(data[r][emailIdx] || '').trim().toLowerCase();
        }
        break;
      }
    }
  }

  const rowObj = {
    buyerId: resolvedBuyerId,
    phone: cleanPhone,
    email: cleanEmail,
    name: String(safeBuyer.name || 'Guest').trim(),
    pin: String(safeBuyer.pin || '').trim(),
    accountType: safeBuyer.accountType || 'Public',
    gstin: safeBuyer.gstin || '',
    businessName: safeBuyer.businessName || '',
    favorites_json: JSON.stringify(safeBuyer.favorites || []),
    prefs_json: JSON.stringify(safeBuyer.prefs || {}),
    updatedAt: ts
  };

  if (matchedRow !== -1) {
    const rowValues = effectiveHeaders.map(h => (h && rowObj[h] !== undefined) ? rowObj[h] : '');
    sheet.getRange(matchedRow + 1, 1, 1, effectiveHeaders.length).setValues([rowValues]);
    return rowObj;
  }
  appendObjectRow(sheet, effectiveHeaders, rowObj);
  return rowObj;
}

function handleSendBuyerResetOtp(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const cleanPhone = String(safeBody.phone || '').replace(/\D/g, '').slice(-10);
  const cleanEmail = String(safeBody.email || '').trim().toLowerCase();

  if (cleanPhone.length !== 10) {
    return { ok: false, error: 'Enter a valid 10-digit registered mobile number.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Enter a valid Gmail / Email address.' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Buyers');
  if (!sheet) {
    ensureInitialized();
    sheet = ss.getSheetByName('Buyers');
  }
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, SHEET_SCHEMA.Buyers);
  const data = sheet.getDataRange().getValues();
  const phoneIdx = effectiveHeaders.indexOf('phone');
  const emailIdx = effectiveHeaders.indexOf('email');
  const nameIdx = effectiveHeaders.indexOf('name');

  let matchedRow = -1;
  let buyerName = 'Customer';
  let existingEmail = '';
  for (let r = 1; r < data.length; r++) {
    const rowPhone = String(data[r][phoneIdx] || '').replace(/\D/g, '').slice(-10);
    if (rowPhone === cleanPhone) {
      matchedRow = r;
      buyerName = nameIdx !== -1 ? (String(data[r][nameIdx] || '').trim() || 'Customer') : 'Customer';
      existingEmail = emailIdx !== -1 ? String(data[r][emailIdx] || '').trim().toLowerCase() : '';
      break;
    }
  }

  if (matchedRow === -1) {
    return { ok: false, error: 'No account found with this mobile number. Please sign up first.' };
  }

  if (existingEmail && existingEmail !== cleanEmail) {
    const atPos = existingEmail.indexOf('@');
    const masked = atPos > 2
      ? (existingEmail.slice(0, 2) + '***' + existingEmail.slice(atPos))
      : existingEmail;
    return { ok: false, error: 'Email does not match registered Gmail (' + masked + ').' };
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = 'BUYER_OTP_' + cleanPhone;
  const existingRaw = cache.get(cacheKey);
  const nowMs = Date.now();
  if (existingRaw) {
    const prev = safeJsonParse(existingRaw, null);
    if (prev && prev.sentAtMs && (nowMs - Number(prev.sentAtMs)) < 45000) {
      const waitSec = Math.ceil((45000 - (nowMs - Number(prev.sentAtMs))) / 1000);
      return { ok: false, error: 'Please wait ' + waitSec + 's before requesting another OTP.' };
    }
  }

  const otpCode = String(Math.floor(100000 + Math.random() * 900000));
  const otpPayload = {
    otp: otpCode,
    email: cleanEmail,
    sentAtMs: nowMs,
    attempts: 0
  };
  cache.put(cacheKey, JSON.stringify(otpPayload), 300);

  if (!existingEmail && emailIdx !== -1) {
    sheet.getRange(matchedRow + 1, emailIdx + 1).setValue(cleanEmail);
  }

  const settings = getSettingsMap();
  const cafeName = (settings.header_cms && settings.header_cms.cafeName) || 'DAILY2KART';
  const subject = cafeName + ' — Password / PIN Reset OTP (' + otpCode + ')';
  const mailBody = [
    'Hello ' + buyerName + ',',
    '',
    'Your 6-digit OTP to reset your 4-digit Buyer Login PIN on ' + cafeName + ' is:',
    '',
    '    ' + otpCode,
    '',
    'This OTP is valid for 5 minutes. Do not share this code with anyone.',
    'If you did not request a PIN reset, please ignore this email.'
  ].join('\n');

  try {
    MailApp.sendEmail(cleanEmail, subject, mailBody);
  } catch (mailErr) {
    return { ok: false, error: 'Gmail OTP send failed: ' + mailErr.message };
  }

  return {
    ok: true,
    phone: cleanPhone,
    email: cleanEmail,
    expiresInSec: 300,
    message: '6-digit OTP sent to ' + cleanEmail
  };
}

function handleVerifyBuyerResetOtp(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const cleanPhone = String(safeBody.phone || '').replace(/\D/g, '').slice(-10);
  const cleanEmail = String(safeBody.email || '').trim().toLowerCase();
  const otpInput = String(safeBody.otp || '').trim();
  const newPin = String(safeBody.newPin || '').trim();

  if (cleanPhone.length !== 10) {
    return { ok: false, error: 'Invalid 10-digit phone number.' };
  }
  if (!/^\d{6}$/.test(otpInput)) {
    return { ok: false, error: 'Enter the 6-digit OTP received on Gmail.' };
  }
  if (!/^\d{4}$/.test(newPin)) {
    return { ok: false, error: 'New PIN must be a 4-digit number.' };
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = 'BUYER_OTP_' + cleanPhone;
  const raw = cache.get(cacheKey);
  if (!raw) {
    return { ok: false, error: 'OTP expired or not requested. Please request a new OTP.' };
  }

  const record = safeJsonParse(raw, null);
  if (!record || !record.otp) {
    cache.remove(cacheKey);
    return { ok: false, error: 'Invalid OTP session. Request a new OTP.' };
  }

  if (Number(record.attempts || 0) >= 5) {
    cache.remove(cacheKey);
    return { ok: false, error: 'Too many wrong attempts. Please request a fresh OTP.' };
  }

  if (cleanEmail && record.email && cleanEmail !== String(record.email).toLowerCase()) {
    return { ok: false, error: 'Email mismatch for this OTP request.' };
  }

  if (String(record.otp) !== otpInput) {
    record.attempts = Number(record.attempts || 0) + 1;
    cache.put(cacheKey, JSON.stringify(record), 240);
    return { ok: false, error: 'Incorrect OTP. Attempts left: ' + Math.max(0, 5 - record.attempts) };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Buyers');
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, SHEET_SCHEMA.Buyers);
  const data = sheet.getDataRange().getValues();
  const phoneIdx = effectiveHeaders.indexOf('phone');
  const pinIdx = effectiveHeaders.indexOf('pin');
  const emailIdx = effectiveHeaders.indexOf('email');
  const bidIdx = effectiveHeaders.indexOf('buyerId');
  const updIdx = effectiveHeaders.indexOf('updatedAt');

  let updatedBuyer = null;
  for (let r = 1; r < data.length; r++) {
    const rowPhone = String(data[r][phoneIdx] || '').replace(/\D/g, '').slice(-10);
    if (rowPhone === cleanPhone) {
      const resolvedBid = (bidIdx !== -1 && String(data[r][bidIdx] || '').trim())
        ? String(data[r][bidIdx]).trim()
        : buildBuyerIdFromPhone(cleanPhone);
      const resolvedEmail = cleanEmail || (emailIdx !== -1 ? String(data[r][emailIdx] || '').trim().toLowerCase() : '');

      if (bidIdx !== -1) sheet.getRange(r + 1, bidIdx + 1).setValue(resolvedBid);
      if (emailIdx !== -1 && resolvedEmail) sheet.getRange(r + 1, emailIdx + 1).setValue(resolvedEmail);
      if (pinIdx !== -1) sheet.getRange(r + 1, pinIdx + 1).setValue(newPin);
      if (updIdx !== -1) sheet.getRange(r + 1, updIdx + 1).setValue(ts);

      updatedBuyer = {
        buyerId: resolvedBid,
        phone: cleanPhone,
        email: resolvedEmail,
        pin: newPin,
        updatedAt: ts
      };
      break;
    }
  }

  cache.remove(cacheKey);
  if (!updatedBuyer) {
    return { ok: false, error: 'Buyer account not found in Buyers sheet.' };
  }

  return {
    ok: true,
    buyer: updatedBuyer,
    message: '4-digit PIN reset successfully! Please sign in with your new PIN.'
  };
}

function getSettingsMap() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rows = readSheetObjects(ss.getSheetByName('PortalSettings'));
  const map = {};
  rows.forEach(r => { map[String(r.key).trim()] = safeJsonParse(r.value_json, r.value_json); });
  return map;
}

function upsertSetting(key, value, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('PortalSettings');
  const data = sheet.getDataRange().getValues();
  const jsonStr = JSON.stringify(value);

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][0]).trim() === String(key).trim()) {
      sheet.getRange(r + 1, 2, 1, 2).setValues([[jsonStr, now]]);
      return { key, value };
    }
  }
  sheet.appendRow([key, jsonStr, now]);
  return { key, value };
}

function readSheetObjects(sheet) {
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || Session.getScriptTimeZone() || 'Asia/Kolkata';
  return data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, idx) => {
      let val = row[idx];
      if (val instanceof Date && !isNaN(val.getTime())) {
        if (String(h) === 'date') {
          val = Utilities.formatDate(val, tz, 'yyyy-MM-dd');
        } else if (String(h) === 'time' || String(h) === 'checkInTime') {
          val = Utilities.formatDate(val, tz, 'HH:mm');
        }
      }
      obj[h] = val;
    });
    return obj;
  });
}

function appendObjectRow(sheet, headers, obj) {
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, headers);
  const row = effectiveHeaders.map(h => (h && obj[h] !== undefined) ? obj[h] : '');
  sheet.appendRow(row);
}

function upsertObjectRow(sheet, headers, obj) {
  const effectiveHeaders = resolveSheetWriteHeaders(sheet, headers);
  const data = sheet.getDataRange().getValues();
  let idIdx = effectiveHeaders.indexOf('id');
  if (idIdx === -1) idIdx = 0;
  const rowValues = effectiveHeaders.map(h => (h && obj[h] !== undefined) ? obj[h] : '');

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idIdx]).trim() === String(obj.id).trim()) {
      sheet.getRange(r + 1, 1, 1, effectiveHeaders.length).setValues([rowValues]);
      return;
    }
  }
  sheet.appendRow(rowValues);
}

function deleteRowById(sheetName, idVal) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return { deleted: false, id: idVal };
  const data = sheet.getDataRange().getValues();
  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][0]).trim() === String(idVal).trim()) {
      sheet.deleteRow(r + 1);
      return { deleted: true, id: idVal };
    }
  }
  return { deleted: false, id: idVal };
}

function safeJsonParse(str, fallback) {
  try {
    return typeof str === 'string' ? JSON.parse(str) : (str || fallback);
  } catch (_) {
    return fallback;
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


function computeRiderCodReceivableMap(ordersList) {
  const map = {};
  (ordersList || []).forEach(o => {
    if (String(o.mode || '').trim() !== 'Delivery') return;
    if (String(o.paymentMethod || '').toUpperCase() !== 'CASH') return;
    const stg = String(o.deliveryStage || '').trim();
    if (o.status === 'Cancelled' || o.status === 'Returned' || stg === 'Buyer Not Received') return;
    if (stg === 'Cash Verified') return;
    const amt = Number(o.totalAmount || 0);
    if (amt <= 0) return;
    const rName = String(o.deliveryBoyName || '').trim() || 'Unassigned';
    const key = rName.toLowerCase();
    map[key] = Number(((map[key] || 0) + amt).toFixed(2));
  });
  return map;
}

function enrichDeliveryRidersWithCod(ridersList, ordersList) {
  const codMap = computeRiderCodReceivableMap(ordersList);
  return (ridersList || []).map(r => {
    const key = String(r.name || '').trim().toLowerCase();
    return {
      ...r,
      codReceivable: Number((codMap[key] || 0).toFixed(2)),
      ledgerId: String((r && r.ledgerId) || 'LDG-8').trim() || 'LDG-8'
    };
  });
}

function handleSaveDeliveryRider(rider, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('DeliveryRiders');
  const id = String(rider.id || ('RDR-' + String(Date.now()).slice(-4))).trim();
  const rowObj = {
    id,
    name: String(rider.name || '').trim(),
    phone: String(rider.phone || '').trim(),
    vehicle: String(rider.vehicle || 'Bike').trim(),
    active: rider.active !== false,
    updatedAt: now,
    ledgerId: 'LDG-8'
  };
  const rows = readSheetObjects(sheet);
  const idx = rows.findIndex(r => String(r.id).trim() === id);
  if (idx !== -1) rows[idx] = rowObj;
  else rows.push(rowObj);
  const allOrders = readSheetObjects(ss.getSheetByName('Orders'));
  const enrichedRows = enrichDeliveryRidersWithCod(rows, allOrders);
  overwriteSheetRows(sheet, SHEET_SCHEMA.DeliveryRiders, enrichedRows);
  const selfRec = enrichedRows.find(r => String(r.id).trim() === id) || rowObj;
  return selfRec;
}

function handleSyncDeliveryDispatch(payload, now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  const orders = readSheetObjects(sheet);
  let updatedOrder = null;
  for (let i = 0; i < orders.length; i++) {
    if (String(orders[i].id).trim() === String(payload.orderId).trim()) {
      if (String(orders[i].mode || '').trim() !== 'Delivery') {
        return orders[i];
      }
      if (payload.deliveryBoyName !== undefined) orders[i].deliveryBoyName = String(payload.deliveryBoyName || '').trim();
      if (payload.deliveryBoyPhone !== undefined) orders[i].deliveryBoyPhone = String(payload.deliveryBoyPhone || '').trim();
      if (payload.deliveryStage !== undefined) {
        orders[i].deliveryStage = String(payload.deliveryStage || '').trim();
        if (orders[i].deliveryStage === 'Delivered') {
          orders[i].status = 'Delivered';
          orders[i].deliveryEta = 'Done';
        } else if (orders[i].deliveryStage === 'Buyer Not Received') {
          orders[i].status = 'Returned';
          orders[i].cancelReason = payload.cancelReason || 'Buyer Not Received';
        } else if (orders[i].deliveryStage === 'Cash Verified') {
          orders[i].status = 'Delivered';
        } else if (orders[i].deliveryStage === 'Handover Pending') {
          orders[i].status = 'Delivered';
        } else if (['Pickup Done', 'On the Way', 'Nearby Your Location'].includes(orders[i].deliveryStage)) {
          if (orders[i].status === 'Pending' || orders[i].status === 'Preparing') {
            orders[i].status = 'Out for Delivery';
          }
        }
      }
      if (payload.note !== undefined) orders[i].note = String(payload.note || '').trim();
      if (payload.cancelReason !== undefined) orders[i].cancelReason = String(payload.cancelReason || '').trim();
      if (payload.deliveryEta !== undefined) orders[i].deliveryEta = String(payload.deliveryEta || '').trim();
      if (payload.routeName !== undefined) orders[i].routeName = String(payload.routeName || '').trim();
      if (payload.gpsLink !== undefined) orders[i].gpsLink = String(payload.gpsLink || '').trim();
      if (payload.deliveryMailSent !== undefined) orders[i].deliveryMailSent = Boolean(payload.deliveryMailSent);
      orders[i].updatedAt = now;
      updatedOrder = orders[i];
      break;
    }
  }
  if (updatedOrder && !updatedOrder.deliveryMailSent && ['Pickup Done', 'On the Way', 'Nearby Your Location', 'Delivered'].includes(String(updatedOrder.deliveryStage || ''))) {
    try {
      const buyerPhone10 = String(updatedOrder.buyerPhone || '').replace(/\D/g, '').slice(-10);
      if (buyerPhone10) {
        const buyers = readSheetObjects(ss.getSheetByName('Buyers'));
        const matchedBuyer = buyers.find(b => String(b.phone || '').replace(/\D/g, '').slice(-10) === buyerPhone10);
        const buyerEmail = matchedBuyer ? String(matchedBuyer.email || '').trim() : '';
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) {
          const settings = getSettingsMap();
          const cafeName = (settings.header_cms && settings.header_cms.cafeName) || 'DAILY2KART';
          const subj = `${cafeName} — Order #${updatedOrder.token} (${updatedOrder.deliveryStage})`;
          const mailBody = [
            `Hello ${updatedOrder.buyerName || 'Customer'},`,
            '',
            `Your ${cafeName} delivery order (Token #${updatedOrder.token}) status is now: ${updatedOrder.deliveryStage}.`,
            updatedOrder.deliveryBoyName ? `Delivery Partner: ${updatedOrder.deliveryBoyName} (${updatedOrder.deliveryBoyPhone || ''})` : '',
            updatedOrder.routeName ? `Route / Area: ${updatedOrder.routeName}` : '',
            updatedOrder.deliveryEta ? `Estimated Arrival: ${updatedOrder.deliveryEta}` : '',
            updatedOrder.gpsLink ? `Delivery Pin: ${updatedOrder.gpsLink}` : '',
            '',
            `Thank you for ordering with ${cafeName}!`
          ].filter(Boolean).join('\n');
          MailApp.sendEmail(buyerEmail, subj, mailBody);
          updatedOrder.deliveryMailSent = true;
        }
      }
    } catch (_) {}
  }
  overwriteSheetRows(sheet, SHEET_SCHEMA.Orders, orders);
  const rdrSh = ss.getSheetByName('DeliveryRiders');
  if (rdrSh && rdrSh.getLastRow() > 1) {
    const curRiders = readSheetObjects(rdrSh);
    overwriteSheetRows(rdrSh, SHEET_SCHEMA.DeliveryRiders, enrichDeliveryRidersWithCod(curRiders, orders));
  }
  if (updatedOrder) {
    autoPostOrderSaleToAccounting(updatedOrder, now);
  }
  return updatedOrder;
}

/**
 * Secure Gateway Session Generator (V6.7):
 * - Public config (provider, merchantId, mode, checkoutUrl) comes from PortalSettings.
 * - Sensitive keys (PHONEPE_SALT_KEY / CASHFREE_CLIENT_SECRET) are read ONLY from
 *   Apps Script PropertiesService.getScriptProperties() and NEVER exposed to frontend.
 */

const LOCKED_GATEWAY_CONFIG = {
  enabled: true,
  provider: 'Cashfree',
  mode: 'Live',
  merchantId: '890403b7b32bf08b6a35629cd9304098',
  checkoutUrl: 'https://cfpe.me/nirmalkumarparida',
  buttonLabel: 'PAY ONLINE'
};

function setupCashfreeLiveProperties() {
  const props = PropertiesService.getScriptProperties();
  const appId = String(props.getProperty('CASHFREE_APP_ID') || LOCKED_GATEWAY_CONFIG.merchantId || '').trim();
  const secret = String(props.getProperty('CASHFREE_CLIENT_SECRET') || props.getProperty('GATEWAY_SECRET_KEY') || '').trim();
  if (appId) props.setProperty('CASHFREE_APP_ID', appId);
  return {
    ok: Boolean(appId && secret),
    mode: 'Live',
    merchantId: appId,
    checkoutUrl: LOCKED_GATEWAY_CONFIG.checkoutUrl,
    hasSecret: Boolean(secret)
  };
}

function testCashfreeConnection(body) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const props = PropertiesService.getScriptProperties();
  const appId = String(
    props.getProperty('CASHFREE_APP_ID') ||
    props.getProperty('CF_APP_ID') ||
    LOCKED_GATEWAY_CONFIG.merchantId ||
    ''
  ).trim();
  const secretKey = String(
    props.getProperty('CASHFREE_CLIENT_SECRET') ||
    props.getProperty('CF_SECRET_KEY') ||
    props.getProperty('GATEWAY_SECRET_KEY') ||
    ''
  ).trim();
  const rawMode = String(
    safeBody.mode ||
    props.getProperty('CASHFREE_MODE') ||
    LOCKED_GATEWAY_CONFIG.mode ||
    'Live'
  ).trim();
  const isProd = /^(live|production|prod)$/i.test(rawMode);
  const envLabel = isProd ? 'PRODUCTION' : rawMode.toUpperCase();

  if (!appId || !secretKey) {
    return {
      ok: false,
      connected: false,
      mode: envLabel,
      hasAppId: Boolean(appId),
      hasSecret: Boolean(secretKey),
      message: 'Missing CASHFREE_APP_ID or CASHFREE_CLIENT_SECRET in Script Properties'
    };
  }

  try {
    const endpoint = isProd
      ? 'https://api.cashfree.com/pg/orders/HEALTH_CHECK_PING'
      : 'https://sandbox.cashfree.com/pg/orders/HEALTH_CHECK_PING';
    const resp = UrlFetchApp.fetch(endpoint, {
      method: 'get',
      headers: {
        'x-client-id': appId,
        'x-client-secret': secretKey,
        'x-api-version': '2023-08-01',
        'Accept': 'application/json'
      },
      muteHttpExceptions: true
    });
    const code = resp.getResponseCode();
    const validAuth = (code === 404 || (code >= 200 && code < 300));
    if (validAuth) {
      return {
        ok: true,
        connected: true,
        mode: envLabel,
        merchantId: appId,
        httpCode: code,
        message: `Cashfree ${envLabel} connected!`
      };
    }
    const parsed = safeJsonParse(resp.getContentText(), {});
    return {
      ok: false,
      connected: false,
      mode: envLabel,
      httpCode: code,
      message: (parsed && parsed.message) ? parsed.message : `Cashfree ${envLabel} auth failed (${code})`
    };
  } catch (err) {
    return {
      ok: false,
      connected: false,
      mode: envLabel,
      message: `Cashfree ${envLabel} check error: ${err.message}`
    };
  }
}

function testCashfreeLiveConnection() {
  setupCashfreeLiveProperties();
  const res = testCashfreeConnection({ mode: 'production' });
  Logger.log(JSON.stringify(res));
  return res;
}

function getEffectiveGatewayConfig() {
  const settings = getSettingsMap();
  const saved = (settings && settings.payment_gateway_config && typeof settings.payment_gateway_config === 'object')
    ? settings.payment_gateway_config
    : {};
  return {
    ...LOCKED_GATEWAY_CONFIG,
    enabled: true,
    provider: 'Cashfree',
    mode: 'Live',
    merchantId: '890403b7b32bf08b6a35629cd9304098' || saved.merchantId || '',
    checkoutUrl: 'https://cfpe.me/nirmalkumarparida' || saved.checkoutUrl || '',
    buttonLabel: 'PAY ONLINE'
  };
}

function handleCreatePaymentSession(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const gw = getEffectiveGatewayConfig();
  const props = PropertiesService.getScriptProperties();
  const rawOrderId = String(safeBody.orderId || ('ORD-' + Date.now())).trim();
  const cfOrderId = rawOrderId.replace(/[^a-zA-Z0-9_-]/g, '_') + '_' + String(Date.now()).slice(-4);
  const token = String(safeBody.token || '').trim();
  const rawAmt = Number(safeBody.amount);
  const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Number(rawAmt.toFixed(2)) : 0;
  const buyerName = String(safeBody.buyerName || 'Customer').trim() || 'Customer';
  const rawPhone = String(safeBody.buyerPhone || '9999999999').replace(/\D/g, '');
  const buyerPhone = rawPhone.length >= 10 ? rawPhone.slice(-10) : '9999999999';
  const returnUrl = String(safeBody.returnUrl || '').trim();

  const provider = 'Cashfree';
  const mode = 'Live';
  const isLive = true;
  const baseCheckoutUrl = 'https://cfpe.me/nirmalkumarparida';

  const appId = String(props.getProperty('CASHFREE_APP_ID') || LOCKED_GATEWAY_CONFIG.merchantId || '').trim();
  const secretKey = String(props.getProperty('CASHFREE_CLIENT_SECRET') || props.getProperty('GATEWAY_SECRET_KEY') || '').trim();
  if (!appId || !secretKey) {
    return {
      ok: false,
      provider: provider,
      env: 'production',
      mode: 'Live',
      checkoutUrl: baseCheckoutUrl,
      redirectUrl: baseCheckoutUrl,
      error: 'Missing CASHFREE_APP_ID or CASHFREE_CLIENT_SECRET in Apps Script Project Settings -> Script Properties'
    };
  }

  const endpoint = 'https://api.cashfree.com/pg/orders';

  const payload = {
    order_id: cfOrderId,
    order_amount: amount,
    order_currency: 'INR',
    customer_details: {
      customer_id: 'CUST_' + buyerPhone,
      customer_name: buyerName,
      customer_phone: buyerPhone
    },
    order_note: 'Order ' + rawOrderId + (token ? ' Token #' + token : '')
  };

  if (returnUrl) {
    const sep = returnUrl.indexOf('?') === -1 ? '?' : '&';
    payload.order_meta = {
      return_url: returnUrl + sep + 'cf_order_id=' + encodeURIComponent(cfOrderId)
    };
  }

  try {
    const resp = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-client-id': appId,
        'x-client-secret': secretKey,
        'x-api-version': '2023-08-01',
        'Accept': 'application/json'
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });

    const code = resp.getResponseCode();
    const text = resp.getContentText();
    const data = safeJsonParse(text, {});

    if (code >= 200 && code < 300 && data && data.payment_session_id) {
      return {
        ok: true,
        provider: provider,
        env: 'production',
        mode: 'Live',
        orderId: rawOrderId,
        cfOrderId: data.order_id || cfOrderId,
        paymentSessionId: data.payment_session_id,
        checkoutUrl: baseCheckoutUrl,
        orderStatus: data.order_status || 'ACTIVE',
        generatedAt: ts
      };
    }

    return {
      ok: false,
      provider: provider,
      env: 'production',
      mode: 'Live',
      httpCode: code,
      checkoutUrl: baseCheckoutUrl,
      redirectUrl: baseCheckoutUrl,
      error: (data && data.message) ? data.message : ('Cashfree Live API error (' + code + ')')
    };
  } catch (fetchErr) {
    return {
      ok: false,
      provider: provider,
      env: 'production',
      mode: 'Live',
      checkoutUrl: baseCheckoutUrl,
      redirectUrl: baseCheckoutUrl,
      error: 'Cashfree Live request failed: ' + fetchErr.message
    };
  }
}

function handleVerifyPaymentSession(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const props = PropertiesService.getScriptProperties();
  const cfOrderId = String(safeBody.cfOrderId || '').trim();
  if (!cfOrderId) {
    return { verified: false, reason: 'Missing cfOrderId' };
  }

  const appId = String(props.getProperty('CASHFREE_APP_ID') || LOCKED_GATEWAY_CONFIG.merchantId || '').trim();
  const secretKey = String(props.getProperty('CASHFREE_CLIENT_SECRET') || props.getProperty('GATEWAY_SECRET_KEY') || '').trim();
  if (!appId || !secretKey) {
    return { verified: false, reason: 'Missing Cashfree credentials in Script Properties' };
  }

  const endpoint = 'https://api.cashfree.com/pg/orders/' + encodeURIComponent(cfOrderId);
  try {
    const resp = UrlFetchApp.fetch(endpoint, {
      method: 'get',
      headers: {
        'x-client-id': appId,
        'x-client-secret': secretKey,
        'x-api-version': '2023-08-01',
        'Accept': 'application/json'
      },
      muteHttpExceptions: true
    });
    const data = safeJsonParse(resp.getContentText(), {});
    const status = String(data.order_status || '').toUpperCase();
    const utrRef = String(
      data.bank_reference ||
      data.utr ||
      (data.payment_details && (data.payment_details.bank_reference || data.payment_details.utr)) ||
      data.cf_order_id ||
      cfOrderId
    ).trim();

    if (status === 'PAID' && safeBody.orderId) {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const ordSheet = ss.getSheetByName('Orders');
      if (ordSheet && ordSheet.getLastRow() > 1) {
        const effHeaders = resolveSheetWriteHeaders(ordSheet, SHEET_SCHEMA.Orders);
        const rows = ordSheet.getDataRange().getValues();
        const idIdx = effHeaders.indexOf('id');
        const stIdx = effHeaders.indexOf('status');
        const utrIdx = effHeaders.indexOf('utrNo');
        const updIdx = effHeaders.indexOf('updatedAt');
        for (let r = 1; r < rows.length; r++) {
          if (String(rows[r][idIdx]).trim() === String(safeBody.orderId).trim()) {
            if (stIdx !== -1 && String(rows[r][stIdx]).trim() === 'Awaiting Payment') {
              ordSheet.getRange(r + 1, stIdx + 1).setValue('Pending');
            }
            if (utrIdx !== -1 && utrRef) {
              ordSheet.getRange(r + 1, utrIdx + 1).setValue(utrRef);
            }
            if (updIdx !== -1) {
              ordSheet.getRange(r + 1, updIdx + 1).setValue(ts);
            }
            break;
          }
        }
      }
    }

    return {
      verified: status === 'PAID',
      orderStatus: status,
      cfOrderId: cfOrderId,
      utrNo: utrRef,
      checkedAt: ts
    };
  } catch (err) {
    return { verified: false, error: err.message };
  }
}

function getProviderPropKeys(provider) {
  const p = String(provider || '').trim().toLowerCase();
  if (p === 'phonepe') {
    return { idKey: 'PHONEPE_MERCHANT_ID', secretKey: 'PHONEPE_SALT_KEY' };
  }
  if (p === 'cashfree') {
    return { idKey: 'CASHFREE_APP_ID', secretKey: 'CASHFREE_CLIENT_SECRET' };
  }
  return { idKey: 'GATEWAY_MERCHANT_ID', secretKey: 'GATEWAY_SECRET_KEY' };
}

function handleSaveGatewaySecret(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const provider = String(safeBody.provider || 'Cashfree').trim();
  const merchantId = String(safeBody.merchantId || '').trim();
  const secretKey = String(safeBody.secretKey || '').trim();
  const props = PropertiesService.getScriptProperties();
  const keys = getProviderPropKeys(provider);

  const updates = {};
  if (merchantId) {
    updates[keys.idKey] = merchantId;
  }
  if (secretKey) {
    updates[keys.secretKey] = secretKey;
    updates['GATEWAY_SECRET_KEY'] = secretKey;
  }
  if (Object.keys(updates).length > 0) {
    props.setProperties(updates, false);
  }

  const hasSecret = Boolean(props.getProperty(keys.secretKey) || props.getProperty('GATEWAY_SECRET_KEY'));
  return {
    provider: provider,
    mode: 'Live',
    hasSecret: hasSecret,
    updatedAt: now
  };
}

function handleGetGatewaySecretStatus(body) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const provider = String(safeBody.provider || 'Cashfree').trim() || 'Cashfree';
  const props = PropertiesService.getScriptProperties();
  const keys = getProviderPropKeys(provider);
  const hasSecret = Boolean(
    props.getProperty(keys.secretKey) ||
    props.getProperty('GATEWAY_SECRET_KEY')
  );
  return {
    provider: provider,
    mode: 'Live',
    hasSecret: hasSecret
  };
}


// ============================================================================
// 2-WAY BUYER <-> ADMIN SUPPORT HELPDESK + GOOGLE DRIVE JPG AUTO-UPLOAD (V6.20.88)
// ============================================================================

const SUPPORT_AUTOCLOSE_HOURS = 12;
const SUPPORT_AUTOCLOSE_MS = SUPPORT_AUTOCLOSE_HOURS * 60 * 60 * 1000;

function uploadSupportJpgToDrive(base64OrUrl, filePrefix) {
  const raw = String(base64OrUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const m = raw.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!m) return raw.length <= 45000 ? raw : '';
  try {
    const ext = (m[1] || 'jpeg').toLowerCase() === 'png' ? 'png' : 'jpg';
    const mime = ext === 'png' ? MimeType.PNG : MimeType.JPEG;
    const bytes = Utilities.base64Decode(m[2]);
    const blob = Utilities.newBlob(bytes, mime, (filePrefix || 'TKT') + '_' + Date.now() + '.' + ext);
    const folderName = 'DAILY2KART_Support_Proofs';
    const folders = DriveApp.getFoldersByName(folderName);
    const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w1200';
  } catch (driveErr) {
    // Fallback guard: keep compact client-compressed base64 (< 45,000 chars) if Drive permission is pending
    return raw.length <= 45000 ? raw : '';
  }
}

function cleanupExpiredSupportTickets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Support_Tickets');
  if (!sheet || sheet.getLastRow() <= 1) return { closedCount: 0 };

  const headers = SHEET_SCHEMA.Support_Tickets;
  const data = sheet.getDataRange().getValues();
  const statusIdx = headers.indexOf('status');
  const lastByIdx = headers.indexOf('lastReplyBy');
  const repliedAtIdx = headers.indexOf('adminRepliedAt');
  const closedAtIdx = headers.indexOf('closedAt');
  const updIdx = headers.indexOf('updatedAt');

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let closedCount = 0;

  for (let r = 1; r < data.length; r++) {
    const st = String(data[r][statusIdx] || '').trim();
    const lastBy = String(data[r][lastByIdx] || '').trim();
    const repAt = String(data[r][repliedAtIdx] || '').trim();
    if (st === 'Replied' && lastBy === 'Admin' && repAt) {
      const dt = new Date(repAt);
      if (!isNaN(dt.getTime()) && (nowMs - dt.getTime()) >= SUPPORT_AUTOCLOSE_MS) {
        sheet.getRange(r + 1, statusIdx + 1).setValue('Closed');
        if (closedAtIdx !== -1) sheet.getRange(r + 1, closedAtIdx + 1).setValue(nowIso);
        if (updIdx !== -1) sheet.getRange(r + 1, updIdx + 1).setValue(nowIso);
        closedCount++;
      }
    }
  }
  return { closedCount: closedCount, checkedAt: nowIso };
}

function handleCreateSupportTicket(ticket, now) {
  const safeTicket = (ticket && typeof ticket === 'object') ? ticket : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Support_Tickets');
  if (!sheet) {
    ensureInitialized();
    sheet = ss.getSheetByName('Support_Tickets');
  }
  const ticketId = String(safeTicket.id || ('TKT-' + Date.now().toString().slice(-6))).trim();
  const buyerPhone = String(safeTicket.buyerPhone || '').trim();
  const buyerName = String(safeTicket.buyerName || 'Guest').trim();
  const desc = String(safeTicket.description || '').trim();
  const driveImgUrl = uploadSupportJpgToDrive(safeTicket.attachmentJpg || '', ticketId);

  const initialMsg = {
    sender: 'Buyer',
    senderName: buyerName,
    text: desc,
    imageUrl: driveImgUrl,
    at: ts
  };
  const existingMsgs = Array.isArray(safeTicket.messages) && safeTicket.messages.length
    ? safeTicket.messages.map(m => ({
        ...(m && typeof m === 'object' ? m : {}),
        imageUrl: uploadSupportJpgToDrive((m && m.imageUrl) || '', ticketId)
      }))
    : [initialMsg];

  const rowObj = {
    id: ticketId,
    buyerId: String(safeTicket.buyerId || buyerPhone).trim(),
    buyerName: buyerName,
    buyerPhone: buyerPhone,
    orderId: String(safeTicket.orderId || '').trim(),
    tokenNo: String(safeTicket.tokenNo || '').trim(),
    subject: String(safeTicket.subject || 'Other').trim(),
    description: desc,
    attachmentJpg: driveImgUrl,
    messagesJson: JSON.stringify(existingMsgs),
    status: 'Open',
    lastReplyBy: 'Buyer',
    adminRepliedAt: '',
    closedAt: '',
    reopenCount: 0,
    rating: 0,
    createdAt: safeTicket.createdAt || ts,
    updatedAt: ts
  };

  if (sheet) {
    upsertObjectRow(sheet, SHEET_SCHEMA.Support_Tickets, rowObj);
  }
  return { ...rowObj, messages: existingMsgs };
}

function handleReplySupportTicket(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Support_Tickets');
  if (!sheet) {
    ensureInitialized();
    sheet = ss.getSheetByName('Support_Tickets');
  }
  const headers = SHEET_SCHEMA.Support_Tickets;
  const rows = readSheetObjects(sheet);
  const ticketId = String(safeBody.ticketId || '').trim();
  if (!ticketId) {
    return { ok: false, skipped: true, reason: 'Missing ticketId' };
  }
  const sender = String(safeBody.sender || 'Admin').trim();
  const senderName = String(safeBody.senderName || sender).trim();
  const text = String(safeBody.text || '').trim();
  const imgUrl = uploadSupportJpgToDrive(safeBody.imageUrl || '', ticketId + '_' + sender);

  let updatedTicket = null;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].id).trim() === ticketId) {
      const msgs = safeJsonParse(rows[i].messagesJson, []);
      msgs.push({
        sender: sender,
        senderName: senderName,
        text: text,
        imageUrl: imgUrl,
        at: ts
      });
      rows[i].messagesJson = JSON.stringify(msgs);
      rows[i].lastReplyBy = sender;
      if (sender === 'Admin') {
        rows[i].status = 'Replied';
        rows[i].adminRepliedAt = ts;
      } else {
        rows[i].status = 'Open';
      }
      rows[i].updatedAt = ts;
      updatedTicket = { ...rows[i], messages: msgs };
      break;
    }
  }
  if (!updatedTicket) throw new Error('Support ticket not found: ' + ticketId);
  overwriteSheetRows(sheet, headers, rows);
  return updatedTicket;
}

function handleResolveSupportTicket(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Support_Tickets');
  if (!sheet) {
    ensureInitialized();
    sheet = ss.getSheetByName('Support_Tickets');
  }
  const headers = SHEET_SCHEMA.Support_Tickets;
  const rows = readSheetObjects(sheet);
  const ticketId = String(safeBody.ticketId || '').trim();
  if (!ticketId) {
    return { ok: false, skipped: true, reason: 'Missing ticketId' };
  }
  const resolvedBy = String(safeBody.resolvedBy || 'Buyer').trim();
  const rating = Number(safeBody.rating || 0);
  const note = String(safeBody.note || '').trim();

  let updatedTicket = null;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].id).trim() === ticketId) {
      const msgs = safeJsonParse(rows[i].messagesJson, []);
      if (note) {
        msgs.push({
          sender: resolvedBy,
          senderName: resolvedBy,
          text: note,
          imageUrl: '',
          at: ts
        });
      }
      rows[i].messagesJson = JSON.stringify(msgs);
      rows[i].status = 'Closed';
      rows[i].closedAt = ts;
      if (rating >= 1 && rating <= 5) rows[i].rating = rating;
      rows[i].updatedAt = ts;
      updatedTicket = { ...rows[i], messages: msgs };
      break;
    }
  }
  if (!updatedTicket) throw new Error('Support ticket not found: ' + ticketId);
  overwriteSheetRows(sheet, headers, rows);
  return updatedTicket;
}

function handleReopenSupportTicket(body, now) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Support_Tickets');
  if (!sheet) {
    ensureInitialized();
    sheet = ss.getSheetByName('Support_Tickets');
  }
  const headers = SHEET_SCHEMA.Support_Tickets;
  const rows = readSheetObjects(sheet);
  const ticketId = String(safeBody.ticketId || '').trim();
  if (!ticketId) {
    return { ok: false, skipped: true, reason: 'Missing ticketId' };
  }
  const sender = String(safeBody.sender || 'Buyer').trim();
  const senderName = String(safeBody.senderName || sender).trim();
  const text = String(safeBody.text || 'Ticket reopened for further assistance').trim();
  const imgUrl = uploadSupportJpgToDrive(safeBody.imageUrl || '', ticketId + '_REOPEN');

  let updatedTicket = null;
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].id).trim() === ticketId) {
      const msgs = safeJsonParse(rows[i].messagesJson, []);
      msgs.push({
        sender: sender,
        senderName: senderName,
        text: '🔄 [Reopened] ' + text,
        imageUrl: imgUrl,
        at: ts
      });
      rows[i].messagesJson = JSON.stringify(msgs);
      rows[i].status = 'Open';
      rows[i].lastReplyBy = sender;
      rows[i].adminRepliedAt = '';
      rows[i].closedAt = '';
      rows[i].reopenCount = (Number(rows[i].reopenCount) || 0) + 1;
      rows[i].updatedAt = ts;
      updatedTicket = { ...rows[i], messages: msgs };
      break;
    }
  }
  if (!updatedTicket) throw new Error('Support ticket not found: ' + ticketId);
  overwriteSheetRows(sheet, headers, rows);
  return updatedTicket;
}



// ============================================================================
// HRM MODULE: STAFF MASTER, PIN-POINT ATTENDANCE (/staff) & PAYROLL (LDG-9/LDG-5)
// ============================================================================

function computeHaversineDistanceMeters(lat1, lon1, lat2, lon2) {
  const nLat1 = Number(lat1), nLon1 = Number(lon1), nLat2 = Number(lat2), nLon2 = Number(lon2);
  if (!Number.isFinite(nLat1) || !Number.isFinite(nLon1) || !Number.isFinite(nLat2) || !Number.isFinite(nLon2)) return null;
  if (nLat1 === 0 && nLon1 === 0) return null;
  if (nLat2 === 0 && nLon2 === 0) return null;
  const R = 6371000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(nLat2 - nLat1);
  const dLon = toRad(nLon2 - nLon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(nLat1)) * Math.cos(toRad(nLat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function nextAvailableChildLedgerId(ss) {
  const ldgSheet = ss.getSheetByName('AccountingLedgers');
  const ledgers = ldgSheet ? readSheetObjects(ldgSheet) : [];
  let maxNum = 26247;
  ledgers.forEach(l => {
    const m = String(l.id || '').trim().match(/^LDG-(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  return 'LDG-' + String(maxNum + 1);
}

function ensureStaffChildSubLedger(ss, staffObj, now) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  const ts = now || new Date().toISOString();
  const ldgSheet = ss.getSheetByName('AccountingLedgers');
  if (!ldgSheet) return '';
  const ledgers = readSheetObjects(ldgSheet);
  const childrenOfLdg9 = ledgers.filter(l => String(l.parentLedgerId || '').trim().toUpperCase() === 'LDG-9');

  const sid = String(staffObj.id || '').trim().toUpperCase();
  const sname = String(staffObj.name || '').trim();
  const srole = String(staffObj.role || 'Staff').trim();
  const explicitSub = String(staffObj.subLedgerId || '').trim();
  const desiredLedgerTitle = sname
    ? `${sname}${srole ? ' ' + srole : ''} Salary Paid`
    : `${sid} Salary Paid`;

  // 1. Check explicit subLedgerId if it exists under LDG-9 and isn't Nirmal's ledger for another person
  if (explicitSub && explicitSub !== 'LDG-9') {
    const foundExp = childrenOfLdg9.find(c => String(c.id || '').trim() === explicitSub);
    const isNirmal = sid === 'STF-101' || sname.toLowerCase().includes('nirmal');
    if (foundExp && (explicitSub !== 'LDG-26244' || isNirmal)) {
      if (sname && String(foundExp.name || '').trim() !== desiredLedgerTitle && !isNirmal) {
        upsertObjectRow(ldgSheet, SHEET_SCHEMA.AccountingLedgers, {
          id: foundExp.id,
          name: desiredLedgerTitle,
          accountType: 'Expense',
          openingBalance: Number(foundExp.openingBalance || 0),
          closingBalance: Number(foundExp.closingBalance || 0),
          createdAt: foundExp.createdAt || ts,
          updatedAt: ts,
          parentLedgerId: 'LDG-9',
          isDefault: false
        });
      }
      return String(foundExp.id).trim();
    }
  }

  // 2. Match Nirmal to LDG-26244 if present
  if (sid === 'STF-101' || sname.toLowerCase().includes('nirmal')) {
    const nirmalLdg = childrenOfLdg9.find(c => String(c.id || '').trim() === 'LDG-26244') ||
                      childrenOfLdg9.find(c => String(c.name || '').toLowerCase().includes('nirmal'));
    if (nirmalLdg) return String(nirmalLdg.id).trim();
  }

  // 3. Match existing child ledger under LDG-9 by exact staff full name
  const snameLow = sname.toLowerCase();
  if (snameLow) {
    const byName = childrenOfLdg9.find(c => {
      const cLow = String(c.name || '').trim().toLowerCase();
      return cLow.startsWith(snameLow + ' ') || cLow === snameLow;
    });
    if (byName) return String(byName.id).trim();
  }

  // 4. Create brand-new dedicated child sub-ledger under parentLedgerId: 'LDG-9'
  const newSubId = nextAvailableChildLedgerId(ss);
  upsertObjectRow(ldgSheet, SHEET_SCHEMA.AccountingLedgers, {
    id: newSubId,
    name: desiredLedgerTitle,
    accountType: 'Expense',
    openingBalance: 0,
    closingBalance: 0,
    createdAt: ts,
    updatedAt: ts,
    parentLedgerId: 'LDG-9',
    isDefault: false
  });
  return newSubId;
}

function ensureAllStaffSubLedgersInSheet(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  const stfSheet = ss.getSheetByName('StaffMembers');
  if (!stfSheet || stfSheet.getLastRow() <= 1) return { updated: 0 };
  const headers = resolveSheetWriteHeaders(stfSheet, SHEET_SCHEMA.StaffMembers);
  const rows = readSheetObjects(stfSheet);
  const ts = new Date().toISOString();
  let updated = 0;

  const updatedRows = rows.map(r => {
    const sid = String(r.id || '').trim();
    const sname = String(r.name || '').trim();
    if (!sid && !sname) return r;
    const isNirmal = sid.toUpperCase() === 'STF-101' || sname.toLowerCase().includes('nirmal');
    const curSub = String(r.subLedgerId || '').trim();
    if (!curSub || (!isNirmal && curSub === 'LDG-26244')) {
      const assignedSub = ensureStaffChildSubLedger(ss, { ...r, subLedgerId: isNirmal ? curSub : '' }, ts);
      if (assignedSub && assignedSub !== curSub) {
        updated++;
        return { ...r, ledgerId: 'LDG-9', subLedgerId: assignedSub, updatedAt: ts };
      }
    }
    return r;
  });

  if (updated > 0) {
    overwriteSheetRows(stfSheet, headers, updatedRows);
  }
  return { updated: updated };
}

function handleSaveStaffMember(staff, now) {
  const s = (staff && typeof staff === 'object') ? staff : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('StaffMembers');
  if (!sheet) { ensureInitialized(); sheet = ss.getSheetByName('StaffMembers'); }

  const cleanPin = String(s.pin || '').replace(/\D/g, '').slice(0, 4);
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new Error('Staff PIN must be a valid 4-digit number.');
  }

  const staffId = String(s.id || ('STF-' + Date.now().toString().slice(-4))).trim();
  const staffName = String(s.name || '').trim();
  const staffRole = String(s.role || 'Staff').trim();

  // Auto-create / sync dedicated child ledger under parentLedgerId: 'LDG-9' in AccountingLedgers
  const assignedSubLedgerId = ensureStaffChildSubLedger(ss, {
    id: staffId,
    name: staffName,
    role: staffRole,
    subLedgerId: s.subLedgerId || ''
  }, ts);

  const rowObj = {
    id: staffId,
    name: staffName,
    phone: String(s.phone || '').replace(/\D/g, '').slice(-10) || String(s.phone || '').trim(),
    role: staffRole,
    pin: cleanPin,
    monthlySalary: Number(s.monthlySalary) || 0,
    pfEnabled: Boolean(s.pfEnabled),
    pfPercent: Number(s.pfPercent ?? 12),
    esiEnabled: Boolean(s.esiEnabled),
    esiPercent: Number(s.esiPercent ?? 0.75),
    ledgerId: 'LDG-9',
    subLedgerId: assignedSubLedgerId,
    active: s.active !== false,
    joinedDate: String(s.joinedDate || ts.slice(0, 10)).trim(),
    updatedAt: ts
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.StaffMembers, rowObj);
  recalculateAllLedgerClosingBalances(ss);
  return rowObj;
}

function handleMarkStaffAttendance(att, now) {
  const a = (att && typeof att === 'object') ? att : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('StaffAttendance');
  if (!sheet) { ensureInitialized(); sheet = ss.getSheetByName('StaffAttendance'); }

  const staffId = String(a.staffId || '').trim();
  const dateStr = String(a.date || ts.slice(0, 10)).trim();
  if (!staffId) throw new Error('Missing staffId for attendance');

  const tz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone() || 'Asia/Kolkata';
  const defaultTime = Utilities.formatDate(new Date(), tz, 'hh:mm a');
  const settings = getSettingsMap();
  const hrmCfg = (settings && settings.hrm_config && typeof settings.hrm_config === 'object') ? settings.hrm_config : {};

  const latStr = String(a.lat || '').trim();
  const lngStr = String(a.lng || '').trim();
  const hasCoords = latStr !== '' && lngStr !== '' && Number.isFinite(Number(latStr)) && Number.isFinite(Number(lngStr));
  const gpsLink = hasCoords ? ('https://www.google.com/maps?q=' + latStr + ',' + lngStr) : String(a.gpsLink || '').trim();
  const distMeters = hasCoords && hrmCfg.outletLat !== '' && hrmCfg.outletLng !== ''
    ? computeHaversineDistanceMeters(latStr, lngStr, hrmCfg.outletLat, hrmCfg.outletLng)
    : (a.distanceMeters !== undefined && a.distanceMeters !== '' ? Number(a.distanceMeters) : null);

  const fenceLimit = Number(hrmCfg.geoFenceMeters || 250);
  let locStatus = String(a.locationStatus || '').trim();
  if (!locStatus) {
    if (!hasCoords) locStatus = 'Location Unavailable / Manual';
    else if (distMeters !== null && fenceLimit > 0 && distMeters > fenceLimit) locStatus = 'Outside Outlet (' + distMeters + 'm)';
    else locStatus = distMeters !== null ? ('At Outlet (' + distMeters + 'm)') : 'GPS Pin Captured';
  }

  const existing = readSheetObjects(sheet);
  const dup = existing.find(r => String(r.staffId || '').trim() === staffId && String(r.date || '').trim() === dateStr);
  const recId = dup ? String(dup.id).trim() : String(a.id || ('ATT-' + dateStr.replace(/-/g, '') + '-' + staffId));

  const rowObj = {
    id: recId,
    date: dateStr,
    staffId: staffId,
    staffName: String(a.staffName || (dup && dup.staffName) || '').trim(),
    status: String(a.status || 'P').trim().toUpperCase(),
    checkInTime: String(a.checkInTime || (dup && dup.checkInTime) || defaultTime).trim(),
    lat: latStr,
    lng: lngStr,
    accuracy: a.accuracy !== undefined && a.accuracy !== '' ? Number(a.accuracy) : '',
    gpsLink: gpsLink,
    distanceMeters: distMeters !== null ? distMeters : '',
    locationStatus: locStatus,
    markedBy: String(a.markedBy || 'Staff Portal').trim(),
    note: String(a.note || '').trim(),
    updatedAt: ts
  };

  upsertObjectRow(sheet, SHEET_SCHEMA.StaffAttendance, rowObj);
  return rowObj;
}

function handleBulkMarkStaffAttendance(records, now) {
  const list = Array.isArray(records) ? records : [];
  const saved = [];
  list.forEach(item => {
    if (item && item.staffId) {
      saved.push(handleMarkStaffAttendance(item, now));
    }
  });
  return { count: saved.length, records: saved };
}


function resolveStaffChildSubLedgerId(ss, staffId, staffName, explicitSubLedgerId) {
  return ensureStaffChildSubLedger(ss, {
    id: staffId,
    name: staffName,
    subLedgerId: explicitSubLedgerId
  }, new Date().toISOString());
}

function handleSaveStaffPayroll(pay, now) {
  const p = (pay && typeof pay === 'object') ? pay : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('StaffPayroll');
  if (!sheet) { ensureInitialized(); sheet = ss.getSheetByName('StaffPayroll'); }

  const monthStr = String(p.month || ts.slice(0, 7)).trim();
  const staffId = String(p.staffId || '').trim();
  const payId = String(p.id || ('PAY-' + monthStr.replace('-', '') + '-' + staffId)).trim();

  const resolvedSubLedgerId = resolveStaffChildSubLedgerId(ss, staffId, p.staffName, p.subLedgerId);
  const rowObj = {
    id: payId,
    month: monthStr,
    staffId: staffId,
    staffName: String(p.staffName || '').trim(),
    role: String(p.role || 'Staff').trim(),
    subLedgerId: resolvedSubLedgerId,
    monthDays: Number(p.monthDays) || 30,
    presentDays: Number(p.presentDays) || 0,
    absentDays: Number(p.absentDays) || 0,
    paidLeaveDays: Number(p.paidLeaveDays) || 0,
    unpaidLeaveDays: Number(p.unpaidLeaveDays) || 0,
    payableDays: Number(p.payableDays) || 0,
    monthlySalary: Number(p.monthlySalary) || 0,
    grossEarned: Number(p.grossEarned) || 0,
    pfDeduction: Number(p.pfDeduction) || 0,
    esiDeduction: Number(p.esiDeduction) || 0,
    bonusOrAdvance: Number(p.bonusOrAdvance) || 0,
    netPayable: Number(p.netPayable) || 0,
    payStatus: String(p.payStatus || 'Draft').trim(),
    paymentMode: String(p.paymentMode || '').trim(),
    subAccountId: String(p.subAccountId || '').trim(),
    voucherNo: String(p.voucherNo || '').trim(),
    paidDate: String(p.paidDate || '').trim(),
    updatedAt: ts
  };
  upsertObjectRow(sheet, SHEET_SCHEMA.StaffPayroll, rowObj);
  return rowObj;
}

function handlePayStaffPayroll(body, now) {
  const b = (body && typeof body === 'object') ? body : {};
  const ts = now || new Date().toISOString();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const savedPay = handleSaveStaffPayroll({
    ...(b.payroll || b),
    payStatus: 'Paid',
    paidDate: b.paidDate || ts.slice(0, 10)
  }, ts);

  const netAmt = Number(savedPay.netPayable || 0);
  if (netAmt <= 0) {
    return { paid: false, reason: 'Net payable must be greater than 0', payroll: savedPay };
  }

  const vchNo = savedPay.voucherNo || ('SAL-' + Date.now().toString().slice(-5));
  savedPay.voucherNo = vchNo;
  const resolvedCb = resolveCashBankSubAccountForMode(ss, b.paymentMode || savedPay.paymentMode || 'Cash in Hand', b.subAccountId || savedPay.subAccountId || '');
  savedPay.paymentMode = resolvedCb.paymentMode;
  savedPay.subAccountId = resolvedCb.subAccountId || 'CBA-CASH-DEFAULT';
  handleSaveStaffPayroll(savedPay, ts);

  const accSheet = ss.getSheetByName('AccountingEntries');
  const expEntryId = 'VCH-SAL-' + savedPay.id;
  const existingEntries = readSheetObjects(accSheet);
  if (!existingEntries.some(e => String(e.id || '').trim() === expEntryId)) {
    const pfNote = Number(savedPay.pfDeduction || 0) > 0 ? ` | PF: ₹${Number(savedPay.pfDeduction).toFixed(2)}` : '';
    const esiNote = Number(savedPay.esiDeduction || 0) > 0 ? ` | ESI: ₹${Number(savedPay.esiDeduction).toFixed(2)}` : '';
    const nar = `Salary Paid [${savedPay.month}] to ${savedPay.staffName} (${savedPay.payableDays}/${savedPay.monthDays} days)${pfNote}${esiNote} via ${resolvedCb.paymentMode}`;

    const childSubLdgId = resolveStaffChildSubLedgerId(ss, savedPay.staffId, savedPay.staffName, savedPay.subLedgerId);
    const ldgSheetRef = ss.getSheetByName('AccountingLedgers');
    const allLedgersRef = ldgSheetRef ? readSheetObjects(ldgSheetRef) : [];
    const childLdgObj = allLedgersRef.find(l => String(l.id || '').trim() === childSubLdgId);
    const childLdgName = childLdgObj ? String(childLdgObj.name || 'Nirmal Salary Accountant Paid').trim() : 'Nirmal Salary Accountant Paid';

    // Standard Double-Entry: Salary Expense sub-ledger under LDG-9 increases on Dr side
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, {
      id: expEntryId,
      date: savedPay.paidDate || ts.slice(0, 10),
      voucherNo: vchNo,
      ledgerId: childSubLdgId,
      ledgerName: childLdgName,
      accountType: 'Expense',
      entrySide: 'Dr',
      amount: netAmt,
      paymentMode: resolvedCb.paymentMode,
      narration: `${nar} | Parent: LDG-9 • SubLedger: ${childSubLdgId} • ModeSubAcc: ${resolvedCb.subAccountId}`,
      createdBy: b.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: resolvedCb.subAccountId || 'CBA-CASH-DEFAULT'
    });

    // Standard Double-Entry: Cash/Bank asset outflow posted on Cr side under same voucherNo (cash decreases)
    appendObjectRow(accSheet, SHEET_SCHEMA.AccountingEntries, {
      id: 'VCH-SALCB-' + savedPay.id,
      date: savedPay.paidDate || ts.slice(0, 10),
      voucherNo: vchNo,
      ledgerId: 'LDG-5',
      ledgerName: 'Cash & Bank Balance',
      accountType: 'Asset',
      entrySide: 'Cr',
      amount: netAmt,
      paymentMode: resolvedCb.paymentMode,
      narration: `Salary Payout (${savedPay.staffName} • ${savedPay.month}) via ${resolvedCb.paymentMode} [SubLedger: ${childSubLdgId} / LDG-9]`,
      createdBy: b.createdBy || 'Owner',
      updatedAt: ts,
      subAccountId: resolvedCb.subAccountId || 'CBA-CASH-DEFAULT'
    });
  }

  recalculateAllLedgerClosingBalances(ss);
  return { paid: true, voucherNo: vchNo, payroll: savedPay };
}
