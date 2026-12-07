const express = require('express');
const cors = require('cors');
const path = require('node:path');
const fs = require('node:fs');
const auth = require('./auth');
const cache = require('./cache');
const dbService = require('./db');
const aiService = require('./ai');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));

function reportError(err, context = '') {
  if (process.env.SENTRY_DSN) {
    console.error(`[Sentry:${context}]`, err.message);
  }
}

// Ensure SQLite/PostgreSQL schema & seed initialization completes before API routes
app.use('/api', async (req, res, next) => {
  try {
    await dbService.ensureReady();
    next();
  } catch (err) {
    reportError(err, 'db-init');
    res.status(503).json({ error: 'Database initializing or unavailable', details: err.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'sundaram-shop-api',
    db: dbService.isPostgres ? 'postgres' : 'sqlite',
    cache: cache.stats(),
    sentry_configured: Boolean(process.env.SENTRY_DSN),
    timestamp: new Date().toISOString()
  });
});

// ================= AUTHENTICATION =================
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { shop_name, owner_name, email, phone = '', password, gstin = '', address = '' } = req.body;
    if (!shop_name || !owner_name || !email || !password) {
      return res.status(400).json({ error: 'Shop name, owner name, email, and password are required.' });
    }
    const refreshToken = auth.generateRefreshToken();
    const expiresAt = new Date(Date.now() + auth.REFRESH_TOKEN_TTL_DAYS * 86400000).toISOString();
    const { user, shop } = await dbService.createShopAccount({
      shop_name,
      owner_name,
      email,
      phone,
      password_hash: auth.hashPassword(password),
      gstin,
      address,
      refresh_token_hash: auth.hashToken(refreshToken),
      expires_at: expiresAt
    });
    const accessToken = auth.signAccessToken(user);
    res.status(201).json({ user, shop, accessToken, refreshToken });
  } catch (err) {
    reportError(err, 'signup');
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
    const userRow = await dbService.findUserByEmail(email);
    if (!userRow || !auth.verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const user = {
      id: userRow.id,
      shop_id: userRow.shop_id,
      name: userRow.name,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role
    };
    const shop = await dbService.getShop(user.shop_id);
    const accessToken = auth.signAccessToken(user);
    const refreshToken = auth.generateRefreshToken();
    const expiresAt = new Date(Date.now() + auth.REFRESH_TOKEN_TTL_DAYS * 86400000).toISOString();
    await dbService.saveRefreshToken({
      user_id: user.id,
      shop_id: user.shop_id,
      token_hash: auth.hashToken(refreshToken),
      expires_at: expiresAt
    });

    res.json({ user, shop, accessToken, refreshToken });
  } catch (err) {
    reportError(err, 'login');
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'Refresh token required' });
    const newRefresh = auth.generateRefreshToken();
    const expiresAt = new Date(Date.now() + auth.REFRESH_TOKEN_TTL_DAYS * 86400000).toISOString();
    const out = await dbService.rotateRefreshToken(
      auth.hashToken(refreshToken),
      auth.hashToken(newRefresh),
      expiresAt
    );
    if (out.error) return res.status(401).json({ error: out.error });

    const accessToken = auth.signAccessToken(out.user);
    res.json({ accessToken, refreshToken: newRefresh, user: out.user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    const { refreshToken } = req.body || {};
    if (refreshToken) {
      await dbService.revokeRefreshToken(auth.hashToken(refreshToken));
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', auth.authenticate, async (req, res) => {
  try {
    const shop = await dbService.getShop(req.user.shop_id);
    res.json({ user: req.user, shop });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= SHOP & STAFF MANAGEMENT =================
app.get('/api/shop', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.getShop(req.user.shop_id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/shop', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const updated = await dbService.updateShop(req.user.shop_id, req.body);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/users', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    res.json(await dbService.listUsers(req.user.shop_id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const { name, email, password, phone, role } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, and password required' });
    const created = await dbService.createStaffUser(req.user.shop_id, { name, email, phone, password, role });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/users/:id/active', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const updated = await dbService.toggleUserActive(req.user.shop_id, Number(req.params.id), Boolean(req.body.is_active));
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ================= PRODUCTS, BATCHES & STOCK AUDIT =================
app.get('/api/products', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.listProducts(req.user.shop_id, req.query));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/products/barcode/:code', auth.authenticate, async (req, res) => {
  try {
    const prod = await dbService.getProductByCode(req.user.shop_id, req.params.code);
    if (!prod) return res.status(404).json({ error: 'Product not found for barcode/SKU' });
    res.json(prod);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/products', auth.authenticate, async (req, res) => {
  try {
    if (!req.body.name) return res.status(400).json({ error: 'Product name required' });
    const created = await dbService.createProduct(req.user.shop_id, req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/products/:id', auth.authenticate, async (req, res) => {
  try {
    const updated = await dbService.updateProduct(req.user.shop_id, Number(req.params.id), req.body);
    cache.invalidateShop(req.user.shop_id);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/products', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const out = await dbService.clearAllProducts(req.user.shop_id);
    cache.invalidateShop(req.user.shop_id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/products/:id', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const out = await dbService.deleteProduct(req.user.shop_id, Number(req.params.id));
    cache.invalidateShop(req.user.shop_id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/products/:id/batches', auth.authenticate, async (req, res) => {
  try {
    const batch = await dbService.addProductBatch(req.user.shop_id, Number(req.params.id), req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.status(201).json(batch);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/products/:id/adjust', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const out = await dbService.adjustStock(req.user.shop_id, Number(req.params.id), req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/products/import', auth.authenticate, async (req, res) => {
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) return res.status(400).json({ error: 'No rows provided for import' });
    const summary = await dbService.bulkImportProducts(req.user.shop_id, req.user, items);
    cache.invalidateShop(req.user.shop_id);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/stock-movements', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.listStockMovements(req.user.shop_id, req.query));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= POS BILLING & RETURNS =================
app.get('/api/sales', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.listSales(req.user.shop_id, req.query));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/sales/:id', auth.authenticate, async (req, res) => {
  try {
    const sale = await dbService.getSaleDetails(req.user.shop_id, Number(req.params.id));
    if (!sale) return res.status(404).json({ error: 'Sale not found' });
    res.json(sale);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sales', auth.authenticate, async (req, res) => {
  try {
    const sale = await dbService.createSaleTransaction(req.user.shop_id, req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.status(201).json(sale);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/sales/:id/return', auth.authenticate, async (req, res) => {
  try {
    const out = await dbService.processSaleReturn(req.user.shop_id, Number(req.params.id), req.user, req.body.items || []);
    cache.invalidateShop(req.user.shop_id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ================= SUPPLIERS & PURCHASES =================
app.get('/api/suppliers', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.listSuppliers(req.user.shop_id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/suppliers', auth.authenticate, async (req, res) => {
  try {
    if (!req.body.name) return res.status(400).json({ error: 'Supplier name required' });
    const created = await dbService.createSupplier(req.user.shop_id, req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/suppliers/:id/pay', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const updated = await dbService.recordSupplierPayment(req.user.shop_id, Number(req.params.id), req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/purchases', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.listPurchases(req.user.shop_id, req.query));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/purchases', auth.authenticate, async (req, res) => {
  try {
    const created = await dbService.createPurchaseTransaction(req.user.shop_id, req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ================= CUSTOMERS & UDHAAR LEDGER =================
app.get('/api/customers', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.listCustomers(req.user.shop_id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/customers', auth.authenticate, async (req, res) => {
  try {
    if (!req.body.name) return res.status(400).json({ error: 'Customer name required' });
    const created = await dbService.createCustomer(req.user.shop_id, req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/customers/:id/ledger', auth.authenticate, async (req, res) => {
  try {
    res.json(await dbService.getCustomerLedger(req.user.shop_id, Number(req.params.id)));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.post('/api/customers/:id/ledger', auth.authenticate, async (req, res) => {
  try {
    const out = await dbService.addCustomerLedgerEntry(req.user.shop_id, Number(req.params.id), req.user, req.body);
    cache.invalidateShop(req.user.shop_id);
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ================= ALERTS & ANALYTICS =================
app.get('/api/alerts', auth.authenticate, async (req, res) => {
  try {
    const key = `shop:${req.user.shop_id}:alerts`;
    let data = cache.get(key);
    if (!data) {
      data = await dbService.getAlerts(req.user.shop_id);
      cache.set(key, data, 15000);
    }
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics', auth.authenticate, async (req, res) => {
  try {
    const period = req.query.period || 'daily';
    const key = `shop:${req.user.shop_id}:analytics:${period}`;
    let data = cache.get(key);
    if (!data) {
      data = await dbService.getAnalytics(req.user.shop_id, period);
      cache.set(key, data, 20000);
    }
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= AI ASSISTANT, FORECASTING & BILL-TO-STOCK =================
app.post('/api/ai/chat', auth.authenticate, async (req, res) => {
  try {
    const { question, lang } = req.body;
    const result = await aiService.answerShopQuestion(req.user.shop_id, question, lang);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/ai/forecast', auth.authenticate, async (req, res) => {
  try {
    res.json(await aiService.getDemandForecast(req.user.shop_id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/ai/parse-bill', auth.authenticate, async (req, res) => {
  try {
    const parsed = await aiService.parseSupplierBill(req.body || {});
    res.json(parsed);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ================= OFFLINE PWA SYNC QUEUE =================
app.post('/api/sync', auth.authenticate, async (req, res) => {
  const operations = Array.isArray(req.body.operations) ? req.body.operations : [];
  const results = [];
  for (const op of operations) {
    try {
      if (op.type === 'sale') {
        const sale = await dbService.createSaleTransaction(req.user.shop_id, req.user, {
          ...op.payload,
          offline_client_id: op.id
        });
        results.push({ id: op.id, ok: true, result: sale });
      } else if (op.type === 'ledger') {
        const entry = await dbService.addCustomerLedgerEntry(
          req.user.shop_id,
          op.payload.customer_id,
          req.user,
          op.payload
        );
        results.push({ id: op.id, ok: true, result: entry });
      } else if (op.type === 'purchase') {
        const pur = await dbService.createPurchaseTransaction(req.user.shop_id, req.user, op.payload);
        results.push({ id: op.id, ok: true, result: pur });
      } else {
        results.push({ id: op.id, ok: false, error: `Unknown op type ${op.type}` });
      }
    } catch (err) {
      results.push({ id: op.id, ok: false, error: err.message });
    }
  }
  cache.invalidateShop(req.user.shop_id);
  res.json({ synced: results.filter((r) => r.ok).length, results });
});

// ================= BACKUP (OWNER ONLY) =================
app.get('/api/data/backup', auth.authenticate, auth.requireRole('owner'), async (req, res) => {
  try {
    const shopId = req.user.shop_id;
    const [shop, products, suppliers, customers, purchases, sales, stock_movements] = await Promise.all([
      dbService.getShop(shopId),
      dbService.listProducts(shopId),
      dbService.listSuppliers(shopId),
      dbService.listCustomers(shopId),
      dbService.listPurchases(shopId),
      dbService.listSales(shopId, { limit: 1000 }),
      dbService.listStockMovements(shopId, { limit: 1000 })
    ]);
    const backup = {
      app: 'Sundaram Shop Manager',
      exported_at: new Date().toISOString(),
      shop,
      products,
      suppliers,
      customers,
      purchases,
      sales,
      stock_movements
    };
    res.setHeader('Content-Disposition', 'attachment; filename=sundaram_shop_backup.json');
    res.json(backup);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve frontend production build
const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

if (require.main === module) {
  dbService
    .ensureReady()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Sundaram Shop API running at http://localhost:${PORT} (${dbService.isPostgres ? 'PostgreSQL' : 'SQLite'})`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize database:', err);
      process.exit(1);
    });
}

module.exports = { app };
