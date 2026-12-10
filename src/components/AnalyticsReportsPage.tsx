import { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface AnalyticsData {
  summary: {
    totalRequests: number;
    completedDeliveries: number;
    avgDeliveryMinutes: number;
    supplyUtilizationPct: number;
    vehicleUtilizationPct: number;
  };
  warehouseDistribution: Array<{ name: string; fullName: string; available: number; reserved: number }>;
  requestTrend: Array<{ status: string; count: number }>;
  agentStats: Array<{ name: string; executions: number; avgLatencyMs: number; logsInPeriod: number }>;
}

const PIE_COLORS = ['#3B82F6', '#06B6D4', '#D97706', '#16A34A'];

export function AnalyticsReportsPage() {
  const [days, setDays] = useState('30');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadAnalytics = async (rangeDays: string) => {
    const res = await authFetch(`/api/analytics?days=${rangeDays}`);
    if (res.ok) {
      setData((await res.json()) as AnalyticsData);
    }
  };

  useEffect(() => {
    void loadAnalytics(days);
  }, [days]);

  const handleDownloadCsv = async () => {
    setExporting(true);
    try {
      const res = await authFetch('/api/reports/export.csv');
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resq-ai-report-${days}d.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  if (!data) {
    return <div className="h-64 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5 no-print">
        <div>
          <h2 className="text-lg font-semibold text-white">Analytics &amp; Operational Reports</h2>
          <p className="text-xs text-slate-400 mt-1">
            Response throughput, warehouse distribution, fleet utilization, and AI agent latency telemetry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
          >
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
            <option value="90">Last 90 Days</option>
          </select>
          <button
            type="button"
            onClick={() => void handleDownloadCsv()}
            disabled={exporting}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Save PDF</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Requests', value: data.summary.totalRequests },
          { label: 'Completed Deliveries', value: data.summary.completedDeliveries },
          { label: 'Avg Delivery Time', value: `${data.summary.avgDeliveryMinutes} min` },
          { label: 'Supply Utilization', value: `${data.summary.supplyUtilizationPct}%` },
          { label: 'Vehicle Utilization', value: `${data.summary.vehicleUtilizationPct}%` },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-[#111827] border border-slate-800 rounded-lg p-4">
            <div className="text-xs text-slate-400">{kpi.label}</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-white mt-1.5">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Warehouse Inventory Distribution</h3>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height={256}>
              <BarChart data={data.warehouseDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: '12px' }} />
                <Legend />
                <Bar dataKey="available" name="Available" fill="#3B82F6" />
                <Bar dataKey="reserved" name="Reserved" fill="#D97706" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-white mb-4">AI Agent Execution &amp; Latency (ms)</h3>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height={256}>
              <LineChart data={data.agentStats}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: '12px' }} />
                <Legend />
                <Line type="monotone" dataKey="executions" name="Executions" stroke="#06B6D4" strokeWidth={2} />
                <Line type="monotone" dataKey="avgLatencyMs" name="Avg Latency (ms)" stroke="#16A34A" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Emergency Request Lifecycle Breakdown</h3>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height={256}>
              <PieChart>
                <Pie
                  data={data.requestTrend}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={88}
                  paddingAngle={3}
                >
                  {data.requestTrend.map((entry, idx) => (
                    <Cell key={entry.status} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', fontSize: '12px' }} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Warehouse Utilization Summary</h3>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3 font-medium">Hub</th>
                <th className="py-2 pr-3 font-medium text-right">Available</th>
                <th className="py-2 text-right font-medium">Reserved</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.warehouseDistribution.map((w) => (
                <tr key={w.name}>
                  <td className="py-2.5 pr-3 text-slate-200">{w.fullName}</td>
                  <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-sky-400">
                    {w.available.toLocaleString()}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-amber-400">
                    {w.reserved.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
