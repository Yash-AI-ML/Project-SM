const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const tmpDb = path.join(os.tmpdir(), `sundaram_test_${Date.now()}.db`);
process.env.DB_PATH = tmpDb;

const { app } = require('./index');

function dispatchToExpress(method, url, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const rawBody = body ? Buffer.from(JSON.stringify(body), 'utf8') : Buffer.alloc(0);
    const socket = new PassThrough();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = {
      'content-type': 'application/json',
      'content-length': String(rawBody.length)
    };
    if (token) req.headers.authorization = `Bearer ${token}`;

    const chunks = [];
    const res = new http.ServerResponse(req);
    res.assignSocket(socket);
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return origWrite(chunk, encoding, cb);
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const text = Buffer.concat(chunks).toString('utf8');
      // Strip HTTP headers if ServerResponse serialized headers to socket; parse JSON body from last chunk/body
      const bodyStart = text.indexOf('{');
      const arrStart = text.indexOf('[');
      let jsonStr = text;
      if (bodyStart >= 0 || arrStart >= 0) {
        const idx = bodyStart >= 0 && arrStart >= 0 ? Math.min(bodyStart, arrStart) : Math.max(bodyStart, arrStart);
        jsonStr = text.slice(idx);
      }
      let data = {};
      try {
        data = jsonStr ? JSON.parse(jsonStr) : {};
      } catch {
        data = { raw: text };
      }
      resolve({ status: res.statusCode, data });
      return origEnd(chunk, encoding, cb);
    };

    req.push(rawBody);
    req.push(null);

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else resolve({ status: 404, data: { error: 'Not found' } });
    });
  });
}

