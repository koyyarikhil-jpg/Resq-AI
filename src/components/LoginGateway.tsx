import { useState } from 'react';
import { ShieldCheck, Radio, Truck, Cpu, LogIn, CheckCircle2, AlertCircle } from 'lucide-react';
import { signInWithGoogle, authFetch } from '../lib/firebase.ts';
import type { DbUser } from '../types/resq.ts';

interface LoginGatewayProps {
  currentUser: DbUser | null;
  onProfileUpdated: (user: DbUser) => void;
  onEnterCommand: () => void;
}

const ROLE_TIERS = [
  {
    role: 'Administrator',
    scope: 'Full system control, user & role governance, agent orchestration, and critical dispatch authorization.',
  },
  {
    role: 'Emergency Coordinator',
    scope: 'Disaster triage, emergency request management, AI swarm triggers, and dispatch approvals.',
  },
  {
    role: 'Warehouse Manager',
    scope: 'Regional depot inventory CRUD, stock reservation monitoring, and shortage replenishment.',
  },
  {
    role: 'Logistics Operator',
    scope: 'Fleet readiness, simulated or live GPS transit monitoring, and delivery completion.',
  },
];

export function LoginGateway({
  currentUser,
  onProfileUpdated,
  onEnterCommand,
}: LoginGatewayProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullName, setFullName] = useState(currentUser?.fullName ?? '');
  const [department, setDepartment] = useState(currentUser?.department ?? 'Operations Command');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);

  const handleGoogleLogin = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed or was cancelled.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setProfileSaved(false);
    setSavingProfile(true);
    try {
      const res = await authFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName, department }),
      });
      const data = (await res.json()) as { user?: DbUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? 'Failed to update profile');
      }
      onProfileUpdated(data.user);
      setProfileSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save registration details');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col justify-center px-6 py-12">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Briefing Panel */}
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-lg p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 text-sky-400 text-sm font-medium mb-4">
              <Radio className="w-4 h-4" />
              <span>Autonomous Disaster Logistics Platform</span>
            </div>
            <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-white mb-4">
              RESQ AI Command &amp; Relief Swarm
            </h1>
            <p className="text-slate-300 text-sm leading-relaxed mb-8">
              Coordinated multi-agent emergency operations platform linking live hazard telemetry,
              multi-warehouse supply allocation, fleet routing, and human-approved relief dispatch.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-800 pt-6">
              <div>
                <div className="flex items-center gap-2 text-sky-400 text-xs font-medium mb-1">
                  <Cpu className="w-3.5 h-3.5" />
                  <span>6-Agent Swarm</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Weather, Supply, Fleet, Route, Order &amp; Orchestrator agents.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-medium mb-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Atomic Allocation</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Transactional PostgreSQL stock locking prevents double-booking.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-amber-400 text-xs font-medium mb-1">
                  <Truck className="w-3.5 h-3.5" />
                  <span>Verified Dispatch</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Human risk sign-off required prior to convoy release.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-slate-800 pt-6">
            <h2 className="text-xs font-semibold text-slate-400 mb-3">
              Operational Role Tiers (RBAC)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ROLE_TIERS.map((tier) => (
                <div key={tier.role} className="bg-[#0B1120] border border-slate-800/80 rounded-md p-3">
                  <div className="text-xs font-semibold text-slate-100">{tier.role}</div>
                  <div className="text-xs text-slate-400 mt-1 leading-relaxed">{tier.scope}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Auth / Operator Registration Panel */}
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-lg p-8 flex flex-col justify-between">
          <div>
            <h2 className="text-xl font-semibold text-white mb-2">
              {currentUser ? 'Operator Session & Registration' : 'Command Operator Sign-In'}
            </h2>
            <p className="text-xs text-slate-400 mb-6 leading-relaxed">
              {currentUser
                ? 'Authenticated via Google Identity. Verify or update your operator registration details below.'
                : 'Authenticate with your authorized Google account to access the live operations center and PostgreSQL backend.'}
            </p>

            {error && (
              <div className="mb-4 flex items-start gap-2.5 p-3 rounded-md bg-red-950/50 border border-red-800/60 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {!currentUser ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={signingIn}
                  className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{signingIn ? 'Verifying Credentials...' : 'Sign in with Google'}</span>
                </button>
                <div className="text-xs text-slate-400 border-t border-slate-800 pt-4 leading-relaxed">
                  First operator to authenticate is automatically provisioned as{' '}
                  <span className="text-slate-200 font-medium">Administrator</span>. Subsequent
                  operators receive{' '}
                  <span className="text-slate-200 font-medium">Emergency Coordinator</span> access
                  and can be adjusted in User &amp; Role Management.
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="p-3 rounded-md bg-[#0B1120] border border-slate-800 text-xs space-y-1">
                  <div className="text-slate-400">
                    Signed in as <span className="text-slate-100 font-medium">{currentUser.email}</span>
                  </div>
                  <div className="text-slate-400">
                    Assigned Role <span className="text-sky-400 font-medium">· {currentUser.role}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Operator Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                    placeholder="Enter full name"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Unit / Department
                  </label>
                  <input
                    type="text"
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                    placeholder="e.g. Regional Disaster Response"
                  />
                </div>

                {profileSaved && (
                  <div className="flex items-center gap-2 text-xs text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Operator profile updated.</span>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors cursor-pointer"
                  >
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                  <button
                    type="button"
                    onClick={onEnterCommand}
                    className="flex-1 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors cursor-pointer"
                  >
                    Enter Command Centre
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 text-xs text-slate-500 flex items-center justify-between">
            <span>Protected by Firebase Token Verification</span>
            <span>PostgreSQL Cloud SQL</span>
          </div>
        </div>
      </div>
    </div>
  );
}
