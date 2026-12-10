import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { CloudRain, Wind, Thermometer, Plus, RefreshCw, AlertTriangle } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { attachResilientDarkLayers } from '../lib/leafletHelpers.ts';
import type { Disaster } from '../types/resq.ts';

interface DisasterMonitoringProps {
  canManage: boolean;
  onRefreshGlobal: () => void;
}

const SEVERITY_STYLE: Record<string, string> = {
  Critical: 'text-red-400',
  High: 'text-amber-400',
  Moderate: 'text-sky-400',
  Low: 'text-emerald-400',
};

const SEVERITY_HEX: Record<string, string> = {
  Critical: '#DC2626',
  High: '#D97706',
  Moderate: '#3B82F6',
  Low: '#16A34A',
};

export function DisasterMonitoring({ canManage, onRefreshGlobal }: DisasterMonitoringProps) {
  const [disasters, setDisasters] = useState<Disaster[]>([]);
  const [weatherMode, setWeatherMode] = useState<'live_api' | 'simulation'>('simulation');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterType, setFilterType] = useState('All');
  const [filterSeverity, setFilterSeverity] = useState('All');
  const [searchRegion, setSearchRegion] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);

  const [formState, setFormState] = useState({
    title: '',
    type: 'Flood',
    severity: 'High',
    region: '',
    locationName: '',
    latitude: '13.04',
    longitude: '80.12',
    affectedPopulation: '600',
    description: '',
  });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const loadDisasters = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterType !== 'All') params.set('type', filterType);
      if (filterSeverity !== 'All') params.set('severity', filterSeverity);
      if (searchRegion.trim()) params.set('region', searchRegion.trim());

      const res = await authFetch(`/api/disasters?${params.toString()}`);
      const json = (await res.json()) as {
        disasters?: Disaster[];
        weatherIntegrationMode?: 'live_api' | 'simulation';
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? 'Failed to load disaster monitoring');
      setDisasters(json.disasters ?? []);
      setWeatherMode(json.weatherIntegrationMode ?? 'simulation');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load disaster telemetry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDisasters();
  }, [filterType, filterSeverity]);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;
    const map = L.map(container, {
      center: [12.75, 79.65],
      zoom: 7,
      zoomControl: true,
    });
    const cleanupLayers = attachResilientDarkLayers(map, container);
    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    return () => {
      cleanupLayers();
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    for (const d of disasters) {
      const color = SEVERITY_HEX[d.severity] ?? '#3B82F6';
      L.circle([d.latitude, d.longitude], {
        radius: d.severity === 'Critical' ? 22000 : d.severity === 'High' ? 16000 : 11000,
        color,
        fillColor: color,
        fillOpacity: 0.18,
        weight: 1.5,
      })
        .bindPopup(
          `<div style="font-size:12px;"><strong>${d.title}</strong><br/>${d.type} · ${d.severity}<br/>Rain: ${d.weatherRainfallMm} mm/h · Wind: ${d.weatherWindKmh} km/h</div>`,
        )
        .addTo(group);

      L.circleMarker([d.latitude, d.longitude], {
        radius: 6,
        color: '#FFFFFF',
        weight: 1.5,
        fillColor: color,
        fillOpacity: 1,
      }).addTo(group);
    }
  }, [disasters]);

  const handleCreateDisaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await authFetch('/api/disasters', {
        method: 'POST',
        body: JSON.stringify({
          ...formState,
          latitude: Number(formState.latitude),
          longitude: Number(formState.longitude),
          affectedPopulation: Number(formState.affectedPopulation),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Failed to issue disaster alert');
      setShowCreateForm(false);
      setFormState({
        title: '',
        type: 'Flood',
        severity: 'High',
        region: '',
        locationName: '',
        latitude: '13.04',
        longitude: '80.12',
        affectedPopulation: '600',
        description: '',
      });
      await loadDisasters();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create disaster alert');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshWeather = async (id: number) => {
    setRefreshingId(id);
    setError(null);
    try {
      const res = await authFetch(`/api/disasters/${id}/refresh-weather`, { method: 'POST' });
      const json = (await res.json()) as {
        error?: string;
        observation?: { warning?: string };
      };
      if (!res.ok) {
        throw new Error(json.error ?? 'Failed to refresh weather');
      }
      if (json.observation?.warning) {
        setError(json.observation.warning);
      }
      await loadDisasters();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh weather');
    } finally {
      setRefreshingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Weather Telemetry Source Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-white">Disaster &amp; Weather Monitoring</h2>
            <span
              className={`text-xs font-medium ${
                weatherMode === 'live_api' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {weatherMode === 'live_api'
                ? 'Live Weather API Active'
                : 'Weather Simulation Mode (No Live API Key Configured)'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {weatherMode === 'live_api'
              ? 'Atmospheric telemetry fetched from OpenWeather provider.'
              : 'Displaying simulated meteorological readings clearly labeled as Simulation Mode.'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreateForm ? 'Close Alert Form' : 'Issue Disaster Alert'}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Manual Disaster Alert Creation Form */}
      {showCreateForm && canManage && (
        <form
          onSubmit={handleCreateDisaster}
          className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-white">Create Manual Disaster Alert</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Alert Title</label>
              <input
                type="text"
                required
                value={formState.title}
                onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                placeholder="e.g. Palar River Flash Flood"
                className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Disaster Type</label>
              <select
                value={formState.type}
                onChange={(e) => setFormState({ ...formState, type: e.target.value })}
                className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
              >
                <option value="Flood">Flood</option>
                <option value="Earthquake">Earthquake</option>
                <option value="Cyclone">Cyclone</option>
                <option value="Landslide">Landslide</option>
                <option value="Heavy Rainfall">Heavy Rainfall</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Severity Level</label>
              <select
                value={formState.severity}
                onChange={(e) => setFormState({ ...formState, severity: e.target.value })}
                className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
              >
                <option value="Low">Low</option>
                <option value="Moderate">Moderate</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Region / District</label>
              <input
                type="text"
                required
                value={formState.region}
                onChange={(e) => setFormState({ ...formState, region: e.target.value })}
                placeholder="e.g. Chengalpattu Basin"
                className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Latitude / Longitude</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={formState.latitude}
                  onChange={(e) => setFormState({ ...formState, latitude: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
                />
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={formState.longitude}
                  onChange={(e) => setFormState({ ...formState, longitude: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Estimated Affected People</label>
              <input
                type="number"
                required
                min={1}
                value={formState.affectedPopulation}
                onChange={(e) => setFormState({ ...formState, affectedPopulation: e.target.value })}
                className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs font-mono text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Situation Description</label>
            <textarea
              rows={2}
              value={formState.description}
              onChange={(e) => setFormState({ ...formState, description: e.target.value })}
              placeholder="Road access conditions, embankment breaches, or immediate hazard details..."
              className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white cursor-pointer"
            >
              {submitting ? 'Publishing Alert...' : 'Publish Disaster Alert'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 bg-[#111827] border border-slate-800 rounded-lg p-4">
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-200"
        >
          <option value="All">All Disaster Types</option>
          <option value="Flood">Flood</option>
          <option value="Cyclone">Cyclone</option>
          <option value="Landslide">Landslide</option>
          <option value="Earthquake">Earthquake</option>
          <option value="Heavy Rainfall">Heavy Rainfall</option>
        </select>

        <select
          value={filterSeverity}
          onChange={(e) => setFilterSeverity(e.target.value)}
          className="px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-200"
        >
          <option value="All">All Severities</option>
          <option value="Critical">Critical</option>
          <option value="High">High</option>
          <option value="Moderate">Moderate</option>
          <option value="Low">Low</option>
        </select>

        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <input
            type="text"
            value={searchRegion}
            onChange={(e) => setSearchRegion(e.target.value)}
            placeholder="Filter by region or event title..."
            className="w-full px-3 py-2 rounded-md bg-[#0B1120] border border-slate-700 text-xs text-slate-200"
          />
          <button
            type="button"
            onClick={() => void loadDisasters()}
            className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap cursor-pointer"
          >
            Apply
          </button>
        </div>
      </div>

      {/* Interactive Map + Active Disaster Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-white">
            Affected Regions &amp; Hazard Zones
          </div>
          <div ref={mapContainerRef} className="h-[420px] w-full" />
        </div>

        <div className="lg:col-span-7 space-y-4">
          {loading ? (
            <div className="h-48 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
          ) : disasters.length === 0 ? (
            <div className="p-8 bg-[#111827] border border-slate-800 rounded-lg text-center text-xs text-slate-400">
              No disasters match the current filter criteria.
            </div>
          ) : (
            disasters.map((d) => (
              <div
                key={d.id}
                className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono text-slate-300">{d.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{d.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${SEVERITY_STYLE[d.severity] ?? 'text-sky-400'}`}>
                        {d.severity}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{d.status}</span>
                    </div>
                    <h3 className="text-base font-semibold text-white mt-1">{d.title}</h3>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshWeather(d.id)}
                      disabled={refreshingId === d.id}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshingId === d.id ? 'animate-spin' : ''}`} />
                      <span>Update Weather</span>
                    </button>
                  )}
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{d.description}</p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80 text-xs">
                  <div className="flex items-center gap-2 text-slate-300 font-mono tabular-nums">
                    <Thermometer className="w-3.5 h-3.5 text-amber-400" />
                    <span>{d.weatherTempC}°C</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-300 font-mono tabular-nums">
                    <CloudRain className="w-3.5 h-3.5 text-sky-400" />
                    <span>{d.weatherRainfallMm} mm/hr</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-300 font-mono tabular-nums">
                    <Wind className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{d.weatherWindKmh} km/h</span>
                  </div>
                  <div className="text-slate-400 text-right font-mono tabular-nums">
                    {d.affectedPopulation.toLocaleString()} affected
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Region: {d.region} · Coords {d.latitude.toFixed(3)}, {d.longitude.toFixed(3)}
                  </span>
                  <span className={d.weatherSource === 'live_api' ? 'text-emerald-400' : 'text-amber-400'}>
                    {d.weatherSource === 'live_api' ? 'Verified Live Weather' : 'Simulated Weather Reading'}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
