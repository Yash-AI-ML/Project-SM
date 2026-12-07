const { DatabaseSync } = require('node:sqlite');
const { AsyncLocalStorage } = require('node:async_hooks');
const fs = require('node:fs');
const path = require('node:path');
const { Pool, types } = require('pg');
const { hashPassword } = require('./auth');

const isPostgres = Boolean(process.env.DATABASE_URL);
const txStorage = new AsyncLocalStorage();

let sqliteDb = null;
let pgPool = null;
let sqliteTxQueue = Promise.resolve();
let readyPromise = null;

if (isPostgres) {
  // Parse PostgreSQL BIGINT (COUNT), NUMERIC/DECIMAL, and DATE cleanly like SQLite
  types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));
  types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));
  types.setTypeParser(1082, (val) => val);

  const dbUrl = process.env.DATABASE_URL;
  const disableSsl =
    /sslmode=disable/i.test(dbUrl) ||
    /@(localhost|127\.0\.0\.1|postgres)(:|\/)/i.test(dbUrl);

  pgPool = new Pool({
    connectionString: dbUrl,
    ssl: disableSsl ? false : { rejectUnauthorized: false },
    max: 10
  });
} else {
  const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'shop_inventory.db');
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
}

function convertPlaceholders(sql) {
  let index = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      index++;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function sqlBool(val) {
  return isPostgres ? Boolean(val) : val ? 1 : 0;
}

function sqlDateOrNull(val) {
  const s = val ? String(val).trim() : '';
  if (s) return s;
  return isPostgres ? null : '';
}

async function queryAll(sql, params = []) {
  if (isPostgres) {
    const runner = txStorage.getStore() || pgPool;
    const res = await runner.query(convertPlaceholders(sql), params);
    return res.rows;
  }
  return sqliteDb.prepare(sql).all(...params);
}

async function queryOne(sql, params = []) {
  if (isPostgres) {
    const runner = txStorage.getStore() || pgPool;
    const res = await runner.query(convertPlaceholders(sql), params);
    return res.rows[0];
  }
  return sqliteDb.prepare(sql).get(...params);
}

async function execute(sql, params = []) {
  if (isPostgres) {
    const runner = txStorage.getStore() || pgPool;
    return runner.query(convertPlaceholders(sql), params);
  }
  return sqliteDb.prepare(sql).run(...params);
}

async function insertRow(sql, params = []) {
  if (isPostgres) {
    const runner = txStorage.getStore() || pgPool;
    const withReturning = /\bRETURNING\b/i.test(sql) ? sql : `${sql.trim().replace(/;$/, '')} RETURNING id`;
    const res = await runner.query(convertPlaceholders(withReturning), params);
    return Number(res.rows[0].id);
  }
  const res = sqliteDb.prepare(sql).run(...params);
  return Number(res.lastInsertRowid);
}

async function runTransaction(fn) {
  if (isPostgres) {
    const existingClient = txStorage.getStore();
    if (existingClient) {
      return fn();
    }
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await txStorage.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  // Serialize SQLite transactions across async boundaries
  if (txStorage.getStore() === sqliteDb) {
    return fn();
  }
  const run = async () => {
    sqliteDb.exec('BEGIN IMMEDIATE');
    try {
      const result = await txStorage.run(sqliteDb, fn);
      sqliteDb.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        sqliteDb.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  };
  const next = sqliteTxQueue.then(run, run);
  sqliteTxQueue = next.catch(() => {});
  return next;
}

function isoDateOffset(daysOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

async function initDb() {
  if (isPostgres) {
    const schemaPath = path.join(__dirname, 'schema.postgres.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await pgPool.query(schemaSql);
  } else {
    const hasShops = sqliteDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='shops'")
      .get();
    const hasLegacyPurchases = sqliteDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchases'")
      .get();
    const hasLegacySales = sqliteDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sales'")
      .get();

    if (!hasShops && (hasLegacyPurchases || hasLegacySales)) {
      const cols = hasLegacyPurchases
        ? sqliteDb.prepare('PRAGMA table_info(purchases)').all().map((c) => c.name)
        : [];
      if (cols.length && !cols.includes('shop_id')) {
        sqliteDb.exec('ALTER TABLE purchases RENAME TO legacy_purchases;');
      }
      const sCols = hasLegacySales
        ? sqliteDb.prepare('PRAGMA table_info(sales)').all().map((c) => c.name)
        : [];
      if (sCols.length && !sCols.includes('shop_id')) {
        sqliteDb.exec('ALTER TABLE sales RENAME TO legacy_sales;');
      }
    }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS shops (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL DEFAULT 'Sundaram Shop',
        owner_name TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        address TEXT DEFAULT '',
        gstin TEXT DEFAULT '',
        logo TEXT DEFAULT '',
        currency_symbol TEXT DEFAULT '₹',
        daily_summary_time TEXT DEFAULT '21:00',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT DEFAULT '',
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        token_hash TEXT UNIQUE NOT NULL,
        expires_at TEXT NOT NULL,
        revoked INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        sku TEXT DEFAULT '',
        barcode TEXT DEFAULT '',
        category TEXT DEFAULT 'General',
        brand TEXT DEFAULT '',
        unit TEXT DEFAULT 'pcs',
        purchase_price REAL NOT NULL DEFAULT 0,
        selling_price REAL NOT NULL DEFAULT 0,
        mrp REAL NOT NULL DEFAULT 0,
        gst_percent REAL NOT NULL DEFAULT 0,
        current_quantity REAL NOT NULL DEFAULT 0,
        reorder_level REAL NOT NULL DEFAULT 5,
        expiry_date TEXT DEFAULT '',
        image TEXT DEFAULT '',
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS product_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        batch_no TEXT NOT NULL,
        expiry_date TEXT DEFAULT '',
        quantity REAL NOT NULL DEFAULT 0,
        purchase_price REAL NOT NULL DEFAULT 0,
        selling_price REAL NOT NULL DEFAULT 0,
        mrp REAL NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        batch_id INTEGER REFERENCES product_batches(id) ON DELETE SET NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        user_name TEXT DEFAULT '',
        movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'sale', 'adjustment', 'return', 'import')),
        quantity_delta REAL NOT NULL,
        balance_after REAL NOT NULL,
        reason TEXT DEFAULT '',
        reference_type TEXT DEFAULT '',
        reference_id INTEGER,
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        gstin TEXT DEFAULT '',
        address TEXT DEFAULT '',
        pending_balance REAL NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        address TEXT DEFAULT '',
        current_balance REAL NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
        supplier_name TEXT DEFAULT '',
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        bill_no TEXT NOT NULL,
        purchase_date TEXT NOT NULL,
        subtotal REAL NOT NULL DEFAULT 0,
        gst_amount REAL NOT NULL DEFAULT 0,
        total_amount REAL NOT NULL DEFAULT 0,
        paid_amount REAL NOT NULL DEFAULT 0,
        payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'pending')),
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS purchase_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        batch_id INTEGER REFERENCES product_batches(id) ON DELETE SET NULL,
        product_name TEXT NOT NULL,
        batch_no TEXT DEFAULT '',
        expiry_date TEXT DEFAULT '',
        quantity REAL NOT NULL,
        unit TEXT DEFAULT 'pcs',
        purchase_price REAL NOT NULL,
        selling_price REAL NOT NULL,
        mrp REAL DEFAULT 0,
        gst_percent REAL DEFAULT 0,
        line_total REAL NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        customer_name TEXT DEFAULT 'Walk-in Customer',
        invoice_no TEXT NOT NULL,
        sale_date TEXT NOT NULL,
        subtotal REAL NOT NULL DEFAULT 0,
        discount_amount REAL NOT NULL DEFAULT 0,
        gst_amount REAL NOT NULL DEFAULT 0,
        total_amount REAL NOT NULL DEFAULT 0,
        profit REAL NOT NULL DEFAULT 0,
        payment_mode TEXT NOT NULL DEFAULT 'cash' CHECK (payment_mode IN ('cash', 'upi', 'card', 'credit')),
        status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'partial_return', 'returned')),
        notes TEXT DEFAULT '',
        offline_client_id TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        batch_id INTEGER REFERENCES product_batches(id) ON DELETE SET NULL,
        product_name TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT DEFAULT 'pcs',
        purchase_rate REAL NOT NULL DEFAULT 0,
        sold_rate REAL NOT NULL,
        mrp REAL DEFAULT 0,
        gst_percent REAL DEFAULT 0,
        gst_amount REAL DEFAULT 0,
        discount_amount REAL DEFAULT 0,
        line_total REAL NOT NULL,
        profit REAL NOT NULL DEFAULT 0,
        returned_quantity REAL NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ledger_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        supplier_id INTEGER REFERENCES suppliers(id) ON DELETE CASCADE,
        entry_type TEXT NOT NULL CHECK (entry_type IN ('credit_given', 'payment_received', 'purchase_credit', 'supplier_payment', 'sale_return_credit')),
        amount REAL NOT NULL,
        balance_after REAL NOT NULL,
        reference_type TEXT DEFAULT '',
        reference_id INTEGER,
        notes TEXT DEFAULT '',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_products_shop_barcode ON products(shop_id, barcode);
      CREATE INDEX IF NOT EXISTS idx_movements_shop_prod ON stock_movements(shop_id, product_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sales_shop_date ON sales(shop_id, sale_date DESC);
      CREATE INDEX IF NOT EXISTS idx_ledger_customer ON ledger_entries(customer_id, created_at DESC);
    `);
  }

  const countRow = await queryOne('SELECT COUNT(*) AS count FROM shops');
  if (Number(countRow.count) === 0) {
    await seedInitialShopAndData();
  } else {
    // Update previously seeded default names on existing deployments (e.g. live Neon DB)
    await execute("UPDATE shops SET owner_name = 'Sundaram Jha' WHERE owner_name = 'Sundaram Sharma'");
    await execute("UPDATE users SET name = 'Sundaram Jha' WHERE email = 'owner@sundaram.shop' AND name = 'Sundaram Sharma'");
    await execute("UPDATE users SET name = 'Staff' WHERE email = 'staff@sundaram.shop' AND name = 'Ramesh Kumar (Staff)'");
    await execute("UPDATE stock_movements SET user_name = 'Sundaram Jha' WHERE user_name = 'Sundaram Sharma'");
  }
}

function ensureReady() {
  if (!readyPromise) {
    readyPromise = initDb().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

async function seedInitialShopAndData() {
  await runTransaction(async () => {
    const legacySettings = !isPostgres && sqliteDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'")
      .get()
      ? sqliteDb.prepare("SELECT * FROM settings WHERE id = 'shop_profile'").get()
      : null;

    const shopId = await insertRow(
      `INSERT INTO shops (name, owner_name, phone, address, gstin, currency_symbol)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        legacySettings?.shop_name || 'Sundaram Kirana & General Store',
        legacySettings?.owner_name || 'Sundaram Jha',
        legacySettings?.phone || '+91 98765 43210',
        legacySettings?.address || '42 Main Market Road, Sector 4, Jaipur',
        legacySettings?.gst_no || '08AABCU9603R1ZM',
        legacySettings?.currency_symbol || '₹'
      ]
    );

    const ownerId = await insertRow(
      `INSERT INTO users (shop_id, name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [shopId, 'Sundaram Jha', 'owner@sundaram.shop', '9876543210', hashPassword('owner123'), 'owner']
    );

    await execute(
      `INSERT INTO users (shop_id, name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [shopId, 'Staff', 'staff@sundaram.shop', '9811122233', hashPassword('staff123'), 'staff']
    );

    const supSql = `INSERT INTO suppliers (shop_id, name, phone, gstin, address, pending_balance) VALUES (?, ?, ?, ?, ?, ?)`;
    const sup1 = await insertRow(supSql, [shopId, 'Mahavir FMCG Distributors', '9829011223', '08AAACM1234F1Z2', 'Badi Chaupar Wholesale Market', 4500]);
    const sup2 = await insertRow(supSql, [shopId, 'Arogya Pharma & Wellness', '9829044556', '08AABCA7788K1Z9', 'Dawai Bazaar, Lane 2', 2200]);
    await insertRow(supSql, [shopId, 'Om Prakash Electricals', '9784055667', '08AAACO9900M1Z4', 'Station Road', 0]);

    const custSql = `INSERT INTO customers (shop_id, name, phone, address, current_balance) VALUES (?, ?, ?, ?, ?)`;
    const cust1 = await insertRow(custSql, [shopId, 'Rajesh Verma', '9876501122', 'Gali No. 3, Shastri Nagar', 1450]);
    const cust2 = await insertRow(custSql, [shopId, 'Sunita Devi', '9828077889', 'Plot 14, Adarsh Colony', 680]);
    const cust3 = await insertRow(custSql, [shopId, 'Amit Gupta', '9929033445', 'Near Bus Stand', 0]);

    await execute(
      `INSERT INTO ledger_entries (shop_id, customer_id, entry_type, amount, balance_after, reference_type, notes, created_by)
       VALUES (?, ?, 'credit_given', 1450, 1450, 'opening', 'Previous month grocery balance', ?)`,
      [shopId, cust1, ownerId]
    );
    await execute(
      `INSERT INTO ledger_entries (shop_id, customer_id, entry_type, amount, balance_after, reference_type, notes, created_by)
       VALUES (?, ?, 'credit_given', 680, 680, 'opening', 'Pending ration bill', ?)`,
      [shopId, cust2, ownerId]
    );

    const productsSeed = [
      { name: 'Aashirvaad Atta 5kg', sku: 'GR-ATTA-5K', barcode: '8901725123451', category: 'Groceries', brand: 'ITC', unit: 'pcs', purchase_price: 210, selling_price: 255, mrp: 275, gst_percent: 5, qty: 24, reorder: 8, expiry: isoDateOffset(120), batch: 'ATT-26A' },
      { name: 'Fortune Sunflower Oil 1L', sku: 'GR-OIL-1L', barcode: '8901347110012', category: 'Groceries', brand: 'Fortune', unit: 'litre', purchase_price: 118, selling_price: 142, mrp: 155, gst_percent: 5, qty: 30, reorder: 10, expiry: isoDateOffset(180), batch: 'OIL-26B' },
      { name: 'Amul Taaza Milk 1L', sku: 'DA-MILK-1L', barcode: '8901262150123', category: 'Dairy', brand: 'Amul', unit: 'litre', purchase_price: 58, selling_price: 68, mrp: 72, gst_percent: 0, qty: 6, reorder: 10, expiry: isoDateOffset(9), batch: 'MLK-DEC01' },
      { name: 'Paracetamol 650mg Strip (15s)', sku: 'MD-PARA-650', barcode: '8904012345678', category: 'Pharmacy', brand: 'Dolo', unit: 'pcs', purchase_price: 22, selling_price: 34, mrp: 38, gst_percent: 12, qty: 45, reorder: 15, expiry: isoDateOffset(18), batch: 'DL-2611' },
      { name: 'Tata Salt 1kg', sku: 'GR-SALT-1K', barcode: '8904043901015', category: 'Groceries', brand: 'Tata', unit: 'kg', purchase_price: 21, selling_price: 27, mrp: 28, gst_percent: 0, qty: 4, reorder: 12, expiry: isoDateOffset(365), batch: 'SLT-26' },
      { name: 'Maggi Masala Noodles 70g', sku: 'SN-MAG-70', barcode: '8901058000290', category: 'Snacks', brand: 'Nestle', unit: 'pcs', purchase_price: 11.5, selling_price: 14, mrp: 15, gst_percent: 12, qty: 60, reorder: 20, expiry: isoDateOffset(90), batch: 'MAG-09' },
      { name: 'Syska 9W LED Bulb', sku: 'EL-LED-9W', barcode: '8906090123991', category: 'Electricals', brand: 'Syska', unit: 'pcs', purchase_price: 58, selling_price: 90, mrp: 120, gst_percent: 18, qty: 18, reorder: 5, expiry: '', batch: 'SYS-26' },
      { name: 'Dettol Antiseptic Liquid 250ml', sku: 'PC-DET-250', barcode: '8901396112233', category: 'Personal Care', brand: 'Dettol', unit: 'pcs', purchase_price: 108, selling_price: 138, mrp: 150, gst_percent: 18, qty: 14, reorder: 5, expiry: isoDateOffset(240), batch: 'DET-26' },
      { name: 'Colgate Strong Teeth 200g', sku: 'PC-COL-200', barcode: '8901314010018', category: 'Personal Care', brand: 'Colgate', unit: 'pcs', purchase_price: 92, selling_price: 118, mrp: 130, gst_percent: 18, qty: 3, reorder: 8, expiry: isoDateOffset(200), batch: 'COL-26' },
      { name: 'Red Label Tea 500g', sku: 'BV-TEA-500', barcode: '8901030554433', category: 'Beverages', brand: 'Brooke Bond', unit: 'pcs', purchase_price: 225, selling_price: 275, mrp: 295, gst_percent: 5, qty: 16, reorder: 6, expiry: isoDateOffset(150), batch: 'RL-26' },
      { name: 'Bournvita Jar 500g', sku: 'BV-BRN-500', barcode: '8901233001122', category: 'Beverages', brand: 'Cadbury', unit: 'pcs', purchase_price: 195, selling_price: 235, mrp: 255, gst_percent: 18, qty: 12, reorder: 4, expiry: isoDateOffset(14), batch: 'BRN-EXP' },
      { name: 'Classic Torch Heavy Duty', sku: 'EL-TOR-01', barcode: '8909998887776', category: 'Electricals', brand: 'Eveready', unit: 'pcs', purchase_price: 140, selling_price: 210, mrp: 250, gst_percent: 18, qty: 9, reorder: 3, expiry: '', batch: 'TOR-OLD' }
    ];

    const prodIds = {};
    for (const p of productsSeed) {
      const exp = sqlDateOrNull(p.expiry);
      const pid = await insertRow(
        `INSERT INTO products (shop_id, name, sku, barcode, category, brand, unit, purchase_price, selling_price, mrp, gst_percent, current_quantity, reorder_level, expiry_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [shopId, p.name, p.sku, p.barcode, p.category, p.brand, p.unit, p.purchase_price, p.selling_price, p.mrp, p.gst_percent, p.qty, p.reorder, exp]
      );
      const bid = await insertRow(
        `INSERT INTO product_batches (shop_id, product_id, batch_no, expiry_date, quantity, purchase_price, selling_price, mrp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [shopId, pid, p.batch, exp, p.qty, p.purchase_price, p.selling_price, p.mrp]
      );
      await execute(
        `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, reference_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [shopId, pid, bid, ownerId, 'Sundaram Jha', 'purchase', p.qty, p.qty, 'opening_stock', 'purchase', null, 'Initial opening batch', `${isoDateOffset(-35)} 10:00:00`]
      );
      prodIds[p.sku] = { id: pid, batchId: bid, ...p };
    }

    const purId1 = await insertRow(
      `INSERT INTO purchases (shop_id, supplier_id, supplier_name, user_id, bill_no, purchase_date, subtotal, gst_amount, total_amount, paid_amount, payment_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [shopId, sup1, 'Mahavir FMCG Distributors', ownerId, 'MAHAVIR-2026-412', isoDateOffset(-10), 12000, 600, 12600, 8100, 'partial', 'Monthly FMCG restock']
    );
    await execute(
      `INSERT INTO purchase_items (purchase_id, product_id, batch_id, product_name, batch_no, expiry_date, quantity, unit, purchase_price, selling_price, mrp, gst_percent, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [purId1, prodIds['GR-ATTA-5K'].id, prodIds['GR-ATTA-5K'].batchId, 'Aashirvaad Atta 5kg', 'ATT-26A', isoDateOffset(120), 24, 'pcs', 210, 255, 275, 5, 5292]
    );

    const purId2 = await insertRow(
      `INSERT INTO purchases (shop_id, supplier_id, supplier_name, user_id, bill_no, purchase_date, subtotal, gst_amount, total_amount, paid_amount, payment_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [shopId, sup2, 'Arogya Pharma & Wellness', ownerId, 'AROGYA-889', isoDateOffset(-7), 1964, 236, 2200, 0, 'pending', 'OTC pharmacy stock']
    );
    await execute(
      `INSERT INTO purchase_items (purchase_id, product_id, batch_id, product_name, batch_no, expiry_date, quantity, unit, purchase_price, selling_price, mrp, gst_percent, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [purId2, prodIds['MD-PARA-650'].id, prodIds['MD-PARA-650'].batchId, 'Paracetamol 650mg Strip (15s)', 'DL-2611', isoDateOffset(18), 45, 'pcs', 22, 34, 38, 12, 1108.8]
    );

    const saleConfigs = [
      { offset: -12, inv: 'INV-1001', custId: null, custName: 'Walk-in Customer', mode: 'cash', items: [['GR-ATTA-5K', 2], ['GR-OIL-1L', 2]] },
      { offset: -9, inv: 'INV-1002', custId: cust3, custName: 'Amit Gupta', mode: 'upi', items: [['SN-MAG-70', 6], ['BV-TEA-500', 1], ['GR-SALT-1K', 2]] },
      { offset: -6, inv: 'INV-1003', custId: null, custName: 'Walk-in Customer', mode: 'card', items: [['EL-LED-9W', 3], ['PC-DET-250', 1]] },
      { offset: -3, inv: 'INV-1004', custId: cust1, custName: 'Rajesh Verma', mode: 'credit', items: [['GR-ATTA-5K', 3], ['GR-OIL-1L', 2], ['PC-COL-200', 2]] },
      { offset: -1, inv: 'INV-1005', custId: null, custName: 'Walk-in Customer', mode: 'upi', items: [['MD-PARA-650', 5], ['DA-MILK-1L', 4], ['SN-MAG-70', 8]] },
      { offset: -1, inv: 'INV-1006', custId: cust2, custName: 'Sunita Devi', mode: 'cash', items: [['BV-TEA-500', 2], ['GR-ATTA-5K', 1], ['PC-DET-250', 1]] },
      { offset: 0, inv: 'INV-1007', custId: null, custName: 'Walk-in Customer', mode: 'upi', items: [['DA-MILK-1L', 3], ['SN-MAG-70', 5], ['GR-SALT-1K', 2]] },
      { offset: 0, inv: 'INV-1008', custId: cust3, custName: 'Amit Gupta', mode: 'cash', items: [['GR-OIL-1L', 2], ['EL-LED-9W', 2], ['MD-PARA-650', 3]] }
    ];

    for (const sc of saleConfigs) {
      let subtotal = 0;
      let gstTotal = 0;
      let profitTotal = 0;
      const lineItems = sc.items.map(([sku, qty]) => {
        const p = prodIds[sku];
        const lineSub = p.selling_price * qty;
        const lineGst = Number(((lineSub * p.gst_percent) / 100).toFixed(2));
        const lineTotal = Number((lineSub + lineGst).toFixed(2));
        const lineProfit = Number(((p.selling_price - p.purchase_price) * qty).toFixed(2));
        subtotal += lineSub;
        gstTotal += lineGst;
        profitTotal += lineProfit;
        return { p, qty, lineGst, lineTotal, lineProfit };
      });
      const saleId = await insertRow(
        `INSERT INTO sales (shop_id, user_id, customer_id, customer_name, invoice_no, sale_date, subtotal, discount_amount, gst_amount, total_amount, profit, payment_mode, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'completed')`,
        [
          shopId, ownerId, sc.custId, sc.custName, sc.inv, isoDateOffset(sc.offset),
          Number(subtotal.toFixed(2)), Number(gstTotal.toFixed(2)), Number((subtotal + gstTotal).toFixed(2)),
          Number(profitTotal.toFixed(2)), sc.mode
        ]
      );
      for (const li of lineItems) {
        await execute(
          `INSERT INTO sale_items (sale_id, product_id, batch_id, product_name, quantity, unit, purchase_rate, sold_rate, mrp, gst_percent, gst_amount, discount_amount, line_total, profit)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          [
            saleId, li.p.id, li.p.batchId, li.p.name, li.qty, li.p.unit,
            li.p.purchase_price, li.p.selling_price, li.p.mrp, li.p.gst_percent,
            li.lineGst, li.lineTotal, li.lineProfit
          ]
        );
      }
    }

    if (!isPostgres) {
      const hasLegP = sqliteDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='legacy_purchases'").get();
      if (hasLegP) {
        const legRows = sqliteDb.prepare('SELECT * FROM legacy_purchases').all();
        for (const lr of legRows) {
          const existing = await queryOne('SELECT id FROM products WHERE shop_id = ? AND LOWER(name) = LOWER(?)', [shopId, lr.item_name]);
          if (!existing) {
            const pid = await insertRow(
              `INSERT INTO products (shop_id, name, sku, barcode, category, brand, unit, purchase_price, selling_price, mrp, gst_percent, current_quantity, reorder_level, expiry_date)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [shopId, lr.item_name, `LEG-${lr.id}`, '', lr.category || 'General', '', lr.unit || 'pcs',
                lr.purchase_price || 0, lr.selling_price || 0, lr.selling_price || 0, 0, lr.quantity || 0, 5, '']
            );
            const bid = await insertRow(
              `INSERT INTO product_batches (shop_id, product_id, batch_no, expiry_date, quantity, purchase_price, selling_price, mrp)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [shopId, pid, lr.document_name || `BAT-${lr.id}`, '', lr.quantity || 0, lr.purchase_price || 0, lr.selling_price || 0, lr.selling_price || 0]
            );
            await execute(
              `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, reference_id, notes, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [shopId, pid, bid, ownerId, 'Legacy Migration', 'import', lr.quantity || 0, lr.quantity || 0, 'legacy_migration', 'purchase', null, lr.document_name || '', lr.purchase_date || isoDateOffset(0)]
            );
          }
        }
      }
    }
  });
}

// Auth helpers
async function findUserByEmail(email) {
  return queryOne('SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND is_active = TRUE', [email.trim()]);
}

async function createShopAccount({ shop_name, owner_name, email, phone = '', password_hash, gstin = '', address = '', refresh_token_hash, expires_at }) {
  return runTransaction(async () => {
    const existing = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email]);
    if (existing) {
      const err = new Error('Email already registered.');
      err.statusCode = 409;
      throw err;
    }
    const shopId = await insertRow(
      'INSERT INTO shops (name, owner_name, phone, address, gstin) VALUES (?, ?, ?, ?, ?)',
      [shop_name, owner_name, phone, address, gstin]
    );
    const userId = await insertRow(
      'INSERT INTO users (shop_id, name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
      [shopId, owner_name, email.toLowerCase().trim(), phone, password_hash, 'owner']
    );
    const user = await queryOne('SELECT id, shop_id, name, email, phone, role FROM users WHERE id = ?', [userId]);
    const shop = await getShop(shopId);
    await execute(
      'INSERT INTO refresh_tokens (user_id, shop_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
      [user.id, shopId, refresh_token_hash, expires_at]
    );
    return { user, shop };
  });
}

async function saveRefreshToken({ user_id, shop_id, token_hash, expires_at }) {
  await execute(
    'INSERT INTO refresh_tokens (user_id, shop_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [user_id, shop_id, token_hash, expires_at]
  );
}

async function rotateRefreshToken(tokenHash, newTokenHash, expiresAt) {
  const row = await queryOne(
    'SELECT * FROM refresh_tokens WHERE token_hash = ? AND revoked = FALSE',
    [tokenHash]
  );
  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    return { error: 'Invalid or expired refresh token' };
  }
  const userRow = await queryOne(
    'SELECT id, shop_id, name, email, phone, role, is_active FROM users WHERE id = ?',
    [row.user_id]
  );
  if (!userRow || !userRow.is_active) {
    return { error: 'User account inactive' };
  }
  await runTransaction(async () => {
    await execute('UPDATE refresh_tokens SET revoked = TRUE WHERE id = ?', [row.id]);
    await execute(
      'INSERT INTO refresh_tokens (user_id, shop_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
      [userRow.id, userRow.shop_id, newTokenHash, expiresAt]
    );
  });
  return { user: userRow };
}

async function revokeRefreshToken(tokenHash) {
  await execute('UPDATE refresh_tokens SET revoked = TRUE WHERE token_hash = ?', [tokenHash]);
}

function getShop(shopId) {
  return queryOne('SELECT * FROM shops WHERE id = ?', [shopId]);
}

async function updateShop(shopId, data) {
  const cur = await getShop(shopId);
  if (!cur) throw new Error('Shop not found');
  await execute(
    `UPDATE shops SET name = ?, owner_name = ?, phone = ?, address = ?, gstin = ?, logo = ?, currency_symbol = ?, daily_summary_time = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      data.name ?? cur.name,
      data.owner_name ?? cur.owner_name,
      data.phone ?? cur.phone,
      data.address ?? cur.address,
      data.gstin ?? cur.gstin,
      data.logo ?? cur.logo,
      data.currency_symbol ?? cur.currency_symbol,
      data.daily_summary_time ?? cur.daily_summary_time,
      shopId
    ]
  );
  return getShop(shopId);
}

function listUsers(shopId) {
  return queryAll(
    'SELECT id, shop_id, name, email, phone, role, is_active, created_at FROM users WHERE shop_id = ? ORDER BY id ASC',
    [shopId]
  );
}

async function createStaffUser(shopId, { name, email, phone = '', password, role = 'staff' }) {
  const existing = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email]);
  if (existing) throw new Error('Email already registered');
  const safeRole = role === 'owner' ? 'owner' : 'staff';
  const id = await insertRow(
    'INSERT INTO users (shop_id, name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
    [shopId, name, email.toLowerCase().trim(), phone, hashPassword(password), safeRole]
  );
  return queryOne(
    'SELECT id, shop_id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?',
    [id]
  );
}

async function toggleUserActive(shopId, userId, isActive) {
  await execute('UPDATE users SET is_active = ? WHERE id = ? AND shop_id = ?', [sqlBool(isActive), userId, shopId]);
  return queryOne(
    'SELECT id, shop_id, name, email, phone, role, is_active, created_at FROM users WHERE id = ? AND shop_id = ?',
    [userId, shopId]
  );
}

async function listProducts(shopId, { q = '', category = '' } = {}) {
  let sql = 'SELECT * FROM products WHERE shop_id = ? AND is_active = TRUE';
  const params = [shopId];
  if (q) {
    sql += ' AND (LOWER(name) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(barcode) LIKE LOWER(?) OR LOWER(brand) LIKE LOWER(?))';
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  if (category && category !== 'All') {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY name ASC';
  const rows = await queryAll(sql, params);
  if (!rows.length) return [];

  const batchSql = isPostgres
    ? `SELECT * FROM product_batches WHERE shop_id = ? AND quantity > 0
       ORDER BY COALESCE(expiry_date, DATE '9999-12-31') ASC, id ASC`
    : `SELECT * FROM product_batches WHERE shop_id = ? AND quantity > 0
       ORDER BY CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN '9999-12-31' ELSE expiry_date END ASC, id ASC`;
  const allBatches = await queryAll(batchSql, [shopId]);
  const batchesByProd = new Map();
  for (const b of allBatches) {
    if (!batchesByProd.has(b.product_id)) batchesByProd.set(b.product_id, []);
    batchesByProd.get(b.product_id).push(b);
  }
  return rows.map((p) => ({
    ...p,
    batches: batchesByProd.get(p.id) || []
  }));
}

function getProductByCode(shopId, code) {
  return queryOne(
    'SELECT * FROM products WHERE shop_id = ? AND is_active = TRUE AND (barcode = ? OR LOWER(sku) = LOWER(?)) LIMIT 1',
    [shopId, code, code]
  );
}

function createProduct(shopId, user, data) {
  return runTransaction(async () => {
    const qty = Number(data.current_quantity ?? data.quantity ?? 0);
    const exp = sqlDateOrNull(data.expiry_date);
    const productId = await insertRow(
      `INSERT INTO products (shop_id, name, sku, barcode, category, brand, unit, purchase_price, selling_price, mrp, gst_percent, current_quantity, reorder_level, expiry_date, image)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shopId,
        data.name,
        data.sku || `SKU-${Date.now().toString().slice(-5)}`,
        data.barcode || '',
        data.category || 'General',
        data.brand || '',
        data.unit || 'pcs',
        Number(data.purchase_price || 0),
        Number(data.selling_price || 0),
        Number(data.mrp || data.selling_price || 0),
        Number(data.gst_percent || 0),
        qty,
        Number(data.reorder_level ?? 5),
        exp,
        data.image || ''
      ]
    );
    if (qty > 0) {
      const batchId = await insertRow(
        `INSERT INTO product_batches (shop_id, product_id, batch_no, expiry_date, quantity, purchase_price, selling_price, mrp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          shopId,
          productId,
          data.batch_no || `BAT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`,
          exp,
          qty,
          Number(data.purchase_price || 0),
          Number(data.selling_price || 0),
          Number(data.mrp || data.selling_price || 0)
        ]
      );
      await execute(
        `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, notes)
         VALUES (?, ?, ?, ?, ?, 'purchase', ?, ?, 'opening_stock', 'product', 'Initial stock added')`,
        [shopId, productId, batchId, user.id, user.name, qty, qty]
      );
    }
    return queryOne('SELECT * FROM products WHERE id = ?', [productId]);
  });
}

async function updateProduct(shopId, productId, data) {
  const cur = await queryOne('SELECT * FROM products WHERE id = ? AND shop_id = ?', [productId, shopId]);
  if (!cur) throw new Error('Product not found');
  const exp = data.expiry_date !== undefined ? sqlDateOrNull(data.expiry_date) : cur.expiry_date;
  await execute(
    `UPDATE products SET name=?, sku=?, barcode=?, category=?, brand=?, unit=?, purchase_price=?, selling_price=?, mrp=?, gst_percent=?, reorder_level=?, expiry_date=?, image=?, updated_at=CURRENT_TIMESTAMP
     WHERE id=? AND shop_id=?`,
    [
      data.name ?? cur.name,
      data.sku ?? cur.sku,
      data.barcode ?? cur.barcode,
      data.category ?? cur.category,
      data.brand ?? cur.brand,
      data.unit ?? cur.unit,
      Number(data.purchase_price ?? cur.purchase_price),
      Number(data.selling_price ?? cur.selling_price),
      Number(data.mrp ?? cur.mrp),
      Number(data.gst_percent ?? cur.gst_percent),
      Number(data.reorder_level ?? cur.reorder_level),
      exp,
      data.image ?? cur.image,
      productId,
      shopId
    ]
  );
  return queryOne('SELECT * FROM products WHERE id = ?', [productId]);
}

async function deleteProduct(shopId, productId) {
  return runTransaction(async () => {
    const cur = await queryOne(
      'SELECT id FROM products WHERE id = ? AND shop_id = ? AND is_active = TRUE',
      [productId, shopId]
    );
    if (!cur) throw new Error('Product not found');
    await execute(
      'UPDATE products SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND shop_id = ?',
      [productId, shopId]
    );
    await execute('UPDATE product_batches SET quantity = 0 WHERE product_id = ? AND shop_id = ?', [productId, shopId]);
    return { success: true, id: productId };
  });
}

async function clearAllProducts(shopId) {
  return runTransaction(async () => {
    const countRow = await queryOne(
      'SELECT COUNT(*) AS count FROM products WHERE shop_id = ? AND is_active = TRUE',
      [shopId]
    );
    await execute(
      'UPDATE products SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE shop_id = ? AND is_active = TRUE',
      [shopId]
    );
    await execute('UPDATE product_batches SET quantity = 0 WHERE shop_id = ?', [shopId]);
    return { success: true, cleared: Number(countRow.count) };
  });
}

function addProductBatch(shopId, productId, user, data) {
  return runTransaction(async () => {
    const prod = await queryOne('SELECT * FROM products WHERE id = ? AND shop_id = ?', [productId, shopId]);
    if (!prod) throw new Error('Product not found');
    const qty = Number(data.quantity || 0);
    if (qty <= 0) throw new Error('Batch quantity must be positive');
    const exp = sqlDateOrNull(data.expiry_date);
    const batchId = await insertRow(
      `INSERT INTO product_batches (shop_id, product_id, batch_no, expiry_date, quantity, purchase_price, selling_price, mrp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shopId,
        productId,
        data.batch_no || `BAT-${Date.now().toString().slice(-4)}`,
        exp,
        qty,
        Number(data.purchase_price ?? prod.purchase_price),
        Number(data.selling_price ?? prod.selling_price),
        Number(data.mrp ?? prod.mrp)
      ]
    );
    const newQty = Number((Number(prod.current_quantity) + qty).toFixed(3));
    if (isPostgres) {
      await execute(
        'UPDATE products SET current_quantity = ?, expiry_date = COALESCE(CAST(? AS DATE), expiry_date), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [newQty, exp, productId]
      );
    } else {
      await execute(
        'UPDATE products SET current_quantity = ?, expiry_date = COALESCE(NULLIF(?, \'\'), expiry_date), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [newQty, exp, productId]
      );
    }
    await execute(
      `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, notes)
       VALUES (?, ?, ?, ?, ?, 'purchase', ?, ?, 'new_batch', 'batch', ?)`,
      [shopId, productId, batchId, user.id, user.name, qty, newQty, `Batch ${data.batch_no || ''} added`]
    );
    return queryOne('SELECT * FROM product_batches WHERE id = ?', [batchId]);
  });
}

function adjustStock(shopId, productId, user, { quantity_delta, reason, batch_id = null, notes = '' }) {
  return runTransaction(async () => {
    const prod = await queryOne('SELECT * FROM products WHERE id = ? AND shop_id = ?', [productId, shopId]);
    if (!prod) throw new Error('Product not found');
    const delta = Number(quantity_delta);
    if (!delta || Number.isNaN(delta)) throw new Error('Non-zero quantity_delta required');
    const newQty = Number((Number(prod.current_quantity) + delta).toFixed(3));
    if (newQty < 0) throw new Error(`Insufficient stock: available ${prod.current_quantity}, adjustment ${delta}`);

    if (batch_id) {
      const batch = await queryOne('SELECT * FROM product_batches WHERE id = ? AND product_id = ?', [batch_id, productId]);
      if (batch) {
        const bNew = Math.max(0, Number((Number(batch.quantity) + delta).toFixed(3)));
        await execute('UPDATE product_batches SET quantity = ? WHERE id = ?', [bNew, batch_id]);
      }
    }

    await execute('UPDATE products SET current_quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newQty, productId]);
    const movId = await insertRow(
      `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, notes)
       VALUES (?, ?, ?, ?, ?, 'adjustment', ?, ?, ?, 'manual', ?)`,
      [shopId, productId, batch_id, user.id, user.name, delta, newQty, reason || 'correction', notes]
    );

    return {
      movement: await queryOne('SELECT * FROM stock_movements WHERE id = ?', [movId]),
      product: await queryOne('SELECT * FROM products WHERE id = ?', [productId])
    };
  });
}

function bulkImportProducts(shopId, user, items) {
  return runTransaction(async () => {
    let created = 0;
    let updated = 0;
    for (const row of items) {
      if (!row.name) continue;
      const qty = Number(row.current_quantity ?? row.quantity ?? 0);
      const existing = row.barcode
        ? await queryOne('SELECT * FROM products WHERE shop_id = ? AND barcode = ? AND is_active = TRUE', [shopId, String(row.barcode)])
        : await queryOne('SELECT * FROM products WHERE shop_id = ? AND LOWER(name) = LOWER(?) AND is_active = TRUE', [shopId, String(row.name).trim()]);

      if (existing) {
        const newQty = Number((Number(existing.current_quantity) + qty).toFixed(3));
        await execute(
          `UPDATE products SET purchase_price=?, selling_price=?, mrp=?, gst_percent=?, current_quantity=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
          [
            Number(row.purchase_price ?? existing.purchase_price),
            Number(row.selling_price ?? existing.selling_price),
            Number(row.mrp ?? existing.mrp),
            Number(row.gst_percent ?? existing.gst_percent),
            newQty,
            existing.id
          ]
        );
        if (qty !== 0) {
          await execute(
            `INSERT INTO stock_movements (shop_id, product_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, notes)
             VALUES (?, ?, ?, ?, 'import', ?, ?, 'bulk_import', 'import', 'Excel/CSV import')`,
            [shopId, existing.id, user.id, user.name, qty, newQty]
          );
        }
        updated++;
      } else {
        const exp = sqlDateOrNull(row.expiry_date);
        const pid = await insertRow(
          `INSERT INTO products (shop_id, name, sku, barcode, category, brand, unit, purchase_price, selling_price, mrp, gst_percent, current_quantity, reorder_level, expiry_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            shopId,
            String(row.name).trim(),
            row.sku || `SKU-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
            row.barcode ? String(row.barcode) : '',
            row.category || 'General',
            row.brand || '',
            row.unit || 'pcs',
            Number(row.purchase_price || 0),
            Number(row.selling_price || 0),
            Number(row.mrp || row.selling_price || 0),
            Number(row.gst_percent || 0),
            qty,
            Number(row.reorder_level ?? 5),
            exp
          ]
        );
        if (qty > 0) {
          const bid = await insertRow(
            `INSERT INTO product_batches (shop_id, product_id, batch_no, expiry_date, quantity, purchase_price, selling_price, mrp)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [shopId, pid, row.batch_no || 'IMP-01', exp, qty, Number(row.purchase_price || 0), Number(row.selling_price || 0), Number(row.mrp || row.selling_price || 0)]
          );
          await execute(
            `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, notes)
             VALUES (?, ?, ?, ?, ?, 'import', ?, ?, 'bulk_import', 'import', 'Excel/CSV import')`,
            [shopId, pid, bid, user.id, user.name, qty, qty]
          );
        }
        created++;
      }
    }
    return { created, updated, total: created + updated };
  });
}

function listStockMovements(shopId, { product_id = '', movement_type = '', limit = 150 } = {}) {
  let sql = `
    SELECT m.*, p.name AS product_name, p.unit, b.batch_no
    FROM stock_movements m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN product_batches b ON b.id = m.batch_id
    WHERE m.shop_id = ?
  `;
  const params = [shopId];
  if (product_id) {
    sql += ' AND m.product_id = ?';
    params.push(Number(product_id));
  }
  if (movement_type) {
    sql += ' AND m.movement_type = ?';
    params.push(movement_type);
  }
  sql += ' ORDER BY m.id DESC LIMIT ?';
  params.push(Number(limit));
  return queryAll(sql, params);
}

/**
 * Atomic POS Sale creation with FEFO batch deduction, GST calculation,
 * stock_movements audit logging, and optional Credit (Udhaar) ledger update.
 */
function createSaleTransaction(shopId, user, payload) {
  return runTransaction(async () => {
    if (payload.offline_client_id) {
      const existing = await queryOne(
        'SELECT * FROM sales WHERE shop_id = ? AND offline_client_id = ?',
        [shopId, payload.offline_client_id]
      );
      if (existing) {
        return { ...existing, deduplicated: true };
      }
    }

    const items = payload.items || [];
    if (!items.length) throw new Error('Cart is empty');

    const paymentMode = payload.payment_mode || 'cash';
    let customerId = payload.customer_id ? Number(payload.customer_id) : null;
    let customerName = payload.customer_name || 'Walk-in Customer';
    if (customerId) {
      const cust = await queryOne('SELECT * FROM customers WHERE id = ? AND shop_id = ?', [customerId, shopId]);
      if (!cust) throw new Error('Selected customer not found');
      customerName = cust.name;
    } else if (paymentMode === 'credit') {
      throw new Error('Customer must be selected for Credit (Udhaar) sales');
    }

    const invoiceNo = payload.invoice_no || `INV-${Date.now().toString().slice(-6)}`;
    const saleDate = payload.sale_date || isoDateOffset(0);
    const cartDiscount = Number(payload.discount_amount || 0);

    let subtotal = 0;
    let totalGst = 0;
    let totalProfit = 0;
    const processedItems = [];

    const batchSelectSql = isPostgres
      ? `SELECT * FROM product_batches
         WHERE product_id = ? AND shop_id = ? AND quantity > 0
         ORDER BY COALESCE(expiry_date, DATE '9999-12-31') ASC, id ASC`
      : `SELECT * FROM product_batches
         WHERE product_id = ? AND shop_id = ? AND quantity > 0
         ORDER BY CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN '9999-12-31' ELSE expiry_date END ASC, id ASC`;

    for (const item of items) {
      const prod = await queryOne(
        'SELECT * FROM products WHERE id = ? AND shop_id = ? AND is_active = TRUE',
        [Number(item.product_id), shopId]
      );
      if (!prod) throw new Error(`Product ID ${item.product_id} not found`);

      const qty = Number(item.quantity || 0);
      if (qty <= 0) throw new Error(`Invalid quantity for ${prod.name}`);
      if (Number(prod.current_quantity) < qty) {
        throw new Error(`Insufficient stock for ${prod.name}. Available: ${prod.current_quantity} ${prod.unit}`);
      }

      const soldRate = Number(item.sold_rate ?? prod.selling_price);
      const gstPct = Number(item.gst_percent ?? prod.gst_percent ?? 0);
      const lineDisc = Number(item.discount_amount || 0);
      const taxable = Math.max(0, soldRate * qty - lineDisc);
      const gstAmt = Number(((taxable * gstPct) / 100).toFixed(2));
      const lineTotal = Number((taxable + gstAmt).toFixed(2));
      const costRate = Number(prod.purchase_price || 0);
      const lineProfit = Number(((soldRate - costRate) * qty - lineDisc).toFixed(2));

      let remainingToDeduct = qty;
      let primaryBatchId = null;
      const batches = await queryAll(batchSelectSql, [prod.id, shopId]);

      for (const b of batches) {
        if (remainingToDeduct <= 0) break;
        if (!primaryBatchId) primaryBatchId = b.id;
        const bQty = Number(b.quantity);
        const take = Math.min(bQty, remainingToDeduct);
        await execute('UPDATE product_batches SET quantity = ? WHERE id = ?', [Number((bQty - take).toFixed(3)), b.id]);
        remainingToDeduct = Number((remainingToDeduct - take).toFixed(3));
      }

      const newBalance = Number((Number(prod.current_quantity) - qty).toFixed(3));
      await execute('UPDATE products SET current_quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newBalance, prod.id]);

      subtotal += taxable;
      totalGst += gstAmt;
      totalProfit += lineProfit;

      processedItems.push({
        product_id: prod.id,
        batch_id: primaryBatchId,
        product_name: prod.name,
        quantity: qty,
        unit: prod.unit,
        purchase_rate: costRate,
        sold_rate: soldRate,
        mrp: Number(prod.mrp),
        gst_percent: gstPct,
        gst_amount: gstAmt,
        discount_amount: lineDisc,
        line_total: lineTotal,
        profit: lineProfit,
        newBalance
      });
    }

    const finalTotal = Math.max(0, Number((subtotal + totalGst - cartDiscount).toFixed(2)));
    const finalProfit = Number((totalProfit - cartDiscount).toFixed(2));

    const saleId = await insertRow(
      `INSERT INTO sales (shop_id, user_id, customer_id, customer_name, invoice_no, sale_date, subtotal, discount_amount, gst_amount, total_amount, profit, payment_mode, status, notes, offline_client_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
      [
        shopId, user.id, customerId, customerName, invoiceNo, saleDate,
        Number(subtotal.toFixed(2)), cartDiscount, Number(totalGst.toFixed(2)),
        finalTotal, finalProfit, paymentMode, payload.notes || '', payload.offline_client_id || ''
      ]
    );

    for (const pi of processedItems) {
      await execute(
        `INSERT INTO sale_items (sale_id, product_id, batch_id, product_name, quantity, unit, purchase_rate, sold_rate, mrp, gst_percent, gst_amount, discount_amount, line_total, profit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          saleId, pi.product_id, pi.batch_id, pi.product_name, pi.quantity, pi.unit,
          pi.purchase_rate, pi.sold_rate, pi.mrp, pi.gst_percent, pi.gst_amount,
          pi.discount_amount, pi.line_total, pi.profit
        ]
      );
      await execute(
        `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, reference_id, notes)
         VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, 'pos_sale', 'sale', ?, ?)`,
        [shopId, pi.product_id, pi.batch_id, user.id, user.name, -pi.quantity, pi.newBalance, saleId, `Invoice ${invoiceNo}`]
      );
    }

    if (paymentMode === 'credit' && customerId) {
      const cust = await queryOne('SELECT current_balance FROM customers WHERE id = ?', [customerId]);
      const newBal = Number((Number(cust.current_balance) + finalTotal).toFixed(2));
      await execute('UPDATE customers SET current_balance = ? WHERE id = ?', [newBal, customerId]);
      await execute(
        `INSERT INTO ledger_entries (shop_id, customer_id, entry_type, amount, balance_after, reference_type, reference_id, notes, created_by)
         VALUES (?, ?, 'credit_given', ?, ?, 'sale', ?, ?, ?)`,
        [shopId, customerId, finalTotal, newBal, saleId, `Credit bill ${invoiceNo}`, user.id]
      );
    }

    return getSaleDetails(shopId, saleId);
  });
}

async function listSales(shopId, { q = '', limit = 100 } = {}) {
  let sql = 'SELECT * FROM sales WHERE shop_id = ?';
  const params = [shopId];
  if (q) {
    sql += ' AND (LOWER(invoice_no) LIKE LOWER(?) OR LOWER(customer_name) LIKE LOWER(?))';
    const like = `%${q}%`;
    params.push(like, like);
  }
  sql += ' ORDER BY sale_date DESC, id DESC LIMIT ?';
  params.push(Number(limit));
  const rows = await queryAll(sql, params);
  if (!rows.length) return [];

  const saleIds = rows.map((r) => r.id);
  const placeholders = saleIds.map(() => '?').join(',');
  const allItems = await queryAll(`SELECT * FROM sale_items WHERE sale_id IN (${placeholders})`, saleIds);
  const itemsBySale = new Map();
  for (const it of allItems) {
    if (!itemsBySale.has(it.sale_id)) itemsBySale.set(it.sale_id, []);
    itemsBySale.get(it.sale_id).push(it);
  }
  return rows.map((s) => ({ ...s, items: itemsBySale.get(s.id) || [] }));
}

async function getSaleDetails(shopId, saleId) {
  const sale = await queryOne('SELECT * FROM sales WHERE id = ? AND shop_id = ?', [saleId, shopId]);
  if (!sale) return null;
  const items = await queryAll('SELECT * FROM sale_items WHERE sale_id = ?', [saleId]);
  return { ...sale, items };
}

function processSaleReturn(shopId, saleId, user, returnItems = []) {
  return runTransaction(async () => {
    const sale = await queryOne('SELECT * FROM sales WHERE id = ? AND shop_id = ?', [saleId, shopId]);
    if (!sale) throw new Error('Sale not found');
    const items = await queryAll('SELECT * FROM sale_items WHERE sale_id = ?', [saleId]);
    if (!returnItems.length) {
      returnItems = items.map((i) => ({ sale_item_id: i.id, quantity: Number(i.quantity) - Number(i.returned_quantity) }));
    }

    let refundTotal = 0;
    let profitReversed = 0;

    for (const ri of returnItems) {
      const si = items.find((i) => i.id === Number(ri.sale_item_id));
      if (!si) continue;
      const maxReturnable = Number((Number(si.quantity) - Number(si.returned_quantity)).toFixed(3));
      const qtyToReturn = Math.min(maxReturnable, Number(ri.quantity || 0));
      if (qtyToReturn <= 0) continue;

      const unitRefund = Number(si.line_total) / Number(si.quantity);
      const lineRefund = Number((unitRefund * qtyToReturn).toFixed(2));
      const lineProfitRev = Number(((Number(si.profit) / Number(si.quantity)) * qtyToReturn).toFixed(2));
      refundTotal += lineRefund;
      profitReversed += lineProfitRev;

      await execute('UPDATE sale_items SET returned_quantity = ? WHERE id = ?', [
        Number((Number(si.returned_quantity) + qtyToReturn).toFixed(3)),
        si.id
      ]);

      if (si.product_id) {
        const prod = await queryOne('SELECT * FROM products WHERE id = ?', [si.product_id]);
        if (prod) {
          const newQty = Number((Number(prod.current_quantity) + qtyToReturn).toFixed(3));
          await execute('UPDATE products SET current_quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newQty, prod.id]);
          if (si.batch_id) {
            await execute('UPDATE product_batches SET quantity = quantity + ? WHERE id = ?', [qtyToReturn, si.batch_id]);
          }
          await execute(
            `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, reference_id, notes)
             VALUES (?, ?, ?, ?, ?, 'return', ?, ?, 'customer_return', 'sale', ?, ?)`,
            [shopId, prod.id, si.batch_id, user.id, user.name, qtyToReturn, newQty, saleId, `Return on ${sale.invoice_no}`]
          );
        }
      }
    }

    if (refundTotal <= 0) throw new Error('No returnable quantity specified');

    const updatedItems = await queryAll('SELECT * FROM sale_items WHERE sale_id = ?', [saleId]);
    const allReturned = updatedItems.every((i) => Number(i.returned_quantity) >= Number(i.quantity));
    const newStatus = allReturned ? 'returned' : 'partial_return';
    const newSaleTotal = Math.max(0, Number((Number(sale.total_amount) - refundTotal).toFixed(2)));
    const newProfit = Number((Number(sale.profit) - profitReversed).toFixed(2));

    await execute('UPDATE sales SET status = ?, total_amount = ?, profit = ? WHERE id = ?', [newStatus, newSaleTotal, newProfit, saleId]);

    if (sale.payment_mode === 'credit' && sale.customer_id) {
      const cust = await queryOne('SELECT current_balance FROM customers WHERE id = ?', [sale.customer_id]);
      if (cust) {
        const newBal = Math.max(0, Number((Number(cust.current_balance) - refundTotal).toFixed(2)));
        await execute('UPDATE customers SET current_balance = ? WHERE id = ?', [newBal, sale.customer_id]);
        await execute(
          `INSERT INTO ledger_entries (shop_id, customer_id, entry_type, amount, balance_after, reference_type, reference_id, notes, created_by)
           VALUES (?, ?, 'sale_return_credit', ?, ?, 'sale', ?, ?, ?)`,
          [shopId, sale.customer_id, refundTotal, newBal, saleId, `Return credit for ${sale.invoice_no}`, user.id]
        );
      }
    }

    return { refund_amount: Number(refundTotal.toFixed(2)), sale: await getSaleDetails(shopId, saleId) };
  });
}

// Suppliers & Purchases
function listSuppliers(shopId) {
  return queryAll('SELECT * FROM suppliers WHERE shop_id = ? ORDER BY name ASC', [shopId]);
}

async function createSupplier(shopId, data) {
  const id = await insertRow(
    'INSERT INTO suppliers (shop_id, name, phone, gstin, address, pending_balance) VALUES (?, ?, ?, ?, ?, ?)',
    [shopId, data.name, data.phone || '', data.gstin || '', data.address || '', Number(data.pending_balance || 0)]
  );
  return queryOne('SELECT * FROM suppliers WHERE id = ?', [id]);
}

function recordSupplierPayment(shopId, supplierId, user, { amount, notes = '' }) {
  return runTransaction(async () => {
    const sup = await queryOne('SELECT * FROM suppliers WHERE id = ? AND shop_id = ?', [supplierId, shopId]);
    if (!sup) throw new Error('Supplier not found');
    const amt = Number(amount || 0);
    if (amt <= 0) throw new Error('Amount must be positive');
    const newBal = Math.max(0, Number((Number(sup.pending_balance) - amt).toFixed(2)));
    await execute('UPDATE suppliers SET pending_balance = ? WHERE id = ?', [newBal, supplierId]);
    await execute(
      `INSERT INTO ledger_entries (shop_id, supplier_id, entry_type, amount, balance_after, reference_type, notes, created_by)
       VALUES (?, ?, 'supplier_payment', ?, ?, 'payment', ?, ?)`,
      [shopId, supplierId, amt, newBal, notes || 'Supplier payment', user.id]
    );
    return queryOne('SELECT * FROM suppliers WHERE id = ?', [supplierId]);
  });
}

async function listPurchases(shopId, { q = '' } = {}) {
  let sql = 'SELECT * FROM purchases WHERE shop_id = ?';
  const params = [shopId];
  if (q) {
    sql += ' AND (LOWER(bill_no) LIKE LOWER(?) OR LOWER(supplier_name) LIKE LOWER(?))';
    const like = `%${q}%`;
    params.push(like, like);
  }
  sql += ' ORDER BY purchase_date DESC, id DESC LIMIT 100';
  const rows = await queryAll(sql, params);
  if (!rows.length) return [];

  const purIds = rows.map((r) => r.id);
  const placeholders = purIds.map(() => '?').join(',');
  const allItems = await queryAll(`SELECT * FROM purchase_items WHERE purchase_id IN (${placeholders})`, purIds);
  const itemsByPur = new Map();
  for (const it of allItems) {
    if (!itemsByPur.has(it.purchase_id)) itemsByPur.set(it.purchase_id, []);
    itemsByPur.get(it.purchase_id).push(it);
  }
  return rows.map((p) => ({ ...p, items: itemsByPur.get(p.id) || [] }));
}

function createPurchaseTransaction(shopId, user, payload) {
  return runTransaction(async () => {
    const items = payload.items || [];
    if (!items.length) throw new Error('Purchase must contain at least one item');

    let supplierId = payload.supplier_id ? Number(payload.supplier_id) : null;
    let supplierName = payload.supplier_name || 'Cash Supplier';
    if (supplierId) {
      const sup = await queryOne('SELECT * FROM suppliers WHERE id = ? AND shop_id = ?', [supplierId, shopId]);
      if (sup) supplierName = sup.name;
    }

    const billNo = payload.bill_no || `PUR-${Date.now().toString().slice(-6)}`;
    const purchaseDate = payload.purchase_date || isoDateOffset(0);

    let subtotal = 0;
    let gstAmount = 0;
    const lineRecords = [];

    for (const item of items) {
      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;
      const pPrice = Number(item.purchase_price || 0);
      const sPrice = Number(item.selling_price || pPrice * 1.2);
      const mrp = Number(item.mrp || sPrice);
      const gstPct = Number(item.gst_percent || 0);
      const lineSub = pPrice * qty;
      const lineGst = Number(((lineSub * gstPct) / 100).toFixed(2));
      const lineTotal = Number((lineSub + lineGst).toFixed(2));
      subtotal += lineSub;
      gstAmount += lineGst;

      const prod = item.product_id
        ? await queryOne('SELECT * FROM products WHERE id = ? AND shop_id = ? AND is_active = TRUE', [Number(item.product_id), shopId])
        : await queryOne('SELECT * FROM products WHERE shop_id = ? AND LOWER(name) = LOWER(?) AND is_active = TRUE', [shopId, String(item.product_name || item.name).trim()]);

      const exp = sqlDateOrNull(item.expiry_date);
      let productId;
      let newBalance;
      if (prod) {
        productId = prod.id;
        newBalance = Number((Number(prod.current_quantity) + qty).toFixed(3));
        if (isPostgres) {
          await execute(
            `UPDATE products SET purchase_price=?, selling_price=?, mrp=?, gst_percent=?, current_quantity=?, expiry_date=COALESCE(CAST(? AS DATE), expiry_date), updated_at=CURRENT_TIMESTAMP WHERE id=?`,
            [pPrice, sPrice, mrp, gstPct, newBalance, exp, productId]
          );
        } else {
          await execute(
            `UPDATE products SET purchase_price=?, selling_price=?, mrp=?, gst_percent=?, current_quantity=?, expiry_date=COALESCE(NULLIF(?, ''), expiry_date), updated_at=CURRENT_TIMESTAMP WHERE id=?`,
            [pPrice, sPrice, mrp, gstPct, newBalance, exp, productId]
          );
        }
      } else {
        productId = await insertRow(
          `INSERT INTO products (shop_id, name, sku, barcode, category, unit, purchase_price, selling_price, mrp, gst_percent, current_quantity, reorder_level, expiry_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            shopId,
            String(item.product_name || item.name).trim(),
            item.sku || `SKU-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
            item.barcode || '',
            item.category || 'General',
            item.unit || 'pcs',
            pPrice, sPrice, mrp, gstPct, qty, 5, exp
          ]
        );
        newBalance = qty;
      }

      const batchNo = item.batch_no || `BAT-${purchaseDate.replace(/-/g, '').slice(2)}`;
      const batchId = await insertRow(
        `INSERT INTO product_batches (shop_id, product_id, batch_no, expiry_date, quantity, purchase_price, selling_price, mrp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [shopId, productId, batchNo, exp, qty, pPrice, sPrice, mrp]
      );

      lineRecords.push({
        product_id: productId,
        batch_id: batchId,
        product_name: item.product_name || item.name,
        batch_no: batchNo,
        expiry_date: exp,
        quantity: qty,
        unit: item.unit || prod?.unit || 'pcs',
        purchase_price: pPrice,
        selling_price: sPrice,
        mrp,
        gst_percent: gstPct,
        line_total: lineTotal,
        newBalance
      });
    }

    const totalAmount = Number((subtotal + gstAmount).toFixed(2));
    const paidAmount = payload.paid_amount !== undefined ? Number(payload.paid_amount) : totalAmount;
    const pendingDelta = Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));
    const paymentStatus = pendingDelta <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'pending';

    const purchaseId = await insertRow(
      `INSERT INTO purchases (shop_id, supplier_id, supplier_name, user_id, bill_no, purchase_date, subtotal, gst_amount, total_amount, paid_amount, payment_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [shopId, supplierId, supplierName, user.id, billNo, purchaseDate, Number(subtotal.toFixed(2)), Number(gstAmount.toFixed(2)), totalAmount, paidAmount, paymentStatus, payload.notes || '']
    );

    for (const lr of lineRecords) {
      await execute(
        `INSERT INTO purchase_items (purchase_id, product_id, batch_id, product_name, batch_no, expiry_date, quantity, unit, purchase_price, selling_price, mrp, gst_percent, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          purchaseId, lr.product_id, lr.batch_id, lr.product_name, lr.batch_no,
          lr.expiry_date, lr.quantity, lr.unit, lr.purchase_price, lr.selling_price,
          lr.mrp, lr.gst_percent, lr.line_total
        ]
      );
      await execute(
        `INSERT INTO stock_movements (shop_id, product_id, batch_id, user_id, user_name, movement_type, quantity_delta, balance_after, reason, reference_type, reference_id, notes)
         VALUES (?, ?, ?, ?, ?, 'purchase', ?, ?, 'purchase_entry', 'purchase', ?, ?)`,
        [shopId, lr.product_id, lr.batch_id, user.id, user.name, lr.quantity, lr.newBalance, purchaseId, `Bill ${billNo}`]
      );
    }

    if (supplierId && pendingDelta > 0) {
      const sup = await queryOne('SELECT pending_balance FROM suppliers WHERE id = ?', [supplierId]);
      const newBal = Number((Number(sup.pending_balance) + pendingDelta).toFixed(2));
      await execute('UPDATE suppliers SET pending_balance = ? WHERE id = ?', [newBal, supplierId]);
      await execute(
        `INSERT INTO ledger_entries (shop_id, supplier_id, entry_type, amount, balance_after, reference_type, reference_id, notes, created_by)
         VALUES (?, ?, 'purchase_credit', ?, ?, 'purchase', ?, ?, ?)`,
        [shopId, supplierId, pendingDelta, newBal, purchaseId, `Bill ${billNo} due`, user.id]
      );
    }

    return {
      ...(await queryOne('SELECT * FROM purchases WHERE id = ?', [purchaseId])),
      items: await queryAll('SELECT * FROM purchase_items WHERE purchase_id = ?', [purchaseId])
    };
  });
}

