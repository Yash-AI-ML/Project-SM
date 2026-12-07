import React, { useState, useMemo } from 'react';
import {
  ReceiptText,
  Plus,
  Search,
  FileDown,
  Edit2,
  Trash2,
  FileText,
  Calendar,
  X,
  TrendingUp,
  User,
  RotateCcw,
  Sparkles
} from 'lucide-react';
import { formatCurrency, formatDate, exportSalesPDF } from '../utils/pdfExport';

export default function SalesView({
  sales,
  itemsList,
  purchases,
  settings,
  onAddSale,
  onUpdateSale,
  onDeleteSale,
  onViewDocument,
  isModalOpen,
  setIsModalOpen,
  editingSale,
  setEditingSale
}) {
  const currency = settings?.currency_symbol || '₹';

  // Filters state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDocument, setSelectedDocument] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Form state
  const initialForm = {
    item_name: '',
    purchase_id: '',
    document_name: '',
    customer_name: 'Walk-in Customer',
    sale_date: new Date().toISOString().split('T')[0],
    quantity: 1,
    unit: 'Pcs',
    purchase_rate: 0,
    sold_rate: '',
    notes: ''
  };

  const [formData, setFormData] = useState(initialForm);

  React.useEffect(() => {
    if (editingSale) {
      setFormData({
        ...editingSale,
        quantity: editingSale.quantity || 1,
        purchase_rate: editingSale.purchase_rate || 0,
        sold_rate: editingSale.sold_rate || '',
        notes: editingSale.notes || ''
      });
    } else {
      setFormData({
        ...initialForm,
        sale_date: new Date().toISOString().split('T')[0]
      });
    }
  }, [editingSale, isModalOpen]);

  // When selecting an item, auto-populate unit, purchase rate, and recommended selling price
  const handleItemSelect = (itemName) => {
    // Find latest purchase for this item to get the purchase rate
    const purchaseMatch = purchases?.find(
      (p) => p.item_name.toLowerCase() === itemName.toLowerCase()
    );

    const itemMatch = itemsList?.find(
      (it) => it.item_name.toLowerCase() === itemName.toLowerCase()
    );

    const pRate = purchaseMatch ? purchaseMatch.purchase_price : itemMatch ? itemMatch.purchase_price : 0;
    const sPrice = purchaseMatch ? purchaseMatch.selling_price : itemMatch ? itemMatch.selling_price : '';
    const unit = purchaseMatch ? purchaseMatch.unit : itemMatch ? itemMatch.unit : 'Pcs';
    const pId = purchaseMatch ? purchaseMatch.id : null;

    setFormData((prev) => ({
      ...prev,
      item_name: itemName,
      purchase_id: pId,
      unit: unit,
      purchase_rate: pRate,
      sold_rate: prev.sold_rate || sPrice
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.item_name || !formData.document_name || !formData.sold_rate) {
      alert('Please fill all required fields: Item Name, Document / Memo Name, and Sold Rate.');
      return;
    }

    if (editingSale) {
      onUpdateSale(editingSale.id, formData);
    } else {
      onAddSale(formData);
    }
    setIsModalOpen(false);
    setEditingSale(null);
  };

  // Filtered sales
  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      const term = searchTerm.toLowerCase();
      const matchTerm =
        !searchTerm ||
        s.item_name.toLowerCase().includes(term) ||
        s.document_name.toLowerCase().includes(term) ||
        (s.customer_name && s.customer_name.toLowerCase().includes(term));

      const matchDoc = !selectedDocument || s.document_name === selectedDocument;
      const matchStart = !startDate || s.sale_date >= startDate;
      const matchEnd = !endDate || s.sale_date <= endDate;

      return matchTerm && matchDoc && matchStart && matchEnd;
    });
  }, [sales, searchTerm, selectedDocument, startDate, endDate]);

  // Unique document names
  const uniqueDocs = useMemo(() => {
    const set = new Set();
    sales.forEach((s) => {
      if (s.document_name) set.add(s.document_name);
    });
    return Array.from(set);
  }, [sales]);

  // Summaries
  const summary = useMemo(() => {
    let totalQty = 0;
    let totalSalesVal = 0;
    let totalProfitVal = 0;

    filteredSales.forEach((s) => {
      totalQty += Number(s.quantity) || 0;
      totalSalesVal += Number(s.total_sale_amount) || 0;
      totalProfitVal += Number(s.profit) || 0;
    });

    return { totalQty, totalSalesVal, totalProfitVal };
  }, [filteredSales]);

  const handleExportPDF = () => {
    let subtitle = '';
    if (selectedDocument) subtitle += `Document: ${selectedDocument} `;
    if (startDate || endDate) subtitle += `Period: ${startDate || 'Start'} to ${endDate || 'Now'}`;
    exportSalesPDF(filteredSales, settings, subtitle);
  };

  const clearFilters = () => {
    setSearchTerm('');
    setSelectedDocument('');
    setStartDate('');
    setEndDate('');
  };

  // Live profit calculation for modal
  const qtyNum = parseFloat(formData.quantity) || 0;
  const soldRateNum = parseFloat(formData.sold_rate) || 0;
  const pRateNum = parseFloat(formData.purchase_rate) || 0;
  const currentTotal = qtyNum * soldRateNum;
  const currentProfit = (soldRateNum - pRateNum) * qtyNum;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center space-x-2">
            <ReceiptText className="w-6 h-6 text-blue-600" />
            <span>Sales & Rate Tracker</span>
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Log what product was sold to which customer at what rate, track profit, and export sales registers to PDF.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={handleExportPDF}
            className="inline-flex items-center space-x-2 px-3.5 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl font-medium text-sm transition-colors shadow-xs"
          >
            <FileDown className="w-4 h-4 text-blue-600" />
            <span>Export Sales as PDF</span>
          </button>
          <button
            onClick={() => {
              setEditingSale(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center space-x-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-sm transition-colors shadow-sm shadow-blue-600/30"
          >
            <Plus className="w-4 h-4" />
            <span>Record Sale Rate</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Text Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search item, memo, customer..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
            />
          </div>

          {/* Filter by Document Name */}
          <div className="relative">
            <select
              value={selectedDocument}
              onChange={(e) => setSelectedDocument(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-slate-700"
            >
              <option value="">All Sales Documents / Memos ({uniqueDocs.length})</option>
              {uniqueDocs.map((doc) => (
                <option key={doc} value={doc}>
                  Memo: {doc}
                </option>
              ))}
            </select>
          </div>

          {/* Date from */}
          <div>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-slate-700"
              title="From Sale Date"
            />
          </div>

          {/* Date to & Clear Button */}
          <div className="flex items-center space-x-2">
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-slate-700"
              title="To Sale Date"
            />
            {(searchTerm || selectedDocument || startDate || endDate) && (
              <button
                onClick={clearFilters}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                title="Clear Filters"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Live Filter Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
          <div>
            Showing <span className="font-bold text-slate-800">{filteredSales.length}</span> of {sales.length} sales records
          </div>
          <div className="flex items-center space-x-4">
            <span>
              Total Units Sold: <strong className="text-slate-900">{summary.totalQty}</strong>
            </span>
            <span>
              Total Sales: <strong className="text-blue-700">{formatCurrency(summary.totalSalesVal, currency)}</strong>
            </span>
            <span>
              Net Profit: <strong className="text-emerald-600">+{formatCurrency(summary.totalProfitVal, currency)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Sales Data Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-xs uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Memo / Bill No.</th>
                <th className="py-3 px-4">Product Name</th>
                <th className="py-3 px-3">Customer</th>
                <th className="py-3 px-3 text-right">Qty</th>
                <th className="py-3 px-3 text-right">Cost Rate</th>
                <th className="py-3 px-4 text-right">Sold Rate</th>
                <th className="py-3 px-4 text-right">Total Amount</th>
                <th className="py-3 px-4 text-right">Net Profit</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSales.length > 0 ? (
                filteredSales.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-500">
                      {formatDate(sale.sale_date)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        onClick={() => onViewDocument(sale.document_name, 'Sale')}
                        className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 text-slate-800 hover:text-blue-700 text-xs font-mono font-medium border border-slate-200 transition-colors"
                        title="Click to view all items in this sales memo"
                      >
                        <FileText className="w-3 h-3 text-slate-400 group-hover:text-blue-500" />
                        <span>{sale.document_name}</span>
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{sale.item_name}</div>
                      {sale.notes && <div className="text-[11px] text-slate-400 italic">{sale.notes}</div>}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      {sale.customer_name || 'Walk-in'}
                    </td>
                    <td className="py-3 px-3 text-right font-medium text-slate-700 whitespace-nowrap text-xs">
                      {sale.quantity} <span className="text-slate-400 text-[11px]">{sale.unit || 'Pcs'}</span>
                    </td>
                    <td className="py-3 px-3 text-right text-xs text-slate-500 whitespace-nowrap">
                      {formatCurrency(sale.purchase_rate, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-blue-700 whitespace-nowrap">
                      {formatCurrency(sale.sold_rate, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-slate-900 whitespace-nowrap">
                      {formatCurrency(sale.total_sale_amount, currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <span
                        className={`font-semibold text-xs ${
                          sale.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        +{formatCurrency(sale.profit, currency)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end space-x-1">
                        <button
                          onClick={() => {
                            setEditingSale(sale);
                            setIsModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Edit Sale Record"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(`Delete sale record for "${sale.item_name}"?`)) {
                              onDeleteSale(sale.id);
                            }
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Delete Sale Record"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="10" className="py-12 text-center text-slate-400">
                    <ReceiptText className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                    <p className="text-sm font-medium">No sales records found matching your filters.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Sale Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <ReceiptText className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-lg text-slate-900">
                  {editingSale ? 'Edit Sale Record' : 'Record Sale & Selling Rate'}
                </h3>
              </div>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingSale(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              {/* Product Selection */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Product / Item Sold *
                </label>
                <input
                  type="text"
                  list="sales-item-list"
                  required
                  placeholder="Select or type item name..."
                  value={formData.item_name}
                  onChange={(e) => {
                    const val = e.target.value;
                    handleItemSelect(val);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
                <datalist id="sales-item-list">
                  {itemsList?.map((it, idx) => (
                    <option key={idx} value={it.item_name}>
                      Cost: {currency}{it.purchase_price} | Suggested Sell: {currency}{it.selling_price}
                    </option>
                  ))}
                </datalist>

                {formData.purchase_rate > 0 && (
                  <div className="mt-1 flex items-center space-x-2 text-xs text-slate-500">
                    <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                    <span>Purchase cost rate: <strong>{formatCurrency(formData.purchase_rate, currency)}</strong></span>
                  </div>
                )}
              </div>

              {/* Document / Memo Name & Customer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Document / Bill / Memo No. *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. CASH-MEMO-105 or BILL-55"
                    value={formData.document_name}
                    onChange={(e) => setFormData({ ...formData, document_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                  />
                  <span className="text-[11px] text-slate-400 mt-0.5 block">
                    Use this to look up this receipt anytime.
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Customer Name / Phone
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Ramesh Kumar (+91...)"
                    value={formData.customer_name}
                    onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Date, Quantity & Unit */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Sale Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.sale_date}
                    onChange={(e) => setFormData({ ...formData, sale_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Quantity Sold *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    value={formData.quantity}
                    onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Unit
                  </label>
                  <input
                    type="text"
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Purchase Rate & Sold Rate */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Purchase Rate (Cost Price)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="0.00"
                    value={formData.purchase_rate}
                    onChange={(e) => setFormData({ ...formData, purchase_rate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                  <span className="text-[11px] text-slate-400 mt-0.5 block">
                    Auto-fetched from purchases or custom.
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Actual Sold Rate ({currency}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    placeholder="0.00"
                    value={formData.sold_rate}
                    onChange={(e) => setFormData({ ...formData, sold_rate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none font-bold text-blue-700"
                  />
                  <span className="text-[11px] text-slate-400 mt-0.5 block">
                    The rate you bargained / sold at.
                  </span>
                </div>
              </div>

              {/* Profit Preview */}
              <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-100 flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-500">Total Sale Amount: </span>
                  <strong className="text-slate-900 font-bold">
                    {formatCurrency(currentTotal, currency)}
                  </strong>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-slate-500">Net Profit Earned:</span>
                  <span
                    className={`font-bold px-2 py-0.5 rounded-full ${
                      currentProfit >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    +{formatCurrency(currentProfit, currency)}
                  </span>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Notes / Discount Details
                </label>
                <input
                  type="text"
                  placeholder="e.g. Special festive discount, bulk purchase"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              {/* Buttons */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingSale(null);
                  }}
                  className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800 font-medium rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-sm transition-colors"
                >
                  {editingSale ? 'Save Changes' : 'Record Sale'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
