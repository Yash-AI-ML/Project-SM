import React, { useEffect, useState } from 'react';
import { X, Download, UserPlus, Store, Shield } from 'lucide-react';
import { apiFetch, getStoredAuth } from '../utils/api';

export default function SettingsModal({ isOpen, onClose, shop, onSaved }) {
  const [form, setForm] = useState(shop || {});
  const [users, setUsers] = useState([]);
  const [newUser, setNewUser] = useState({ name: '', email: '', phone: '', password: '', role: 'staff' });
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setForm(shop || {});
    apiFetch('/api/users').then(setUsers).catch(() => {});
  }, [isOpen, shop]);

  if (!isOpen) return null;

  const saveShop = async (e) => {
    e.preventDefault();
    const updated = await apiFetch('/api/shop', { method: 'PUT', body: JSON.stringify(form) });
    setMsg('Shop profile saved.');
    onSaved(updated);
  };

  const addStaff = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      setNewUser({ name: '', email: '', phone: '', password: '', role: 'staff' });
      setUsers(await apiFetch('/api/users'));
      setMsg('User added.');
    } catch (err) {
      setMsg(err.message);
    }
  };

  const downloadBackup = async () => {
    const auth = getStoredAuth();
    const res = await fetch('/api/data/backup', {
      headers: { Authorization: `Bearer ${auth?.accessToken}` }
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sundaram_shop_backup.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <Store className="w-5 h-5 text-emerald-400" />
            Shop Settings &amp; Staff Access (Owner Only)
          </div>
          <button onClick={onClose} className="p-1 hover:bg-white/10 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {msg && <div className="p-2.5 text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg">{msg}</div>}

          <form onSubmit={saveShop} className="space-y-3">
            <h4 className="font-bold text-slate-900 text-sm">Shop Profile (Printed on GST Invoices)</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <input required placeholder="Shop Name" className="px-3 py-2 border rounded-lg" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input placeholder="Owner Name" className="px-3 py-2 border rounded-lg" value={form.owner_name || ''} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} />
              <input placeholder="Phone" className="px-3 py-2 border rounded-lg" value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <input placeholder="GSTIN" className="px-3 py-2 border rounded-lg" value={form.gstin || ''} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
              <input placeholder="Address" className="sm:col-span-2 px-3 py-2 border rounded-lg" value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              <div className="sm:col-span-2 flex items-center gap-3">
                <label className="text-xs text-slate-600">
                  Shop Logo (for invoices):
                  <input
                    type="file"
                    accept="image/*"
                    className="block mt-1 text-xs"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const r = new FileReader();
                      r.onload = () => setForm({ ...form, logo: String(r.result) });
                      r.readAsDataURL(f);
                    }}
                  />
                </label>
                {form.logo && <img src={form.logo} alt="preview" className="w-12 h-12 rounded-lg object-cover border" />}
              </div>
            </div>
            <div className="flex justify-between items-center">
              <button type="button" onClick={downloadBackup} className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 border px-3 py-2 rounded-lg">
                <Download className="w-4 h-4" /> Full JSON Backup
              </button>
              <button type="submit" className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-semibold">
                Save Profile
              </button>
            </div>
          </form>

          <div className="border-t pt-4 space-y-3">
            <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-emerald-600" /> Staff &amp; Owner Accounts
            </h4>
            <div className="space-y-1.5 text-xs">
              {users.map((u) => (
                <div key={u.id} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border">
                  <div>
                    <span className="font-semibold text-slate-900">{u.name}</span> ({u.email})
                  </div>
                  <span className={`px-2 py-0.5 rounded uppercase font-bold ${u.role === 'owner' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                    {u.role}
                  </span>
                </div>
              ))}
            </div>
            <form onSubmit={addStaff} className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <input required placeholder="Name" className="px-2.5 py-2 border rounded-lg" value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} />
              <input required type="email" placeholder="Email" className="px-2.5 py-2 border rounded-lg" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} />
              <input required type="password" placeholder="Password" className="px-2.5 py-2 border rounded-lg" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
              <select className="px-2.5 py-2 border rounded-lg" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
                <option value="staff">Staff</option>
                <option value="owner">Owner</option>
              </select>
              <button type="submit" className="px-3 py-2 bg-slate-900 text-white rounded-lg font-semibold flex items-center justify-center gap-1">
                <UserPlus className="w-3.5 h-3.5" /> Add
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
