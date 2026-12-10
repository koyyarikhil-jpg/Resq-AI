import { useEffect, useState } from 'react';
import { Play, Cpu, ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AgentLog, AiAgent, EmergencyRequest } from '../types/resq.ts';

interface AgentSwarmPageProps {
  canRunSwarm: boolean;
  onSwarmCompleted: () => void;
}

export function AgentSwarmPage({ canRunSwarm, onSwarmCompleted }: AgentSwarmPageProps) {
  const [agents, setAgents] = useState<AiAgent[]>([]);
  const [logs, setLogs] = useState<AgentLog[]>([]);
  const [requests, setRequests] = useState<EmergencyRequest[]>([]);
  const [selectedRequestId, setSelectedRequestId] = useState<number | ''>('');
  const [selectedAgent, setSelectedAgent] = useState<AiAgent | null>(null);
  const [running, setRunning] = useState(false);
  const [runOutcome, setRunOutcome] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [agRes, reqRes] = await Promise.all([
        authFetch('/api/agents'),
        authFetch('/api/requests'),
      ]);
      if (agRes.ok) {
        const json = (await agRes.json()) as { agents: AiAgent[]; logs: AgentLog[] };
        setAgents(json.agents);
        setLogs(json.logs);
        if (!selectedAgent && json.agents.length > 0) {
          setSelectedAgent(json.agents[0]);
        }
      }
      if (reqRes.ok) {
        const json = (await reqRes.json()) as { requests: EmergencyRequest[] };
        setRequests(json.requests);
        if (selectedRequestId === '' && json.requests.length > 0) {
          const pending = json.requests.find((r) => ['Pending', 'Planned'].includes(r.status)) ?? json.requests[0];
          setSelectedRequestId(pending.id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI Swarm');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleRunSwarm = async () => {
    if (!selectedRequestId) return;
    setRunning(true);
    setRunOutcome(null);
    setError(null);
    try {
      const res = await authFetch(`/api/requests/${selectedRequestId}/run-swarm`, {
        method: 'POST',
        body: JSON.stringify({ preferGemini: true }),
      });
      const json = (await res.json()) as {
        error?: string;
        result?: {
          runId: string;
          mode: string;
          deliveryCode: string;
          summary: string;
        };
      };
      if (!res.ok || !json.result) {
        throw new Error(json.error ?? 'Agent orchestration failed');
      }
      setRunOutcome(
        `Run ${json.result.runId} completed (${json.result.mode}) -> ${json.result.deliveryCode}: ${json.result.summary}`,
      );
      await loadData();
      onSwarmCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swarm orchestration error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Orchestration Launch Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">AI Agent Swarm Orchestration</h2>
          <p className="text-xs text-slate-400 mt-1">
            Six specialized backend agents collaborate sequentially, feeding Weather, Supply, Fleet, Route, and Order triage into the Central Orchestrator.
          </p>
        </div>

        {canRunSwarm && (
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedRequestId}
              onChange={(e) => setSelectedRequestId(Number(e.target.value))}
              className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            >
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.requestCode} · {r.locationName} ({r.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleRunSwarm}
              disabled={running || !selectedRequestId}
              className="flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Executing Swarm...' : 'Execute Swarm Pipeline'}</span>
            </button>
          </div>
        )}
      </div>

      {runOutcome && (
        <div className="flex items-center gap-2.5 p-4 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{runOutcome}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Pipeline Collaboration Flow */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <h3 className="text-xs font-semibold text-slate-400 mb-4">
          Inter-Agent Collaboration Topology
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {agents.map((agent, idx) => (
            <button
              key={agent.id}
              type="button"
              onClick={() => setSelectedAgent(agent)}
              className={`text-left p-3.5 rounded-md border transition-colors cursor-pointer ${
                selectedAgent?.id === agent.id
                  ? 'bg-[#162033] border-sky-500'
                  : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-mono text-slate-400">0{idx + 1}</span>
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
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">{agent.name}</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1 truncate">{agent.roleTitle}</div>
              <div className="mt-2 pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>Runs: {agent.executionCount}</span>
                <span>{agent.avgLatencyMs} ms</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Selected Agent Inspector + Execution History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          {selectedAgent ? (
            <>
              <div>
                <div className="text-xs text-sky-400 font-medium">{selectedAgent.roleTitle}</div>
                <h3 className="text-base font-semibold text-white mt-0.5">{selectedAgent.name}</h3>
                <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                  {selectedAgent.responsibilities}
                </p>
              </div>
              <div className="border-t border-slate-800 pt-3">
                <div className="text-xs font-medium text-slate-400 mb-1">Latest Activity</div>
                <div className="text-xs text-slate-100">{selectedAgent.latestActivity}</div>
              </div>
              <div className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-3">
                <div>
                  <div className="text-[11px] font-medium text-slate-400 mb-1">Last Input Payload</div>
                  <pre className="p-2.5 rounded bg-[#0B1120] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto">
                    {JSON.stringify(JSON.parse(selectedAgent.lastInputJson || '{}'), null, 2)}
                  </pre>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-400 mb-1">Last Output Payload</div>
                  <pre className="p-2.5 rounded bg-[#0B1120] border border-slate-800 text-[11px] font-mono text-sky-300 overflow-x-auto">
                    {JSON.stringify(JSON.parse(selectedAgent.lastOutputJson || '{}'), null, 2)}
                  </pre>
                </div>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400">Select an agent above to inspect I/O telemetry.</div>
          )}
        </div>

        <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Agent Execution History</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3 font-medium">Run ID</th>
                  <th className="py-2 pr-3 font-medium">Agent</th>
                  <th className="py-2 pr-3 font-medium">Engine</th>
                  <th className="py-2 pr-3 font-medium">Output &amp; Recommendation</th>
                  <th className="py-2 text-right font-medium">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                      {log.orchestrationRunId}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-100 whitespace-nowrap">
                      {log.agentName}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400 whitespace-nowrap">
                      <span className={log.mode === 'Gemini AI' ? 'text-sky-400' : 'text-slate-300'}>
                        {log.mode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">
                      <div>{log.outputSummary}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                        <ArrowRight className="w-3 h-3 text-sky-400 shrink-0" />
                        <span>{log.recommendation}</span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {log.latencyMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
