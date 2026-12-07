import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Camera,
  Upload,
  SlidersHorizontal,
  Layers,
  History,
  Download,
  Search,
  Edit2,
  Trash2
} from 'lucide-react';
import BarcodeScannerModal from './BarcodeScannerModal';
import { apiFetch } from '../utils/api';
import { t } from '../utils/i18n';

export default function InventoryView({ products, shop, user, lang, onRefreshAll }) {
  const [tab, setTab] = useState('catalog');
  const [search, setSearch] = useState('');
  const [movements, setMovements] = useState([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editModal, setEditModal] = useState(null);
  const [batchModal, setBatchModal] = useState(null);
  const [adjustModal, setAdjustModal] = useState(null);
  const [importModal, setImportModal] = useState(false);
  const [importPreview, setImportPreview] = useState([]);
  const [msg, setMsg] = useState('');

  const cur = shop?.currency_symbol || '₹';

  const loadMovements = () => {
    apiFetch('/api/stock-movements', {}, { cacheKey: 'stock_movements' })
      .then(setMovements)
      .catch(() => {});
  };

  useEffect(() => {
    if (tab === 'audit') loadMovements();
  }, [tab]);

  const filtered = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.barcode || '').includes(search) ||
      (p.sku || '').toLowerCase().includes(search.toLowerCase())
  );

  const saveProduct = async (e) => {
    e.preventDefault();
    try {
      if (editModal.id) {
        await apiFetch(`/api/products/${editModal.id}`, { method: 'PUT', body: JSON.stringify(editModal) });
      } else {
        await apiFetch('/api/products', { method: 'POST', body: JSON.stringify(editModal) });
      }
      setEditModal(null);
      setMsg('Product saved.');
      await onRefreshAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const handleDeleteProduct = async (product) => {
    if (!window.confirm(`Delete "${product.name}" from inventory? Past bills will be preserved.`)) return;
    try {
      await apiFetch(`/api/products/${product.id}`, { method: 'DELETE' });
      setMsg(`Deleted "${product.name}".`);
      await onRefreshAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const handleClearAllProducts = async () => {
    if (
      !window.confirm(
        `Remove all ${products.length} products from your inventory? Past sales and purchase bills will be preserved.`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch('/api/products', { method: 'DELETE' });
      setMsg(`Cleared ${res.cleared ?? products.length} products from inventory.`);
      await onRefreshAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const handleExcelFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws);
    const normalized = rows.map((r) => ({
      name: r.name || r.Name || r.item_name || r['Item Name'],
      sku: r.sku || r.SKU || '',
      barcode: r.barcode || r.Barcode || '',
      category: r.category || r.Category || 'General',
      brand: r.brand || r.Brand || '',
      unit: r.unit || r.Unit || 'pcs',
      purchase_price: Number(r.purchase_price || r['Purchase Price'] || 0),
      selling_price: Number(r.selling_price || r['Selling Price'] || 0),
      mrp: Number(r.mrp || r.MRP || r.selling_price || 0),
      gst_percent: Number(r.gst_percent || r.GST || 0),
      current_quantity: Number(r.quantity || r.current_quantity || r.Quantity || 0),
      reorder_level: Number(r.reorder_level || 5),
      expiry_date: r.expiry_date || ''
    })).filter((r) => r.name);
    setImportPreview(normalized);
  };

  const commitImport = async () => {
    try {
      const res = await apiFetch('/api/products/import', {
        method: 'POST',
        body: JSON.stringify({ items: importPreview })
      });
      setMsg(`Imported ${res.total} items (${res.created} created, ${res.updated} updated).`);
      setImportModal(false);
      setImportPreview([]);
      await onRefreshAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const downloadSampleTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      {
        name: 'Tata Tea Gold 500g',
        sku: 'BV-TTG-500',
        barcode: '8901030998877',
        category: 'Beverages',
        brand: 'Tata',
        unit: 'pcs',
        purchase_price: 230,
        selling_price: 275,
        mrp: 295,
        gst_percent: 5,
        quantity: 20,
        reorder_level: 5,
        expiry_date: '2027-06-30'
      }
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    XLSX.writeFile(wb, 'sundaram_products_template.xlsx');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-white border border-slate-200 rounded-xl p-1">
          <button
            onClick={() => setTab('catalog')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold ${tab === 'catalog' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Products ({products.length})
          </button>
          <button
            onClick={() => setTab('audit')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold flex items-center gap-1.5 ${tab === 'audit' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            <History className="w-4 h-4" />
            {t(lang, 'stockAudit')}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {user?.role === 'owner' && products.length > 0 && (
            <button
              onClick={handleClearAllProducts}
              className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-xl text-xs font-semibold text-rose-700"
            >
              <Trash2 className="w-4 h-4" />
              Clear All Products
            </button>
          )}
          <button
            onClick={() => setImportModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700"
          >
            <Upload className="w-4 h-4 text-blue-600" />
            {t(lang, 'bulkImport')}
          </button>
          <button
            onClick={() =>
              setEditModal({
                name: '', sku: '', barcode: '', category: 'Groceries', brand: '', unit: 'pcs',
                purchase_price: 0, selling_price: 0, mrp: 0, gst_percent: 5, current_quantity: 0, reorder_level: 5, expiry_date: '', image: ''
              })
            }
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {msg && <div className="p-2.5 text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl">{msg}</div>}

      {tab === 'catalog' ? (
        <>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, barcode, or SKU..."
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm"
              />
            </div>
            <button
              onClick={() => setScannerOpen(true)}
              className="px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
            >
              <Camera className="w-4 h-4 text-emerald-400" />
              Scan
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3 text-left">Product / Barcode</th>
                  <th className="px-4 py-3 text-left">Category</th>
                  <th className="px-4 py-3 text-right">Buy</th>
                  <th className="px-4 py-3 text-right">Sell / MRP</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-left">Nearest Expiry</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">{p.sku} {p.barcode ? `• ${p.barcode}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.category}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{cur}{p.purchase_price}</td>
                    <td className="px-4 py-3 text-right font-semibold">{cur}{p.selling_price} <span className="text-xs text-slate-400 font-normal">/ {cur}{p.mrp}</span></td>
                    <td className="px-4 py-3 text-right text-xs">{p.gst_percent}%</td>
                    <td className="px-4 py-3 text-right">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${p.current_quantity <= p.reorder_level ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        {p.current_quantity} {p.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.batches?.[0]?.expiry_date || p.expiry_date || '—'}</td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1.5">
                      <button
                        onClick={() => setBatchModal({ product: p, batch_no: '', expiry_date: '', quantity: 10 })}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                        title="Manage Batches"
                      >
                        <Layers className="w-4 h-4" />
                      </button>
                      {user?.role === 'owner' && (
                        <button
                          onClick={() => setAdjustModal({ product: p, quantity_delta: -1, reason: 'damage', notes: '' })}
                          className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800"
                          title="Adjust Stock (Audit)"
                        >
                          <SlidersHorizontal className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => setEditModal(p)}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                        title="Edit Product"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      {user?.role === 'owner' && (
                        <button
                          onClick={() => handleDeleteProduct(p)}
                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                          title="Delete Product"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan="8" className="px-4 py-8 text-center text-sm text-slate-400">
                      {products.length === 0
                        ? 'No products in inventory. Click "Add Product" or "Bulk Import" to add your items.'
                        : `No products match "${search}".`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        /* Stock Movements Audit Log */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
              <tr>
                <th className="px-4 py-3 text-left">Timestamp</th>
                <th className="px-4 py-3 text-left">Product</th>
                <th className="px-4 py-3 text-left">Type</th>
                <th className="px-4 py-3 text-right">Delta</th>
                <th className="px-4 py-3 text-right">Balance After</th>
                <th className="px-4 py-3 text-left">Reason / Notes</th>
                <th className="px-4 py-3 text-left">Changed By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 text-xs text-slate-500">{m.created_at}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{m.product_name} {m.batch_no ? <span className="text-[10px] text-slate-400">({m.batch_no})</span> : ''}</td>
                  <td className="px-4 py-2.5">
                    <span className="px-2 py-0.5 rounded text-xs font-semibold uppercase bg-slate-100 text-slate-700">{m.movement_type}</span>
                  </td>
                  <td className={`px-4 py-2.5 text-right font-bold ${m.quantity_delta >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta} {m.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">{m.balance_after}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{m.reason} {m.notes ? `— ${m.notes}` : ''}</td>
                  <td className="px-4 py-2.5 text-xs font-medium text-slate-700">{m.user_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={saveProduct} className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h4 className="font-bold text-slate-900">{editModal.id ? 'Edit Product' : 'Add Product'}</h4>
            <div className="grid grid-cols-2 gap-2.5 text-sm">
              <input required placeholder="Product Name" className="col-span-2 px-3 py-2 border rounded-lg" value={editModal.name} onChange={(e) => setEditModal({ ...editModal, name: e.target.value })} />
              <input placeholder="SKU" className="px-3 py-2 border rounded-lg" value={editModal.sku} onChange={(e) => setEditModal({ ...editModal, sku: e.target.value })} />
              <input placeholder="Barcode" className="px-3 py-2 border rounded-lg" value={editModal.barcode} onChange={(e) => setEditModal({ ...editModal, barcode: e.target.value })} />
              <input placeholder="Category" className="px-3 py-2 border rounded-lg" value={editModal.category} onChange={(e) => setEditModal({ ...editModal, category: e.target.value })} />
              <input placeholder="Brand" className="px-3 py-2 border rounded-lg" value={editModal.brand} onChange={(e) => setEditModal({ ...editModal, brand: e.target.value })} />
              <select className="px-3 py-2 border rounded-lg" value={editModal.unit} onChange={(e) => setEditModal({ ...editModal, unit: e.target.value })}>
                <option value="pcs">pcs</option>
                <option value="kg">kg</option>
                <option value="litre">litre</option>
                <option value="box">box</option>
                <option value="pkt">pkt</option>
              </select>
              <input type="number" step="0.01" placeholder="GST %" className="px-3 py-2 border rounded-lg" value={editModal.gst_percent} onChange={(e) => setEditModal({ ...editModal, gst_percent: e.target.value })} />
              <label className="text-xs text-slate-600">Purchase Price
                <input type="number" step="0.01" className="w-full mt-0.5 px-3 py-2 border rounded-lg text-sm" value={editModal.purchase_price} onChange={(e) => setEditModal({ ...editModal, purchase_price: e.target.value })} />
              </label>
              <label className="text-xs text-slate-600">Selling Price
                <input type="number" step="0.01" className="w-full mt-0.5 px-3 py-2 border rounded-lg text-sm" value={editModal.selling_price} onChange={(e) => setEditModal({ ...editModal, selling_price: e.target.value })} />
              </label>
              <label className="text-xs text-slate-600">MRP
                <input type="number" step="0.01" className="w-full mt-0.5 px-3 py-2 border rounded-lg text-sm" value={editModal.mrp} onChange={(e) => setEditModal({ ...editModal, mrp: e.target.value })} />
              </label>
              <label className="text-xs text-slate-600">Reorder Level
                <input type="number" className="w-full mt-0.5 px-3 py-2 border rounded-lg text-sm" value={editModal.reorder_level} onChange={(e) => setEditModal({ ...editModal, reorder_level: e.target.value })} />
              </label>
              {!editModal.id && (
                <label className="text-xs text-slate-600">Opening Qty
                  <input type="number" step="0.01" className="w-full mt-0.5 px-3 py-2 border rounded-lg text-sm" value={editModal.current_quantity} onChange={(e) => setEditModal({ ...editModal, current_quantity: e.target.value })} />
                </label>
              )}
              <label className="text-xs text-slate-600">Expiry Date
                <input type="date" className="w-full mt-0.5 px-3 py-2 border rounded-lg text-sm" value={editModal.expiry_date || ''} onChange={(e) => setEditModal({ ...editModal, expiry_date: e.target.value })} />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditModal(null)} className="px-4 py-2 text-sm border rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-semibold bg-emerald-600 text-white rounded-lg">Save</button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Tracking Modal */}
      {batchModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4">
            <h4 className="font-bold text-slate-900">Batches — {batchModal.product.name}</h4>
            <div className="space-y-1.5 max-h-44 overflow-y-auto text-xs">
              {(batchModal.product.batches || []).length === 0 && <p className="text-slate-400">No active batches</p>}
              {(batchModal.product.batches || []).map((b) => (
                <div key={b.id} className="flex justify-between p-2 rounded-lg bg-slate-50 border">
                  <span className="font-mono font-semibold">{b.batch_no}</span>
                  <span>Exp: {b.expiry_date || 'N/A'}</span>
                  <span className="font-bold text-emerald-700">{b.quantity} {batchModal.product.unit}</span>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch(`/api/products/${batchModal.product.id}/batches`, {
                  method: 'POST',
                  body: JSON.stringify({
                    batch_no: batchModal.batch_no,
                    expiry_date: batchModal.expiry_date,
                    quantity: Number(batchModal.quantity)
                  })
                });
                setBatchModal(null);
                await onRefreshAll();
              }}
              className="space-y-2 border-t pt-3 text-sm"
            >
              <div className="font-semibold text-xs text-slate-600">Add New Batch</div>
              <div className="grid grid-cols-3 gap-2">
                <input required placeholder="Batch #" className="px-2.5 py-1.5 border rounded-lg text-xs" value={batchModal.batch_no} onChange={(e) => setBatchModal({ ...batchModal, batch_no: e.target.value })} />
                <input type="date" className="px-2.5 py-1.5 border rounded-lg text-xs" value={batchModal.expiry_date} onChange={(e) => setBatchModal({ ...batchModal, expiry_date: e.target.value })} />
                <input required type="number" min="1" placeholder="Qty" className="px-2.5 py-1.5 border rounded-lg text-xs" value={batchModal.quantity} onChange={(e) => setBatchModal({ ...batchModal, quantity: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setBatchModal(null)} className="px-3 py-1.5 text-xs border rounded-lg">Close</button>
                <button type="submit" className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg">Add Batch</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal (Owner Only) */}
      {adjustModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch(`/api/products/${adjustModal.product.id}/adjust`, {
                  method: 'POST',
                  body: JSON.stringify({
                    quantity_delta: Number(adjustModal.quantity_delta),
                    reason: adjustModal.reason,
                    notes: adjustModal.notes
                  })
                });
                setAdjustModal(null);
                setMsg('Stock adjusted & logged to stock_movements.');
                await onRefreshAll();
              } catch (err) {
                setMsg(err.message);
              }
            }}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3"
          >
            <h4 className="font-bold text-slate-900">Stock Adjustment — {adjustModal.product.name}</h4>
            <p className="text-xs text-slate-500">Current qty: {adjustModal.product.current_quantity} {adjustModal.product.unit}</p>
            <select
              className="w-full px-3 py-2 border rounded-lg text-sm"
              value={adjustModal.reason}
              onChange={(e) => setAdjustModal({ ...adjustModal, reason: e.target.value })}
            >
              <option value="damage">Damage</option>
              <option value="theft">Theft / Shrinkage</option>
              <option value="expired">Expired</option>
              <option value="correction">Inventory Count Correction</option>
            </select>
            <input
              type="number"
              step="0.01"
              required
              placeholder="Quantity delta (e.g. -2 or +5)"
              className="w-full px-3 py-2 border rounded-lg text-sm"
              value={adjustModal.quantity_delta}
              onChange={(e) => setAdjustModal({ ...adjustModal, quantity_delta: e.target.value })}
            />
            <input
              placeholder="Notes (optional)"
              className="w-full px-3 py-2 border rounded-lg text-sm"
              value={adjustModal.notes}
              onChange={(e) => setAdjustModal({ ...adjustModal, notes: e.target.value })}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjustModal(null)} className="px-4 py-2 text-sm border rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-semibold bg-amber-600 text-white rounded-lg">Apply &amp; Audit</button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Excel/CSV Import Modal */}
      {importModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-900">{t(lang, 'bulkImport')}</h4>
              <button onClick={downloadSampleTemplate} className="text-xs font-semibold text-emerald-700 flex items-center gap-1 hover:underline">
                <Download className="w-3.5 h-3.5" />
                Sample .xlsx
              </button>
            </div>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleExcelFile} className="w-full text-sm border rounded-lg p-2" />
            {importPreview.length > 0 && (
              <div className="max-h-44 overflow-y-auto border rounded-lg p-2 text-xs space-y-1">
                <div className="font-bold text-emerald-700">Ready to import {importPreview.length} rows:</div>
                {importPreview.slice(0, 10).map((r, idx) => (
                  <div key={idx} className="flex justify-between text-slate-700">
                    <span>{r.name}</span>
                    <span>{r.current_quantity} {r.unit} @ {cur}{r.selling_price}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setImportModal(false)} className="px-4 py-2 text-sm border rounded-lg">Close</button>
              <button
                disabled={!importPreview.length}
                onClick={commitImport}
                className="px-4 py-2 text-sm font-semibold bg-emerald-600 text-white rounded-lg disabled:opacity-50"
              >
                Import Now
              </button>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal isOpen={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={setSearch} />
    </div>
  );
}
