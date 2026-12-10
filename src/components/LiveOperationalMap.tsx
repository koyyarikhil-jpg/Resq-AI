import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Search, ZoomIn, ZoomOut, RotateCcw, X, AlertTriangle } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { attachResilientDarkLayers } from '../lib/leafletHelpers.ts';
import type {
  Delivery,
  DeliveryRoute,
  Disaster,
  EmergencyRequest,
  Shelter,
  Vehicle,
  Warehouse,
} from '../types/resq.ts';

interface MapSnapshot {
  disasters: Disaster[];
  requests: EmergencyRequest[];
  warehouses: Warehouse[];
  vehicles: Vehicle[];
  deliveries: Delivery[];
  routes: DeliveryRoute[];
  shelters?: Shelter[];
}

interface SelectedFeature {
  kind: 'Disaster' | 'Request' | 'Warehouse' | 'Vehicle' | 'Route' | 'Shelter';
  title: string;
  subtitle: string;
  details: Array<{ label: string; value: string }>;
}

export function LiveOperationalMap() {
  const [snapshot, setSnapshot] = useState<MapSnapshot | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<SelectedFeature | null>(null);
  const [layers, setLayers] = useState({
    disasters: true,
    requests: true,
    warehouses: true,
    shelters: true,
    vehicles: true,
    routes: true,
  });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);

  const loadSnapshot = async () => {
    try {
      setMapError(null);
      const res = await authFetch('/api/map/snapshot');
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        throw new Error(j.error ?? 'Failed to load operational map snapshot');
      }
      const json = (await res.json()) as MapSnapshot;
      setSnapshot(json);
    } catch (err) {
      setMapError(err instanceof Error ? err.message : 'Unable to load map telemetry');
    }
  };

  useEffect(() => {
    void loadSnapshot();
  }, []);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;
    const map = L.map(container, {
      center: [12.82, 79.7],
      zoom: 8,
      zoomControl: false,
    });
    const cleanupLayers = attachResilientDarkLayers(map, container);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    groupRef.current = group;

    return () => {
      cleanupLayers();
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = groupRef.current;
    if (!group || !snapshot) return;
    group.clearLayers();

    if (layers.disasters) {
      for (const d of snapshot.disasters) {
        const color = d.severity === 'Critical' ? '#DC2626' : d.severity === 'High' ? '#D97706' : '#3B82F6';
        const circle = L.circle([d.latitude, d.longitude], {
          radius: d.severity === 'Critical' ? 18000 : 12000,
          color,
          fillColor: color,
          fillOpacity: 0.16,
          weight: 1.5,
        }).addTo(group);

        circle.on('click', () => {
          setSelected({
            kind: 'Disaster',
            title: d.title,
            subtitle: `${d.code} · ${d.type} (${d.severity})`,
            details: [
              { label: 'Region', value: d.region },
              { label: 'Affected Pop.', value: d.affectedPopulation.toLocaleString() },
              { label: 'Rainfall', value: `${d.weatherRainfallMm} mm/hr` },
              { label: 'Wind Speed', value: `${d.weatherWindKmh} km/h` },
              {
                label: 'Weather Source',
                value: d.weatherSource === 'live_api' ? 'Live Weather API' : 'Simulated Mode',
              },
            ],
          });
        });
      }
    }

    if (layers.routes) {
      for (const rt of snapshot.routes) {
        try {
          const pts = JSON.parse(rt.waypointsJson) as [number, number][];
          if (pts.length >= 2) {
            const color = rt.isApproved
              ? '#16A34A'
              : rt.isRecommended
                ? '#06B6D4'
                : '#EF4444';
            const line = L.polyline(pts, {
              color,
              weight: rt.isRecommended || rt.isApproved ? 4 : 2.5,
              dashArray: rt.isRecommended || rt.isApproved ? undefined : '6 6',
              opacity: 0.85,
            }).addTo(group);

            line.on('click', () => {
              const hazards = JSON.parse(rt.hazardsJson) as string[];
              setSelected({
                kind: 'Route',
                title: rt.routeName,
                subtitle: `${rt.originName} -> ${rt.destinationName}`,
                details: [
                  { label: 'Distance', value: `${rt.distanceKm} km` },
                  { label: 'Estimated Time', value: `${rt.estimatedMinutes} min` },
                  { label: 'Risk Level', value: rt.riskLevel },
                  { label: 'Command Status', value: rt.isApproved ? 'Approved' : rt.isRecommended ? 'Recommended' : 'Alternative Hazard' },
                  { label: 'Hazards', value: hazards.join('; ') || 'None reported' },
                ],
              });
            });
          }
        } catch {
          // Skip invalid waypoints
        }
      }
    }

    if (layers.warehouses) {
      for (const w of snapshot.warehouses) {
        const icon = L.divIcon({
          className: '',
          html: `<div style="background:#1E40AF;border:2px solid #93C5FD;color:#fff;font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;white-space:nowrap;">${w.code}</div>`,
        });
        const marker = L.marker([w.latitude, w.longitude], { icon }).addTo(group);
        marker.on('click', () => {
          setSelected({
            kind: 'Warehouse',
            title: w.name,
            subtitle: `${w.code} · ${w.city}, ${w.region}`,
            details: [
              { label: 'Manager', value: w.managerName },
              { label: 'Contact', value: w.contactPhone },
              { label: 'Capacity', value: `${w.capacityUnits.toLocaleString()} units` },
              { label: 'Status', value: w.status },
            ],
          });
        });
      }
    }

    if (layers.requests) {
      for (const r of snapshot.requests) {
        const color = r.priority === 'Critical' ? '#EF4444' : r.priority === 'High' ? '#F59E0B' : '#38BDF8';
        const marker = L.circleMarker([r.latitude, r.longitude], {
          radius: 8,
          color: '#FFFFFF',
          weight: 2,
          fillColor: color,
          fillOpacity: 1,
        }).addTo(group);
        marker.on('click', () => {
          setSelected({
            kind: 'Request',
            title: r.locationName,
            subtitle: `${r.requestCode} · ${r.priority} Priority`,
            details: [
              { label: 'Organization', value: r.organization },
              { label: 'Emergency Type', value: r.emergencyType },
              { label: 'Affected People', value: r.affectedPeople.toLocaleString() },
              { label: 'Status', value: r.status },
            ],
          });
        });
      }
    }

    if (layers.vehicles) {
      for (const v of snapshot.vehicles) {
        const bg =
          v.status === 'In Transit'
            ? '#0891B2'
            : v.status === 'Available'
              ? '#16A34A'
              : v.status === 'Maintenance'
                ? '#64748B'
                : '#D97706';
        const icon = L.divIcon({
          className: '',
          html: `<div style="background:${bg};border:1.5px solid #F8FAFC;color:#fff;font-size:10px;font-weight:600;padding:2px 5px;border-radius:3px;white-space:nowrap;">${v.vehicleCode}</div>`,
        });
        const marker = L.marker([v.currentLat, v.currentLng], { icon }).addTo(group);
        marker.on('click', () => {
          setSelected({
            kind: 'Vehicle',
            title: v.vehicleCode,
            subtitle: `${v.vehicleType} · ${v.status}`,
            details: [
              { label: 'Location', value: v.currentLocationName },
              { label: 'Max Capacity', value: `${v.maxCapacityKg.toLocaleString()} kg` },
              { label: 'ETA', value: v.etaMinutes > 0 ? `${v.etaMinutes} min` : 'Standby' },
              { label: 'Telemetry Mode', value: `${v.gpsMode} GPS` },
            ],
          });
        });
      }
    }

    if (layers.shelters && snapshot.shelters) {
      for (const sh of snapshot.shelters) {
        const icon = L.divIcon({
          className: '',
          html: `<div style="background:#065F46;border:1.5px solid #6EE7B7;color:#fff;font-size:10px;font-weight:700;padding:2px 5px;border-radius:4px;white-space:nowrap;">${sh.code}</div>`,
        });
        const marker = L.marker([sh.latitude, sh.longitude], { icon }).addTo(group);
        marker.on('click', () => {
          setSelected({
            kind: 'Shelter',
            title: sh.name,
            subtitle: `${sh.code} · ${sh.region}`,
            details: [
              { label: 'Occupancy', value: `${sh.occupied} / ${sh.capacity}` },
              { label: 'Status', value: sh.status },
              { label: 'Facilities', value: sh.facilities },
            ],
          });
        });
      }
    }
  }, [snapshot, layers]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot || !mapRef.current || !searchQuery.trim()) return;
    const q = searchQuery.trim().toLowerCase();
    const wh = snapshot.warehouses.find((w) => w.name.toLowerCase().includes(q) || w.code.toLowerCase().includes(q));
    if (wh) {
      mapRef.current.setView([wh.latitude, wh.longitude], 11);
      return;
    }
    const req = snapshot.requests.find((r) => r.locationName.toLowerCase().includes(q) || r.requestCode.toLowerCase().includes(q));
    if (req) {
      mapRef.current.setView([req.latitude, req.longitude], 11);
      return;
    }
    const dis = snapshot.disasters.find((d) => d.title.toLowerCase().includes(q) || d.region.toLowerCase().includes(q));
    if (dis) {
      mapRef.current.setView([dis.latitude, dis.longitude], 10);
    }
  };

  return (
    <div className="relative h-[calc(100vh-140px)] min-h-[560px] bg-[#0B1120] border border-slate-800 rounded-lg overflow-hidden">
      {/* Top Overlay Toolbar */}
      <div className="absolute top-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <form
          onSubmit={handleSearch}
          className="flex items-center gap-2 bg-[#111827]/95 border border-slate-700 rounded-md px-3 py-1.5 pointer-events-auto"
        >
          <Search className="w-3.5 h-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Locate warehouse, village, or request..."
            className="bg-transparent text-xs text-slate-100 focus:outline-none w-52"
          />
          <button type="submit" className="text-xs text-sky-400 hover:text-sky-300 font-medium cursor-pointer">
            Go
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 bg-[#111827]/95 border border-slate-700 rounded-md p-1 pointer-events-auto">
          {(
            [
              ['disasters', 'Disasters'],
              ['requests', 'Requests'],
              ['warehouses', 'Warehouses'],
              ['shelters', 'Shelters'],
              ['vehicles', 'Vehicles'],
              ['routes', 'Routes'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                layers[key] ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Zoom Controls */}
      <div className="absolute bottom-5 left-3 z-[400] flex flex-col gap-1 bg-[#111827]/95 border border-slate-700 rounded-md p-1">
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn()}
          className="p-2 text-slate-200 hover:bg-slate-800 rounded cursor-pointer"
          aria-label="Zoom in"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut()}
          className="p-2 text-slate-200 hover:bg-slate-800 rounded cursor-pointer"
          aria-label="Zoom out"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.setView([12.82, 79.7], 8)}
          className="p-2 text-slate-200 hover:bg-slate-800 rounded cursor-pointer"
          aria-label="Reset map center"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Legend */}
      <div className="absolute bottom-5 right-3 z-[400] bg-[#111827]/95 border border-slate-700 rounded-md px-3 py-2 text-[11px] text-slate-300 flex flex-wrap items-center gap-3">
        <span className="text-red-400 font-medium">● Disaster / Critical</span>
        <span className="text-sky-400 font-medium">■ Warehouse</span>
        <span className="text-emerald-400 font-medium">■ Available Vehicle</span>
        <span className="text-cyan-400 font-medium">━ Recommended Route</span>
        <span className="text-red-400 font-medium">- - Hazard Route</span>
      </div>

      {/* Detail Slide-over Panel */}
      {selected && (
        <div className="absolute top-16 right-3 z-[400] w-80 bg-[#111827]/95 border border-slate-700 rounded-lg p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
            <div>
              <div className="text-[11px] font-medium text-sky-400">{selected.kind} Telemetry</div>
              <h3 className="text-sm font-semibold text-white mt-0.5">{selected.title}</h3>
              <div className="text-xs text-slate-400 mt-0.5">{selected.subtitle}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {selected.details.map((row) => (
              <div key={row.label} className="flex items-start justify-between gap-3 text-xs">
                <span className="text-slate-400">{row.label}</span>
                <span className="text-slate-100 text-right font-mono tabular-nums">{row.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {mapError && (
        <div className="absolute top-16 left-3 z-[400] flex items-center gap-2 px-3 py-2 rounded-md bg-red-950/90 border border-red-700 text-xs text-red-100">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{mapError}</span>
        </div>
      )}

      <div ref={mapContainerRef} className="w-full h-[calc(100vh-140px)] min-h-[560px]" />
    </div>
  );
}
