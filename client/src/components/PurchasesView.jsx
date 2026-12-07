import React, { useState } from 'react';
import { Truck, Plus, Camera, Sparkles, CheckCircle2, Wallet } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { t } from '../utils/i18n';

export default function PurchasesView({ suppliers, purchases, products, shop, user, lang, onRefreshAll }) {
  const [subTab, setSubTab] = useState('bills');
  const [billModal, setBillModal] = useState(false);
  const [photoModal, setPhotoModal] = useState(false);
  const [supplierModal, setSupplierModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', phone: '', gstin: '', address: '' });

  const [billForm, setBillForm] = useState({
    supplier_id: '',
    supplier_name: '',
    bill_no: '',
    purchase_date: new Date().toISOString().slice(0, 10),
    paid_amount: '',
    items: [{ product_name: '', quantity: 10, unit: 'pcs', purchase_price: 50, selling_price: 70, mrp: 75, gst_percent: 5, batch_no: '', expiry_date: '' }]
  });

  const [billRawText, setBillRawText] = useState(
    'Supplier: Mahavir FMCG Distributors\nBill No: SUP-2026-991\nAashirvaad Atta 5kg | 15 pcs | 208 | 275 | 5% | 2027-05-01\nMaggi Masala Noodles 70g | 40 pcs | 11 | 15 | 12% | 2027-04-15'
  );
  const [billImage, setBillImage] = useState('');
  const [parsedBill, setParsedBill] = useState(null);
  const [msg, setMsg] = useState('');
  const cur = shop?.currency_symbol || '₹';

  const handleCreateSupplier = async (e) => {
    e.preventDefault();
    await apiFetch('/api/suppliers', { method: 'POST', body: JSON.stringify(supForm) });
    setSupplierModal(false);
    setSupForm({ name: '', phone: '', gstin: '', address: '' });
    await onRefreshAll();
  };

  const handlePaySupplier = async (sup) => {
    const amtStr = window.prompt(`Pay pending dues to ${sup.name} (Pending: ${cur}${sup.pending_balance}):`, sup.pending_balance);
    if (!amtStr) return;
    await apiFetch(`/api/suppliers/${sup.id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ amount: Number(amtStr), notes: 'Settled from UI' })
    });
    await onRefreshAll();
  };

  const handleSubmitPurchase = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          ...billForm,
          paid_amount: billForm.paid_amount === '' ? undefined : Number(billForm.paid_amount)
        })
      });
      setBillModal(false);
      setMsg('Purchase recorded & stock updated!');
      await onRefreshAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const handleParseBill = async () => {
    const res = await apiFetch('/api/ai/parse-bill', {
      method: 'POST',
      body: JSON.stringify({ imageBase64: billImage, rawText: billRawText })
    });
    setParsedBill(res);
  };

  const commitParsedBill = async () => {
    if (!parsedBill?.items?.length) return;
    await apiFetch('/api/purchases', {
      method: 'POST',
      body: JSON.stringify({
        supplier_name: parsedBill.supplier_name,
        bill_no: parsedBill.bill_no,
        purchase_date: parsedBill.bill_date,
        items: parsedBill.items
      })
    });
    setPhotoModal(false);
    setParsedBill(null);
    setMsg('Extracted supplier bill items added to stock!');
    await onRefreshAll();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex bg-white border border-slate-200 rounded-xl p-1">
          <button
            onClick={() => setSubTab('bills')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold ${subTab === 'bills' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Purchase Bills ({purchases.length})
          </button>
          <button
            onClick={() => setSubTab('suppliers')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold ${subTab === 'suppliers' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Suppliers ({suppliers.length})
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setPhotoModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-semibold"
          >
            <Camera className="w-4 h-4" />
            {t(lang, 'billToStock')}
          </button>
          <button
            onClick={() => setBillModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            New Purchase
          </button>
        </div>
      </div>

      {msg && <div className="p-2.5 text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl">{msg}</div>}

      {subTab === 'bills' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
              <tr>
                <th className="px-4 py-3 text-left">Bill No</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Supplier</th>
                <th className="px-4 py-3 text-right">Items</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold">{p.bill_no}</td>
                  <td className="px-4 py-3 text-slate-600">{p.purchase_date}</td>
                  <td className="px-4 py-3 font-medium">{p.supplier_name}</td>
                  <td className="px-4 py-3 text-right">{p.items?.length || 0}</td>
                  <td className="px-4 py-3 text-right font-bold">{cur}{Number(p.total_amount).toFixed(2)}</td>
                  <td className="px-4 py-3 text-right text-slate-600">{cur}{Number(p.paid_amount).toFixed(2)}</td>
                  <td className="px-4 py-3 text-center">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      p.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                    }`}>
                      {p.payment_status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          <button
            onClick={() => setSupplierModal(true)}
            className="px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Supplier
          </button>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {suppliers.map((s) => (
              <div key={s.id} className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-bold text-slate-900">{s.name}</div>
                    <div className="text-xs text-slate-500">{s.phone} • GSTIN: {s.gstin || 'N/A'}</div>
                  </div>
                  <Truck className="w-5 h-5 text-emerald-600" />
                </div>
                <div className="text-xs text-slate-500">{s.address}</div>
                <div className="pt-2 border-t flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-slate-500 block">Pending Payable</span>
                    <span className={`font-extrabold ${s.pending_balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {cur}{Number(s.pending_balance).toFixed(2)}
                    </span>
                  </div>
                  {s.pending_balance > 0 && user?.role === 'owner' && (
                    <button
                      onClick={() => handlePaySupplier(s)}
                      className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold flex items-center gap-1"
                    >
                      <Wallet className="w-3.5 h-3.5" /> Pay Due
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* New Purchase Bill Modal */}
      {billModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitPurchase} className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h4 className="font-bold text-slate-900">Record Purchase Bill</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <select
                className="px-2.5 py-2 border rounded-lg"
                value={billForm.supplier_id}
                onChange={(e) => setBillForm({ ...billForm, supplier_id: e.target.value })}
              >
                <option value="">Select Supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input required placeholder="Bill No" className="px-2.5 py-2 border rounded-lg" value={billForm.bill_no} onChange={(e) => setBillForm({ ...billForm, bill_no: e.target.value })} />
              <input type="date" className="px-2.5 py-2 border rounded-lg" value={billForm.purchase_date} onChange={(e) => setBillForm({ ...billForm, purchase_date: e.target.value })} />
              <input type="number" placeholder="Paid Amt (blank=full)" className="px-2.5 py-2 border rounded-lg" value={billForm.paid_amount} onChange={(e) => setBillForm({ ...billForm, paid_amount: e.target.value })} />
            </div>

            {billForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-slate-50 p-2.5 rounded-xl border text-xs">
                <input
                  required
                  list="prod-names"
                  placeholder="Item Name"
                  className="col-span-2 px-2 py-1.5 border rounded-lg"
                  value={it.product_name}
                  onChange={(e) => {
                    const next = [...billForm.items];
                    next[idx].product_name = e.target.value;
                    setBillForm({ ...billForm, items: next });
                  }}
                />
                <input
                  type="number"
                  placeholder="Qty"
                  className="px-2 py-1.5 border rounded-lg"
                  value={it.quantity}
                  onChange={(e) => {
                    const next = [...billForm.items];
                    next[idx].quantity = e.target.value;
                    setBillForm({ ...billForm, items: next });
                  }}
                />
                <input
                  type="number"
                  placeholder="Buy Rate"
                  className="px-2 py-1.5 border rounded-lg"
                  value={it.purchase_price}
                  onChange={(e) => {
                    const next = [...billForm.items];
                    next[idx].purchase_price = e.target.value;
                    setBillForm({ ...billForm, items: next });
                  }}
                />
                <input
                  type="number"
                  placeholder="Sell Rate"
                  className="px-2 py-1.5 border rounded-lg"
                  value={it.selling_price}
                  onChange={(e) => {
                    const next = [...billForm.items];
                    next[idx].selling_price = e.target.value;
                    setBillForm({ ...billForm, items: next });
                  }}
                />
                <input
                  type="date"
                  className="px-2 py-1.5 border rounded-lg"
                  value={it.expiry_date}
                  onChange={(e) => {
                    const next = [...billForm.items];
                    next[idx].expiry_date = e.target.value;
                    setBillForm({ ...billForm, items: next });
                  }}
                />
              </div>
            ))}
            <datalist id="prod-names">
              {products.map((p) => <option key={p.id} value={p.name} />)}
            </datalist>

            <button
              type="button"
              onClick={() =>
                setBillForm({
                  ...billForm,
                  items: [...billForm.items, { product_name: '', quantity: 5, unit: 'pcs', purchase_price: 50, selling_price: 70, mrp: 75, gst_percent: 5, batch_no: '', expiry_date: '' }]
                })
              }
              className="text-xs font-semibold text-emerald-700"
            >
              + Add Another Line Item
            </button>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBillModal(false)} className="px-4 py-2 text-sm border rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-semibold bg-emerald-600 text-white rounded-lg">Save Purchase</button>
            </div>
          </form>
        </div>
      )}

      {/* Photo / Bill-to-Stock Extractor Modal */}
      {photoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h4 className="font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-violet-600" />
              {t(lang, 'billToStock')}
            </h4>
            <p className="text-xs text-slate-500">
              Upload a supplier bill photo (uses Gemini Vision when configured) or paste/edit bill lines below to auto-extract items into stock.
            </p>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const r = new FileReader();
                r.onload = () => setBillImage(String(r.result));
                r.readAsDataURL(f);
              }}
              className="w-full text-xs border rounded-lg p-2"
            />
            <textarea
              rows={4}
              value={billRawText}
              onChange={(e) => setBillRawText(e.target.value)}
              className="w-full p-2.5 border rounded-lg font-mono text-xs"
            />
            <button
              onClick={handleParseBill}
              className="px-4 py-2 bg-violet-600 text-white rounded-lg text-xs font-semibold"
            >
              Extract Items
            </button>

            {parsedBill && (
              <div className="border rounded-xl p-3 bg-slate-50 space-y-2 text-xs">
                <div className="font-bold text-slate-800">
                  Extracted ({parsedBill.extraction_mode}): {parsedBill.supplier_name} • {parsedBill.bill_no}
                </div>
                {parsedBill.items?.map((it, idx) => (
                  <div key={idx} className="flex justify-between bg-white p-2 rounded border">
                    <span className="font-medium">{it.name}</span>
                    <span>{it.quantity} {it.unit} @ {cur}{it.purchase_price} (MRP {cur}{it.mrp})</span>
                  </div>
                ))}
                <button
                  onClick={commitParsedBill}
                  className="w-full py-2 bg-emerald-600 text-white rounded-lg font-semibold flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" /> Commit All Items to Stock
                </button>
              </div>
            )}

            <div className="flex justify-end">
              <button onClick={() => setPhotoModal(false)} className="px-4 py-1.5 text-xs border rounded-lg">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Supplier Modal */}
      {supplierModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSupplier} className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3">
            <h4 className="font-bold text-slate-900">Add Supplier</h4>
            <input required placeholder="Supplier Name" className="w-full px-3 py-2 border rounded-lg text-sm" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} />
            <input placeholder="Phone" className="w-full px-3 py-2 border rounded-lg text-sm" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} />
            <input placeholder="GSTIN" className="w-full px-3 py-2 border rounded-lg text-sm" value={supForm.gstin} onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })} />
            <input placeholder="Address" className="w-full px-3 py-2 border rounded-lg text-sm" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSupplierModal(false)} className="px-3 py-1.5 text-sm border rounded-lg">Cancel</button>
              <button type="submit" className="px-3 py-1.5 text-sm font-semibold bg-emerald-600 text-white rounded-lg">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
