import { useEffect, useState } from 'react';
import { Truck, Navigation, CheckCircle2, AlertTriangle, Plus, MapPin } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { Delivery, Vehicle, Warehouse } from '../types/resq.ts';

export function VehiclesPage({ canManage }: { canManage: boolean }) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    vehicleCode: '',
    vehicleType: 'Heavy Relief Truck',
    warehouseId: '',
    maxCapacityKg: '7500',
    driverName: '',
    driverPhone: '',
  });

  const loadData = async () => {
    const [vRes, wRes] = await Promise.all([authFetch('/api/vehicles'), authFetch('/api/warehouses')]);
    if (vRes.ok) {
      const j = (await vRes.json()) as { vehicles: Vehicle[] };
      setVehicles(j.vehicles);
    }
    if (wRes.ok) {
      const j = (await wRes.json()) as { warehouses: Warehouse[] };
      setWarehouses(j.warehouses);
      if (!form.warehouseId && j.warehouses.length > 0) {
        setForm((p) => ({ ...p, warehouseId: String(j.warehouses[0].id) }));
      }
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/vehicles', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        warehouseId: Number(form.warehouseId),
        maxCapacityKg: Number(form.maxCapacityKg),
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      await loadData();
    }
  };

  const handleStatusChange = async (id: number, status: string) => {
    await authFetch(`/api/vehicles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Fleet &amp; Vehicle Management</h2>
          <p className="text-xs text-slate-400 mt-1">
            Monitor carrier payload capacity, driver rosters, and Simulated GPS telemetry readiness.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAdd ? 'Close' : 'Register Vehicle'}</span>
          </button>
        )}
      </div>

      {showAdd && canManage && (
        <form onSubmit={handleAdd} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              type="text"
              required
              placeholder="Vehicle ID (e.g. RESQ-TRK-06)"
              value={form.vehicleCode}
              onChange={(e) => setForm({ ...form, vehicleCode: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <select
              value={form.vehicleType}
              onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="Heavy Relief Truck">Heavy Relief Truck</option>
              <option value="4x4 Amphibious Carrier">4x4 Amphibious Carrier</option>
              <option value="Refrigerated Medical Van">Refrigerated Medical Van</option>
              <option value="Cargo Pickup">Cargo Pickup</option>
            </select>
            <select
              value={form.warehouseId}
              onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.city}
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              placeholder="Max Capacity (kg)"
              value={form.maxCapacityKg}
              onChange={(e) => setForm({ ...form, maxCapacityKg: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Driver Name"
              value={form.driverName}
              onChange={(e) => setForm({ ...form, driverName: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              placeholder="Driver Phone"
              value={form.driverPhone}
              onChange={(e) => setForm({ ...form, driverPhone: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 text-xs font-medium text-white cursor-pointer">
              Add Vehicle
            </button>
          </div>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2.5 pr-4 font-medium">Vehicle ID</th>
              <th className="py-2.5 pr-4 font-medium">Type &amp; Capacity</th>
              <th className="py-2.5 pr-4 font-medium">Driver</th>
              <th className="py-2.5 pr-4 font-medium">Current Location</th>
              <th className="py-2.5 pr-4 font-medium">Telemetry</th>
              <th className="py-2.5 pr-4 font-medium">Status</th>
              {canManage && <th className="py-2.5 text-right font-medium">Set Status</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {vehicles.map((v) => (
              <tr key={v.id} className="hover:bg-slate-800/30">
                <td className="py-3 pr-4 font-mono font-medium text-white">
                  <div className="flex items-center gap-2">
                    <Truck className="w-3.5 h-3.5 text-sky-400" />
                    <span>{v.vehicleCode}</span>
                  </div>
                </td>
                <td className="py-3 pr-4 text-slate-300">
                  <div>{v.vehicleType}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {v.maxCapacityKg.toLocaleString()} kg max
                  </div>
                </td>
                <td className="py-3 pr-4 text-slate-300">
                  <div>{v.driver?.name ?? 'Unassigned'}</div>
                  <div className="text-[11px] font-mono text-slate-500">{v.driver?.phone ?? ''}</div>
                </td>
                <td className="py-3 pr-4 text-slate-300">
                  <div>{v.currentLocationName}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {v.currentLat.toFixed(3)}, {v.currentLng.toFixed(3)}
                  </div>
                </td>
                <td className="py-3 pr-4 text-amber-300 font-mono text-[11px]">
                  {v.gpsMode} GPS {v.etaMinutes > 0 ? `· ETA ${v.etaMinutes}m` : ''}
                </td>
                <td className="py-3 pr-4">
                  <span
                    className={
                      v.status === 'Available'
                        ? 'text-emerald-400 font-medium'
                        : v.status === 'In Transit'
                          ? 'text-cyan-400 font-medium'
                          : v.status === 'Maintenance'
                            ? 'text-slate-400 font-medium'
                            : 'text-amber-400 font-medium'
                    }
                  >
                    {v.status}
                  </span>
                </td>
                {canManage && (
                  <td className="py-3 text-right">
                    <select
                      value={v.status}
                      onChange={(e) => void handleStatusChange(v.id, e.target.value)}
                      className="px-2.5 py-1 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="Available">Available</option>
                      <option value="Assigned">Assigned</option>
                      <option value="In Transit">In Transit</option>
                      <option value="Delivered">Delivered</option>
                      <option value="Maintenance">Maintenance</option>
                    </select>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DeliveriesPage({
  canAdvance,
  onRefreshGlobal,
}: {
  canAdvance: boolean;
  onRefreshGlobal: () => void;
}) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [ticking, setTicking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadDeliveries = async () => {
    const res = await authFetch('/api/deliveries');
    if (res.ok) {
      const j = (await res.json()) as { deliveries: Delivery[] };
      setDeliveries(j.deliveries);
    }
  };

  useEffect(() => {
    void loadDeliveries();
  }, []);

  const handleTickGps = async () => {
    setTicking(true);
    setMsg(null);
    try {
      const res = await authFetch('/api/simulation/tick-gps', { method: 'POST' });
      const json = (await res.json()) as { updatedCount?: number };
      setMsg(
        `[Simulated GPS Tick] Advanced ${json.updatedCount ?? 0} active transit convoys along approved routes.`,
      );
      await loadDeliveries();
      onRefreshGlobal();
    } finally {
      setTicking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Live Delivery Tracking &amp; Reports</h2>
          <p className="text-xs text-slate-400 mt-1">
            Monitor active convoys using Simulated GPS telemetry (device integration ready) and audit completed drops.
          </p>
        </div>
        {canAdvance && (
          <button
            type="button"
            onClick={() => void handleTickGps()}
            disabled={ticking}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{ticking ? 'Advancing GPS...' : 'Advance Simulated GPS (+25%)'}</span>
          </button>
        )}
      </div>

      {msg && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-sky-950/40 border border-sky-800/60 text-xs text-sky-200">
          <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      <div className="space-y-4">
        {deliveries.map((d) => (
          <div key={d.id} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono text-white">{d.deliveryCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{d.request?.requestCode ?? 'REQ'}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      d.status === 'Delivered'
                        ? 'text-emerald-400 font-semibold'
                        : d.status === 'In Transit'
                          ? 'text-cyan-400 font-semibold'
                          : 'text-amber-400 font-semibold'
                    }
                  >
                    {d.status}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 font-mono">Simulated GPS</span>
                </div>
                <h3 className="text-base font-semibold text-white mt-1">
                  {d.request?.locationName ?? 'Relief Destination'}
                </h3>
              </div>

              <div className="text-right font-mono tabular-nums text-xs">
                <div className="text-slate-200">{d.vehicle?.vehicleCode ?? 'Pending Vehicle'}</div>
                <div className="text-slate-400">
                  {d.status === 'Delivered'
                    ? `Completed in ${d.actualDeliveryMinutes ?? d.estimatedEtaMinutes} min`
                    : `ETA ${d.estimatedEtaMinutes} min`}
                </div>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-400 mb-1 font-mono tabular-nums">
                <span>Route Progress</span>
                <span>{d.progressPct}%</span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    d.status === 'Delivered' ? 'bg-emerald-500' : 'bg-sky-500'
                  }`}
                  style={{ width: `${d.progressPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-[#0B1120] border border-slate-800 rounded p-3">
                <div className="text-slate-400 mb-1.5">Allocated Supplies</div>
                <div className="space-y-1 font-mono text-slate-200">
                  {(d.allocations ?? []).map((a, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span>
                        {a.warehouseCode} · {a.productName}
                      </span>
                      <span>{a.quantity}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="bg-[#0B1120] border border-slate-800 rounded p-3">
                <div className="text-slate-400 mb-1.5">Operational Report</div>
                <p className="text-slate-300 leading-relaxed">{d.reportSummary}</p>
                {d.approvedBy && (
                  <div className="text-[11px] text-slate-500 mt-2">Approved by: {d.approvedBy}</div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RouteOptimisationPage({ canApprove }: { canApprove: boolean }) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = async () => {
    const res = await authFetch('/api/deliveries');
    if (res.ok) {
      const j = (await res.json()) as { deliveries: Delivery[] };
      setDeliveries(j.deliveries);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSelectRoute = async (deliveryId: number, routeId: number) => {
    setMsg(null);
    const res = await authFetch(`/api/deliveries/${deliveryId}/select-route`, {
      method: 'POST',
      body: JSON.stringify({ routeId }),
    });
    if (res.ok) {
      setMsg('Updated recommended corridor. Final human dispatch approval remains enforced.');
      await loadData();
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <h2 className="text-lg font-semibold text-white">Intelligent Route Optimisation &amp; Risk Analysis</h2>
        <p className="text-xs text-slate-400 mt-1">
          Compares candidate corridors against weather squalls and flood hazards. Shortest distance alone is never automatically cleared without hazard risk review.
        </p>
      </div>

      {msg && (
        <div className="p-4 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200">
          {msg}
        </div>
      )}

      <div className="space-y-6">
        {deliveries
          .filter((d) => (d.routes ?? []).length > 0)
          .map((d) => (
            <div key={d.id} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono text-sky-400">
                    {d.deliveryCode} · {d.request?.requestCode}
                  </div>
                  <h3 className="text-base font-semibold text-white mt-0.5">
                    Corridors to {d.request?.locationName}
                  </h3>
                </div>
                <span className="text-xs text-slate-400">{d.status}</span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(d.routes ?? []).map((rt) => {
                  const hazards = JSON.parse(rt.hazardsJson || '[]') as string[];
                  const isHighRisk = rt.riskLevel === 'High' || rt.riskLevel === 'Critical';
                  return (
                    <div
                      key={rt.id}
                      className={`p-4 rounded-md border space-y-3 ${
                        rt.isRecommended
                          ? 'bg-[#0B1120] border-sky-500/70'
                          : 'bg-[#0B1120] border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-sky-400" />
                            <span>{rt.routeName}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1">
                            {rt.originName} → {rt.destinationName}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            isHighRisk ? 'text-red-400' : 'text-emerald-400'
                          }`}
                        >
                          {rt.riskLevel} Risk
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums border-y border-slate-800 py-2">
                        <div>
                          <div className="text-[11px] text-slate-500">Distance</div>
                          <div className="text-slate-100">{rt.distanceKm} km</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">ETA</div>
                          <div className="text-slate-100">{rt.estimatedMinutes} min</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Approval</div>
                          <div className={rt.isApproved ? 'text-emerald-400' : 'text-amber-400'}>
                            {rt.isApproved ? 'Approved' : rt.isRecommended ? 'Recommended' : 'Alternative'}
                          </div>
                        </div>
                      </div>

                      <div className="text-xs space-y-1">
                        <div className="text-slate-400">{rt.weatherRiskNotes}</div>
                        {hazards.length > 0 && (
                          <div className="flex items-start gap-1.5 text-amber-300">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{hazards.join(' · ')}</span>
                          </div>
                        )}
                      </div>

                      {canApprove && !rt.isApproved && !rt.isRecommended && (
                        <button
                          type="button"
                          onClick={() => void handleSelectRoute(d.id, rt.id)}
                          className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                        >
                          Select as Preferred Route
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
