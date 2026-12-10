import { useEffect, useState } from 'react';
import { Shield, Users, Home, Plus, Send, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AppRole,
  EmergencyRequest,
  RescueAssignment,
  RescueTeam,
  Shelter,
  Volunteer,
} from '../types/resq.ts';

interface RescueTeamsPageProps {
  userRole: AppRole;
  onRefreshGlobal: () => void;
}

export function RescueTeamsPage({ userRole, onRefreshGlobal }: RescueTeamsPageProps) {
  const [teams, setTeams] = useState<RescueTeam[]>([]);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [assignments, setAssignments] = useState<RescueAssignment[]>([]);
  const [requests, setRequests] = useState<EmergencyRequest[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showAddTeam, setShowAddTeam] = useState(false);
  const [showAddVol, setShowAddVol] = useState(false);
  const [showAddShelter, setShowAddShelter] = useState(false);

  const [teamForm, setTeamForm] = useState({
    teamCode: '',
    name: '',
    specialization: 'Flood Swift-Water',
    qualifications: '',
    memberCount: '6',
    baseRegion: '',
    contactPhone: '',
  });
  const [assignForm, setAssignForm] = useState({
    teamId: '',
    requestId: '',
    missionTitle: '',
    notes: '',
  });
  const [volForm, setVolForm] = useState({
    fullName: '',
    phone: '',
    skills: '',
    region: '',
    teamId: '',
  });
  const [shelterForm, setShelterForm] = useState({
    code: '',
    name: '',
    region: '',
    capacity: '300',
    facilities: 'Medical Bay · Drinking Water · Power Backup',
  });

  const canManageRescue = ['Administrator', 'Emergency Coordinator'].includes(userRole);
  const canUpdateFieldProgress = ['Administrator', 'Emergency Coordinator', 'Rescue Personnel'].includes(
    userRole,
  );
  const canManageShelters = [
    'Administrator',
    'Emergency Coordinator',
    'Volunteer',
    'Rescue Personnel',
  ].includes(userRole);
  const canRegisterVolunteer = ['Administrator', 'Emergency Coordinator', 'Volunteer'].includes(userRole);

  const loadData = async () => {
    setLoading(true);
    try {
      const [rRes, sRes] = await Promise.all([authFetch('/api/rescue'), authFetch('/api/shelters')]);
      const rJson = (await rRes.json()) as {
        teams?: RescueTeam[];
        volunteers?: Volunteer[];
        assignments?: RescueAssignment[];
        requests?: EmergencyRequest[];
        error?: string;
      };
      const sJson = (await sRes.json()) as { shelters?: Shelter[]; error?: string };
      if (!rRes.ok) throw new Error(rJson.error ?? 'Failed to load rescue units');
      if (!sRes.ok) throw new Error(sJson.error ?? 'Failed to load shelters');

      setTeams(rJson.teams ?? []);
      setVolunteers(rJson.volunteers ?? []);
      setAssignments(rJson.assignments ?? []);
      setRequests(rJson.requests ?? []);
      setShelters(sJson.shelters ?? []);

      if (!assignForm.teamId && (rJson.teams ?? []).length > 0) {
        const avail = rJson.teams!.find((t) => t.status === 'Available') ?? rJson.teams![0];
        setAssignForm((prev) => ({ ...prev, teamId: String(avail.id) }));
      }
      if (!assignForm.requestId && (rJson.requests ?? []).length > 0) {
        setAssignForm((prev) => ({ ...prev, requestId: String(rJson.requests![0].id) }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load rescue & shelter data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await authFetch('/api/rescue/teams', {
      method: 'POST',
      body: JSON.stringify({ ...teamForm, memberCount: Number(teamForm.memberCount) }),
    });
    const j = (await res.json()) as { error?: string; team?: RescueTeam };
    if (!res.ok) {
      setError(j.error ?? 'Failed to register team');
      return;
    }
    setNotice(`Registered rescue squad ${j.team?.teamCode}.`);
    setShowAddTeam(false);
    setTeamForm({
      teamCode: '',
      name: '',
      specialization: 'Flood Swift-Water',
      qualifications: '',
      memberCount: '6',
      baseRegion: '',
      contactPhone: '',
    });
    await loadData();
    onRefreshGlobal();
  };

  const handleAssignTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await authFetch('/api/rescue/assign', {
      method: 'POST',
      body: JSON.stringify({
        teamId: Number(assignForm.teamId),
        requestId: Number(assignForm.requestId),
        missionTitle: assignForm.missionTitle,
        notes: assignForm.notes,
      }),
    });
    const j = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(j.error ?? 'Failed to assign rescue squad');
      return;
    }
    setNotice('Rescue squad assigned and incident lifecycle updated.');
    setAssignForm((prev) => ({ ...prev, missionTitle: '', notes: '' }));
    await loadData();
    onRefreshGlobal();
  };

  const handleUpdateMission = async (assignmentId: number, taskProgress: string) => {
    setError(null);
    const res = await authFetch(`/api/rescue/assignments/${assignmentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ taskProgress }),
    });
    if (!res.ok) {
      const j = (await res.json()) as { error?: string };
      setError(j.error ?? 'Failed to update mission progress');
      return;
    }
    setNotice(`Mission status updated to ${taskProgress}.`);
    await loadData();
    onRefreshGlobal();
  };

  const handleCreateVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch('/api/rescue/volunteers', {
      method: 'POST',
      body: JSON.stringify({
        ...volForm,
        teamId: volForm.teamId ? Number(volForm.teamId) : null,
      }),
    });
    const j = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(j.error ?? 'Failed to register volunteer');
      return;
    }
    setNotice('Volunteer added to active roster.');
    setShowAddVol(false);
    setVolForm({ fullName: '', phone: '', skills: '', region: '', teamId: '' });
    await loadData();
  };

  const handleCreateShelter = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch('/api/shelters', {
      method: 'POST',
      body: JSON.stringify({
        ...shelterForm,
        capacity: Number(shelterForm.capacity),
      }),
    });
    const j = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(j.error ?? 'Failed to create shelter');
      return;
    }
    setNotice('Emergency shelter registered.');
    setShowAddShelter(false);
    setShelterForm({
      code: '',
      name: '',
      region: '',
      capacity: '300',
      facilities: 'Medical Bay · Drinking Water · Power Backup',
    });
    await loadData();
    onRefreshGlobal();
  };

  const handleUpdateShelterOccupied = async (shelter: Shelter, delta: number) => {
    const nextOcc = Math.max(0, Math.min(shelter.capacity, shelter.occupied + delta));
    const res = await authFetch(`/api/shelters/${shelter.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ occupied: nextOcc }),
    });
    if (!res.ok) {
      const j = (await res.json()) as { error?: string };
      setError(j.error ?? 'Failed to update shelter occupancy');
      return;
    }
    await loadData();
    onRefreshGlobal();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Rescue Teams, Volunteers &amp; Shelters</h2>
          <p className="text-xs text-slate-400 mt-1">
            Coordinate field search &amp; rescue squads, track live mission progress, manage volunteers, and monitor shelter capacity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageRescue && (
            <button
              type="button"
              onClick={() => setShowAddTeam((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Rescue Team</span>
            </button>
          )}
          {canManageRescue && (
            <button
              type="button"
              onClick={() => setShowAddShelter((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Add Shelter</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showAddTeam && canManageRescue && (
        <form onSubmit={handleCreateTeam} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Register Rescue Squad</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Team Code (e.g. SQD-DELTA)"
              value={teamForm.teamCode}
              onChange={(e) => setTeamForm({ ...teamForm, teamCode: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Squad Name"
              value={teamForm.name}
              onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <select
              value={teamForm.specialization}
              onChange={(e) => setTeamForm({ ...teamForm, specialization: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="Flood Swift-Water">Flood Swift-Water</option>
              <option value="Urban Search & Rescue">Urban Search &amp; Rescue</option>
              <option value="Medical Trauma">Medical Trauma</option>
              <option value="Evacuation Logistics">Evacuation Logistics</option>
            </select>
            <input
              type="text"
              placeholder="Qualifications / Certifications"
              value={teamForm.qualifications}
              onChange={(e) => setTeamForm({ ...teamForm, qualifications: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Base Region"
              value={teamForm.baseRegion}
              onChange={(e) => setTeamForm({ ...teamForm, baseRegion: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="number"
              min={2}
              placeholder="Member Count"
              value={teamForm.memberCount}
              onChange={(e) => setTeamForm({ ...teamForm, memberCount: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddTeam(false)}
              className="px-3 py-1.5 rounded bg-slate-800 text-xs text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Save Team
            </button>
          </div>
        </form>
      )}

      {showAddShelter && canManageRescue && (
        <form onSubmit={handleCreateShelter} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Add Emergency Shelter</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Code (e.g. SHL-VLR-04)"
              value={shelterForm.code}
              onChange={(e) => setShelterForm({ ...shelterForm, code: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Shelter Name"
              value={shelterForm.name}
              onChange={(e) => setShelterForm({ ...shelterForm, name: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Region"
              value={shelterForm.region}
              onChange={(e) => setShelterForm({ ...shelterForm, region: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="number"
              min={20}
              required
              placeholder="Capacity"
              value={shelterForm.capacity}
              onChange={(e) => setShelterForm({ ...shelterForm, capacity: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddShelter(false)}
              className="px-3 py-1.5 rounded bg-slate-800 text-xs text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Create Shelter
            </button>
          </div>
        </form>
      )}

      {/* Rescue Assignment Dispatch Panel */}
      {canManageRescue && (
        <form onSubmit={handleAssignTeam} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Send className="w-4 h-4 text-sky-400" />
            <span>Assign Rescue Team to Incident</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={assignForm.teamId}
              onChange={(e) => setAssignForm({ ...assignForm, teamId: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.teamCode} · {t.name} ({t.status})
                </option>
              ))}
            </select>
            <select
              value={assignForm.requestId}
              onChange={(e) => setAssignForm({ ...assignForm, requestId: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.requestCode} · {r.locationName}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Mission Objective (e.g. Boat Extraction)"
              value={assignForm.missionTitle}
              onChange={(e) => setAssignForm({ ...assignForm, missionTitle: e.target.value })}
              className="px-3 py-2 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white cursor-pointer"
            >
              Dispatch Rescue Squad
            </button>
          </div>
        </form>
      )}

      {/* Active Rescue Squads */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-3 h-32 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
        ) : (
          teams.map((t) => (
            <div key={t.id} className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-sky-400">{t.teamCode}</span>
                <span
                  className={
                    t.status === 'Available'
                      ? 'text-emerald-400 font-semibold'
                      : 'text-amber-400 font-semibold'
                  }
                >
                  {t.status}
                </span>
              </div>
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-sky-400 shrink-0" />
                <span>{t.name}</span>
              </div>
              <div className="text-xs text-slate-300">{t.specialization} · {t.memberCount} personnel</div>
              <div className="text-[11px] text-slate-400">{t.qualifications}</div>
              <div className="text-[11px] font-mono text-slate-500 pt-2 border-t border-slate-800 flex justify-between">
                <span>{t.baseRegion}</span>
                <span>{t.contactPhone}</span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Field Assignments */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <h3 className="text-sm font-semibold text-white">Active Field Rescue Missions</h3>
        <div className="space-y-3">
          {assignments.length === 0 ? (
            <div className="text-xs text-slate-400">No rescue missions assigned yet.</div>
          ) : (
            assignments.map((a) => (
              <div
                key={a.id}
                className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-xs text-slate-400 font-mono">
                    {a.team?.teamCode ?? 'TEAM'} → {a.request?.requestCode ?? 'INCIDENT'} · {a.taskProgress} ({a.progressPct}%)
                  </div>
                  <div className="text-sm font-semibold text-white">{a.missionTitle}</div>
                  <div className="text-xs text-slate-400">{a.request?.locationName} — {a.notes || 'Field unit deployed.'}</div>
                </div>
                {canUpdateFieldProgress && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(['Assigned', 'En Route', 'On Site', 'Completed'] as const).map((stage) => (
                      <button
                        key={stage}
                        type="button"
                        onClick={() => void handleUpdateMission(a.id, stage)}
                        className={`px-2.5 py-1.5 rounded text-xs font-medium cursor-pointer ${
                          a.taskProgress === stage
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        }`}
                      >
                        {stage}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Shelters & Occupancy */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Emergency Shelters &amp; Camp Capacity</h3>
          <span className="text-xs font-mono text-slate-400">{shelters.length} active facilities</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {shelters.map((sh) => {
            const pct = sh.capacity > 0 ? Math.round((sh.occupied / sh.capacity) * 100) : 0;
            return (
              <div key={sh.id} className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-sky-400">{sh.code}</span>
                  <span
                    className={
                      sh.status === 'Full'
                        ? 'text-red-400 font-semibold'
                        : sh.status === 'Near Capacity'
                          ? 'text-amber-400 font-semibold'
                          : 'text-emerald-400 font-semibold'
                    }
                  >
                    {sh.status}
                  </span>
                </div>
                <div className="text-sm font-semibold text-white">{sh.name}</div>
                <div className="text-[11px] text-slate-400">{sh.region} · {sh.facilities}</div>
                <div className="w-full h-2 rounded bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-300">
                  <span>
                    {sh.occupied} / {sh.capacity} ({pct}%)
                  </span>
                  {canManageShelters && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleUpdateShelterOccupied(sh, -25)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        -25
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUpdateShelterOccupied(sh, 25)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        +25
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Volunteer Corps */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Users className="w-4 h-4 text-sky-400" />
            <span>Registered Disaster Volunteers</span>
          </div>
          {canRegisterVolunteer && (
            <button
              type="button"
              onClick={() => setShowAddVol((v) => !v)}
              className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              {showAddVol ? 'Close Form' : '+ Register Volunteer'}
            </button>
          )}
        </div>

        {showAddVol && canRegisterVolunteer && (
          <form onSubmit={handleCreateVolunteer} className="grid grid-cols-1 md:grid-cols-5 gap-2 pb-3 border-b border-slate-800">
            <input
              type="text"
              required
              placeholder="Full Name"
              value={volForm.fullName}
              onChange={(e) => setVolForm({ ...volForm, fullName: e.target.value })}
              className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Skills (e.g. First Aid)"
              value={volForm.skills}
              onChange={(e) => setVolForm({ ...volForm, skills: e.target.value })}
              className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              placeholder="Region"
              value={volForm.region}
              onChange={(e) => setVolForm({ ...volForm, region: e.target.value })}
              className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
            <select
              value={volForm.teamId}
              onChange={(e) => setVolForm({ ...volForm, teamId: e.target.value })}
              className="px-3 py-1.5 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              <option value="">Unassigned Pool</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.teamCode}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              Add Volunteer
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-4 font-medium">Volunteer</th>
                <th className="py-2 pr-4 font-medium">Skills</th>
                <th className="py-2 pr-4 font-medium">Region</th>
                <th className="py-2 pr-4 font-medium">Assigned Squad</th>
                <th className="py-2 text-right font-medium">Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {volunteers.map((v) => (
                <tr key={v.id}>
                  <td className="py-2.5 pr-4 font-medium text-white">{v.fullName}</td>
                  <td className="py-2.5 pr-4 text-slate-300">{v.skills}</td>
                  <td className="py-2.5 pr-4 text-slate-400">{v.region}</td>
                  <td className="py-2.5 pr-4 font-mono text-sky-400">{v.team?.teamCode ?? 'Reserve Pool'}</td>
                  <td className="py-2.5 text-right text-emerald-400">{v.availability}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
