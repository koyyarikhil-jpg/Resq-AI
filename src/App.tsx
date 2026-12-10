import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  CloudLightning,
  Map as MapIcon,
  Cpu,
  ClipboardList,
  Package,
  Warehouse as WarehouseIcon,
  Truck,
  Navigation,
  Route,
  BarChart3,
  Bell,
  Users,
  Settings,
  UserCheck,
  Shield,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import { useWebSocket, type WsMessage } from './hooks/useWebSocket.ts';
import type { DbUser, PageId } from './types/resq.ts';
import { LoginGateway } from './components/LoginGateway.tsx';
import { CommandDashboard, type DashboardPayload } from './components/CommandDashboard.tsx';
import { DisasterMonitoring } from './components/DisasterMonitoring.tsx';
import { LiveOperationalMap } from './components/LiveOperationalMap.tsx';
import { AgentSwarmPage } from './components/AgentSwarmPage.tsx';
import { EmergencyRequestsPage } from './components/EmergencyRequestsPage.tsx';
import { RescueTeamsPage } from './components/RescueTeamsPage.tsx';
import { InventoryPage, WarehousesPage } from './components/InventoryWarehousesPage.tsx';
import {
  DeliveriesPage,
  RouteOptimisationPage,
  VehiclesPage,
} from './components/VehiclesDeliveriesRoutesPage.tsx';
import { AnalyticsReportsPage } from './components/AnalyticsReportsPage.tsx';
import {
  NotificationsPage,
  SystemSettingsPage,
  UsersRolesPage,
} from './components/AdminSystemPages.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';

