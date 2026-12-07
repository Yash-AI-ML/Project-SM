import React, { useEffect, useState } from 'react';
import { TrendingUp, IndianRupee, Package, AlertCircle, Award, BarChart3 } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { t } from '../utils/i18n';

export default function Dashboard({ shop, lang }) {
  const [period, setPeriod] = useState('daily');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const cur = shop?.currency_symbol || '₹';

  useEffect(() => {
    setLoading(true);
    apiFetch(`/api/analytics?period=${period}`, {}, { cacheKey: `analytics_${period}` })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [period]);

  if (loading && !data) {
    return <div className="p-8 text-center text-slate-500">Loading analytics...</div>;
  }

  const trend = data?.salesTrend || [];
  const maxTrend = Math.max(1, ...trend.map((d) => Number(d.sales || 0)));
  const categories = data?.categorySales || [];
  const maxCat = Math.max(1, ...categories.map((c) => Number(c.revenue || 0)));

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>{t(lang, 'todaySales')}</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {cur}{Number(data?.today?.sales || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">{data?.today?.bills || 0} bills today</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>{t(lang, 'todayProfit')}</span>
            <TrendingUp className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-emerald-700">
            {cur}{Number(data?.today?.profit || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Overall Profit: {cur}{Number(data?.overall?.total_profit || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>{t(lang, 'stockValue')}</span>
            <Package className="w-4 h-4 text-violet-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {cur}{Number(data?.stockValuation?.cost_value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Retail Value: {cur}{Number(data?.stockValuation?.retail_value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} ({data?.stockValuation?.sku_count || 0} SKUs)
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>{t(lang, 'udhaarPending')}</span>
            <AlertCircle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-amber-700">
            {cur}{Number(data?.pendingUdhaar || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {t(lang, 'supplierDues')}: {cur}{Number(data?.pendingSupplierDues || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Sales Trend */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <BarChart3 className="w-5 h-5 text-emerald-600" />
              {t(lang, 'salesTrend')}
            </div>
            <div className="flex bg-slate-100 rounded-lg p-0.5 text-xs font-semibold">
              {['daily', 'weekly', 'monthly'].map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-2.5 py-1 rounded-md capitalize ${period === p ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {trend.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-sm text-slate-400">No sales trend data yet</div>
          ) : (
            <div className="space-y-3">
              <div className="h-52 flex items-end gap-2 pt-6 border-b border-slate-200 pb-2 overflow-x-auto">
                {trend.map((item) => {
                  const pct = Math.max(6, Math.round((Number(item.sales) / maxTrend) * 100));
                  const profPct = Math.max(3, Math.round((Number(item.profit) / maxTrend) * 100));
                  return (
                    <div key={item.label} className="flex-1 min-w-[44px] flex flex-col items-center gap-1 h-full justify-end group relative">
                      <div className="text-[10px] font-semibold text-slate-600 opacity-0 group-hover:opacity-100 transition whitespace-nowrap">
                        {cur}{Number(item.sales).toFixed(0)}
                      </div>
                      <div className="w-full flex items-end justify-center gap-0.5 h-36">
                        <div
                          style={{ height: `${pct}%` }}
                          className="w-4 sm:w-5 bg-emerald-500 rounded-t-md transition-all"
                          title={`Sales: ${cur}${item.sales}`}
                        />
                        <div
                          style={{ height: `${profPct}%` }}
                          className="w-2.5 sm:w-3 bg-blue-500 rounded-t-md transition-all"
                          title={`Profit: ${cur}${item.profit}`}
                        />
                      </div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[60px]">{item.label.slice(-5)}</div>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Sales</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-blue-500 inline-block" /> Profit</span>
              </div>
            </div>
          )}
        </div>

        {/* Category-wise Sales */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <h3 className="font-bold text-slate-800 mb-4">{t(lang, 'categorySales')}</h3>
          <div className="space-y-3">
            {categories.length === 0 && <p className="text-sm text-slate-400">No category sales yet</p>}
            {categories.map((cat) => (
              <div key={cat.category}>
                <div className="flex justify-between text-xs font-semibold mb-1">
                  <span className="text-slate-700">{cat.category}</span>
                  <span className="text-slate-900">{cur}{Number(cat.revenue).toFixed(0)}</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.round((Number(cat.revenue) / maxCat) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top 10 Products & Profit Margin Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2 font-bold text-slate-800 mb-3">
            <Award className="w-5 h-5 text-amber-500" />
            {t(lang, 'topProducts')}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b">
                  <th className="py-2">#</th>
                  <th className="py-2">Product</th>
                  <th className="py-2 text-right">Units</th>
                  <th className="py-2 text-right">Revenue</th>
                  <th className="py-2 text-right">Profit</th>
                </tr>
              </thead>
              <tbody>
                {(data?.top10Products || []).map((p, idx) => (
                  <tr key={p.product_name} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 text-xs text-slate-400 font-semibold">{idx + 1}</td>
                    <td className="py-2 font-medium text-slate-800">{p.product_name}</td>
                    <td className="py-2 text-right text-slate-600">{p.units_sold}</td>
                    <td className="py-2 text-right font-semibold">{cur}{Number(p.revenue).toFixed(0)}</td>
                    <td className="py-2 text-right text-emerald-700 font-semibold">{cur}{Number(p.profit).toFixed(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <h3 className="font-bold text-slate-800 mb-3">{t(lang, 'profitMargins')}</h3>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b">
                  <th className="py-2">Product</th>
                  <th className="py-2 text-right">Buy</th>
                  <th className="py-2 text-right">Sell</th>
                  <th className="py-2 text-right">Margin</th>
                  <th className="py-2 text-right">Stock Val</th>
                </tr>
              </thead>
              <tbody>
                {(data?.productMargins || []).map((pm) => (
                  <tr key={pm.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 font-medium text-slate-800">{pm.name}</td>
                    <td className="py-2 text-right text-slate-500">{cur}{pm.purchase_price}</td>
                    <td className="py-2 text-right text-slate-800">{cur}{pm.selling_price}</td>
                    <td className="py-2 text-right">
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">
                        {pm.margin_percent}%
                      </span>
                    </td>
                    <td className="py-2 text-right font-semibold">{cur}{pm.stock_cost_value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
