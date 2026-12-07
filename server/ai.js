const { queryAll, queryOne, isoDateOffset, getAlerts, isPostgres } = require('./db');

/**
 * Computes 30-day & 7-day sales velocity, days-to-stockout, and recommended reorder qty
 * for every active product in the shop.
 */
async function getDemandForecast(shopId) {
  const ago30 = isoDateOffset(-30);
  const ago7 = isoDateOffset(-7);

  const products = await queryAll(
    'SELECT id, name, category, unit, current_quantity, reorder_level, purchase_price, selling_price FROM products WHERE shop_id = ? AND is_active = TRUE ORDER BY name ASC',
    [shopId]
  );

  const dateExpr = isPostgres ? 'CAST(? AS DATE)' : '?';
  const soldSql = `
    SELECT COALESCE(SUM(si.quantity - si.returned_quantity), 0) AS qty
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.shop_id = ? AND si.product_id = ? AND s.status != 'returned' AND s.sale_date >= ${dateExpr}
  `;

  return Promise.all(
    products.map(async (p) => {
      const [row30, row7] = await Promise.all([
        queryOne(soldSql, [shopId, p.id, ago30]),
        queryOne(soldSql, [shopId, p.id, ago7])
      ]);
      const qty30 = Number(row30.qty);
      const qty7 = Number(row7.qty);
      const avgDaily30 = qty30 / 30;
      const avgDaily7 = qty7 / 7;
      // Weighted moving average: recent 7d weighted 60%, 30d weighted 40%
      const velocity = Number((avgDaily7 * 0.6 + avgDaily30 * 0.4).toFixed(2));
      const curQty = Number(p.current_quantity);
      const daysLeft = velocity > 0 ? Math.round(curQty / velocity) : curQty > 0 ? 999 : 0;
      const targetStock14Days = Math.ceil(Math.max(velocity * 14, Number(p.reorder_level) * 2));
      const suggestedReorder = Math.max(0, Math.ceil(targetStock14Days - curQty));

      let risk = 'healthy';
      if (curQty <= Number(p.reorder_level) || daysLeft <= 5) risk = 'critical';
      else if (daysLeft <= 12) risk = 'warning';

      return {
        product_id: p.id,
        name: p.name,
        category: p.category,
        unit: p.unit,
        current_quantity: curQty,
        reorder_level: Number(p.reorder_level),
        sold_last_7d: qty7,
        sold_last_30d: qty30,
        daily_velocity: velocity,
        days_until_stockout: daysLeft,
        suggested_reorder_qty: suggestedReorder,
        estimated_restock_cost: Number((suggestedReorder * Number(p.purchase_price)).toFixed(2)),
        risk
      };
    })
  );
}