// Customers & Udhaar Ledger
function listCustomers(shopId) {
  return queryAll('SELECT * FROM customers WHERE shop_id = ? ORDER BY current_balance DESC, name ASC', [shopId]);
}

async function createCustomer(shopId, data) {
  const id = await insertRow(
    'INSERT INTO customers (shop_id, name, phone, address, current_balance) VALUES (?, ?, ?, ?, ?)',
    [shopId, data.name, data.phone || '', data.address || '', Number(data.current_balance || 0)]
  );
  return queryOne('SELECT * FROM customers WHERE id = ?', [id]);
}

async function getCustomerLedger(shopId, customerId) {
  const customer = await queryOne('SELECT * FROM customers WHERE id = ? AND shop_id = ?', [customerId, shopId]);
  if (!customer) throw new Error('Customer not found');
  const entries = await queryAll(
    'SELECT * FROM ledger_entries WHERE shop_id = ? AND customer_id = ? ORDER BY id DESC',
    [shopId, customerId]
  );
  return { customer, entries };
}

function addCustomerLedgerEntry(shopId, customerId, user, { entry_type, amount, notes = '' }) {
  return runTransaction(async () => {
    const cust = await queryOne('SELECT * FROM customers WHERE id = ? AND shop_id = ?', [customerId, shopId]);
    if (!cust) throw new Error('Customer not found');
    const amt = Number(amount || 0);
    if (amt <= 0) throw new Error('Amount must be positive');

    const isCredit = entry_type === 'credit_given';
    const newBal = Number((isCredit ? Number(cust.current_balance) + amt : Math.max(0, Number(cust.current_balance) - amt)).toFixed(2));
    await execute('UPDATE customers SET current_balance = ? WHERE id = ?', [newBal, customerId]);
    const entryId = await insertRow(
      `INSERT INTO ledger_entries (shop_id, customer_id, entry_type, amount, balance_after, reference_type, notes, created_by)
       VALUES (?, ?, ?, ?, ?, 'manual', ?, ?)`,
      [shopId, customerId, isCredit ? 'credit_given' : 'payment_received', amt, newBal, notes, user.id]
    );

    return {
      customer: await queryOne('SELECT * FROM customers WHERE id = ?', [customerId]),
      entry: await queryOne('SELECT * FROM ledger_entries WHERE id = ?', [entryId])
    };
  });
}

