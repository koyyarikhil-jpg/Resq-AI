import { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from 'recharts';
import { Play, ArrowRight, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AiAgent,
  AppNotification,
  AuditLog,
  Delivery,
  Disaster,
  EmergencyRequest,
  PageId,
} from '../types/resq.ts';

export interface DashboardPayload {
  kpis: {
    activeEmergencies: number;
    affectedLocations: number;
    totalAvailableSupply: number;
    activeVehicles: number;
    totalVehicles: number;
    pendingRequests: number;
    successfulDeliveries: number;
    activeAgents: number;
    totalAgents: number;
  };
  supplyByCategory: Array<{ category: string; available: number; reserved: number }>;
  priorityBreakdown: Array<{ priority: string; count: number }>;
  vehicleStatusBreakdown: Array<{ status: string; count: number }>;
  agents: AiAgent[];
  recentRequests: EmergencyRequest[];
  activeDeliveries: Delivery[];
  recentDisasters: Disaster[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
}

interface CommandDashboardProps {
  data: DashboardPayload | null;
  loading: boolean;
  onNavigate: (page: PageId) => void;
  onRefresh: () => void;
}

const PRIORITY_COLORS: Record<string, string> = {
  Critical: '#DC2626',
  High: '#D97706',
  Medium: '#3B82F6',
  Low: '#16A34A',
};

export function CommandDashboard({
  data,
  loading,
  onNavigate,
  onRefresh,
}: CommandDashboardProps) {
  const [simRunning, setSimRunning] = useState(false);
  const [simMessage, setSimMessage] = useState<string | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const handleRunFloodSimulation = async () => {
    setSimRunning(true);
    setSimMessage(null);
    setSimError(null);
    try {
      const res = await authFetch('/api/simulation/flood-scenario', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        error?: string;
        result?: {
          requestCode: string;
          deliveryCode: string;
          mode: string;
          summary: string;
        };
      };
      if (!res.ok || !json.result) {
        throw new Error(json.error ?? 'Simulation failed');
      }
      setSimMessage(
        `[Simulated Workflow · ${json.result.mode}] ${json.result.requestCode} -> Plan ${json.result.deliveryCode} ready for command approval.`,
      );
      onRefresh();
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Unable to start simulation');
    } finally {
      setSimRunning(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="h-24 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-8 bg-[#111827] border border-slate-800 rounded-lg text-sm text-slate-400">
        Operational telemetry unavailable. Refresh to reconnect.
      </div>
    );
  }

  const { kpis } = data;

  return (
    <div className="space-y-6">
      {/* Operational Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">
            National Emergency Operations &amp; Relief Swarm
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Live database telemetry across regional disasters, multi-warehouse reserves, fleet units, and 6 specialized AI agents.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Tactical Map
          </button>
          <button
            type="button"
            onClick={handleRunFloodSimulation}
            disabled={simRunning}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{simRunning ? 'Running 6-Agent Swarm...' : 'Run Flood Relief Simulation'}</span>
          </button>
        </div>
      </div>

      {simMessage && (
        <div className="flex items-center justify-between gap-4 p-4 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{simMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('requests')}
            className="text-emerald-300 hover:text-white font-medium whitespace-nowrap cursor-pointer"
          >
            Review &amp; Approve Dispatch →
          </button>
        </div>
      )}

      {simError && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{simError}</span>
        </div>
      )}

      {/* KPI Grid (All connected directly to PostgreSQL data) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {[
          {
            label: 'Active Emergencies',
            value: kpis.activeEmergencies,
            sub: 'Monitored zones',
            tone: kpis.activeEmergencies > 0 ? 'text-red-400' : 'text-slate-100',
            target: 'disasters' as PageId,
          },
          {
            label: 'Affected Locations',
            value: kpis.affectedLocations,
            sub: 'Mapped sectors',
            tone: 'text-amber-400',
            target: 'map' as PageId,
          },
          {
            label: 'Available Supply',
            value: kpis.totalAvailableSupply.toLocaleString(),
            sub: 'Unreserved units',
            tone: 'text-sky-400',
            target: 'inventory' as PageId,
          },
          {
            label: 'Active Vehicles',
            value: `${kpis.activeVehicles}/${kpis.totalVehicles}`,
            sub: 'Assigned / transit',
            tone: 'text-cyan-400',
            target: 'vehicles' as PageId,
          },
          {
            label: 'Pending Requests',
            value: kpis.pendingRequests,
            sub: 'Awaiting dispatch',
            tone: kpis.pendingRequests > 0 ? 'text-amber-400' : 'text-slate-100',
            target: 'requests' as PageId,
          },
          {
            label: 'Completed Deliveries',
            value: kpis.successfulDeliveries,
            sub: 'Verified drop-offs',
            tone: 'text-emerald-400',
            target: 'deliveries' as PageId,
          },
          {
            label: 'AI Swarm Agents',
            value: `${kpis.activeAgents}/${kpis.totalAgents}`,
            sub: 'Operational',
            tone: 'text-emerald-400',
            target: 'agents' as PageId,
          },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.target)}
            className="text-left bg-[#111827] hover:bg-[#162033] border border-slate-800 rounded-lg p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs text-slate-400 truncate">{card.label}</div>
            <div className={`text-2xl font-semibold font-mono tabular-nums mt-1.5 ${card.tone}`}>
              {card.value}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 truncate">{card.sub}</div>
          </button>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">Supply Availability by Category</h3>
              <p className="text-xs text-slate-400">Free unreserved vs. locked dispatch quantities</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Manage Stock →
            </button>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height={256}>
              <BarChart data={data.supplyByCategory} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="category" stroke="#94A3B8" fontSize={11} tickLine={false} />
                <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="available" name="Free Units" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                <Bar dataKey="reserved" name="Reserved" fill="#D97706" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">Emergency Priority Distribution</h3>
              <p className="text-xs text-slate-400">Active &amp; historical relief request tiers</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              All Requests →
            </button>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height={256}>
              <BarChart data={data.priorityBreakdown} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="priority" stroke="#94A3B8" fontSize={11} tickLine={false} />
                <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="count" name="Requests" radius={[3, 3, 0, 0]}>
                  {data.priorityBreakdown.map((entry) => (
                    <Cell
                      key={entry.priority}
                      fill={PRIORITY_COLORS[entry.priority] ?? '#3B82F6'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom 3-Column Operational Feed: Swarm Status, Recent Requests, Activity Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* AI Swarm Summary */}
        <div className="lg:col-span-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">AI Agent Swarm Status</h3>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Inspect Swarm →
            </button>
          </div>
          <div className="divide-y divide-slate-800/80">
            {data.agents.map((agent) => (
              <div key={agent.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-100">{agent.name}</span>
                  <span
                    className={
                      agent.status === 'Warning'
                        ? 'text-amber-400 font-medium'
                        : agent.status === 'Error'
                          ? 'text-red-400 font-medium'
                          : 'text-emerald-400 font-medium'
                    }
                  >
                    {agent.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">{agent.latestActivity}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Active Requests Queue */}
        <div className="lg:col-span-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">Emergency Requests</h3>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Triage Queue →
            </button>
          </div>
          <div className="divide-y divide-slate-800/80">
            {data.recentRequests.map((req) => (
              <div key={req.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-200">{req.requestCode}</span>
                  <span className="text-slate-400">
                    <span
                      className={
                        req.priority === 'Critical'
                          ? 'text-red-400 font-medium'
                          : req.priority === 'High'
                            ? 'text-amber-400 font-medium'
                            : 'text-sky-400 font-medium'
                      }
                    >
                      {req.priority}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{req.status}</span>
                  </span>
                </div>
                <div className="text-xs text-slate-300 mt-0.5 truncate">{req.locationName}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {req.emergencyType} · {req.affectedPeople.toLocaleString()} affected
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Feed & Audit Trail */}
        <div className="lg:col-span-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">Operational Activity Feed</h3>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              All Alerts →
            </button>
          </div>
          <div className="divide-y divide-slate-800/80">
            {data.notifications.slice(0, 5).map((n) => (
              <div key={n.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs">
                  <span
                    className={
                      n.severity === 'Critical'
                        ? 'text-red-400 font-medium'
                        : n.severity === 'Warning'
                          ? 'text-amber-400 font-medium'
                          : n.severity === 'Success'
                            ? 'text-emerald-400 font-medium'
                            : 'text-sky-400 font-medium'
                    }
                  >
                    {n.title}
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{n.message}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>Audit events recorded: {data.auditLogs.length}</span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="flex items-center gap-1 text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              <span>Reports</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
