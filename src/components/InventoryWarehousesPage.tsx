import { useEffect, useState } from 'react';
import { Plus, Trash2, AlertTriangle, PackagePlus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { InventoryItem, Warehouse } from '../types/resq.ts';

interface InventoryTx {
  id: number;
  inventoryId: number;
  transactionType: string;
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  performedBy: string;
  notes: string;
  createdAt: string;
}

export function InventoryPage({ canManage }: { canManage: boolean }) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [transactions, setTransactions] = useState<InventoryTx[]>([]);
  const [filterCat, setFilterCat] = useState('All');
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editQty, setEditQty] = useState<Record<number, string>>({});

  const [form, setForm] = useState({
    warehouseId: '',
    productName: '',
    category: 'Food Packets',
    availableQuantity: '250',
    minimumStockLevel: '100',
    unit: 'packets',
  });

  const loadData = async () => {
    try {
      const [invRes, whRes] = await Promise.all([
        authFetch('/api/inventory'),
        authFetch('/api/warehouses'),
      ]);
      if (invRes.ok) {
        const j = (await invRes.json()) as { inventory: InventoryItem[]; transactions: InventoryTx[] };
        setItems(j.inventory);
        setTransactions(j.transactions);
      }
      if (whRes.ok) {
        const j = (await whRes.json()) as { warehouses: Warehouse[] };
        setWarehouses(j.warehouses);
        if (!form.warehouseId && j.warehouses.length > 0) {
          setForm((prev) => ({ ...prev, warehouseId: String(j.warehouses[0].id) }));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inventory');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await authFetch('/api/inventory', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          warehouseId: Number(form.warehouseId),
          availableQuantity: Number(form.availableQuantity),
          minimumStockLevel: Number(form.minimumStockLevel),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Failed to add inventory');
      setShowAdd(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add inventory');
    }
  };

  const handleUpdateStock = async (item: InventoryItem) => {
    const val = Number(editQty[item.id] ?? item.availableQuantity);
    setError(null);
    const res = await authFetch(`/api/inventory/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ availableQuantity: val, notes: 'Warehouse operator restock/adjustment' }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error ?? 'Failed to update stock');
      return;
    }
    await loadData();
  };

  const handleDelete = async (id: number) => {
    setError(null);
    const res = await authFetch(`/api/inventory/${id}`, { method: 'DELETE' });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error ?? 'Cannot delete item');
      return;
    }
    await loadData();
  };

  const visibleItems = filterCat === 'All' ? items : items.filter((i) => i.category === filterCat);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Supply Chain Inventory</h2>
          <p className="text-xs text-slate-400 mt-1">
            Real-time warehouse stock levels, atomic dispatch reservations, and shortage monitoring.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
          >
            <option value="All">All Categories</option>
            <option value="Food Packets">Food Packets</option>
            <option value="Drinking Water">Drinking Water</option>
            <option value="Medicines">Medicines</option>
            <option value="First-Aid Kits">First-Aid Kits</option>
            <option value="Blankets">Blankets</option>
            <option value="Clothing">Clothing</option>
            <option value="Emergency Equipment">Emergency Equipment</option>
          </select>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              <span>{showAdd ? 'Close' : 'Add Stock SKU'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showAdd && canManage && (
        <form onSubmit={handleAdd} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Register New Inventory SKU</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <select
              value={form.warehouseId}
              onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.city}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Product Name"
              value={form.productName}
              onChange={(e) => setForm({ ...form, productName: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="Food Packets">Food Packets</option>
              <option value="Drinking Water">Drinking Water</option>
              <option value="Medicines">Medicines</option>
              <option value="First-Aid Kits">First-Aid Kits</option>
              <option value="Blankets">Blankets</option>
              <option value="Clothing">Clothing</option>
              <option value="Emergency Equipment">Emergency Equipment</option>
            </select>
            <input
              type="number"
              required
              min={0}
              placeholder="Quantity"
              value={form.availableQuantity}
              onChange={(e) => setForm({ ...form, availableQuantity: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
            <input
              type="number"
              required
              min={1}
              placeholder="Minimum Threshold"
              value={form.minimumStockLevel}
              onChange={(e) => setForm({ ...form, minimumStockLevel: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Unit (e.g. kits, bottles)"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-md bg-slate-800 text-xs text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Save SKU
            </button>
          </div>
        </form>
      )}

      {/* Inventory Table */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2.5 pr-4 font-medium">Product</th>
              <th className="py-2.5 pr-4 font-medium">Warehouse</th>
              <th className="py-2.5 pr-4 font-medium text-right">Total</th>
              <th className="py-2.5 pr-4 font-medium text-right">Reserved</th>
              <th className="py-2.5 pr-4 font-medium text-right">Free</th>
              <th className="py-2.5 pr-4 font-medium text-right">Min Level</th>
              <th className="py-2.5 pr-4 font-medium">Status</th>
              {canManage && <th className="py-2.5 text-right font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {visibleItems.map((item) => {
              const free = Math.max(0, item.availableQuantity - item.reservedQuantity);
              return (
                <tr key={item.id} className="hover:bg-slate-800/30">
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-100">{item.productName}</div>
                    <div className="text-[11px] text-slate-400">{item.category}</div>
                  </td>
                  <td className="py-3 pr-4 text-slate-300">
                    {item.warehouse?.code ?? 'WH'} · {item.warehouse?.city ?? ''}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-200">
                    {item.availableQuantity.toLocaleString()} {item.unit}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums text-amber-400">
                    {item.reservedQuantity.toLocaleString()}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums text-sky-400 font-semibold">
                    {free.toLocaleString()}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-400">
                    {item.minimumStockLevel.toLocaleString()}
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={
                        item.status === 'Adequate'
                          ? 'text-emerald-400 font-medium'
                          : item.status === 'Low Stock'
                            ? 'text-amber-400 font-medium'
                            : 'text-red-400 font-medium'
                      }
                    >
                      {item.status}
                    </span>
                  </td>
                  {canManage && (
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <input
                          type="number"
                          min={item.reservedQuantity}
                          value={editQty[item.id] ?? String(item.availableQuantity)}
                          onChange={(e) => setEditQty({ ...editQty, [item.id]: e.target.value })}
                          className="w-20 px-2 py-1 rounded bg-[#0B1120] border border-slate-700 text-xs font-mono text-right text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => void handleUpdateStock(item)}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        >
                          Update
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                          title="Remove SKU"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Transaction History */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <h3 className="text-sm font-semibold text-white mb-4">Inventory Transaction Ledger</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-4 font-medium">Type</th>
                <th className="py-2 pr-4 font-medium text-right">Delta</th>
                <th className="py-2 pr-4 font-medium text-right">New Balance</th>
                <th className="py-2 pr-4 font-medium">Actor</th>
                <th className="py-2 pr-4 font-medium">Notes</th>
                <th className="py-2 text-right font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {transactions.slice(0, 12).map((tx) => (
                <tr key={tx.id}>
                  <td className="py-2 pr-4 font-medium text-slate-200">{tx.transactionType}</td>
                  <td
                    className={`py-2 pr-4 text-right font-mono tabular-nums ${
                      tx.quantityDelta >= 0 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {tx.quantityDelta >= 0 ? `+${tx.quantityDelta}` : tx.quantityDelta}
                  </td>
                  <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-300">
                    {tx.newQty.toLocaleString()}
                  </td>
                  <td className="py-2 pr-4 text-slate-400">{tx.performedBy}</td>
                  <td className="py-2 pr-4 text-slate-300">{tx.notes}</td>
                  <td className="py-2 text-right font-mono text-slate-500 whitespace-nowrap">
                    {new Date(tx.createdAt).toLocaleString()}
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

export function WarehousesPage({ canManage }: { canManage: boolean }) {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    city: '',
    region: '',
    latitude: '12.95',
    longitude: '79.85',
    managerName: '',
    contactPhone: '',
    capacityUnits: '10000',
  });

  const loadWarehouses = async () => {
    const res = await authFetch('/api/warehouses');
    if (res.ok) {
      const json = (await res.json()) as { warehouses: Warehouse[] };
      setWarehouses(json.warehouses);
    }
  };

  useEffect(() => {
    void loadWarehouses();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/warehouses', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        capacityUnits: Number(form.capacityUnits),
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      await loadWarehouses();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Regional Relief Warehouses</h2>
          <p className="text-xs text-slate-400 mt-1">
            Strategic supply depots feeding the multi-warehouse AI allocation engine.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAdd ? 'Close' : 'Add Warehouse'}</span>
          </button>
        )}
      </div>

      {showAdd && canManage && (
        <form onSubmit={handleAdd} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              type="text"
              required
              placeholder="Code (e.g. WH-D)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Warehouse Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="City"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Region"
              value={form.region}
              onChange={(e) => setForm({ ...form, region: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Manager Name"
              value={form.managerName}
              onChange={(e) => setForm({ ...form, managerName: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="number"
              required
              placeholder="Capacity Units"
              value={form.capacityUnits}
              onChange={(e) => setForm({ ...form, capacityUnits: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 text-xs font-medium text-white cursor-pointer">
              Save Warehouse
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {warehouses.map((w) => {
          const utilPct = Math.min(100, Math.round(((w.totalUnits ?? 0) / w.capacityUnits) * 100));
          return (
            <div key={w.id} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-mono text-sky-400">{w.code}</span>
                  <span className="text-emerald-400">{w.status}</span>
                </div>
                <h3 className="text-base font-semibold text-white mt-1">{w.name}</h3>
                <div className="text-xs text-slate-400 mt-0.5">
                  {w.city} · {w.region}
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Capacity Utilization</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {(w.totalUnits ?? 0).toLocaleString()} / {w.capacityUnits.toLocaleString()} ({utilPct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-sky-500" style={{ width: `${utilPct}%` }} />
                </div>
              </div>

              <div className="border-t border-slate-800 pt-3 space-y-1.5 text-xs">
                <div className="text-slate-400">
                  Manager: <span className="text-slate-200">{w.managerName}</span>
                </div>
                <div className="text-slate-400 font-mono">
                  Coords: {w.latitude.toFixed(4)}, {w.longitude.toFixed(4)}
                </div>
                <div className="text-slate-400">
                  Active SKUs: <span className="font-mono text-slate-200">{w.skuCount ?? 0}</span> · Staged Vehicles:{' '}
                  <span className="font-mono text-slate-200">{w.assignedVehicles ?? 0}</span>
                </div>
              </div>

              <div className="border-t border-slate-800 pt-3 space-y-1">
                <div className="text-[11px] font-medium text-slate-400">Stocked Supplies</div>
                {(w.items ?? []).map((it) => (
                  <div key={it.id} className="flex justify-between text-xs text-slate-300">
                    <span>{it.productName}</span>
                    <span className="font-mono tabular-nums text-sky-300">
                      {it.availableQuantity - it.reservedQuantity} {it.unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
