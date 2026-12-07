import React, { useState } from 'react';
import { Store, ShieldCheck, UserCheck, ArrowRight } from 'lucide-react';
import { apiFetch, setStoredAuth } from '../utils/api';

export default function AuthView({ onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({
    email: '',
    password: '',
    shop_name: '',
    owner_name: '',
    phone: '',
    gstin: '',
    address: ''
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(form) });
      setStoredAuth({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user: data.user
      });
      onAuthSuccess(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (email, password) => {
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      setStoredAuth({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user: data.user
      });
      onAuthSuccess(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="bg-emerald-600 px-6 py-5 text-white flex items-center gap-3">
          <div className="p-2.5 bg-white/15 rounded-xl">
            <Store className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Sundaram Shop Manager</h1>
            <p className="text-emerald-100 text-xs">GST POS • Batch Inventory • Udhaar • Offline PWA</p>
          </div>
        </div>

        <div className="p-6">
          <div className="flex rounded-xl bg-slate-100 p-1 mb-5">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${mode === 'login' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setError(''); }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${mode === 'signup' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}`}
            >
              Register Shop
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={submit} className="space-y-3">
            {mode === 'signup' && (
              <>
                <input
                  required
                  placeholder="Shop Name (e.g. Sundaram Mart)"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  value={form.shop_name}
                  onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    required
                    placeholder="Owner Name"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    value={form.owner_name}
                    onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                  />
                  <input
                    placeholder="Phone"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <input
                  placeholder="GSTIN (Optional)"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                />
              </>
            )}

            <input
              required
              type="email"
              placeholder="Email Address"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <input
              required
              type="password"
              placeholder="Password"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />

            <button
              disabled={loading}
              type="submit"
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Shop Account'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-200">
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2.5">
              Quick Demo Access
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => quickLogin('owner@sundaram.shop', 'owner123')}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition"
              >
                <ShieldCheck className="w-4 h-4" />
                Demo Owner
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => quickLogin('staff@sundaram.shop', 'staff123')}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition"
              >
                <UserCheck className="w-4 h-4" />
                Demo Staff
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