// Alerts: Low stock, Near expiry (<= 30 days), Dead stock (no sales in 30 days)
async function getAlerts(shopId) {
  const today = isoDateOffset(0);
  const in30Days = isoDateOffset(30);
  const ago30Days = isoDateOffset(-30);

  const lowStock = await queryAll(
    'SELECT id, name, sku, category, current_quantity, reorder_level, unit FROM products WHERE shop_id = ? AND is_active = TRUE AND current_quantity <= reorder_level ORDER BY current_quantity ASC',
    [shopId]
  );

  const nearExpirySql = isPostgres
    ? `SELECT b.id AS batch_id, p.id AS product_id, p.name, p.unit, b.batch_no, b.expiry_date, b.quantity
       FROM product_batches b
       JOIN products p ON p.id = b.product_id
       WHERE b.shop_id = ? AND p.is_active = TRUE AND b.quantity > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date <= CAST(? AS DATE)
       ORDER BY b.expiry_date ASC`
    : `SELECT b.id AS batch_id, p.id AS product_id, p.name, p.unit, b.batch_no, b.expiry_date, b.quantity
       FROM product_batches b
       JOIN products p ON p.id = b.product_id
       WHERE b.shop_id = ? AND p.is_active = TRUE AND b.quantity > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date != '' AND b.expiry_date <= ?
       ORDER BY b.expiry_date ASC`;

  const nearExpiry = (await queryAll(nearExpirySql, [shopId, in30Days])).map((row) => ({
    ...row,
    is_expired: row.expiry_date < today
  }));

  const deadStockSql = isPostgres
    ? `SELECT p.id, p.name, p.category, p.current_quantity, p.unit, p.purchase_price,
              (p.current_quantity * p.purchase_price) AS stock_value,
              MAX(s.sale_date) AS last_sold_date
       FROM products p
       LEFT JOIN sale_items si ON si.product_id = p.id
       LEFT JOIN sales s ON s.id = si.sale_id AND s.status != 'returned'
       WHERE p.shop_id = ? AND p.is_active = TRUE AND p.current_quantity > 0
       GROUP BY p.id
       HAVING MAX(s.sale_date) IS NULL OR MAX(s.sale_date) < CAST(? AS DATE)
       ORDER BY stock_value DESC`
    : `SELECT p.id, p.name, p.category, p.current_quantity, p.unit, p.purchase_price,
              (p.current_quantity * p.purchase_price) AS stock_value,
              MAX(s.sale_date) AS last_sold_date
       FROM products p
       LEFT JOIN sale_items si ON si.product_id = p.id
       LEFT JOIN sales s ON s.id = si.sale_id AND s.status != 'returned'
       WHERE p.shop_id = ? AND p.is_active = TRUE AND p.current_quantity > 0
       GROUP BY p.id
       HAVING MAX(s.sale_date) IS NULL OR MAX(s.sale_date) < ?
       ORDER BY stock_value DESC`;

  const deadStock = await queryAll(deadStockSql, [shopId, ago30Days]);

  const todayStats = await queryOne(
    `SELECT COUNT(*) AS bill_count, COALESCE(SUM(total_amount), 0) AS revenue, COALESCE(SUM(profit), 0) AS profit
     FROM sales WHERE shop_id = ? AND sale_date = ? AND status != 'returned'`,
    [shopId, today]
  );

  const udhaarRow = await queryOne(
    'SELECT COALESCE(SUM(current_balance), 0) AS total FROM customers WHERE shop_id = ?',
    [shopId]
  );

  return {
    lowStock,
    nearExpiry,
    deadStock,
    dailySummary: {
      date: today,
      bills: Number(todayStats.bill_count),
      revenue: Number(Number(todayStats.revenue).toFixed(2)),
      profit: Number(Number(todayStats.profit).toFixed(2)),
      lowStockCount: lowStock.length,
      nearExpiryCount: nearExpiry.length,
      deadStockCount: deadStock.length,
      totalUdhaarPending: Number(Number(udhaarRow.total).toFixed(2))
    }
  };
}