interface NavItem {
  id: PageId;
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Command Centre', section: 'Operations', icon: LayoutDashboard },
  { id: 'disasters', label: 'Disaster Monitoring', section: 'Operations', icon: CloudLightning },
  { id: 'map', label: 'Interactive Live Map', section: 'Operations', icon: MapIcon },
  { id: 'agents', label: 'AI Agent Swarm', section: 'Intelligence', icon: Cpu },
  { id: 'requests', label: 'Emergency Requests', section: 'Operations', icon: ClipboardList },
  { id: 'rescue', label: 'Rescue & Shelters', section: 'Operations', icon: Shield },
  { id: 'inventory', label: 'Inventory Control', section: 'Supply Chain', icon: Package },
  { id: 'warehouses', label: 'Warehouses', section: 'Supply Chain', icon: WarehouseIcon },
  { id: 'vehicles', label: 'Fleet Vehicles', section: 'Logistics', icon: Truck },
  { id: 'deliveries', label: 'Delivery Tracking', section: 'Logistics', icon: Navigation },
  { id: 'routes', label: 'Route Optimisation', section: 'Logistics', icon: Route },
  { id: 'analytics', label: 'Analytics & Reports', section: 'Intelligence', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', section: 'Governance', icon: Bell },
  { id: 'users', label: 'Users & Roles', section: 'Governance', icon: Users },
  { id: 'settings', label: 'System Settings', section: 'Governance', icon: Settings },
  { id: 'account', label: 'Operator Account', section: 'Governance', icon: UserCheck },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseSignedIn, setFirebaseSignedIn] = useState(false);
  const [dbUser, setDbUser] = useState<DbUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dashboardData, setDashboardData] = useState<DashboardPayload | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [liveBanner, setLiveBanner] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const res = await authFetch('/api/dashboard');
      if (res.ok) {
        const json = (await res.json()) as DashboardPayload;
        setDashboardData(json);
      }
    } catch {
      // Handled via auth state
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setFirebaseSignedIn(false);
        setDbUser(null);
        setDashboardData(null);
        setAuthReady(true);
        return;
      }
      setFirebaseSignedIn(true);
      setAuthError(null);
      try {
        const res = await authFetch('/api/auth/me');
        const json = (await res.json()) as { user?: DbUser; error?: string };
        if (!res.ok || !json.user) {
          throw new Error(json.error ?? 'Failed to synchronize operator session');
        }
        setDbUser(json.user);
        setAuthReady(true);
        void loadDashboard();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Authentication sync error');
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadDashboard]);

  const handleWsEvent = useCallback(
    (msg: WsMessage) => {
      if (msg.event === 'ws:connected') return;
      if (
        [
          'agent:step',
          'swarm:completed',
          'disaster:created',
          'disaster:updated',
          'request:created',
          'request:updated',
          'incident:lifecycle',
          'rescue:updated',
          'delivery:dispatched',
          'gps:tick',
          'inventory:updated',
          'announcement',
        ].includes(msg.event)
      ) {
        if (msg.event === 'swarm:completed') {
          setLiveBanner('AI Swarm completed relief plan coordination.');
        } else if (msg.event === 'delivery:dispatched') {
          setLiveBanner('Relief convoy dispatched and inventory reserved.');
        } else if (msg.event === 'disaster:created') {
          setLiveBanner('New disaster alert logged in monitoring feed.');
        } else if (msg.event === 'announcement') {
          const payload = msg.payload as { title?: string; message?: string } | undefined;
          setLiveBanner(payload?.title ? `${payload.title}: ${payload.message ?? ''}` : 'Command announcement broadcasted.');
        } else if (msg.event === 'incident:lifecycle') {
          setLiveBanner('Incident lifecycle status updated.');
        } else if (msg.event === 'rescue:updated') {
          setLiveBanner('Rescue team / shelter operational status updated.');
        }
        void loadDashboard();
      }
    },
    [loadDashboard],
  );

  const { connected: wsConnected } = useWebSocket(Boolean(dbUser), handleWsEvent);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-300 flex items-center justify-center text-sm">
        Initializing RESQ AI Command Session...
      </div>
    );
  }

  if (!firebaseSignedIn || !dbUser) {
    return (
      <div>
        {authError && (
          <div className="bg-red-950/60 border-b border-red-800 px-6 py-3 text-xs text-red-200 text-center">
            {authError}
          </div>
        )}
        <LoginGateway
          currentUser={dbUser}
          onProfileUpdated={(u) => setDbUser(u)}
          onEnterCommand={() => setActivePage('dashboard')}
        />
      </div>
    );
  }

  const canManageOps = ['Administrator', 'Emergency Coordinator'].includes(dbUser.role);
  const canReportIncidents = [
    'Administrator',
    'Emergency Coordinator',
    'Volunteer',
    'Regular User',
  ].includes(dbUser.role);
  const canUpdateLifecycle = [
    'Administrator',
    'Emergency Coordinator',
    'Rescue Personnel',
  ].includes(dbUser.role);
  const canManageInventory = ['Administrator', 'Warehouse Manager'].includes(dbUser.role);
  const canManageFleet = ['Administrator', 'Logistics Operator', 'Emergency Coordinator'].includes(
    dbUser.role,
  );

  const unreadAlerts = (dashboardData?.notifications ?? []).filter((n) => !n.isRead).length;
  const activeNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];

  const handleSelectPage = (id: PageId) => {
    setActivePage(id);
    setMobileMenuOpen(false);
    setLiveBanner(null);
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0F172A] border-r border-slate-800/90 no-print">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <span className="font-display text-lg font-bold tracking-tight text-white">RESQ AI</span>
          <span
            className="text-[11px] font-mono text-slate-400"
            title={wsConnected ? 'WebSocket live sync connected' : 'Reconnecting live sync'}
          >
            {wsConnected ? 'Live' : 'Sync'}
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {['Operations', 'Supply Chain', 'Logistics', 'Intelligence', 'Governance'].map((sec) => {
            const items = NAV_ITEMS.filter((i) => i.section === sec);
            return (
              <div key={sec}>
                <div className="px-3 mb-1.5 text-[11px] font-semibold text-slate-500">{sec}</div>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activePage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectPage(item.id)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-sky-600/20 text-sky-300'
                            : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'notifications' && unreadAlerts > 0 && (
                          <span className="font-mono text-[11px] text-amber-400">{unreadAlerts}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs space-y-2">
          <div className="truncate font-medium text-slate-100">{dbUser.fullName}</div>
          <div className="text-[11px] text-sky-400 truncate">{dbUser.role}</div>
          <button
            type="button"
            onClick={() => void logOut()}
            className="w-full flex items-center gap-2 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-[#0F172A] border-r border-slate-800 flex flex-col z-10">
            <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="font-display text-lg font-bold text-white">RESQ AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectPage(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium ${
                      activePage === item.id
                        ? 'bg-sky-600/20 text-sky-300'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract) */}
        <header className="sticky top-0 z-30 bg-[#0B1120]/95 backdrop-blur border-b border-slate-800 px-4 lg:px-8 py-3.5 flex items-center justify-between gap-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded bg-slate-800 text-slate-200"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-400 truncate">
              <span>{activeNav.section}</span>
              <span aria-hidden="true"> / </span>
              <span className="text-slate-100 font-semibold">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs">
            <button
              type="button"
              onClick={() => handleSelectPage('notifications')}
              className="text-slate-300 hover:text-white whitespace-nowrap cursor-pointer"
            >
              Alerts ({unreadAlerts})
            </button>
            <button
              type="button"
              onClick={() => handleSelectPage('requests')}
              className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium whitespace-nowrap cursor-pointer"
            >
              Relief Queue
            </button>
          </div>
        </header>

        {liveBanner && (
          <div className="bg-sky-950/50 border-b border-sky-800/60 px-6 py-2 text-xs text-sky-200 flex items-center justify-between no-print">
            <span>{liveBanner}</span>
            <button
              type="button"
              onClick={() => setLiveBanner(null)}
              className="text-sky-400 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          <ErrorBoundary resetKey={activePage}>
            <AnimatePresence mode="wait">
              <motion.div
                key={activePage}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {activePage === 'dashboard' && (
                  <CommandDashboard
                    data={dashboardData}
                    loading={dashboardLoading}
                    onNavigate={handleSelectPage}
                    onRefresh={() => void loadDashboard()}
                  />
                )}
                {activePage === 'disasters' && (
                  <DisasterMonitoring
                    canManage={canManageOps}
                    onRefreshGlobal={() => void loadDashboard()}
                  />
                )}
                {activePage === 'map' && <LiveOperationalMap />}
                {activePage === 'agents' && (
                  <AgentSwarmPage
                    canRunSwarm={canManageOps}
                    onSwarmCompleted={() => void loadDashboard()}
                  />
                )}
                {activePage === 'requests' && (
                  <EmergencyRequestsPage
                    canManage={canManageOps}
                    canReport={canReportIncidents}
                    canUpdateLifecycle={canUpdateLifecycle}
                    onRefreshGlobal={() => void loadDashboard()}
                  />
                )}
                {activePage === 'rescue' && (
                  <RescueTeamsPage
                    userRole={dbUser.role}
                    onRefreshGlobal={() => void loadDashboard()}
                  />
                )}
                {activePage === 'inventory' && <InventoryPage canManage={canManageInventory} />}
                {activePage === 'warehouses' && <WarehousesPage canManage={canManageInventory} />}
                {activePage === 'vehicles' && <VehiclesPage canManage={canManageFleet} />}
                {activePage === 'deliveries' && (
                  <DeliveriesPage
                    canAdvance={canManageFleet}
                    onRefreshGlobal={() => void loadDashboard()}
                  />
                )}
                {activePage === 'routes' && <RouteOptimisationPage canApprove={canManageOps} />}
                {activePage === 'analytics' && <AnalyticsReportsPage />}
                {activePage === 'notifications' && (
                  <NotificationsPage
                    canBroadcast={canManageOps}
                    onReadUpdated={() => void loadDashboard()}
                  />
                )}
                {activePage === 'users' && <UsersRolesPage currentUser={dbUser} />}
                {activePage === 'settings' && <SystemSettingsPage />}
                {activePage === 'account' && (
                  <LoginGateway
                    currentUser={dbUser}
                    onProfileUpdated={(u) => setDbUser(u)}
                    onEnterCommand={() => handleSelectPage('dashboard')}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
