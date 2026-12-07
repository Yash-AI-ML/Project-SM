import React, { useState } from 'react';
import { UserPlus, MessageCircle, Smartphone, ArrowDownLeft, ArrowUpRight, BookOpen } from 'lucide-react';
import { apiFetch, submitWithOfflineQueue } from '../utils/api';
import { getWhatsAppUdhaarReminder, getSmsUdhaarReminder } from '../utils/pdfExport';
import { t } from '../utils/i18n';

export default function CustomersView({ customers, shop, lang, onRefreshAll }) {
  const [selected, setSelected] = useState(null);
  const [ledgerData, setLedgerData] = useState(null);
  const [newCustomerModal, setNewCustomerModal] = useState(false);
  const [custForm, setCustForm] = useState({ name: '', phone: '', address: '', current_balance: 0 });
  const [entryForm, setEntryForm] = useState({ entry_type: 'payment_received', amount: '', notes: '' });
  const [msg, setMsg] = useState('');
  const cur = shop?.currency_symbol || '₹';

  const openLedger = async (cust) => {
    setSelected(cust);
    try {
      const data = await apiFetch(`/api/customers/${cust.id}/ledger`, {}, { cacheKey: `ledger_${cust.id}` });
      setLedgerData(data);
    } catch (err) {
      setMsg(err.message);
    }
  };

  const addEntry = async (e) => {
    e.preventDefault();
    if (!selected) return;
    try {
      const res = await submitWithOfflineQueue(
        `/api/customers/${selected.id}/ledger`,
        'ledger',
        { customer_id: selected.id, ...entryForm, amount: Number(entryForm.amount) }
      );
      setEntryForm({ entry_type: 'payment_received', amount: '', notes: '' });
      setMsg(res.offlineQueued ? 'Queued offline for sync.' : 'Ledger updated.');
      await onRefreshAll();
      if (!res.offlineQueued) await openLedger(selected);
    } catch (err) {
      setMsg(err.message);
    }
  };

  const createCustomer = async (e) => {
    e.preventDefault();
    await apiFetch('/api/customers', { method: 'POST', body: JSON.stringify(custForm) });
    setNewCustomerModal(false);
    setCustForm({ name: '', phone: '', address: '', current_balance: 0 });
    await onRefreshAll();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-emerald-600" />
            {t(lang, 'customers')} ({customers.length})
          </h3>
          <button
            onClick={() => setNewCustomerModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-semibold"
          >
            <UserPlus className="w-4 h-4" /> Add Customer
          </button>
        </div>

        {msg && <div className="p-2.5 text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl">{msg}</div>}

        <div className="space-y-2.5">
          {customers.map((c) => (
            <div
              key={c.id}
              onClick={() => openLedger(c)}
              className={`bg-white rounded-2xl p-4 border cursor-pointer transition ${
                selected?.id === c.id ? 'border-emerald-500 ring-2 ring-emerald-100' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500">{c.phone || 'No phone'} • {c.address || '—'}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Udhaar Balance</div>
                  <div className={`text-lg font-extrabold ${c.current_balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {cur}{Number(c.current_balance).toFixed(2)}
                  </div>
                </div>
              </div>

              {c.current_balance > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex gap-2" onClick={(e) => e.stopPropagation()}>
                  <a
                    href={getWhatsAppUdhaarReminder(c, shop, lang)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    {t(lang, 'sendReminder')}
                  </a>
                  <a
                    href={getSmsUdhaarReminder(c, shop, lang)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    {t(lang, 'smsReminder')}
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Running Balance Ledger Panel */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        {!selected ? (
          <div className="h-64 flex items-center justify-center text-sm text-slate-400">
            Select a customer to view running balance &amp; record Udhaar/Payment
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h4 className="font-bold text-slate-900">{ledgerData?.customer?.name || selected.name}</h4>
                <p className="text-xs text-slate-500">{ledgerData?.customer?.phone}</p>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Current Balance</div>
                <div className="text-xl font-extrabold text-rose-600">
                  {cur}{Number(ledgerData?.customer?.current_balance ?? selected.current_balance).toFixed(2)}
                </div>
              </div>
            </div>

            <form onSubmit={addEntry} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border">
              <select
                value={entryForm.entry_type}
                onChange={(e) => setEntryForm({ ...entryForm, entry_type: e.target.value })}
                className="px-2.5 py-2 border rounded-lg text-xs font-semibold bg-white"
              >
                <option value="payment_received">Payment Received (-)</option>
                <option value="credit_given">Credit Given (+)</option>
              </select>
              <input
                type="number"
                step="0.01"
                required
                placeholder="Amount"
                value={entryForm.amount}
                onChange={(e) => setEntryForm({ ...entryForm, amount: e.target.value })}
                className="px-2.5 py-2 border rounded-lg text-xs bg-white"
              />
              <input
                placeholder="Notes"
                value={entryForm.notes}
                onChange={(e) => setEntryForm({ ...entryForm, notes: e.target.value })}
                className="px-2.5 py-2 border rounded-lg text-xs bg-white"
              />
              <button type="submit" className="px-3 py-2 bg-emerald-600 text-white rounded-lg text-xs font-semibold">
                Save Entry
              </button>
            </form>

            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(ledgerData?.entries || []).map((e) => {
                const isCredit = e.entry_type === 'credit_given';
                return (
                  <div key={e.id} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 bg-slate-50/70 text-xs">
                    <div className="flex items-center gap-2">
                      {isCredit ? (
                        <ArrowUpRight className="w-4 h-4 text-rose-600" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-800">{e.entry_type.replace(/_/g, ' ')}</div>
                        <div className="text-slate-500">{e.notes || '—'} • {e.created_at}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`font-bold ${isCredit ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {isCredit ? '+' : '-'}{cur}{Number(e.amount).toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-400">Bal: {cur}{Number(e.balance_after).toFixed(2)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {newCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={createCustomer} className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3">
            <h4 className="font-bold text-slate-900">Add Customer</h4>
            <input required placeholder="Customer Name" className="w-full px-3 py-2 border rounded-lg text-sm" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} />
            <input placeholder="Phone Number" className="w-full px-3 py-2 border rounded-lg text-sm" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} />
            <input placeholder="Address" className="w-full px-3 py-2 border rounded-lg text-sm" value={custForm.address} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} />
            <input type="number" placeholder="Opening Udhaar (0 if none)" className="w-full px-3 py-2 border rounded-lg text-sm" value={custForm.current_balance} onChange={(e) => setCustForm({ ...custForm, current_balance: e.target.value })} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewCustomerModal(false)} className="px-3 py-1.5 text-sm border rounded-lg">Cancel</button>
              <button type="submit" className="px-3 py-1.5 text-sm font-semibold bg-emerald-600 text-white rounded-lg">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