async function callOptionalLLM(systemPrompt, userContent) {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\nUser: ${userContent}` }] }]
        })
      }
    );
    if (resp.ok) {
      const json = await resp.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text;
    }
  }
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openaiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ]
      })
    });
    if (resp.ok) {
      const json = await resp.json();
      const text = json?.choices?.[0]?.message?.content;
      if (text) return text;
    }
  }
  return null;
}

/**
 * Bilingual (English + Hindi/Hinglish) AI Shop Assistant grounded in live DB queries.
 */
async function answerShopQuestion(shopId, question, lang = 'en') {
  const q = String(question || '').trim().toLowerCase();
  const shop = await queryOne('SELECT name, currency_symbol FROM shops WHERE id = ?', [shopId]);
  const cur = shop?.currency_symbol || '₹';
  const today = isoDateOffset(0);
  const yesterday = isoDateOffset(-1);

  const [alerts, forecast, todayRow, yestRow, topProds, udhaarRows, supplierRows] = await Promise.all([
    getAlerts(shopId),
    getDemandForecast(shopId),
    queryOne(
      `SELECT COUNT(*) AS bills, COALESCE(SUM(total_amount),0) AS sales, COALESCE(SUM(profit),0) AS profit FROM sales WHERE shop_id = ? AND sale_date = ? AND status != 'returned'`,
      [shopId, today]
    ),
    queryOne(
      `SELECT COUNT(*) AS bills, COALESCE(SUM(total_amount),0) AS sales, COALESCE(SUM(profit),0) AS profit FROM sales WHERE shop_id = ? AND sale_date = ? AND status != 'returned'`,
      [shopId, yesterday]
    ),
    queryAll(
      `SELECT si.product_name, SUM(si.quantity - si.returned_quantity) AS qty, SUM(si.line_total) AS rev, SUM(si.profit) AS profit FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.shop_id = ? AND s.status != 'returned' GROUP BY si.product_name ORDER BY rev DESC LIMIT 5`,
      [shopId]
    ),
    queryAll(
      'SELECT name, phone, current_balance FROM customers WHERE shop_id = ? AND current_balance > 0 ORDER BY current_balance DESC LIMIT 5',
      [shopId]
    ),
    queryAll(
      'SELECT name, pending_balance FROM suppliers WHERE shop_id = ? AND pending_balance > 0 ORDER BY pending_balance DESC LIMIT 5',
      [shopId]
    )
  ]);

  const isHindiQuery =
    lang === 'hi' || /\b(kal|aaj|kitna|kya|baki|udhaar|mangwana|munafa|bikri|kaun|bataye|batao)\b/.test(q);

  // Optional LLM path grounded strictly in real shop context
  if (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY) {
    const context = JSON.stringify({
      shop: shop?.name,
      today: todayRow,
      yesterday: yestRow,
      lowStock: alerts.lowStock,
      nearExpiry: alerts.nearExpiry,
      deadStock: alerts.deadStock,
      topRestockSuggestions: forecast.filter((f) => f.suggested_reorder_qty > 0).slice(0, 6),
      topProducts: topProds,
      pendingUdhaar: udhaarRows,
      supplierDues: supplierRows
    });
    try {
      const llmAns = await callOptionalLLM(
        `You are Sundaram Shop's smart retail assistant. Reply concisely in ${isHindiQuery ? 'Hindi (Devanagari or easy Hinglish)' : 'English'} using ONLY the provided shop JSON data. Format amounts with ${cur}.`,
        `Shop Data: ${context}\nQuestion: ${question}`
      );
      if (llmAns) {
        return { answer: llmAns, source: 'llm+db', data_highlights: alerts.dailySummary };
      }
    } catch {
      // fall through to deterministic engine
    }
  }

  // Deterministic, zero-latency bilingual intelligence engine
  if (/(kal|yesterday)/.test(q) && /(profit|munafa|sale|bikri|kamai|earn)/.test(q)) {
    return {
      answer: isHindiQuery
        ? `कल (${yesterday}) की रिपोर्ट: कुल ${yestRow.bills} बिल बने, बिक्री ${cur}${yestRow.sales.toFixed(2)} हुई और शुद्ध मुनाफा (Profit) ${cur}${yestRow.profit.toFixed(2)} रहा।`
        : `Yesterday (${yesterday}): ${yestRow.bills} bills generated, total sales ${cur}${yestRow.sales.toFixed(2)}, and net profit was ${cur}${yestRow.profit.toFixed(2)}.`,
      source: 'shop_db',
      data_highlights: yestRow
    };
  }

  if (/(aaj|today)/.test(q) && /(profit|munafa|sale|bikri|summary|report)/.test(q)) {
    return {
      answer: isHindiQuery
        ? `आज (${today}) की रिपोर्ट: ${todayRow.bills} बिल, कुल बिक्री ${cur}${todayRow.sales.toFixed(2)} और मुनाफा ${cur}${todayRow.profit.toFixed(2)} है।`
        : `Today (${today}): ${todayRow.bills} bills, total sales ${cur}${todayRow.sales.toFixed(2)}, and net profit is ${cur}${todayRow.profit.toFixed(2)}.`,
      source: 'shop_db',
      data_highlights: todayRow
    };
  }

  if (/(restock|reorder|low|mangwana|khatam|kam|stock|forecast|order)/.test(q)) {
    const urgent = forecast
      .filter((f) => f.suggested_reorder_qty > 0 || f.risk !== 'healthy')
      .sort((a, b) => a.days_until_stockout - b.days_until_stockout)
      .slice(0, 5);
    if (!urgent.length) {
      return {
        answer: isHindiQuery
          ? 'अभी सभी मुख्य प्रोडक्ट्स का स्टॉक पर्याप्त है। कोई तुरंत रीस्टॉक अलर्ट नहीं है।'
          : 'All key products are currently well-stocked. No urgent restock needed.',
        source: 'shop_db'
      };
    }
    const lines = urgent
      .map(
        (u) =>
          `• ${u.name}: ${u.current_quantity} ${u.unit} left (~${u.days_until_stockout >= 999 ? 'slow' : `${u.days_until_stockout}d`} cover) → Order ${u.suggested_reorder_qty} ${u.unit} (~${cur}${u.estimated_restock_cost})`
      )
      .join('\n');
    return {
      answer: isHindiQuery
        ? `इन सामानों को तुरंत मँगवाना (Restock) चाहिए:\n${lines}`
        : `Recommended Restock List (based on sales velocity & reorder level):\n${lines}`,
      source: 'shop_db',
      items: urgent
    };
  }

  if (/(expir|batch|dead|bika nahi|purana)/.test(q)) {
    const expList = alerts.nearExpiry
      .slice(0, 5)
      .map((e) => `• ${e.name} (Batch ${e.batch_no}): ${e.quantity} ${e.unit}, exp ${e.expiry_date}`)
      .join('\n');
    const deadList = alerts.deadStock
      .slice(0, 4)
      .map((d) => `• ${d.name}: ${d.current_quantity} ${d.unit} (Value ${cur}${Number(d.stock_value).toFixed(0)})`)
      .join('\n');
    return {
      answer: isHindiQuery
        ? `नज़दीकी एक्सपायरी (${alerts.nearExpiry.length}):\n${expList || 'कोई नहीं'}\n\n30 दिन से न बिकने वाला स्टॉक (${alerts.deadStock.length}):\n${deadList || 'कोई नहीं'}`
        : `Near-Expiry Batches (${alerts.nearExpiry.length}):\n${expList || 'None'}\n\nDead Stock (no sales in 30d - ${alerts.deadStock.length}):\n${deadList || 'None'}`,
      source: 'shop_db'
    };
  }

  if (/(udhaar|credit|baki|customer|due|supplier|lena|dena)/.test(q)) {
    const uTotal = alerts.dailySummary.totalUdhaarPending;
    const cLines = udhaarRows.map((c) => `• ${c.name} (${c.phone || '-'}): ${cur}${c.current_balance.toFixed(2)}`).join('\n');
    const sLines = supplierRows.map((s) => `• ${s.name}: ${cur}${s.pending_balance.toFixed(2)}`).join('\n');
    return {
      answer: isHindiQuery
        ? `ग्राहकों पर कुल उधार बाकी: ${cur}${uTotal.toFixed(2)}\n${cLines || 'कोई बकाया नहीं'}\n\nसप्लायर को देना बाकी:\n${sLines || 'कोई बकाया नहीं'}`
        : `Total Customer Udhaar Receivable: ${cur}${uTotal.toFixed(2)}\n${cLines || 'No pending customer dues'}\n\nPending Supplier Payables:\n${sLines || 'No pending supplier dues'}`,
      source: 'shop_db'
    };
  }

  if (/(top|best|zyada|margin|popular)/.test(q)) {
    const tLines = topProds.map((t, idx) => `${idx + 1}. ${t.product_name} (${t.qty} units) — ${cur}${t.rev.toFixed(0)} rev / ${cur}${t.profit.toFixed(0)} profit`).join('\n');
    return {
      answer: isHindiQuery
        ? `सबसे ज़्यादा बिकने वाले टॉप प्रोडक्ट्स:\n${tLines || 'अभी बिक्री डेटा नहीं है'}`
        : `Top Selling Products:\n${tLines || 'No sales recorded yet.'}`,
      source: 'shop_db'
    };
  }

  // General shop snapshot
  return {
    answer: isHindiQuery
      ? `${shop?.name} सारांश:\n• आज की बिक्री: ${cur}${todayRow.sales.toFixed(2)} (मुनाफा: ${cur}${todayRow.profit.toFixed(2)})\n• कल का मुनाफा: ${cur}${yestRow.profit.toFixed(2)}\n• कम स्टॉक अलर्ट: ${alerts.lowStock.length} आइटम\n• एक्सपायरी अलर्ट: ${alerts.nearExpiry.length} बैच\n• कुल उधार बाकी: ${cur}${alerts.dailySummary.totalUdhaarPending.toFixed(2)}\n\nपूछें: "क्या मँगवाना है?", "कल का प्रॉफिट कितना था?", "एक्सपायरी आइटम बताओ", या "उधार बाकी कितना है?"`
      : `${shop?.name} Quick Snapshot:\n• Today's Sales: ${cur}${todayRow.sales.toFixed(2)} (Profit: ${cur}${todayRow.profit.toFixed(2)})\n• Yesterday's Profit: ${cur}${yestRow.profit.toFixed(2)}\n• Low Stock Alerts: ${alerts.lowStock.length} items\n• Near-Expiry Batches: ${alerts.nearExpiry.length}\n• Pending Customer Udhaar: ${cur}${alerts.dailySummary.totalUdhaarPending.toFixed(2)}\n\nTry asking: "What should I restock?", "Kal ka profit kitna tha?", "Which items are expiring soon?", or "Who owes udhaar?"`,
    source: 'shop_db'
  };
}

