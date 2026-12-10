import { useEffect, useState } from 'react';
import {
  Plus,
  Cpu,
  ShieldCheck,
  XCircle,
  AlertTriangle,
  CheckCircle2,
  Upload,
  Sparkles,
  Clock,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { EmergencyRequest, IncidentAnalysis } from '../types/resq.ts';

interface EmergencyRequestsPageProps {
  canManage: boolean;
  canReport: boolean;
  canUpdateLifecycle: boolean;
  onRefreshGlobal: () => void;
}

const LIFECYCLE_STAGES = [
  'REPORTED',
  'VERIFIED',
  'PRIORITIZED',
  'ASSIGNED',
  'RESPONDING',
  'RESOLVED',
] as const;

export function EmergencyRequestsPage({
  canManage,
  canReport,
  canUpdateLifecycle,
  onRefreshGlobal,
}: EmergencyRequestsPageProps) {
  const [requests, setRequests] = useState<EmergencyRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approvalTarget, setApprovalTarget] = useState<EmergencyRequest | null>(null);
  const [riskAck, setRiskAck] = useState(false);
  const [aiPreview, setAiPreview] = useState<IncidentAnalysis | null>(null);
  const [analyzingDraft, setAnalyzingDraft] = useState(false);
  const [cardAnalysis, setCardAnalysis] = useState<Record<number, IncidentAnalysis>>({});
  const [lifecycleNotes, setLifecycleNotes] = useState<Record<number, string>>({});

  const [newReq, setNewReq] = useState({
    requesterName: '',
    organization: '',
    locationName: '',
    latitude: '13.02',
    longitude: '79.95',
    emergencyType: 'Flood',
    affectedPeople: '400',
    priority: 'High',
    notes: '',
    attachmentDataUrl: '' as string,
    items: [
      { itemName: 'Food Packets', category: 'Food Packets', quantityRequired: 300, unit: 'packets' },
      { itemName: 'Drinking Water Bottles', category: 'Drinking Water', quantityRequired: 600, unit: 'bottles' },
    ],
  });

  const loadRequests = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/requests');
      const json = (await res.json()) as { requests?: EmergencyRequest[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Failed to load requests');
      setRequests(json.requests ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch emergency requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRequests();
  }, []);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Only PNG, JPEG, or WebP evidence images are permitted.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Uploaded image must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setError(null);
      setNewReq((prev) => ({ ...prev, attachmentDataUrl: String(reader.result ?? '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeDraft = async () => {
    if (!newReq.locationName.trim() || !newReq.notes.trim()) {
      setError('Enter Location Name and Field Notes before running AI Triage Analysis.');
      return;
    }
    setAnalyzingDraft(true);
    setError(null);
    try {
      const res = await authFetch('/api/ai/analyze-incident', {
        method: 'POST',
        body: JSON.stringify({
          locationName: newReq.locationName,
          emergencyType: newReq.emergencyType,
          affectedPeople: Number(newReq.affectedPeople || 100),
          description: newReq.notes,
        }),
      });
      const j = (await res.json()) as { analysis?: IncidentAnalysis; error?: string };
      if (!res.ok || !j.analysis) throw new Error(j.error ?? 'AI analysis failed');
      setAiPreview(j.analysis);
      setNewReq((prev) => ({
        ...prev,
        priority: j.analysis!.severity,
        emergencyType: j.analysis!.classifiedType,
        items:
          j.analysis!.estimatedSupplies.length > 0
            ? j.analysis!.estimatedSupplies.map((s) => ({
                itemName: s.category,
                category: s.category,
                quantityRequired: s.quantity,
                unit: s.unit,
              }))
            : prev.items,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run AI triage analysis');
    } finally {
      setAnalyzingDraft(false);
    }
  };

  const handleAnalyzeCard = async (req: EmergencyRequest) => {
    setBusyId(req.id);
    setError(null);
    try {
      const res = await authFetch('/api/ai/analyze-incident', {
        method: 'POST',
        body: JSON.stringify({
          locationName: req.locationName,
          emergencyType: req.emergencyType,
          affectedPeople: req.affectedPeople,
          description: req.notes || `${req.emergencyType} affecting ${req.affectedPeople} residents.`,
        }),
      });
      const j = (await res.json()) as { analysis?: IncidentAnalysis; error?: string };
      if (!res.ok || !j.analysis) throw new Error(j.error ?? 'Incident AI analysis failed');
      setCardAnalysis((prev) => ({ ...prev, [req.id]: j.analysis! }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze incident');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setActionMsg(null);
    try {
      const res = await authFetch('/api/requests', {
        method: 'POST',
        body: JSON.stringify({
          ...newReq,
          latitude: Number(newReq.latitude),
          longitude: Number(newReq.longitude),
          affectedPeople: Number(newReq.affectedPeople),
          attachmentDataUrl: newReq.attachmentDataUrl || null,
        }),
      });
      const json = (await res.json()) as { error?: string; request?: EmergencyRequest };
      if (!res.ok) throw new Error(json.error ?? 'Failed to create request');
      setShowCreate(false);
      setAiPreview(null);
      setNewReq((prev) => ({ ...prev, notes: '', attachmentDataUrl: '' }));
      setActionMsg(
        `Created request ${json.request?.requestCode}. Incident logged at REPORTED lifecycle stage.`,
      );
      await loadRequests();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Creation failed');
    }
  };

  const handleLifecycleChange = async (reqId: number, stage: string) => {
    setBusyId(reqId);
    setError(null);
    try {
      const res = await authFetch(`/api/requests/${reqId}/lifecycle`, {
        method: 'POST',
        body: JSON.stringify({
          stage,
          note: lifecycleNotes[reqId] || `Stage updated to ${stage}`,
        }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? 'Lifecycle update failed');
      setLifecycleNotes((prev) => ({ ...prev, [reqId]: '' }));
      setActionMsg(`Incident lifecycle advanced to ${stage}.`);
      await loadRequests();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to advance lifecycle');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunSwarm = async (reqId: number) => {
    setBusyId(reqId);
    setError(null);
    setActionMsg(null);
    try {
      const res = await authFetch(`/api/requests/${reqId}/run-swarm`, {
        method: 'POST',
        body: JSON.stringify({ preferGemini: true }),
      });
      const json = (await res.json()) as {
        error?: string;
        result?: { deliveryCode: string; mode: string; summary: string };
      };
      if (!res.ok || !json.result) throw new Error(json.error ?? 'Swarm execution failed');
      setActionMsg(
        `Swarm (${json.result.mode}) generated plan ${json.result.deliveryCode}. Ready for command approval.`,
      );
      await loadRequests();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swarm error');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveDispatch = async () => {
    if (!approvalTarget) return;
    const planDelivery = approvalTarget.deliveries?.find(
      (d) => d.status === 'Awaiting Approval' || d.status === 'Planned',
    );
    setBusyId(approvalTarget.id);
    setError(null);
    try {
      const res = await authFetch(`/api/requests/${approvalTarget.id}/approve-dispatch`, {
        method: 'POST',
        body: JSON.stringify({
          deliveryId: planDelivery?.id,
          vehicleId: planDelivery?.vehicleId ?? undefined,
          riskAcknowledged: riskAck,
        }),
      });
      const json = (await res.json()) as { error?: string; delivery?: { deliveryCode: string } };
      if (!res.ok) throw new Error(json.error ?? 'Approval failed');
      setActionMsg(
        `Dispatch approved & inventory atomically locked for ${json.delivery?.deliveryCode}. Convoy is now In Transit.`,
      );
      setApprovalTarget(null);
      setRiskAck(false);
      await loadRequests();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch approval error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateStatus = async (id: number, status: string) => {
    await authFetch(`/api/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadRequests();
    onRefreshGlobal();
  };

  const handleUpdatePriority = async (id: number, priority: string) => {
    await authFetch(`/api/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ priority }),
    });
    await loadRequests();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Emergency Relief Request Queue</h2>
          <p className="text-xs text-slate-400 mt-1">
            Report field incidents with photo evidence, run AI triage &amp; supply swarms, track lifecycle progression, and authorize dispatches.
          </p>
        </div>
        {canReport && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreate ? 'Close Form' : 'New Emergency Request'}</span>
          </button>
        )}
      </div>

      {actionMsg && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showCreate && canReport && (
        <form onSubmit={handleCreate} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Submit Field Emergency Request</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              type="text"
              required
              placeholder="Requester Name"
              value={newReq.requesterName}
              onChange={(e) => setNewReq({ ...newReq, requesterName: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Organization / Agency"
              value={newReq.organization}
              onChange={(e) => setNewReq({ ...newReq, organization: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Disaster Location Name"
              value={newReq.locationName}
              onChange={(e) => setNewReq({ ...newReq, locationName: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <select
              value={newReq.emergencyType}
              onChange={(e) => setNewReq({ ...newReq, emergencyType: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="Flood">Flood</option>
              <option value="Cyclone">Cyclone</option>
              <option value="Earthquake">Earthquake</option>
              <option value="Landslide">Landslide</option>
              <option value="Heavy Rainfall">Heavy Rainfall</option>
            </select>
            <select
              value={newReq.priority}
              onChange={(e) => setNewReq({ ...newReq, priority: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
            <input
              type="number"
              min={1}
              required
              placeholder="Affected People"
              value={newReq.affectedPeople}
              onChange={(e) => setNewReq({ ...newReq, affectedPeople: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <textarea
              rows={3}
              placeholder="Field situation notes (water depth, stranded residents, blocked bridges)..."
              value={newReq.notes}
              onChange={(e) => setNewReq({ ...newReq, notes: e.target.value })}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <div className="bg-[#0B1120] border border-slate-700 rounded-md p-3 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  <span>Field Evidence Image (PNG/JPEG/WebP, max 2 MB)</span>
                </span>
                {newReq.attachmentDataUrl && (
                  <button
                    type="button"
                    onClick={() => setNewReq((prev) => ({ ...prev, attachmentDataUrl: '' }))}
                    className="text-red-400 hover:text-red-300 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImageUpload}
                className="text-xs text-slate-400"
              />
              {newReq.attachmentDataUrl && (
                <img
                  src={newReq.attachmentDataUrl}
                  alt="Field incident preview"
                  className="h-20 w-36 object-cover rounded border border-slate-700"
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={analyzingDraft}
              onClick={() => void handleAnalyzeDraft()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600/80 hover:bg-indigo-500 text-xs font-medium text-white cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{analyzingDraft ? 'Analyzing Field Report...' : 'AI Triage & Estimate Supplies'}</span>
            </button>
          </div>

          {aiPreview && (
            <div className="p-3 rounded bg-indigo-950/30 border border-indigo-800/60 text-xs text-indigo-100 space-y-1">
              <div className="font-semibold text-indigo-300">
                {aiPreview.mode} · Severity {aiPreview.severity} (Urgency {aiPreview.urgencyScore}/100)
              </div>
              <p>{aiPreview.executiveBriefing}</p>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">Required Supplies</span>
              <button
                type="button"
                onClick={() =>
                  setNewReq({
                    ...newReq,
                    items: [
                      ...newReq.items,
                      { itemName: 'First-Aid Kits', category: 'First-Aid Kits', quantityRequired: 50, unit: 'kits' },
                    ],
                  })
                }
                className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                + Add Supply Line
              </button>
            </div>
            {newReq.items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={item.itemName}
                  onChange={(e) => {
                    const copy = [...newReq.items];
                    copy[idx].itemName = e.target.value;
                    setNewReq({ ...newReq, items: copy });
                  }}
                  className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
                  placeholder="Product Name"
                />
                <select
                  value={item.category}
                  onChange={(e) => {
                    const copy = [...newReq.items];
                    copy[idx].category = e.target.value;
                    setNewReq({ ...newReq, items: copy });
                  }}
                  className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
                >
                  <option value="Food Packets">Food Packets</option>
                  <option value="Drinking Water">Drinking Water</option>
                  <option value="First-Aid Kits">First-Aid Kits</option>
                  <option value="Medicines">Medicines</option>
                  <option value="Blankets">Blankets</option>
                  <option value="Clothing">Clothing</option>
                  <option value="Emergency Equipment">Emergency Equipment</option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={item.quantityRequired}
                  onChange={(e) => {
                    const copy = [...newReq.items];
                    copy[idx].quantityRequired = Number(e.target.value);
                    setNewReq({ ...newReq, items: copy });
                  }}
                  className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
                />
                <input
                  type="text"
                  value={item.unit}
                  onChange={(e) => {
                    const copy = [...newReq.items];
                    copy[idx].unit = e.target.value;
                    setNewReq({ ...newReq, items: copy });
                  }}
                  className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
                  placeholder="unit"
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-md bg-slate-800 text-xs text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Submit Request
            </button>
          </div>
        </form>
      )}

      {/* Human Approval Modal */}
      {approvalTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-[#111827] border border-slate-700 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">
              Authorize Dispatch · {approvalTarget.requestCode}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {approvalTarget.orchestrationSummary ||
                'Confirm multi-warehouse supply reservation and vehicle dispatch.'}
            </p>
            <div className="p-3 rounded bg-[#0B1120] border border-slate-800 text-xs space-y-1.5">
              {(approvalTarget.deliveries?.[0]?.allocations ?? []).map((a, i) => (
                <div key={i} className="flex justify-between font-mono text-slate-300">
                  <span>
                    {a.warehouseCode} · {a.productName}
                  </span>
                  <span>{a.quantity} units</span>
                </div>
              ))}
            </div>
            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={riskAck}
                onChange={(e) => setRiskAck(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I acknowledge the Weather &amp; Route Risk assessment and authorize atomic inventory lock and vehicle dispatch.
              </span>
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setApprovalTarget(null);
                  setRiskAck(false);
                }}
                className="px-4 py-2 rounded-md bg-slate-800 text-xs text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!riskAck || busyId === approvalTarget.id}
                onClick={() => void handleApproveDispatch()}
                className="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
              >
                {busyId === approvalTarget.id ? 'Dispatching...' : 'Approve & Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Request Cards */}
      <div className="space-y-4">
        {loading ? (
          <div className="h-48 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
        ) : (
          requests.map((req) => {
            const awaitingApproval = req.deliveries?.find(
              (d) => d.status === 'Awaiting Approval' || d.status === 'Planned',
            );
            const isCritical = req.priority === 'Critical';
            const currentStage = req.lifecycleStage || 'REPORTED';
            const stageIdx = Math.max(0, LIFECYCLE_STAGES.indexOf(currentStage as (typeof LIFECYCLE_STAGES)[number]));
            const analysis = cardAnalysis[req.id];

            return (
              <div
                key={req.id}
                className={`bg-[#111827] border rounded-lg p-5 space-y-4 ${
                  isCritical ? 'border-red-800/70' : 'border-slate-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono text-slate-200">{req.requestCode}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          isCritical
                            ? 'text-red-400 font-semibold'
                            : req.priority === 'High'
                              ? 'text-amber-400 font-semibold'
                              : 'text-sky-400 font-semibold'
                        }
                      >
                        {req.priority} Priority
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-200">{req.status}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-sky-400">{currentStage}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{new Date(req.createdAt).toLocaleString()}</span>
                    </div>
                    <h3 className="text-base font-semibold text-white mt-1">
                      {req.locationName} — {req.emergencyType}
                    </h3>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Requested by {req.requesterName} ({req.organization}) ·{' '}
                      <span className="font-mono tabular-nums text-slate-200">
                        {req.affectedPeople.toLocaleString()} affected people
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAnalyzeCard(req)}
                      disabled={busyId === req.id}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-medium cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>AI Triage</span>
                    </button>

                    {canManage && (
                      <>
                        <select
                          value={req.priority}
                          onChange={(e) => void handleUpdatePriority(req.id, e.target.value)}
                          className="px-2.5 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-200"
                        >
                          <option value="Critical">Critical</option>
                          <option value="High">High</option>
                          <option value="Medium">Medium</option>
                          <option value="Low">Low</option>
                        </select>

                        {['Pending', 'Planned'].includes(req.status) && (
                          <button
                            type="button"
                            onClick={() => void handleRunSwarm(req.id)}
                            disabled={busyId === req.id}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
                          >
                            <Cpu className="w-3.5 h-3.5" />
                            <span>{busyId === req.id ? 'Analyzing...' : 'Run AI Swarm'}</span>
                          </button>
                        )}

                        {awaitingApproval && (
                          <button
                            type="button"
                            onClick={() => setApprovalTarget(req)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Approve &amp; Dispatch</span>
                          </button>
                        )}

                        {req.status === 'Pending' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateStatus(req.id, 'Rejected')}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-red-950/70 text-slate-300 hover:text-red-200 text-xs cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Incident Lifecycle Stepper */}
                <div className="bg-[#0B1120] border border-slate-800/80 rounded p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-300">Incident Lifecycle Stage</span>
                    {canUpdateLifecycle && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="Optional log note..."
                          value={lifecycleNotes[req.id] ?? ''}
                          onChange={(e) =>
                            setLifecycleNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          className="px-2 py-1 rounded bg-[#111827] border border-slate-700 text-[11px] text-slate-200 w-44"
                        />
                        {LIFECYCLE_STAGES.map((st, idx) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => void handleLifecycleChange(req.id, st)}
                            className={`px-2 py-1 rounded font-mono text-[10px] cursor-pointer ${
                              idx === stageIdx
                                ? 'bg-sky-600 text-white'
                                : idx < stageIdx
                                  ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60'
                                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {LIFECYCLE_STAGES.map((st, idx) => (
                      <div
                        key={st}
                        className={`h-1.5 rounded ${
                          idx < stageIdx
                            ? 'bg-emerald-500'
                            : idx === stageIdx
                              ? 'bg-sky-500'
                              : 'bg-slate-800'
                        }`}
                        title={st}
                      />
                    ))}
                  </div>
                </div>

                {req.attachmentDataUrl && (
                  <div className="flex items-start gap-3 bg-[#0B1120] border border-slate-800 rounded p-3">
                    <img
                      src={req.attachmentDataUrl}
                      alt={`Evidence for ${req.requestCode}`}
                      className="h-24 w-36 object-cover rounded border border-slate-700"
                    />
                    <div className="text-xs text-slate-400">
                      <div className="text-slate-200 font-medium">Field Image Attachment</div>
                      <p className="mt-1">{req.notes}</p>
                    </div>
                  </div>
                )}

                {analysis && (
                  <div className="bg-indigo-950/30 border border-indigo-800/60 rounded p-3 text-xs space-y-1.5">
                    <div className="font-semibold text-indigo-300">
                      {analysis.mode} Briefing · Urgency {analysis.urgencyScore}/100 · {analysis.severity}
                    </div>
                    <p className="text-slate-200">{analysis.executiveBriefing}</p>
                    <div className="text-slate-400">
                      Risks: {analysis.keyRisks.join(' · ')}
                    </div>
                  </div>
                )}

                {/* Required Supplies Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-slate-800/80 pt-3">
                  {(req.items ?? []).map((item) => (
                    <div key={item.id} className="bg-[#0B1120] border border-slate-800/80 rounded p-2.5 text-xs">
                      <div className="text-slate-300 font-medium truncate">{item.itemName}</div>
                      <div className="font-mono tabular-nums text-slate-400 mt-1">
                        Req: <span className="text-slate-100">{item.quantityRequired}</span> · Alloc:{' '}
                        <span className="text-emerald-400">{item.quantityAllocated}</span> {item.unit}
                      </div>
                    </div>
                  ))}
                </div>

                {req.orchestrationSummary && (
                  <div className="text-xs text-sky-200 bg-[#0B1120] border border-slate-800 rounded p-3">
                    <span className="text-sky-400 font-semibold">Swarm Recommendation: </span>
                    {req.orchestrationSummary}
                  </div>
                )}

                {(req.updates ?? []).length > 0 && (
                  <div className="border-t border-slate-800/80 pt-3 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                      <Clock className="w-3 h-3" />
                      <span>Timeline Log</span>
                    </div>
                    <div className="space-y-1">
                      {req.updates!.slice(-4).map((u) => (
                        <div key={u.id} className="text-[11px] text-slate-400 flex flex-wrap gap-2">
                          <span className="font-mono text-sky-400">{u.stage}</span>
                          <span className="text-slate-200">{u.note}</span>
                          <span className="font-mono text-slate-500">
                            ({u.authorRole} · {new Date(u.createdAt).toLocaleTimeString()})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
