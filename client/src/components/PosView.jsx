import React, { useMemo, useState } from 'react';
import {
  Search,
  Camera,
  Plus,
  Minus,
  Trash2,
  Printer,
  Share2,
  RotateCcw,
  CheckCircle2,
  Receipt
} from 'lucide-react';
import BarcodeScannerModal from './BarcodeScannerModal';
import { submitWithOfflineQueue, apiFetch } from '../utils/api';
import { exportGSTInvoicePDF, getWhatsAppInvoiceLink } from '../utils/pdfExport';
import { t } from '../utils/i18n';

export default function PosView({ products, customers, sales, shop, lang, onRefreshAll }) {
  const [subTab, setSubTab] = useState('pos');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [cartDiscount, setCartDiscount] = useState(0);
  const [paymentMode, setPaymentMode] = useState('cash');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lastCompletedSale, setLastCompletedSale] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [returnTarget, setReturnTarget] = useState(null);

  const cur = shop?.currency_symbol || '₹';

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 24);
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q))
    );
  }, [products, query]);

  const addProductToCart = (prod) => {
    if (prod.current_quantity <= 0) {
      setStatusMsg(`Out of stock: ${prod.name}`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product_id === prod.id);
      if (idx >= 0) {
        const nextQty = Math.min(prod.current_quantity, prev[idx].quantity + 1);
        return prev.map((item, i) => (i === idx ? { ...item, quantity: nextQty } : item));
      }
      return [
        ...prev,
        {
          product_id: prod.id,
          name: prod.name,
          unit: prod.unit,
          max_qty: prod.current_quantity,
          quantity: 1,
          sold_rate: prod.selling_price,
          gst_percent: prod.gst_percent || 0
        }
      ];
    });
    setStatusMsg('');
  };

  const handleBarcodeDetected = (code) => {
    const match = products.find(
      (p) => p.barcode === code || p.sku?.toLowerCase() === code.toLowerCase()
    );
    if (match) {
      addProductToCart(match);
    } else {
      setQuery(code);
      setStatusMsg(`No exact barcode match for "${code}"`);
    }
  };

  const totals = useMemo(() => {
    let sub = 0;
    let gst = 0;
    for (const item of cart) {
      const lineSub = Number(item.sold_rate) * Number(item.quantity);
      const lineGst = (lineSub * Number(item.gst_percent || 0)) / 100;
      sub += lineSub;
      gst += lineGst;
    }
    const grand = Math.max(0, sub + gst - Number(cartDiscount || 0));
    return { subtotal: sub, gst, grand };
  }, [cart, cartDiscount]);

  const handleCheckout = async () => {
    if (!cart.length) return;
    if (paymentMode === 'credit' && !selectedCustomerId) {
      setStatusMsg('Select a customer for Credit (Udhaar) bill.');
      return;
    }
    setSubmitting(true);
    setStatusMsg('');
    try {
      const cust = customers.find((c) => String(c.id) === String(selectedCustomerId));
      const payload = {
        customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
        customer_name: cust ? cust.name : 'Walk-in Customer',
        payment_mode: paymentMode,
        discount_amount: Number(cartDiscount || 0),
        items: cart.map((i) => ({
          product_id: i.product_id,
          quantity: Number(i.quantity),
          sold_rate: Number(i.sold_rate),
          gst_percent: Number(i.gst_percent || 0)
        }))
      };

      const res = await submitWithOfflineQueue('/api/sales', 'sale', payload);
      if (res.offlineQueued) {
        setStatusMsg('Offline! Bill saved in IndexedDB Sync Queue and will sync automatically when online.');
        setLastCompletedSale({
          invoice_no: `OFF-${Date.now().toString().slice(-5)}`,
          sale_date: new Date().toISOString().slice(0, 10),
          customer_name: payload.customer_name,
          payment_mode: paymentMode,
          subtotal: totals.subtotal,
          gst_amount: totals.gst,
          discount_amount: Number(cartDiscount || 0),
          total_amount: totals.grand,
          items: cart.map((c) => ({
            product_name: c.name,
            quantity: c.quantity,
            unit: c.unit,
            sold_rate: c.sold_rate,
            gst_percent: c.gst_percent,
            gst_amount: (c.sold_rate * c.quantity * c.gst_percent) / 100,
            line_total: c.sold_rate * c.quantity * (1 + c.gst_percent / 100)
          }))
        });
      } else {
        setLastCompletedSale(res);
      }
      setCart([]);
      setCartDiscount(0);
      await onRefreshAll();
    } catch (err) {
      setStatusMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFullReturn = async (sale) => {
    try {
      const res = await apiFetch(`/api/sales/${sale.id}/return`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      setStatusMsg(`Returned ${sale.invoice_no}: Refund ${cur}${res.refund_amount}`);
      setReturnTarget(null);
      await onRefreshAll();
    } catch (err) {
      setStatusMsg(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex bg-white border border-slate-200 rounded-xl p-1">
          <button
            onClick={() => setSubTab('pos')}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${subTab === 'pos' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            New Bill (POS)
          </button>
          <button
            onClick={() => setSubTab('history')}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${subTab === 'history' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Sales &amp; Returns ({sales.length})
          </button>
        </div>
        {statusMsg && (
          <div className="text-xs font-medium px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
            {statusMsg}
          </div>
        )}
      </div>

      {subTab === 'pos' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Product Grid */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && query.trim()) {
                      const exact = products.find(
                        (p) => p.barcode === query.trim() || p.sku?.toLowerCase() === query.trim().toLowerCase()
                      );
                      if (exact) {
                        addProductToCart(exact);
                        setQuery('');
                      }
                    }
                  }}
                  placeholder="Search item name, SKU, or press Enter after USB barcode scan..."
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <button
                onClick={() => setScannerOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold"
              >
                <Camera className="w-4 h-4 text-emerald-400" />
                <span className="hidden sm:inline">{t(lang, 'scanBarcode')}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[65vh] overflow-y-auto pr-1">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addProductToCart(p)}
                  disabled={p.current_quantity <= 0}
                  className="text-left bg-white p-3.5 rounded-xl border border-slate-200 hover:border-emerald-400 hover:shadow-md transition disabled:opacity-50"
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {p.category}
                    </span>
                    <span className={`text-[11px] font-bold ${p.current_quantity <= p.reorder_level ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {p.current_quantity} {p.unit}
                    </span>
                  </div>
                  <div className="mt-2 font-bold text-slate-900 text-sm line-clamp-2">{p.name}</div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-base font-extrabold text-emerald-700">{cur}{p.selling_price}</span>
                    {p.gst_percent > 0 && <span className="text-[10px] text-slate-400">+{p.gst_percent}% GST</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Cart & Checkout */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
                <Receipt className="w-5 h-5 text-emerald-600" />
                Current Bill ({cart.length} items)
              </h3>

              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {cart.length === 0 && (
                  <p className="text-sm text-slate-400 py-8 text-center">Click or scan products to add to cart</p>
                )}
                {cart.map((item) => (
                  <div key={item.product_id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-xs sm:text-sm text-slate-800 truncate">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        {cur}{item.sold_rate} × {item.quantity} {item.unit} {item.gst_percent > 0 ? `(+${item.gst_percent}% GST)` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((c) => (c.product_id === item.product_id ? { ...c, quantity: c.quantity - 1 } : c))
                              .filter((c) => c.quantity > 0)
                          )
                        }
                        className="p-1 rounded bg-white border border-slate-300"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-bold w-6 text-center">{item.quantity}</span>
                      <button
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((c) =>
                              c.product_id === item.product_id
                                ? { ...c, quantity: Math.min(c.max_qty, c.quantity + 1) }
                                : c
                            )
                          )
                        }
                        className="p-1 rounded bg-white border border-slate-300"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => setCart((prev) => prev.filter((c) => c.product_id !== item.product_id))}
                        className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Customer</label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  >
                    <option value="">Walk-in Customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">{t(lang, 'discount')} ({cur})</label>
                  <input
                    type="number"
                    min="0"
                    value={cartDiscount}
                    onChange={(e) => setCartDiscount(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600">{t(lang, 'paymentMode')}</label>
                <div className="grid grid-cols-4 gap-1.5 mt-1">
                  {['cash', 'upi', 'card', 'credit'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPaymentMode(mode)}
                      className={`py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                        paymentMode === mode
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {t(lang, mode)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl p-3 space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>{t(lang, 'subtotal')}</span>
                  <span>{cur}{totals.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t(lang, 'gst')} (CGST + SGST)</span>
                  <span>{cur}{totals.gst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-base font-extrabold text-slate-900 pt-1 border-t border-slate-200">
                  <span>{t(lang, 'grandTotal')}</span>
                  <span className="text-emerald-700">{cur}{totals.grand.toFixed(2)}</span>
                </div>
              </div>

              <button
                disabled={!cart.length || submitting}
                onClick={handleCheckout}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm transition disabled:opacity-50"
              >
                {submitting ? 'Processing...' : t(lang, 'checkout')}
              </button>

              {lastCompletedSale && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="flex items-center gap-1.5 text-emerald-800 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4" />
                    Bill Ready: {lastCompletedSale.invoice_no} ({cur}{Number(lastCompletedSale.total_amount).toFixed(2)})
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => exportGSTInvoicePDF(lastCompletedSale, shop)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-white border border-emerald-300 text-emerald-800 rounded-lg text-xs font-semibold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {t(lang, 'printPdf')}
                    </button>
                    <a
                      href={getWhatsAppInvoiceLink(lastCompletedSale, shop)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Sales History + Returns & Refunds */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3 text-left">Invoice</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Mode</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Profit</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{s.invoice_no}</td>
                    <td className="px-4 py-3 text-slate-600">{s.sale_date}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{s.customer_name}</td>
                    <td className="px-4 py-3 uppercase text-xs font-semibold text-slate-600">{s.payment_mode}</td>
                    <td className="px-4 py-3 text-right font-bold">{cur}{Number(s.total_amount).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">{cur}{Number(s.profit).toFixed(2)}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        s.status === 'returned' ? 'bg-rose-100 text-rose-700' : s.status === 'partial_return' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                      }`}>
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1.5">
                      <button
                        onClick={() => exportGSTInvoicePDF(s, shop)}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
                        title="Download PDF"
                      >
                        <Printer className="w-4 h-4 text-slate-700" />
                      </button>
                      <a
                        href={getWhatsAppInvoiceLink(s, shop)}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100"
                        title="Share WhatsApp"
                      >
                        <Share2 className="w-4 h-4 text-emerald-700" />
                      </a>
                      {s.status !== 'returned' && (
                        <button
                          onClick={() => setReturnTarget(s)}
                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                          title="Return / Refund"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {returnTarget && (
            <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4">
                <h4 className="font-bold text-slate-900">Confirm Return &amp; Refund — {returnTarget.invoice_no}</h4>
                <p className="text-sm text-slate-600">
                  This will restore item quantities back into inventory, log a <code>return</code> entry in <code>stock_movements</code>, and adjust customer udhaar if billed on credit.
                </p>
                <div className="flex justify-end gap-2">
                  <button onClick={() => setReturnTarget(null)} className="px-4 py-2 text-sm rounded-lg border">Cancel</button>
                  <button
                    onClick={() => handleFullReturn(returnTarget)}
                    className="px-4 py-2 text-sm font-semibold rounded-lg bg-rose-600 text-white"
                  >
                    Process Full Return ({cur}{returnTarget.total_amount})
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />
    </div>
  );
}
