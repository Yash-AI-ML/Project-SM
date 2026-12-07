import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  ArchiveX,
  BellRing,
  Sparkles,
  Send,
  TrendingUp
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import { t } from '../utils/i18n';

export default function AlertsAiView({ mode = 'alerts', alerts, shop, lang }) {
  const [forecast, setForecast] = useState([]);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text:
        lang === 'hi'
          ? 'नमस्ते! मुझसे दुकान के बारे में कुछ भी पूछें — जैसे "क्या मँगवाना है?", "कल का प्रॉफिट कितना था?", या "उधार बाकी कितना है?"'
          : 'Namaste! Ask me anything about your shop — e.g. "What should I restock?", "Kal ka profit kitna tha?", or "Who owes udhaar?"'
    }
  ]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [notifMsg, setNotifMsg] = useState('');
  const cur = shop?.currency_symbol || '₹';

  useEffect(() => {
    if (mode === 'ai') {
      apiFetch('/api/ai/forecast', {}, { cacheKey: 'ai_forecast' })
        .then(setForecast)
        .catch(() => {});
    }
  }, [mode]);

  const sendQuestion = async (qText) => {
    const q = (qText ?? question).trim();
    if (!q) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setQuestion('');
    setAsking(true);
    try {
      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ question: q, lang })
      });
      setMessages((prev) => [...prev, { role: 'assistant', text: res.answer }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: 'assistant', text: `Error: ${err.message}` }]);
    } finally {
      setAsking(false);
    }
  };

  const triggerDailyNotification = async () => {
    const ds = alerts?.dailySummary;
    if (!ds) return;
    const summaryText = `${shop?.name || 'Sundaram Shop'} Daily Summary (${ds.date}): ${ds.bills} bills, Sales ${cur}${ds.revenue}, Profit ${cur}${ds.profit}, Low Stock: ${ds.lowStockCount}, Expiring: ${ds.nearExpiryCount}, Udhaar: ${cur}${ds.totalUdhaarPending}.`;
    if ('Notification' in window) {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification(`${shop?.name} — Daily Summary`, { body: summaryText });
      }
    }
    setNotifMsg(summaryText);
  };

  if (mode === 'alerts') {
    const ds = alerts?.dailySummary || {};
    return (
      <div className="space-y-5">
        {/* Daily Summary Notification Banner */}
        <div className="bg-gradient-to-r from-emerald-700 to-teal-700 text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div>
            <div className="flex items-center gap-2 font-bold text-base">
              <BellRing className="w-5 h-5 text-emerald-200" />
              {t(lang, 'dailySummary')} ({ds.date || 'Today'})
            </div>
            <p className="text-xs sm:text-sm text-emerald-100 mt-1">
              Sales: <strong>{cur}{ds.revenue || 0}</strong> ({ds.bills || 0} bills) • Profit: <strong>{cur}{ds.profit || 0}</strong> • Low Stock: <strong>{ds.lowStockCount || 0}</strong> • Near Expiry: <strong>{ds.nearExpiryCount || 0}</strong> • Dead Stock: <strong>{ds.deadStockCount || 0}</strong>
            </p>
            {notifMsg && <p className="text-xs mt-2 bg-white/15 px-2.5 py-1 rounded">{notifMsg}</p>}
          </div>
          <button
            onClick={triggerDailyNotification}
            className="px-4 py-2 bg-white text-emerald-800 rounded-xl text-xs font-bold shadow-sm hover:bg-emerald-50"
          >
            Send Daily Notification
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Low Stock */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h4 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
              <AlertTriangle className="w-5 h-5 text-rose-500" />
              {t(lang, 'lowStock')} ({alerts?.lowStock?.length || 0})
            </h4>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(alerts?.lowStock || []).map((item) => (
                <div key={item.id} className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex justify-between">
                  <span className="font-semibold text-slate-900">{item.name}</span>
                  <span className="font-bold text-rose-700">{item.current_quantity} / {item.reorder_level} {item.unit}</span>
                </div>
              ))}
              {!alerts?.lowStock?.length && <p className="text-slate-400">No low stock items.</p>}
            </div>
          </div>

          {/* Near Expiry */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h4 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
              <Clock className="w-5 h-5 text-amber-500" />
              {t(lang, 'nearExpiry')} ({alerts?.nearExpiry?.length || 0})
            </h4>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(alerts?.nearExpiry || []).map((item) => (
                <div key={item.batch_id} className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">{item.name}</div>
                    <div className="text-slate-500">Batch: {item.batch_no} ({item.quantity} {item.unit})</div>
                  </div>
                  <span className={`font-bold ${item.is_expired ? 'text-rose-700' : 'text-amber-800'}`}>
                    {item.is_expired ? 'EXPIRED' : item.expiry_date}
                  </span>
                </div>
              ))}
              {!alerts?.nearExpiry?.length && <p className="text-slate-400">No batches expiring within 30 days.</p>}
            </div>
          </div>

          {/* Dead Stock */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h4 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
              <ArchiveX className="w-5 h-5 text-slate-600" />
              {t(lang, 'deadStock')} ({alerts?.deadStock?.length || 0})
            </h4>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(alerts?.deadStock || []).map((item) => (
                <div key={item.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">{item.name}</div>
                    <div className="text-slate-500">Last sold: {item.last_sold_date || 'Never'}</div>
                  </div>
                  <span className="font-bold text-slate-800">{item.current_quantity} {item.unit} ({cur}{Number(item.stock_value).toFixed(0)})</span>
                </div>
              ))}
              {!alerts?.deadStock?.length && <p className="text-slate-400">No dead stock detected.</p>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // AI Assistant + Demand Forecasting mode
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* AI Chat */}
      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col h-[72vh]">
        <div className="flex items-center gap-2 font-bold text-slate-900 pb-3 border-b">
          <Sparkles className="w-5 h-5 text-violet-600" />
          Shop AI Assistant (EN / हिं)
        </div>

        <div className="flex flex-wrap gap-1.5 py-2.5 border-b">
          {[
            'What should I restock?',
            'Kal ka profit kitna tha?',
            'Expiring soon items?',
            'Udhaar kitna baki hai?'
          ].map((preset) => (
            <button
              key={preset}
              onClick={() => sendQuestion(preset)}
              className="text-[11px] px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100 font-medium"
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-3">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm whitespace-pre-line ${
                  m.role === 'user' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-800'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {asking && <div className="text-xs text-slate-400">Analyzing shop database...</div>}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion();
          }}
          className="pt-3 border-t flex gap-2"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t(lang, 'askAiPlaceholder')}
            className="flex-1 px-3 py-2 border rounded-xl text-xs sm:text-sm"
          />
          <button type="submit" disabled={asking} className="px-4 py-2 bg-violet-600 text-white rounded-xl">
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Demand Forecasting */}
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
        <div className="flex items-center gap-2 font-bold text-slate-900 mb-3">
          <TrendingUp className="w-5 h-5 text-emerald-600" />
          Demand Forecasting &amp; 14-Day Reorder Plan
        </div>
        <table className="w-full text-xs sm:text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
            <tr>
              <th className="px-3 py-2.5 text-left">Product</th>
              <th className="px-3 py-2.5 text-right">Stock</th>
              <th className="px-3 py-2.5 text-right">30d Sold</th>
              <th className="px-3 py-2.5 text-right">Daily Avg</th>
              <th className="px-3 py-2.5 text-right">Days Left</th>
              <th className="px-3 py-2.5 text-right">Suggested Order</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {forecast.map((f) => (
              <tr key={f.product_id} className="hover:bg-slate-50">
                <td className="px-3 py-2.5 font-medium text-slate-900">{f.name}</td>
                <td className="px-3 py-2.5 text-right">{f.current_quantity} {f.unit}</td>
                <td className="px-3 py-2.5 text-right text-slate-600">{f.sold_last_30d}</td>
                <td className="px-3 py-2.5 text-right font-mono">{f.daily_velocity}/d</td>
                <td className="px-3 py-2.5 text-right">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    f.risk === 'critical' ? 'bg-rose-100 text-rose-700' : f.risk === 'warning' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                  }`}>
                    {f.days_until_stockout >= 999 ? 'Slow' : `${f.days_until_stockout}d`}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-bold text-emerald-700">
                  {f.suggested_reorder_qty > 0 ? `+${f.suggested_reorder_qty} (${cur}${f.estimated_restock_cost})` : 'OK'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