async function runTests() {
  const req = dispatchToExpress;

  try {
    console.log('1. Testing Health & Seeded Owner/Staff Login + Refresh Rotation...');
    const health = await req('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const ownerLogin = await req('POST', '/api/auth/login', {
      email: 'owner@sundaram.shop',
      password: 'owner123'
    });
    assert.equal(ownerLogin.status, 200);
    assert.ok(ownerLogin.data.accessToken);
    assert.ok(ownerLogin.data.refreshToken);
    assert.equal(ownerLogin.data.user.role, 'owner');
    assert.equal(ownerLogin.data.user.name, 'Sundaram Jha');

    const refreshed = await req('POST', '/api/auth/refresh', {
      refreshToken: ownerLogin.data.refreshToken
    });
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.data.accessToken);
    const ownerToken = refreshed.data.accessToken;

    const staffLogin = await req('POST', '/api/auth/login', {
      email: 'staff@sundaram.shop',
      password: 'staff123'
    });
    assert.equal(staffLogin.status, 200);
    assert.equal(staffLogin.data.user.role, 'staff');
    assert.equal(staffLogin.data.user.name, 'Staff');
    const staffToken = staffLogin.data.accessToken;

    console.log('2. Testing RBAC (Staff blocked from Owner-only endpoints)...');
    const forbiddenShopPut = await req('PUT', '/api/shop', { name: 'Hacked' }, staffToken);
    assert.equal(forbiddenShopPut.status, 403);
    const forbiddenAdjust = await req('POST', '/api/products/1/adjust', { quantity_delta: -1, reason: 'theft' }, staffToken);
    assert.equal(forbiddenAdjust.status, 403);

    console.log('3. Testing Product Creation, Batch, Import & Stock Adjustment Audit...');
    const prodCreate = await req('POST', '/api/products', {
      name: 'Test Biscuits',
      barcode: '8901112223334',
      category: 'Snacks',
      unit: 'pcs',
      purchase_price: 15,
      selling_price: 20,
      mrp: 20,
      gst_percent: 5,
      current_quantity: 50,
      reorder_level: 10
    }, ownerToken);
    assert.equal(prodCreate.status, 201);
    const testProdId = prodCreate.data.id;

    const barcodeHit = await req('GET', '/api/products/barcode/8901112223334', null, staffToken);
    assert.equal(barcodeHit.status, 200);
    assert.equal(barcodeHit.data.id, testProdId);

    const adjustRes = await req('POST', `/api/products/${testProdId}/adjust`, {
      quantity_delta: -5,
      reason: 'damage',
      notes: 'Torn packets'
    }, ownerToken);
    assert.equal(adjustRes.status, 200);
    assert.equal(adjustRes.data.product.current_quantity, 45);
    assert.equal(adjustRes.data.movement.movement_type, 'adjustment');

    console.log('4. Testing Transactional POS Credit Sale, Udhaar Ledger & Return...');
    const custCreate = await req('POST', '/api/customers', {
      name: 'Test Udhaar Customer',
      phone: '9988776655'
    }, staffToken);
    assert.equal(custCreate.status, 201);
    const custId = custCreate.data.id;

    const saleRes = await req('POST', '/api/sales', {
      customer_id: custId,
      payment_mode: 'credit',
      items: [{ product_id: testProdId, quantity: 10 }]
    }, staffToken);
    assert.equal(saleRes.status, 201);
    assert.equal(saleRes.data.total_amount, 210);

    const ledgerAfterSale = await req('GET', `/api/customers/${custId}/ledger`, null, staffToken);
    assert.equal(ledgerAfterSale.data.customer.current_balance, 210);

    const returnRes = await req('POST', `/api/sales/${saleRes.data.id}/return`, {}, ownerToken);
    assert.equal(returnRes.status, 200);
    assert.equal(returnRes.data.refund_amount, 210);

    const prodAfterReturn = await req('GET', '/api/products/barcode/8901112223334', null, ownerToken);
    assert.equal(prodAfterReturn.data.current_quantity, 45);

    console.log('5. Testing Alerts, Analytics, AI Chat, Demand Forecast & Offline Sync...');
    const alerts = await req('GET', '/api/alerts', null, ownerToken);
    assert.equal(alerts.status, 200);
    assert.ok(Array.isArray(alerts.data.lowStock));
    assert.ok(Array.isArray(alerts.data.nearExpiry));
    assert.ok(Array.isArray(alerts.data.deadStock));

    const analytics = await req('GET', '/api/analytics?period=daily', null, ownerToken);
    assert.equal(analytics.status, 200);
    assert.ok(analytics.data.stockValuation.sku_count > 0);

    const aiRes = await req('POST', '/api/ai/chat', { question: 'Kal ka profit kitna tha?', lang: 'hi' }, ownerToken);
    assert.equal(aiRes.status, 200);
    assert.ok(aiRes.data.answer.includes('₹'));

    const forecast = await req('GET', '/api/ai/forecast', null, ownerToken);
    assert.equal(forecast.status, 200);
    assert.ok(forecast.data.length > 0);

    const billParse = await req('POST', '/api/ai/parse-bill', {
      rawText: 'Supplier: ABC Traders\nSugar 1kg | 20 kg | 38 | 45 | 5%'
    }, ownerToken);
    assert.equal(billParse.status, 200);
    assert.equal(billParse.data.items.length, 1);

    const syncRes = await req('POST', '/api/sync', {
      operations: [
        { id: 'off-sync-1', type: 'sale', payload: { payment_mode: 'cash', items: [{ product_id: testProdId, quantity: 2 }] } },
        { id: 'off-sync-1', type: 'sale', payload: { payment_mode: 'cash', items: [{ product_id: testProdId, quantity: 2 }] } }
      ]
    }, staffToken);
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.data.results[1].result.deduplicated, true);

    console.log('6. Testing Delete Product & Clear All Products (Owner-only)...');
    const staffDelSingle = await req('DELETE', `/api/products/${testProdId}`, null, staffToken);
    assert.equal(staffDelSingle.status, 403);
    const staffClearAll = await req('DELETE', '/api/products', null, staffToken);
    assert.equal(staffClearAll.status, 403);

    const ownerDelSingle = await req('DELETE', `/api/products/${testProdId}`, null, ownerToken);
    assert.equal(ownerDelSingle.status, 200);
    assert.equal(ownerDelSingle.data.success, true);
    const lookupDeleted = await req('GET', '/api/products/barcode/8901112223334', null, ownerToken);
    assert.equal(lookupDeleted.status, 404);

    const clearRes = await req('DELETE', '/api/products', null, ownerToken);
    assert.equal(clearRes.status, 200);
    assert.ok(clearRes.data.cleared > 0);
    const listAfterClear = await req('GET', '/api/products', null, ownerToken);
    assert.equal(listAfterClear.status, 200);
    assert.equal(listAfterClear.data.length, 0);

    console.log('ALL BACKEND TESTS PASSED!');
  } finally {
    try { fs.unlinkSync(tmpDb); } catch {}
    try { fs.unlinkSync(`${tmpDb}-wal`); } catch {}
    try { fs.unlinkSync(`${tmpDb}-shm`); } catch {}
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