/**
 * Extracts structured purchase items from a supplier bill photo (via optional Vision LLM)
 * or raw bill text / OCR lines.
 */
async function parseSupplierBill({ imageBase64 = '', rawText = '' }) {
  // 1. If Vision LLM key is configured and imageBase64 is provided, extract via AI Vision
  if (imageBase64 && process.env.GEMINI_API_KEY) {
    try {
      const base64Data = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const mimeType = imageBase64.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: 'Extract supplier bill details as strict JSON: {"supplier_name":"","bill_no":"","bill_date":"YYYY-MM-DD","items":[{"name":"","quantity":1,"unit":"pcs","purchase_price":0,"selling_price":0,"mrp":0,"gst_percent":0,"batch_no":"","expiry_date":""}]}. Return JSON only.'
                  },
                  { inline_data: { mime_type: mimeType, data: base64Data } }
                ]
              }
            ]
          })
        }
      );
      if (resp.ok) {
        const json = await resp.json();
        const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          return { ...JSON.parse(match[0]), extraction_mode: 'gemini_vision' };
        }
      }
    } catch {
      // fall back to text parser
    }
  }

  // 2. Deterministic Smart Bill Line Parser (supports pipe, CSV, tab, or invoice-style lines)
  const text = String(rawText || '').trim();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let supplierName = '';
  let billNo = `BILL-${Date.now().toString().slice(-5)}`;
  const items = [];

  for (const line of lines) {
    if (/^supplier\s*:/i.test(line)) {
      supplierName = line.split(':').slice(1).join(':').trim();
      continue;
    }
    if (/^(bill|inv|invoice)\s*(no|#)?\s*:/i.test(line)) {
      billNo = line.split(':').slice(1).join(':').trim() || billNo;
      continue;
    }
    // Pipe or comma separated: Name | Qty | Unit | BuyPrice | MRP | GST% | Expiry
    if (line.includes('|') || line.split(',').length >= 3) {
      const parts = (line.includes('|') ? line.split('|') : line.split(',')).map((s) => s.trim());
      const name = parts[0];
      if (!name || /^(item|product|name)$/i.test(name)) continue;
      const qtyMatch = (parts[1] || '1').match(/[\d.]+/);
      const qty = qtyMatch ? Number(qtyMatch[0]) : 1;
      const unitMatch = (parts[1] || '').match(/[a-zA-Z]+/);
      const unit = parts[2] && Number.isNaN(Number(parts[2])) ? parts[2] : unitMatch ? unitMatch[0] : 'pcs';
      const numOffset = parts[2] && Number.isNaN(Number(parts[2])) ? 3 : 2;
      const buy = Number((parts[numOffset] || '0').replace(/[^\d.]/g, '')) || 0;
      const mrp = Number((parts[numOffset + 1] || buy * 1.25).toString().replace(/[^\d.]/g, '')) || buy * 1.25;
      const gst = Number((parts[numOffset + 2] || '5').toString().replace(/[^\d.]/g, '')) || 0;
      const expiry = parts[numOffset + 3] || '';
      items.push({
        name,
        quantity: qty,
        unit,
        purchase_price: buy,
        selling_price: Number((mrp * 0.95).toFixed(2)) || Number((buy * 1.2).toFixed(2)),
        mrp,
        gst_percent: gst,
        batch_no: `OCR-${Date.now().toString().slice(-4)}`,
        expiry_date: expiry
      });
      continue;
    }

    // Free-form invoice line e.g. "Paracetamol 650mg x 20 pcs @ 22 MRP 38"
    const freeMatch = line.match(/^(.+?)\s+(?:x|\*)?\s*(\d+(?:\.\d+)?)\s*(pcs|kg|litre|box|pkt|strip)?\s*(?:@|rate|rs\.?)?\s*(\d+(?:\.\d+)?)(?:\s*(?:mrp|sell)\s*(\d+(?:\.\d+)?))?/i);
    if (freeMatch) {
      const buy = Number(freeMatch[4] || 0);
      const mrp = Number(freeMatch[5] || buy * 1.25);
      items.push({
        name: freeMatch[1].trim(),
        quantity: Number(freeMatch[2] || 1),
        unit: freeMatch[3] || 'pcs',
        purchase_price: buy,
        selling_price: Number((mrp * 0.95).toFixed(2)),
        mrp,
        gst_percent: 5,
        batch_no: `OCR-${Date.now().toString().slice(-4)}`,
        expiry_date: ''
      });
    }
  }

  return {
    supplier_name: supplierName || 'Scanned Supplier',
    bill_no: billNo,
    bill_date: isoDateOffset(0),
    items,
    extraction_mode: items.length ? 'smart_bill_parser' : 'needs_manual_text'
  };
}

module.exports = {
  getDemandForecast,
  answerShopQuestion,
  parseSupplierBill
};