// Analytics Dashboard
async function getAnalytics(shopId, period = 'daily') {
  const today = isoDateOffset(0);
  const todayStats = await queryOne(
    `SELECT COUNT(*) AS bills, COALESCE(SUM(total_amount), 0) AS sales, COALESCE(SUM(profit), 0) AS profit
     FROM sales WHERE shop_id = ? AND sale_date = ? AND status != 'returned'`,
    [shopId, today]
  );

  const overallStats = await queryOne(
    `SELECT COUNT(*) AS total_bills, COALESCE(SUM(total_amount), 0) AS total_sales, COALESCE(SUM(profit), 0) AS total_profit
     FROM sales WHERE shop_id = ? AND status != 'returned'`,
    [shopId]
  );

  const stockValuation = await queryOne(
    `SELECT COUNT(*) AS sku_count,
            COALESCE(SUM(current_quantity), 0) AS total_units,
            COALESCE(SUM(current_quantity * purchase_price), 0) AS cost_value,
            COALESCE(SUM(current_quantity * selling_price), 0) AS retail_value
     FROM products WHERE shop_id = ? AND is_active = TRUE`,
    [shopId]
  );

  const top10Products = await queryAll(
    `SELECT MIN(si.product_id) AS product_id, si.product_name,
            SUM(si.quantity - si.returned_quantity) AS units_sold,
            SUM(si.line_total) AS revenue,
            SUM(si.profit) AS profit
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE s.shop_id = ? AND s.status != 'returned'
     GROUP BY si.product_name
     ORDER BY revenue DESC
     LIMIT 10`,
    [shopId]
  );

  let trendSql;
  if (period === 'weekly') {
    trendSql = isPostgres
      ? `SELECT TO_CHAR(sale_date, 'IYYY-"W"IW') AS label,
                COALESCE(SUM(total_amount), 0) AS sales,
                COALESCE(SUM(profit), 0) AS profit
         FROM sales WHERE shop_id = ? AND status != 'returned'
         GROUP BY label ORDER BY label ASC LIMIT 12`
      : `SELECT strftime('%Y-W%W', sale_date) AS label,
                COALESCE(SUM(total_amount), 0) AS sales,
                COALESCE(SUM(profit), 0) AS profit
         FROM sales WHERE shop_id = ? AND status != 'returned'
         GROUP BY label ORDER BY label ASC LIMIT 12`;
  } else if (period === 'monthly') {
    trendSql = isPostgres
      ? `SELECT TO_CHAR(sale_date, 'YYYY-MM') AS label,
                COALESCE(SUM(total_amount), 0) AS sales,
                COALESCE(SUM(profit), 0) AS profit
         FROM sales WHERE shop_id = ? AND status != 'returned'
         GROUP BY label ORDER BY label ASC LIMIT 12`
      : `SELECT strftime('%Y-%m', sale_date) AS label,
                COALESCE(SUM(total_amount), 0) AS sales,
                COALESCE(SUM(profit), 0) AS profit
         FROM sales WHERE shop_id = ? AND status != 'returned'
         GROUP BY label ORDER BY label ASC LIMIT 12`;
  } else {
    trendSql = isPostgres
      ? `SELECT TO_CHAR(sale_date, 'YYYY-MM-DD') AS label,
                COALESCE(SUM(total_amount), 0) AS sales,
                COALESCE(SUM(profit), 0) AS profit
         FROM sales WHERE shop_id = ? AND status != 'returned' AND sale_date >= CAST('${isoDateOffset(-14)}' AS DATE)
         GROUP BY sale_date ORDER BY sale_date ASC`
      : `SELECT sale_date AS label,
                COALESCE(SUM(total_amount), 0) AS sales,
                COALESCE(SUM(profit), 0) AS profit
         FROM sales WHERE shop_id = ? AND status != 'returned' AND sale_date >= '${isoDateOffset(-14)}'
         GROUP BY sale_date ORDER BY sale_date ASC`;
  }
  const salesTrend = await queryAll(trendSql, [shopId]);

  const categorySales = await queryAll(
    `SELECT COALESCE(p.category, 'General') AS category,
            COALESCE(SUM(si.line_total), 0) AS revenue,
            COALESCE(SUM(si.profit), 0) AS profit
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     LEFT JOIN products p ON p.id = si.product_id
     WHERE s.shop_id = ? AND s.status != 'returned'
     GROUP BY COALESCE(p.category, 'General')
     ORDER BY revenue DESC`,
    [shopId]
  );

  const productMargins = await queryAll(
    `SELECT id, name, category, purchase_price, selling_price, current_quantity,
            CASE WHEN selling_price > 0 THEN ROUND(((selling_price - purchase_price) / selling_price) * 100, 1) ELSE 0 END AS margin_percent,
            ROUND(current_quantity * purchase_price, 2) AS stock_cost_value
     FROM products WHERE shop_id = ? AND is_active = TRUE
     ORDER BY margin_percent DESC`,
    [shopId]
  );

  const pendingUdhaar = (await queryOne('SELECT COALESCE(SUM(current_balance), 0) AS total FROM customers WHERE shop_id = ?', [shopId])).total;
  const pendingSupplierDues = (await queryOne('SELECT COALESCE(SUM(pending_balance), 0) AS total FROM suppliers WHERE shop_id = ?', [shopId])).total;

  return {
    today: todayStats,
    overall: overallStats,
    stockValuation,
    pendingUdhaar,
    pendingSupplierDues,
    top10Products,
    salesTrend,
    categorySales,
    productMargins
  };
}

module.exports = {
  isPostgres,
  ensureReady,
  queryAll,
  queryOne,
  execute,
  insertRow,
  runTransaction,
  isoDateOffset,
  findUserByEmail,
  createShopAccount,
  saveRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  getShop,
  updateShop,
  listUsers,
  createStaffUser,
  toggleUserActive,
  listProducts,
  getProductByCode,
  createProduct,
  updateProduct,
  deleteProduct,
  clearAllProducts,
  addProductBatch,
  adjustStock,
  bulkImportProducts,
  listStockMovements,
  createSaleTransaction,
  listSales,
  getSaleDetails,
  processSaleReturn,
  listSuppliers,
  createSupplier,
  recordSupplierPayment,
  listPurchases,
  createPurchaseTransaction,
  listCustomers,
  createCustomer,
  getCustomerLedger,
  addCustomerLedgerEntry,
  getAlerts,
  getAnalytics
};
