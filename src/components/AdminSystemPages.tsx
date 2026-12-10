import { useEffect, useState } from 'react';
import { Bell, CheckCheck, Shield, Settings, AlertTriangle } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AppNotification, AppRole, AuditLog, DbUser } from '../types/resq.ts';

export function NotificationsPage({
  onReadUpdated,
  canBroadcast = false,
}: {
  onReadUpdated: () => void;
  canBroadcast?: boolean;
}) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [filterType, setFilterType] = useState('All');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<'Info' | 'Warning' | 'Critical'>('Warning');
  const [broadcastMsg, setBroadcastMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await authFetch('/api/notifications');
    if (res.ok) {
      const j = (await res.json()) as { notifications: AppNotification[] };
      setItems(j.notifications);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const markRead = async (id?: number) => {
    await authFetch('/api/notifications/mark-read', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    });
    await load();
    onReadUpdated();
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setBroadcastMsg(null);
    const res = await authFetch('/api/announcements', {
      method: 'POST',
      body: JSON.stringify({ title, message, severity }),
    });
    if (res.ok) {
      setTitle('');
      setMessage('');
      setBroadcastMsg('Announcement broadcasted live to connected operators.');
      await load();
      onReadUpdated();
    }
  };

  const visible = filterType === 'All' ? items : items.filter((i) => i.type === filterType);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Operational Notifications</h2>
          <p className="text-xs text-slate-400 mt-1">
            Real-time alerts across emergency requests, inventory shortages, route hazards, and deliveries.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
          >
            <option value="All">All Alert Types</option>
            <option value="Emergency">Emergency</option>
            <option value="Disaster">Disaster</option>
            <option value="Inventory">Inventory</option>
            <option value="Delivery">Delivery</option>
            <option value="Agent">AI Agent</option>
          </select>
          <button
            type="button"
            onClick={() => void markRead()}
            className="flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Mark All Read</span>
          </button>
        </div>
      </div>

      {canBroadcast && (
        <form onSubmit={handleBroadcast} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-3">
          <div className="text-sm font-semibold text-white">Broadcast Command Announcement</div>
          {broadcastMsg && <div className="text-xs text-emerald-400">{broadcastMsg}</div>}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Alert Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as 'Info' | 'Warning' | 'Critical')}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="Info">Info</option>
              <option value="Warning">Warning</option>
              <option value="Critical">Critical</option>
            </select>
            <input
              type="text"
              required
              placeholder="Operational directive for all active squads..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="md:col-span-2 px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Broadcast Alert
            </button>
          </div>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800 rounded-lg divide-y divide-slate-800">
        {visible.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No notifications recorded.</div>
        ) : (
          visible.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-70' : ''}`}>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <Bell className="w-3.5 h-3.5 text-sky-400" />
                  <span
                    className={
                      n.severity === 'Critical'
                        ? 'text-red-400 font-semibold'
                        : n.severity === 'Warning'
                          ? 'text-amber-400 font-semibold'
                          : n.severity === 'Success'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-sky-400 font-semibold'
                    }
                  >
                    {n.title}
                  </span>
                  <span className="text-slate-500">· {n.type}</span>
                </div>
                <p className="text-xs text-slate-300">{n.message}</p>
                <div className="text-[11px] font-mono text-slate-500">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => void markRead(n.id)}
                  className="text-xs text-sky-400 hover:text-sky-300 shrink-0 cursor-pointer"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface RoleRow {
  id: number;
  name: string;
  description: string;
  permissionsJson: string;
}

export function UsersRolesPage({ currentUser }: { currentUser: DbUser }) {
  const [usersList, setUsersList] = useState<DbUser[]>([]);
  const [rolesList, setRolesList] = useState<RoleRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = currentUser.role === 'Administrator';

  const load = async () => {
    setError(null);
    const rRes = await authFetch('/api/roles');
    if (rRes.ok) {
      const j = (await rRes.json()) as { roles: RoleRow[] };
      setRolesList(j.roles);
    }
    if (isAdmin) {
      const uRes = await authFetch('/api/users');
      if (uRes.ok) {
        const j = (await uRes.json()) as { users: DbUser[] };
        setUsersList(j.users);
      } else {
        const j = (await uRes.json()) as { error?: string };
        setError(j.error ?? 'Failed to load operator accounts');
      }
    }
  };

  useEffect(() => {
    void load();
  }, [currentUser.role]);

  const handleRoleUpdate = async (userId: number, role: AppRole) => {
    const res = await authFetch(`/api/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const j = (await res.json()) as { error?: string };
      setError(j.error ?? 'Failed to update role');
      return;
    }
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <h2 className="text-lg font-semibold text-white">User &amp; Role Access Governance</h2>
        <p className="text-xs text-slate-400 mt-1">
          Server-enforced role-based access control across Administrator, Emergency Coordinator, Warehouse Manager, and Logistics Operator tiers.
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Role Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rolesList.map((r) => {
          const perms = JSON.parse(r.permissionsJson || '[]') as string[];
          return (
            <div key={r.id} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Shield className="w-4 h-4 text-sky-400" />
                <span>{r.name}</span>
              </div>
              <p className="text-xs text-slate-400">{r.description}</p>
              <div className="text-[11px] font-mono text-slate-300 pt-2 border-t border-slate-800">
                {perms.join(' · ')}
              </div>
            </div>
          );
        })}
      </div>

      {/* Operator Accounts Table (Admin Only) */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <h3 className="text-sm font-semibold text-white mb-4">Registered Command Operators</h3>
        {!isAdmin ? (
          <div className="text-xs text-slate-400">
            Your current role is <span className="text-sky-400 font-medium">{currentUser.role}</span>. Only Administrators can modify role assignments.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-4 font-medium">Operator</th>
                  <th className="py-2 pr-4 font-medium">Email</th>
                  <th className="py-2 pr-4 font-medium">Department</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Assigned Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-4 font-medium text-white">{u.fullName}</td>
                    <td className="py-2.5 pr-4 text-slate-300">{u.email}</td>
                    <td className="py-2.5 pr-4 text-slate-400">{u.department}</td>
                    <td className="py-2.5 pr-4 text-emerald-400">{u.status}</td>
                    <td className="py-2.5 text-right">
                      <select
                        value={u.role}
                        onChange={(e) => void handleRoleUpdate(u.id, e.target.value as AppRole)}
                        className="px-2.5 py-1 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
                      >
                        <option value="Administrator">Administrator</option>
                        <option value="Emergency Coordinator">Emergency Coordinator</option>
                        <option value="Warehouse Manager">Warehouse Manager</option>
                        <option value="Logistics Operator">Logistics Operator</option>
                        <option value="Rescue Personnel">Rescue Personnel</option>
                        <option value="Volunteer">Volunteer</option>
                        <option value="Regular User">Regular User</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function SystemSettingsPage() {
  const [status, setStatus] = useState<{
    weatherMode: string;
    aiMode: string;
    gpsMode: string;
    wsClients: number;
    warehousesOnline: number;
  } | null>(null);
  const [audit, setAudit] = useState<AuditLog[]>([]);

  useEffect(() => {
    void (async () => {
      const [sRes, aRes] = await Promise.all([
        authFetch('/api/system/status'),
        authFetch('/api/audit-logs'),
      ]);
      if (sRes.ok) setStatus((await sRes.json()) as typeof status);
      if (aRes.ok) {
        const j = (await aRes.json()) as { auditLogs: AuditLog[] };
        setAudit(j.auditLogs);
      }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div className="flex items-center gap-2 text-white">
          <Settings className="w-4 h-4 text-sky-400" />
          <h2 className="text-lg font-semibold">System Configuration &amp; Audit Trail</h2>
        </div>
        <p className="text-xs text-slate-400 mt-1">
          Environment-managed integrations, active simulation safeguards, and immutable operational audit logs.
        </p>
      </div>

      {status && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4">
            <div className="text-xs text-slate-400">Weather Integration</div>
            <div className="text-sm font-medium text-amber-300 mt-1">{status.weatherMode}</div>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4">
            <div className="text-xs text-slate-400">AI Orchestrator Engine</div>
            <div className="text-sm font-medium text-sky-300 mt-1">{status.aiMode}</div>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4">
            <div className="text-xs text-slate-400">Fleet Telemetry</div>
            <div className="text-sm font-medium text-emerald-300 mt-1">{status.gpsMode}</div>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4">
            <div className="text-xs text-slate-400">Active WebSocket Clients</div>
            <div className="text-sm font-mono font-medium text-white mt-1">{status.wsClients}</div>
          </div>
        </div>
      )}

      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 overflow-x-auto">
        <h3 className="text-sm font-semibold text-white mb-4">Operational Audit Trail</h3>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2 pr-4 font-medium">Action</th>
              <th className="py-2 pr-4 font-medium">Entity</th>
              <th className="py-2 pr-4 font-medium">Operator</th>
              <th className="py-2 pr-4 font-medium">Details</th>
              <th className="py-2 text-right font-medium">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {audit.map((a) => (
              <tr key={a.id}>
                <td className="py-2.5 pr-4 font-mono text-sky-400 whitespace-nowrap">{a.action}</td>
                <td className="py-2.5 pr-4 text-slate-200 whitespace-nowrap">
                  {a.entityType} · {a.entityId}
                </td>
                <td className="py-2.5 pr-4 text-slate-300 whitespace-nowrap">
                  {a.userEmail} ({a.userRole})
                </td>
                <td className="py-2.5 pr-4 text-slate-400">{a.details}</td>
                <td className="py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                  {new Date(a.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
