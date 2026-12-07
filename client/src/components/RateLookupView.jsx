import React, { useState, useEffect } from 'react';
import {
  Search,
  TrendingUp,
  Receipt,
  ShoppingBag,
  FileDown,
  Calendar,
  User,
  Building,
  RotateCcw,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight
} from 'lucide-react';
import { formatCurrency, formatDate, exportProductRateAnalysisPDF } from '../utils/pdfExport';

export default function RateLookupView({
  itemsList,
  settings,
  initialItemQuery = '',
  onViewDocument
}) {
  const currency = settings?.currency_symbol || '₹';
  const [query, setQuery] = useState(initialItemQuery);
  const [historyData, setHistoryData] = useState(null);
  const [loading, setLoading] = useState(false);

  const fetchRateHistory = async (itemName) => {
    if (!itemName) {
      setHistoryData(null);
      return;
    }
    try {
      setLoading(true);
      const res = await fetch(`/api/rate-history?item=${encodeURIComponent(itemName)}`);
      const data = await res.json();
      setHistoryData(data);
    } catch (err) {
      console.error('Error fetching rate history:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (query) {
      fetchRateHistory(query);
    }
  }, [query]);

  const handleExportPDF = () => {
    if (!historyData || (!historyData.sales?.length && !historyData.purchases?.length)) {
      alert('No rate history to export for this product.');
      return;
    }
    exportProductRateAnalysisPDF(query, historyData, settings);
  };

  // Compute statistics
  const sales = historyData?.sales || [];
  const purchases = historyData?.purchases || [];

  const soldRates = sales.map((s) => Number(s.sold_rate) || 0);
  const minSoldRate = soldRates.length > 0 ? Math.min(...soldRates) : 0;
  const maxSoldRate = soldRates.length > 0 ? Math.max(...soldRates) : 0;
  const avgSoldRate =
    soldRates.length > 0 ? soldRates.reduce((a, b) => a + b, 0) / soldRates.length : 0;

  const latestPurchase = purchases[0] || null;
  const latestSale = sales[0] || null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center space-x-2">
          <Search className="w-6 h-6 text-indigo-600" />
          <span>Product Rate Memory & Price History</span>
        </h1>
        <p className="text-slate-500 text-sm mt-1">
          Instantly check which product was sold to which customer at which rate, along with cost prices from purchase bills.
        </p>
      </div>

      {/* Search Input and Quick Suggestions */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-indigo-500" />
          <input
            type="text"
            list="rate-lookup-items"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type or select a product (e.g. Samsung 25W Fast Charger, Syska 9W LED Bulb)..."
            className="w-full pl-11 pr-10 py-3 text-sm sm:text-base bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white text-slate-900 font-semibold"
          />
          <datalist id="rate-lookup-items">
            {itemsList?.map((it, idx) => (
              <option key={idx} value={it.item_name} />
            ))}
          </datalist>
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quick Item Chips */}
        {itemsList?.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs text-slate-400 font-medium mr-1">Quick Select:</span>
            {itemsList.slice(0, 6).map((item, idx) => (
              <button
                key={idx}
                onClick={() => setQuery(item.item_name)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  query.toLowerCase() === item.item_name.toLowerCase()
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {item.item_name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Content */}
      {query ? (
        <div className="space-y-6">
          {/* Rate Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Latest Cost Price */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Latest Buy Rate (Cost)
              </span>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {latestPurchase ? formatCurrency(latestPurchase.purchase_price, currency) : 'N/A'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {latestPurchase ? `From ${latestPurchase.document_name}` : 'No purchase records'}
              </div>
            </div>

            {/* Average Sold Rate */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Average Sold Rate
              </span>
              <div className="mt-2 text-2xl font-bold text-blue-700">
                {avgSoldRate > 0 ? formatCurrency(avgSoldRate, currency) : 'N/A'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {sales.length} total customer sales
              </div>
            </div>

            {/* Lowest Sold Rate */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Lowest Sold Rate
              </span>
              <div className="mt-2 text-2xl font-bold text-amber-700">
                {minSoldRate > 0 ? formatCurrency(minSoldRate, currency) : 'N/A'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Minimum rate charged
              </div>
            </div>

            {/* Highest Sold Rate */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                Highest Sold Rate
              </span>
              <div className="mt-2 text-2xl font-bold text-emerald-600">
                {maxSoldRate > 0 ? formatCurrency(maxSoldRate, currency) : 'N/A'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Best price realized
              </div>
            </div>
          </div>

          {/* Export PDF Button */}
          <div className="flex justify-end">
            <button
              onClick={handleExportPDF}
              className="inline-flex items-center space-x-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
            >
              <FileDown className="w-4 h-4 text-emerald-400" />
              <span>Export Rate Analysis as PDF</span>
            </button>
          </div>

          {/* Section 1: All Sales Rates (Which product was sold at which rate) */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Receipt className="w-5 h-5 text-blue-600" />
                <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                  Past Sales Rates for "{query}"
                </h2>
              </div>
              <span className="text-xs font-semibold text-blue-700 bg-blue-100 px-2.5 py-0.5 rounded-full">
                {sales.length} Sales
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50/50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 px-4">Sale Date</th>
                    <th className="py-2.5 px-3">Bill / Memo No.</th>
                    <th className="py-2.5 px-4">Customer Name</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Cost Rate</th>
                    <th className="py-2.5 px-4 text-right">Sold Rate</th>
                    <th className="py-2.5 px-4 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.length > 0 ? (
                    sales.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600 font-medium">
                          {formatDate(s.sale_date)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <button
                            onClick={() => onViewDocument(s.document_name, 'Sale')}
                            className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                          >
                            {s.document_name}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-slate-800">
                          {s.customer_name || 'Walk-in Customer'}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-600 whitespace-nowrap">
                          {s.quantity} {s.unit || 'Pcs'}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-500 whitespace-nowrap">
                          {formatCurrency(s.purchase_rate, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-blue-700 text-sm whitespace-nowrap">
                          {formatCurrency(s.sold_rate, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-600 whitespace-nowrap">
                          +{formatCurrency(s.profit, currency)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="7" className="py-8 text-center text-slate-400">
                        No sales recorded yet for "{query}".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Purchase Cost History */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <ShoppingBag className="w-5 h-5 text-emerald-600" />
                <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                  Purchase Cost History for "{query}"
                </h2>
              </div>
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                {purchases.length} Purchase Bills
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50/50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 px-4">Purchase Date</th>
                    <th className="py-2.5 px-3">Supplier Bill Document</th>
                    <th className="py-2.5 px-4">Supplier Name</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-4 text-right">Purchase Price (Cost)</th>
                    <th className="py-2.5 px-4 text-right">Target Selling Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchases.length > 0 ? (
                    purchases.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600 font-medium">
                          {formatDate(p.purchase_date)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <button
                            onClick={() => onViewDocument(p.document_name, 'Purchase')}
                            className="font-mono text-xs font-semibold text-emerald-700 hover:underline"
                          >
                            {p.document_name}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-slate-800">
                          {p.supplier_name || '-'}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-600 whitespace-nowrap">
                          {p.quantity} {p.unit || 'Pcs'}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(p.purchase_price, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-600 whitespace-nowrap">
                          {formatCurrency(p.selling_price, currency)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" className="py-8 text-center text-slate-400">
                        No purchase records found for "{query}".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center text-slate-400">
          <Sparkles className="w-10 h-10 mx-auto text-indigo-400 mb-3" />
          <p className="text-base font-semibold text-slate-700">
            Type or select a product above
          </p>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            You will instantly see every date it was sold, to which customer, under which bill memo, and at what rate.
          </p>
        </div>
      )}
    </div>
  );
}
