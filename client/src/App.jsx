import React, { useEffect, useState } from 'react';
import AuthView from './components/AuthView';
import Navbar from './components/Navbar';
import Dashboard from './components/Dashboard';
import PosView from './components/PosView';
import InventoryView from './components/InventoryView';
import PurchasesView from './components/PurchasesView';
import CustomersView from './components/CustomersView';
import AlertsAiView from './components/AlertsAiView';
import SettingsModal from './components/SettingsModal';
import { apiFetch, flushSyncQueue, getStoredAuth, setStoredAuth } from './utils/api';
import { getSyncQueue } from './utils/offlineDb';

export default function App() {
  const [user, setUser] = useState(null);
  const [shop, setShop] = useState(null);
  const [booting, setBooting] = useState(true);
  const [activeTab, setActiveTab] = useState('pos');
  const [lang, setLang] = useState(() => localStorage.getItem('sundaram_lang') || 'en');
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [alerts, setAlerts] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem('sundaram_lang', lang);
  }, [lang]);

  const refreshQueueCount = async () => {
    const q = await getSyncQueue();
    setPendingSyncCount(q.length);
  };

  const refreshAll = async () => {
    try {
      const [prods, sls, purs, sups, custs, alrts] = await Promise.all([
        apiFetch('/api/products', {}, { cacheKey: 'products' }),
        apiFetch('/api/sales', {}, { cacheKey: 'sales' }),
        apiFetch('/api/purchases', {}, { cacheKey: 'purchases' }),
        apiFetch('/api/suppliers', {}, { cacheKey: 'suppliers' }),
        apiFetch('/api/customers', {}, { cacheKey: 'customers' }),
        apiFetch('/api/alerts', {}, { cacheKey: 'alerts' })
      ]);
      setProducts(prods);
      setSales(sls);
      setPurchases(purs);
      setSuppliers(sups);
      setCustomers(custs);
      setAlerts(alrts);
    } catch {
      // cached data already handled inside apiFetch when offline
    }
    await refreshQueueCount();
  };

  const handleSyncNow = async () => {
    const res = await flushSyncQueue();
    await refreshQueueCount();
    if (res.synced > 0) await refreshAll();
  };

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      handleSyncNow();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const stored = getStoredAuth();
    if (!stored?.accessToken) {
      setBooting(false);
      return;
    }
    apiFetch('/api/auth/me', {}, { cacheKey: 'auth_me' })
      .then((data) => {
        setUser(data.user);
        setShop(data.shop);
        return refreshAll();
      })
      .catch(() => {
        setStoredAuth(null);
      })
      .finally(() => setBooting(false));
  }, []);

  const handleAuthSuccess = async (data) => {
    setUser(data.user);
    setShop(data.shop);
    await refreshAll();
  };

  const handleLogout = async () => {
    const stored = getStoredAuth();
    if (stored?.refreshToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: stored.refreshToken })
      }).catch(() => {});
    }
    setStoredAuth(null);
    setUser(null);
    setShop(null);
  };

  if (booting) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500 font-semibold">Loading Sundaram Shop...</div>;
  }

  if (!user) {
    return <AuthView onAuthSuccess={handleAuthSuccess} />;
  }

  const alertCount =
    (alerts?.lowStock?.length || 0) +
    (alerts?.nearExpiry?.length || 0) +
    (alerts?.deadStock?.length || 0);

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        shop={shop}
        user={user}
        lang={lang}
        setLang={setLang}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        onSyncNow={handleSyncNow}
        alertCount={alertCount}
        onOpenSettings={() => setSettingsOpen(true)}
        onLogout={handleLogout}
      />

      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-5">
        {activeTab === 'pos' && (
          <PosView
            products={products}
            customers={customers}
            sales={sales}
            shop={shop}
            lang={lang}
            onRefreshAll={refreshAll}
          />
        )}
        {activeTab === 'dashboard' && <Dashboard shop={shop} lang={lang} />}
        {activeTab === 'inventory' && (
          <InventoryView
            products={products}
            shop={shop}
            user={user}
            lang={lang}
            onRefreshAll={refreshAll}
          />
        )}
        {activeTab === 'purchases' && (
          <PurchasesView
            suppliers={suppliers}
            purchases={purchases}
            products={products}
            shop={shop}
            user={user}
            lang={lang}
            onRefreshAll={refreshAll}
          />
        )}
        {activeTab === 'customers' && (
          <CustomersView
            customers={customers}
            shop={shop}
            lang={lang}
            onRefreshAll={refreshAll}
          />
        )}
        {activeTab === 'alerts' && <AlertsAiView mode="alerts" alerts={alerts} shop={shop} lang={lang} />}
        {activeTab === 'ai' && <AlertsAiView mode="ai" alerts={alerts} shop={shop} lang={lang} />}
      </main>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        shop={shop}
        onSaved={(updatedShop) => setShop(updatedShop)}
      />
    </div>
  );
}
