import React from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Truck,
  BookOpen,
  Bell,
  Sparkles,
  Settings,
  LogOut,
  Wifi,
  WifiOff,
  RefreshCw,
  Languages,
  Store
} from 'lucide-react';
import { t } from '../utils/i18n';

export default function Navbar({
  activeTab,
  setActiveTab,
  shop,
  user,
  lang,
  setLang,
  isOnline,
  pendingSyncCount,
  onSyncNow,
  alertCount,
  onOpenSettings,
  onLogout
}) {
  const navItems = [
    { id: 'pos', label: t(lang, 'pos'), icon: ShoppingCart },
    { id: 'dashboard', label: t(lang, 'dashboard'), icon: LayoutDashboard },
    { id: 'inventory', label: t(lang, 'inventory'), icon: Package },
    { id: 'purchases', label: t(lang, 'purchases'), icon: Truck },
    { id: 'customers', label: t(lang, 'customers'), icon: BookOpen },
    { id: 'alerts', label: t(lang, 'alerts'), icon: Bell, badge: alertCount },
    { id: 'ai', label: t(lang, 'ai'), icon: Sparkles }
  ];

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm">
      <div className="max-w-7xl mx-auto px-3 sm:px-6">
        <div className="flex items-center justify-between h-14 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {shop?.logo ? (
              <img src={shop.logo} alt="logo" className="w-9 h-9 rounded-lg object-cover border border-slate-200" />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
            )}
            <div className="truncate">
              <div className="font-bold text-slate-900 text-sm sm:text-base truncate">{shop?.name || t(lang, 'appName')}</div>
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <span className="truncate">{user?.name}</span>
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase ${user?.role === 'owner' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                  {user?.role}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Online / Offline & Sync Queue Pill */}
            <button
              onClick={onSyncNow}
              title="Click to sync offline queue"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                isOnline
                  ? pendingSyncCount > 0
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isOnline ? t(lang, 'online') : t(lang, 'offline')}</span>
              {pendingSyncCount > 0 && (
                <span className="flex items-center gap-1 bg-amber-600 text-white px-1.5 rounded-full text-[10px]">
                  <RefreshCw className="w-2.5 h-2.5" />
                  {pendingSyncCount}
                </span>
              )}
            </button>

            {/* Hindi / English Toggle */}
            <button
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              <Languages className="w-3.5 h-3.5 text-emerald-600" />
              {lang === 'en' ? 'EN / हिं' : 'हिं / EN'}
            </button>

            {user?.role === 'owner' && (
              <button
                onClick={onOpenSettings}
                className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
                title={t(lang, 'settings')}
              >
                <Settings className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={onLogout}
              className="p-2 rounded-lg text-slate-600 hover:bg-rose-50 hover:text-rose-600"
              title={t(lang, 'logout')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto pb-1.5 no-scrollbar">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-bold ${active ? 'bg-white text-emerald-700' : 'bg-rose-500 text-white'}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
