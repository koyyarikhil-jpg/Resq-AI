import { desc, eq, gte, sql } from 'drizzle-orm';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../src/db/index.ts';
import {
  affectedLocations,
  agentExecutionLogs,
  aiAgents,
  auditLogs,
  deliveries,
  deliveryRoutes,
  disasters,
  drivers,
  emergencyRequests,
  incidentUpdates,
  inventory,
  inventoryTransactions,
  notifications,
  requestItems,
  rescueAssignments,
  rescueTeams,
  roles,
  shelters,
  users,
  vehicles,
  volunteers,
  warehouses,
} from '../src/db/schema.ts';
import { requireAuth, requireRole, type AppRole, type AuthRequest } from '../src/middleware/auth.ts';
import {
  analyzeIncidentWithGemini,
  runAgentSwarmForRequest,
  type AllocationPlanItem,
} from './agents/swarm.ts';
import { ensureSeedData } from './seed.ts';
import { fetchWeatherForCoordinates, isLiveWeatherConfigured } from './weather.ts';
import { broadcastEvent, getActiveClientCount } from './ws.ts';

const LIFECYCLE_STAGES = [
  'REPORTED',
  'VERIFIED',
  'PRIORITIZED',
  'ASSIGNED',
  'RESPONDING',
  'RESOLVED',
] as const;

function parsePositiveIntId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function validateImageDataUrl(dataUrl: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (dataUrl === undefined || dataUrl === null || dataUrl === '') {
    return { ok: true, value: null };
  }
  if (typeof dataUrl !== 'string') {
    return { ok: false, error: 'Invalid attachment format' };
  }
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl)) {
    return { ok: false, error: 'Attachment must be a valid PNG, JPEG, or WebP image' };
  }
  // ~2MB binary image ~= 2.75MB base64
  if (dataUrl.length > 2_800_000) {
    return { ok: false, error: 'Attachment exceeds maximum 2 MB image size limit' };
  }
  return { ok: true, value: dataUrl };
}

function computeInventoryStatus(available: number, reserved: number, minLevel: number): string {
  const free = available - reserved;
  if (free <= 0) return 'Out of Stock';
  if (free <= Math.max(10, Math.floor(minLevel * 0.4))) return 'Critical';
  if (free < minLevel) return 'Low Stock';
  return 'Adequate';
}

function interpolateWaypoints(waypoints: [number, number][], progressPct: number): [number, number] {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return [13.0112, 79.9214];
  if (waypoints.length === 1 || progressPct <= 0) return waypoints[0];
  if (progressPct >= 100) return waypoints[waypoints.length - 1];

  const totalSegments = waypoints.length - 1;
  const scaled = (progressPct / 100) * totalSegments;
  const idx = Math.min(totalSegments - 1, Math.floor(scaled));
  const frac = scaled - idx;
  const [lat1, lng1] = waypoints[idx];
  const [lat2, lng2] = waypoints[idx + 1];
  return [
    Math.round((lat1 + (lat2 - lat1) * frac) * 10000) / 10000,
    Math.round((lng1 + (lng2 - lng1) * frac) * 10000) / 10000,
  ];
}

export function createApiRouter(): Router {
  const router = Router();

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 240,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Please pause briefly and retry.' },
  });

  router.use(apiLimiter);

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'RESQ AI Command API',
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'RESQ AI Emergency Operations & Logistics API',
        version: '2.0.0',
        description:
          'Authenticated REST API for disaster monitoring, incident lifecycle, 6-agent Gemini swarm orchestration, atomic supply dispatch, rescue teams, shelters, and fleet tracking.',
      },
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'Firebase JWT' },
        },
      },
      security: [{ bearerAuth: [] }],
      paths: {
        '/api/health': { get: { summary: 'Service health check', security: [] } },
        '/api/dashboard': { get: { summary: 'Command centre KPIs, charts, and active feeds' } },
        '/api/disasters': { get: { summary: 'List disaster events' }, post: { summary: 'Issue disaster alert' } },
        '/api/requests': { get: { summary: 'List emergency requests with lifecycle updates' }, post: { summary: 'Submit emergency request with optional image' } },
        '/api/requests/{id}/lifecycle': { post: { summary: 'Advance incident lifecycle stage (REPORTED -> RESOLVED)' } },
        '/api/requests/{id}/run-swarm': { post: { summary: 'Execute 6-agent AI supply & route swarm' } },
        '/api/requests/{id}/approve-dispatch': { post: { summary: 'Human command approval & atomic inventory lock' } },
        '/api/ai/analyze-incident': { post: { summary: 'Structured Gemini incident triage analysis' } },
        '/api/rescue': { get: { summary: 'List rescue teams, volunteers, and assignments' } },
        '/api/rescue/teams': { post: { summary: 'Register rescue team' } },
        '/api/rescue/volunteers': { post: { summary: 'Register volunteer' } },
        '/api/rescue/assign': { post: { summary: 'Assign rescue team to emergency incident' } },
        '/api/rescue/assignments/{id}': { patch: { summary: 'Update rescue mission progress' } },
        '/api/shelters': { get: { summary: 'List emergency shelters' }, post: { summary: 'Create shelter' } },
        '/api/shelters/{id}': { patch: { summary: 'Update shelter occupancy & status' } },
        '/api/announcements': { post: { summary: 'Broadcast real-time operational announcement' } },
        '/api/map/snapshot': { get: { summary: 'Geospatial operational snapshot' } },
        '/api/reports/export.csv': { get: { summary: 'Download CSV operations report' } },
      },
    });
  });

  // Protected routes below
  router.use(requireAuth);

  // Ensure baseline demo data exists on first authenticated interaction
  router.use(async (_req, _res, next) => {
    try {
      await ensureSeedData();
      next();
    } catch (error) {
      console.error('Seed check error:', error);
      next(error);
    }
  });

  // Auth & Profile
  router.get('/auth/me', async (req: AuthRequest, res) => {
    try {
      res.json({ user: req.dbUser });
    } catch (err) {
      console.error('Auth me error:', err);
      res.status(500).json({ error: 'Failed to retrieve user profile' });
    }
  });

  router.put('/auth/profile', async (req: AuthRequest, res) => {
    try {
      const { fullName, department } = req.body as { fullName?: string; department?: string };
      if (!fullName || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Full name must be at least 2 characters' });
        return;
      }

      const updated = await db
        .update(users)
        .set({
          fullName: fullName.trim().slice(0, 100),
          department: (department ?? req.dbUser!.department).trim().slice(0, 100),
          updatedAt: new Date(),
        })
        .where(eq(users.id, req.dbUser!.id))
        .returning();

      res.json({ user: updated[0] });
    } catch (err) {
      console.error('Profile update failed:', err);
      res.status(500).json({ error: 'Failed to update operator profile' });
    }
  });

  // Dashboard summary
  router.get('/dashboard', async (_req, res) => {
    try {
      const [
        disasterRows,
        locationRows,
        invRows,
        vehicleRows,
        requestRows,
        deliveryRows,
        agentRows,
        notifRows,
        auditRows,
        shelterRows,
        teamRows,
      ] = await Promise.all([
        db.select().from(disasters).orderBy(desc(disasters.createdAt)),
        db.select().from(affectedLocations),
        db.select().from(inventory),
        db.select().from(vehicles),
        db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)),
        db.select().from(deliveries).orderBy(desc(deliveries.createdAt)),
        db.select().from(aiAgents).orderBy(aiAgents.id),
        db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(10),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(12),
        db.select().from(shelters),
        db.select().from(rescueTeams),
      ]);

      const activeEmergencies = disasterRows.filter(
        (d) => d.status === 'Active' || d.status === 'Monitoring',
      ).length;
      const totalSupplyUnits = invRows.reduce(
        (sum, item) => sum + Math.max(0, item.availableQuantity - item.reservedQuantity),
        0,
      );
      const activeVehicles = vehicleRows.filter(
        (v) => v.status === 'Assigned' || v.status === 'In Transit',
      ).length;
      const pendingRequests = requestRows.filter((r) =>
        ['Pending', 'Analyzing', 'Planned'].includes(r.status),
      ).length;
      const successfulDeliveries = deliveryRows.filter((d) => d.status === 'Delivered').length;

      const categoryTotals = new Map<string, { category: string; available: number; reserved: number }>();
      for (const item of invRows) {
        const entry = categoryTotals.get(item.category) ?? {
          category: item.category,
          available: 0,
          reserved: 0,
        };
        entry.available += Math.max(0, item.availableQuantity - item.reservedQuantity);
        entry.reserved += item.reservedQuantity;
        categoryTotals.set(item.category, entry);
      }

      const priorityBreakdown = ['Critical', 'High', 'Medium', 'Low'].map((priority) => ({
        priority,
        count: requestRows.filter((r) => r.priority === priority).length,
      }));

      const vehicleStatusBreakdown = ['Available', 'Assigned', 'In Transit', 'Delivered', 'Maintenance'].map(
        (status) => ({
          status,
          count: vehicleRows.filter((v) => v.status === status).length,
        }),
      );

      const totalShelterCapacity = shelterRows.reduce((s, sh) => s + sh.capacity, 0);
      const totalShelterOccupied = shelterRows.reduce((s, sh) => s + sh.occupied, 0);

      res.json({
        kpis: {
          activeEmergencies,
          affectedLocations: locationRows.length,
          totalAvailableSupply: totalSupplyUnits,
          activeVehicles,
          totalVehicles: vehicleRows.length,
          pendingRequests,
          successfulDeliveries,
          activeAgents: agentRows.filter((a) => a.status !== 'Error').length,
          totalAgents: agentRows.length,
          activeRescueTeams: teamRows.filter((t) => t.status === 'Assigned' || t.status === 'Responding').length,
          totalRescueTeams: teamRows.length,
          shelterOccupancyPct:
            totalShelterCapacity > 0 ? Math.round((totalShelterOccupied / totalShelterCapacity) * 100) : 0,
        },
        supplyByCategory: Array.from(categoryTotals.values()),
        priorityBreakdown,
        vehicleStatusBreakdown,
        agents: agentRows,
        recentRequests: requestRows.slice(0, 6),
        activeDeliveries: deliveryRows.slice(0, 6),
        recentDisasters: disasterRows.slice(0, 5),
        notifications: notifRows,
        auditLogs: auditRows,
      });
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      res.status(500).json({ error: 'Failed to load dashboard summary' });
    }
  });

  // Disasters & Weather
  router.get('/disasters', async (req, res) => {
    try {
      const { type, severity, region } = req.query as Record<string, string | undefined>;
      let rows = await db.select().from(disasters).orderBy(desc(disasters.createdAt));
      const locations = await db.select().from(affectedLocations);

      if (type && type !== 'All') {
        rows = rows.filter((d) => d.type === type);
      }
      if (severity && severity !== 'All') {
        rows = rows.filter((d) => d.severity === severity);
      }
      if (region && region.trim().length > 0) {
        const q = region.trim().toLowerCase();
        rows = rows.filter(
          (d) => d.region.toLowerCase().includes(q) || d.title.toLowerCase().includes(q),
        );
      }

      res.json({
        weatherIntegrationMode: isLiveWeatherConfigured() ? 'live_api' : 'simulation',
        disasters: rows.map((d) => ({
          ...d,
          locations: locations.filter((l) => l.disasterId === d.id),
        })),
      });
    } catch (err) {
      console.error('Disasters fetch failed:', err);
      res.status(500).json({ error: 'Failed to load disasters' });
    }
  });

  router.post(
    '/disasters',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          title?: string;
          type?: string;
          severity?: string;
          region?: string;
          latitude?: number;
          longitude?: number;
          description?: string;
          affectedPopulation?: number;
          locationName?: string;
        };

        if (!body.title || !body.type || !body.severity || !body.region) {
          res.status(400).json({ error: 'Title, type, severity, and region are required' });
          return;
        }

        const lat = Number(body.latitude ?? 13.05);
        const lng = Number(body.longitude ?? 80.15);
        const weather = await fetchWeatherForCoordinates(lat, lng, {
          tempC: 26.5,
          rainfallMm: body.type === 'Flood' || body.type === 'Heavy Rainfall' ? 88 : 35,
          windKmh: body.type === 'Cyclone' ? 98 : 44,
          condition: `${body.type} Weather Cell (Simulated)`,
        });

        const code = `DIS-${new Date().getFullYear()}-${Math.floor(10 + Math.random() * 89)}`;
        const inserted = await db
          .insert(disasters)
          .values({
            code,
            title: body.title.trim(),
            type: body.type,
            severity: body.severity,
            status: 'Active',
            region: body.region.trim(),
            latitude: lat,
            longitude: lng,
            description: (body.description ?? 'Manual emergency disaster alert issued by Command.').trim(),
            weatherTempC: weather.tempC,
            weatherRainfallMm: weather.rainfallMm,
            weatherWindKmh: weather.windKmh,
            weatherCondition: weather.condition,
            weatherSource: weather.source,
            affectedPopulation: Number(body.affectedPopulation ?? 500),
            reportedByUserId: req.dbUser!.id,
          })
          .returning();

        const created = inserted[0];
        await db.insert(affectedLocations).values({
          disasterId: created.id,
          name: body.locationName?.trim() || `${body.region} Impact Zone`,
          district: body.region.trim(),
          latitude: lat,
          longitude: lng,
          severity: body.severity,
          populationAffected: Number(body.affectedPopulation ?? 500),
          accessStatus: body.severity === 'Critical' ? 'Flooded' : 'Restricted',
        });

        await db.insert(notifications).values({
          type: 'Disaster',
          severity: body.severity === 'Critical' || body.severity === 'High' ? 'Critical' : 'Warning',
          title: `Disaster Alert · ${created.code}`,
          message: `${created.title} (${created.severity} ${created.type}) logged in ${created.region}.`,
          relatedEntityId: created.code,
        });

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'CREATE_DISASTER_ALERT',
          entityType: 'Disaster',
          entityId: created.code,
          details: `Issued ${created.severity} ${created.type} alert: ${created.title}`,
        });

        broadcastEvent('disaster:created', created);
        res.status(201).json({ disaster: created });
      } catch (err) {
        console.error('Create disaster error:', err);
        res.status(500).json({ error: 'Failed to create disaster alert' });
      }
    },
  );

  router.patch(
    '/disasters/:id',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid disaster ID' });
          return;
        }
        const { status, severity } = req.body as { status?: string; severity?: string };
        const updated = await db
          .update(disasters)
          .set({
            ...(status ? { status } : {}),
            ...(severity ? { severity } : {}),
            updatedAt: new Date(),
          })
          .where(eq(disasters.id, id))
          .returning();

        if (updated.length === 0) {
          res.status(404).json({ error: 'Disaster not found' });
          return;
        }
        broadcastEvent('disaster:updated', updated[0]);
        res.json({ disaster: updated[0] });
      } catch (err) {
        console.error('Update disaster error:', err);
        res.status(500).json({ error: 'Failed to update disaster' });
      }
    },
  );

  router.post(
    '/disasters/:id/refresh-weather',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid disaster ID' });
          return;
        }
        const existing = await db.select().from(disasters).where(eq(disasters.id, id)).limit(1);
        if (existing.length === 0) {
          res.status(404).json({ error: 'Disaster not found' });
          return;
        }
        const d = existing[0];
        const obs = await fetchWeatherForCoordinates(d.latitude, d.longitude, {
          tempC: Math.round((d.weatherTempC + (Math.random() * 1.4 - 0.7)) * 10) / 10,
          rainfallMm: Math.max(0, Math.round((d.weatherRainfallMm + (Math.random() * 12 - 5)) * 10) / 10),
          windKmh: Math.max(5, Math.round((d.weatherWindKmh + (Math.random() * 8 - 3)) * 10) / 10),
          condition: d.weatherCondition,
        });

        const updated = await db
          .update(disasters)
          .set({
            weatherTempC: obs.tempC,
            weatherRainfallMm: obs.rainfallMm,
            weatherWindKmh: obs.windKmh,
            weatherCondition: obs.condition,
            weatherSource: obs.source,
            updatedAt: new Date(),
          })
          .where(eq(disasters.id, id))
          .returning();

        res.json({ disaster: updated[0], observation: obs });
      } catch (err) {
        console.error('Refresh weather error:', err);
        res.status(500).json({ error: 'Failed to refresh weather telemetry' });
      }
    },
  );

  // Emergency Requests
  router.get('/requests', async (_req, res) => {
    try {
      const [reqs, items, delivs, routes, vehs, updates, assignments, teams] = await Promise.all([
        db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)),
        db.select().from(requestItems),
        db.select().from(deliveries),
        db.select().from(deliveryRoutes),
        db.select().from(vehicles),
        db.select().from(incidentUpdates).orderBy(incidentUpdates.createdAt),
        db.select().from(rescueAssignments),
        db.select().from(rescueTeams),
      ]);

      const vehicleMap = new Map(vehs.map((v) => [v.id, v]));
      const teamMap = new Map(teams.map((t) => [t.id, t]));
      res.json({
        requests: reqs.map((r) => {
          const reqDeliveries = delivs
            .filter((d) => d.requestId === r.id)
            .map((d) => ({
              ...d,
              vehicle: d.vehicleId ? vehicleMap.get(d.vehicleId) ?? null : null,
              routes: routes.filter((rt) => rt.deliveryId === d.id),
            }));
          const reqAssignments = assignments
            .filter((a) => a.requestId === r.id)
            .map((a) => ({
              ...a,
              team: teamMap.get(a.teamId) ?? null,
            }));
          return {
            ...r,
            items: items.filter((i) => i.requestId === r.id),
            deliveries: reqDeliveries,
            updates: updates.filter((u) => u.requestId === r.id),
            assignments: reqAssignments,
          };
        }),
      });
    } catch (err) {
      console.error('Requests fetch error:', err);
      res.status(500).json({ error: 'Failed to load emergency requests' });
    }
  });

  router.post(
    '/requests',
    requireRole(['Administrator', 'Emergency Coordinator', 'Volunteer', 'Regular User']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          requesterName?: string;
          organization?: string;
          locationName?: string;
          latitude?: number;
          longitude?: number;
          emergencyType?: string;
          affectedPeople?: number;
          priority?: string;
          disasterId?: number | null;
          notes?: string;
          attachmentDataUrl?: string | null;
          items?: Array<{ itemName: string; category: string; quantityRequired: number; unit: string }>;
        };

        if (
          !body.requesterName ||
          !body.organization ||
          !body.locationName ||
          !body.emergencyType ||
          !body.items ||
          body.items.length === 0
        ) {
          res.status(400).json({ error: 'Requester, organization, location, type, and at least one supply item are required' });
          return;
        }

        const imgCheck = validateImageDataUrl(body.attachmentDataUrl);
        if (!imgCheck.ok) {
          res.status(400).json({ error: imgCheck.error });
          return;
        }

        // Duplicate protection within last 2 minutes for same location & requester
        const twoMinsAgo = new Date(Date.now() - 2 * 60 * 1000);
        const recent = await db
          .select()
          .from(emergencyRequests)
          .where(gte(emergencyRequests.createdAt, twoMinsAgo));
        const duplicate = recent.find(
          (r) =>
            r.locationName.toLowerCase() === body.locationName!.trim().toLowerCase() &&
            r.requesterName.toLowerCase() === body.requesterName!.trim().toLowerCase() &&
            r.status !== 'Rejected',
        );
        if (duplicate) {
          res.status(409).json({
            error: `Duplicate request protection: ${duplicate.requestCode} for ${duplicate.locationName} was just submitted.`,
          });
          return;
        }

        const requestCode = `REQ-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`;
        const created = await db.transaction(async (tx) => {
          const insertedReq = await tx
            .insert(emergencyRequests)
            .values({
              requestCode,
              disasterId: body.disasterId ?? null,
              requesterName: body.requesterName!.trim(),
              organization: body.organization!.trim(),
              locationName: body.locationName!.trim(),
              latitude: Number(body.latitude ?? 13.01),
              longitude: Number(body.longitude ?? 79.92),
              emergencyType: body.emergencyType!,
              affectedPeople: Math.max(1, Number(body.affectedPeople ?? 100)),
              priority: body.priority ?? 'High',
              status: 'Pending',
              lifecycleStage: 'REPORTED',
              notes: (body.notes ?? '').trim(),
              attachmentDataUrl: imgCheck.value,
            })
            .returning();

          const reqRow = insertedReq[0];
          await tx.insert(requestItems).values(
            body.items!.map((it) => ({
              requestId: reqRow.id,
              itemName: it.itemName.trim(),
              category: it.category,
              quantityRequired: Math.max(1, Number(it.quantityRequired)),
              quantityAllocated: 0,
              unit: it.unit || 'units',
            })),
          );

          await tx.insert(incidentUpdates).values({
            requestId: reqRow.id,
            stage: 'REPORTED',
            authorEmail: req.dbUser!.email,
            authorRole: req.dbUser!.role,
            note: reqRow.notes || `Incident reported for ${reqRow.locationName} (${reqRow.affectedPeople} affected).`,
          });

          await tx.insert(notifications).values({
            type: 'Emergency',
            severity: reqRow.priority === 'Critical' ? 'Critical' : 'Warning',
            title: `New Request · ${reqRow.requestCode}`,
            message: `${reqRow.organization} requested supplies for ${reqRow.locationName} (${reqRow.affectedPeople} people).`,
            relatedEntityId: reqRow.requestCode,
          });

          await tx.insert(auditLogs).values({
            userId: req.dbUser!.id,
            userEmail: req.dbUser!.email,
            userRole: req.dbUser!.role,
            action: 'CREATE_EMERGENCY_REQUEST',
            entityType: 'EmergencyRequest',
            entityId: reqRow.requestCode,
            details: `Created ${reqRow.priority} request for ${reqRow.locationName}`,
          });

          return reqRow;
        });

        broadcastEvent('request:created', created);
        res.status(201).json({ request: created });
      } catch (err) {
        console.error('Create emergency request error:', err);
        res.status(500).json({ error: 'Failed to create emergency request' });
      }
    },
  );

  router.post(
    '/requests/:id/lifecycle',
    requireRole(['Administrator', 'Emergency Coordinator', 'Rescue Personnel']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid request ID' });
          return;
        }
        const { stage, note } = req.body as { stage?: string; note?: string };
        if (!stage || !(LIFECYCLE_STAGES as readonly string[]).includes(stage)) {
          res.status(400).json({
            error: `Invalid lifecycle stage. Expected one of: ${LIFECYCLE_STAGES.join(', ')}`,
          });
          return;
        }

        const result = await db.transaction(async (tx) => {
          const existing = await tx
            .select()
            .from(emergencyRequests)
            .where(eq(emergencyRequests.id, id))
            .limit(1);
          if (existing.length === 0) return null;

          const curr = existing[0];
          const nextStatus =
            stage === 'RESOLVED'
              ? 'Delivered'
              : stage === 'RESPONDING' && curr.status === 'Pending'
                ? 'In Transit'
                : curr.status;

          const updated = await tx
            .update(emergencyRequests)
            .set({
              lifecycleStage: stage,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(eq(emergencyRequests.id, id))
            .returning();

          const entry = await tx
            .insert(incidentUpdates)
            .values({
              requestId: id,
              stage,
              authorEmail: req.dbUser!.email,
              authorRole: req.dbUser!.role,
              note: (note ?? '').trim() || `Stage updated to ${stage}.`,
            })
            .returning();

          await tx.insert(auditLogs).values({
            userId: req.dbUser!.id,
            userEmail: req.dbUser!.email,
            userRole: req.dbUser!.role,
            action: 'INCIDENT_LIFECYCLE_UPDATE',
            entityType: 'EmergencyRequest',
            entityId: curr.requestCode,
            details: `Moved lifecycle ${curr.lifecycleStage} -> ${stage}`,
          });

          return { request: updated[0], update: entry[0] };
        });

        if (!result) {
          res.status(404).json({ error: 'Emergency request not found' });
          return;
        }

        broadcastEvent('incident:lifecycle', result);
        res.json(result);
      } catch (err) {
        console.error('Lifecycle update error:', err);
        res.status(500).json({ error: 'Failed to update incident lifecycle' });
      }
    },
  );

  router.post('/ai/analyze-incident', async (req: AuthRequest, res) => {
    try {
      const { description, locationName, emergencyType, affectedPeople } = req.body as {
        description?: string;
        locationName?: string;
        emergencyType?: string;
        affectedPeople?: number;
      };
      if (!description || !locationName) {
        res.status(400).json({ error: 'Description and locationName are required for triage analysis' });
        return;
      }
      const analysis = await analyzeIncidentWithGemini({
        description: description.trim().slice(0, 2000),
        locationName: locationName.trim().slice(0, 200),
        emergencyType,
        affectedPeople,
      });
      res.json({ analysis });
    } catch (err) {
      console.error('AI incident analysis error:', err);
      res.status(500).json({ error: 'Failed to analyze emergency incident' });
    }
  });

  router.patch(
    '/requests/:id',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid request ID' });
          return;
        }
        const { priority, status, notes } = req.body as {
          priority?: string;
          status?: string;
          notes?: string;
        };

        const updated = await db
          .update(emergencyRequests)
          .set({
            ...(priority ? { priority } : {}),
            ...(status ? { status } : {}),
            ...(notes !== undefined ? { notes } : {}),
            updatedAt: new Date(),
          })
          .where(eq(emergencyRequests.id, id))
          .returning();

        if (updated.length === 0) {
          res.status(404).json({ error: 'Request not found' });
          return;
        }

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'UPDATE_EMERGENCY_REQUEST',
          entityType: 'EmergencyRequest',
          entityId: updated[0].requestCode,
          details: `Updated request fields (priority=${updated[0].priority}, status=${updated[0].status})`,
        });

        broadcastEvent('request:updated', updated[0]);
        res.json({ request: updated[0] });
      } catch (err) {
        console.error('Update request error:', err);
        res.status(500).json({ error: 'Failed to update request' });
      }
    },
  );

  router.post(
    '/requests/:id/run-swarm',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid request ID' });
          return;
        }
        const { preferGemini } = req.body as { preferGemini?: boolean };
        const result = await runAgentSwarmForRequest(
          id,
          { id: req.dbUser!.id, email: req.dbUser!.email, role: req.dbUser!.role },
          preferGemini !== false,
        );
        res.json({ result });
      } catch (err) {
        console.error('Swarm run error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to execute AI swarm orchestration',
        });
      }
    },
  );

  // Human Approval & Atomic Inventory Reservation + Vehicle Dispatch
  router.post(
    '/requests/:id/approve-dispatch',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const requestId = parsePositiveIntId(req.params['id']);
        if (!requestId) {
          res.status(400).json({ error: 'Invalid request ID' });
          return;
        }
        const { deliveryId, vehicleId, routeId, riskAcknowledged } = req.body as {
          deliveryId?: number;
          vehicleId?: number;
          routeId?: number;
          riskAcknowledged?: boolean;
        };

        if (!riskAcknowledged) {
          res.status(400).json({
            error: 'Human operator confirmation of route hazard & risk assessment is required before dispatch.',
          });
          return;
        }

        const outcome = await db.transaction(async (tx) => {
          const reqRows = await tx
            .select()
            .from(emergencyRequests)
            .where(eq(emergencyRequests.id, requestId))
            .limit(1);
          if (reqRows.length === 0) {
            throw new Error('Emergency request not found');
          }
          const reqRow = reqRows[0];

          const delivRows = deliveryId
            ? await tx.select().from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1)
            : await tx.select().from(deliveries).where(eq(deliveries.requestId, requestId));

          const targetDelivery = delivRows[0];
          if (!targetDelivery) {
            throw new Error('No planned delivery exists yet. Run AI Agent Swarm first.');
          }
          if (['Dispatched', 'In Transit', 'Delivered'].includes(targetDelivery.status)) {
            throw new Error(`Delivery ${targetDelivery.deliveryCode} is already ${targetDelivery.status}`);
          }

          const allocations = JSON.parse(targetDelivery.allocationPlanJson) as AllocationPlanItem[];
          if (allocations.length === 0) {
            throw new Error('Allocation plan is empty. Verify warehouse inventory before approval.');
          }

          // Atomic inventory reservation check & update (prevents overselling/double allocation)
          for (const alloc of allocations) {
            const invRows = await tx
              .select()
              .from(inventory)
              .where(eq(inventory.id, alloc.inventoryId))
              .limit(1);
            if (invRows.length === 0) {
              throw new Error(`Inventory item ${alloc.productName} no longer exists`);
            }
            const invItem = invRows[0];
            const freeQty = invItem.availableQuantity - invItem.reservedQuantity;
            if (freeQty < alloc.quantity) {
              throw new Error(
                `Insufficient free stock for ${alloc.productName} at ${alloc.warehouseCode} (available: ${freeQty}, needed: ${alloc.quantity})`,
              );
            }

            const newReserved = invItem.reservedQuantity + alloc.quantity;
            const newStatus = computeInventoryStatus(
              invItem.availableQuantity,
              newReserved,
              invItem.minimumStockLevel,
            );

            await tx
              .update(inventory)
              .set({
                reservedQuantity: newReserved,
                status: newStatus,
                updatedAt: new Date(),
              })
              .where(eq(inventory.id, invItem.id));

            await tx.insert(inventoryTransactions).values({
              inventoryId: invItem.id,
              requestId,
              transactionType: 'Reserve',
              quantityDelta: -alloc.quantity,
              previousQty: freeQty,
              newQty: freeQty - alloc.quantity,
              performedBy: req.dbUser!.email,
              notes: `Reserved for ${targetDelivery.deliveryCode} (${reqRow.requestCode})`,
            });
          }

          // Update allocated quantities on request_items
          const reqItemRows = await tx
            .select()
            .from(requestItems)
            .where(eq(requestItems.requestId, requestId));
          for (const rItem of reqItemRows) {
            const matchedQty = allocations
              .filter(
                (a) =>
                  a.productName.toLowerCase().includes(rItem.itemName.toLowerCase()) ||
                  rItem.itemName.toLowerCase().includes(a.productName.toLowerCase()) ||
                  a.category.toLowerCase() === rItem.category.toLowerCase(),
              )
              .reduce((acc, a) => acc + a.quantity, 0);
            if (matchedQty > 0) {
              await tx
                .update(requestItems)
                .set({
                  quantityAllocated: Math.min(rItem.quantityRequired, rItem.quantityAllocated + matchedQty),
                })
                .where(eq(requestItems.id, rItem.id));
            }
          }

          // Assign vehicle atomically
          const chosenVehicleId = vehicleId ?? targetDelivery.vehicleId;
          let assignedVehicle = null;
          if (chosenVehicleId) {
            const vRows = await tx
              .select()
              .from(vehicles)
              .where(eq(vehicles.id, chosenVehicleId))
              .limit(1);
            if (vRows.length > 0) {
              if (vRows[0].status !== 'Available' && vRows[0].assignedDeliveryId !== targetDelivery.id) {
                throw new Error(`Vehicle ${vRows[0].vehicleCode} is currently ${vRows[0].status}`);
              }
              const updVeh = await tx
                .update(vehicles)
                .set({
                  status: 'In Transit',
                  assignedDeliveryId: targetDelivery.id,
                  etaMinutes: targetDelivery.estimatedEtaMinutes,
                  updatedAt: new Date(),
                })
                .where(eq(vehicles.id, chosenVehicleId))
                .returning();
              assignedVehicle = updVeh[0];
            }
          }

          // Approve selected route
          const delivRoutes = await tx
            .select()
            .from(deliveryRoutes)
            .where(eq(deliveryRoutes.deliveryId, targetDelivery.id));
          const chosenRoute =
            delivRoutes.find((rt) => (routeId ? rt.id === routeId : rt.isRecommended)) ?? delivRoutes[0];
          if (chosenRoute) {
            await tx
              .update(deliveryRoutes)
              .set({ isApproved: true })
              .where(eq(deliveryRoutes.id, chosenRoute.id));
          }

          const updatedDelivery = await tx
            .update(deliveries)
            .set({
              vehicleId: chosenVehicleId ?? null,
              status: 'In Transit',
              progressPct: 12,
              approvedBy: req.dbUser!.email,
              dispatchedAt: new Date(),
              reportSummary: `Dispatched by ${req.dbUser!.fullName} via ${assignedVehicle?.vehicleCode ?? 'Fleet Unit'}.`,
            })
            .where(eq(deliveries.id, targetDelivery.id))
            .returning();

          await tx
            .update(emergencyRequests)
            .set({
              status: 'In Transit',
              approvedByUserId: req.dbUser!.id,
              updatedAt: new Date(),
            })
            .where(eq(emergencyRequests.id, requestId));

          await tx.insert(notifications).values({
            type: 'Delivery',
            severity: 'Success',
            title: `Dispatch Approved · ${targetDelivery.deliveryCode}`,
            message: `${assignedVehicle?.vehicleCode ?? 'Relief convoy'} dispatched to ${reqRow.locationName} with ${allocations.length} reserved supply allocations.`,
            relatedEntityId: targetDelivery.deliveryCode,
          });

          await tx.insert(auditLogs).values({
            userId: req.dbUser!.id,
            userEmail: req.dbUser!.email,
            userRole: req.dbUser!.role,
            action: 'APPROVE_AND_DISPATCH',
            entityType: 'Delivery',
            entityId: targetDelivery.deliveryCode,
            details: `Reserved inventory across ${Array.from(new Set(allocations.map((a) => a.warehouseCode))).join(', ')} and dispatched ${assignedVehicle?.vehicleCode ?? 'convoy'}.`,
          });

          return { delivery: updatedDelivery[0], vehicle: assignedVehicle };
        });

        broadcastEvent('delivery:dispatched', outcome);
        res.json(outcome);
      } catch (err) {
        console.error('Approve dispatch failed:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to approve and dispatch relief delivery',
        });
      }
    },
  );

  // Simulation Mode: Flood Scenario & Simulated GPS Tick
  router.post(
    '/simulation/flood-scenario',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        // Find REQ-2026-001 if still Pending/Planned, else create a fresh simulated Flood Scenario request
        const existing = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.requestCode, 'REQ-2026-001'))
          .limit(1);

        let targetId: number;
        if (existing.length > 0 && ['Pending', 'Analyzing', 'Planned'].includes(existing[0].status)) {
          targetId = existing[0].id;
        } else {
          const floodDisasters = await db.select().from(disasters);
          const floodDisaster = floodDisasters.find((d) => d.type === 'Flood') ?? floodDisasters[0];
          const code = `SIM-FLD-${Math.floor(100 + Math.random() * 899)}`;
          const newReq = await db.transaction(async (tx) => {
            const ins = await tx
              .insert(emergencyRequests)
              .values({
                requestCode: code,
                disasterId: floodDisaster?.id ?? null,
                requesterName: 'Simulation Control (Village Flood Drill)',
                organization: 'RESQ Simulation Unit',
                locationName: 'Kaveri Basin Village (Sector 4 · Simulated)',
                latitude: 13.0112,
                longitude: 79.9214,
                emergencyType: 'Flood',
                affectedPeople: 1450,
                priority: 'Critical',
                status: 'Pending',
                notes: 'Simulated multi-warehouse flood relief scenario (500 food, 1000 water, 100 first-aid, 200 blankets).',
              })
              .returning();
            await tx.insert(requestItems).values([
              { requestId: ins[0].id, itemName: 'Food Packets', category: 'Food Packets', quantityRequired: 500, quantityAllocated: 0, unit: 'packets' },
              { requestId: ins[0].id, itemName: 'Drinking Water Bottles', category: 'Drinking Water', quantityRequired: 1000, quantityAllocated: 0, unit: 'bottles' },
              { requestId: ins[0].id, itemName: 'First-Aid Kits', category: 'First-Aid Kits', quantityRequired: 100, quantityAllocated: 0, unit: 'kits' },
              { requestId: ins[0].id, itemName: 'Blankets', category: 'Blankets', quantityRequired: 200, quantityAllocated: 0, unit: 'pieces' },
            ]);
            return ins[0];
          });
          targetId = newReq.id;
        }

        const result = await runAgentSwarmForRequest(
          targetId,
          { id: req.dbUser!.id, email: req.dbUser!.email, role: req.dbUser!.role },
          true,
        );

        res.json({ simulation: true, result });
      } catch (err) {
        console.error('Flood simulation error:', err);
        res.status(500).json({ error: 'Failed to run flood relief simulation' });
      }
    },
  );

  router.post(
    '/simulation/tick-gps',
    requireRole(['Administrator', 'Emergency Coordinator', 'Logistics Operator']),
    async (req: AuthRequest, res) => {
      try {
        const activeDeliveries = await db
          .select()
          .from(deliveries)
          .where(eq(deliveries.status, 'In Transit'));

        const updates = [];
        for (const dlv of activeDeliveries) {
          const stepIncrement = 25;
          const nextPct = Math.min(100, dlv.progressPct + stepIncrement);
          const routes = await db
            .select()
            .from(deliveryRoutes)
            .where(eq(deliveryRoutes.deliveryId, dlv.id));
          const activeRoute = routes.find((r) => r.isApproved) ?? routes.find((r) => r.isRecommended) ?? routes[0];
          const waypoints = activeRoute
            ? (JSON.parse(activeRoute.waypointsJson) as [number, number][])
            : ([[13.1143, 80.2485], [13.0112, 79.9214]] as [number, number][]);

          const [newLat, newLng] = interpolateWaypoints(waypoints, nextPct);
          const remainingEta = Math.max(0, Math.round(((100 - nextPct) / 100) * dlv.estimatedEtaMinutes));

          const completed = await db.transaction(async (tx) => {
            if (nextPct >= 100) {
              // Complete delivery & finalize inventory dispatch
              const allocations = JSON.parse(dlv.allocationPlanJson) as AllocationPlanItem[];
              for (const alloc of allocations) {
                const invRows = await tx
                  .select()
                  .from(inventory)
                  .where(eq(inventory.id, alloc.inventoryId))
                  .limit(1);
                if (invRows.length > 0) {
                  const item = invRows[0];
                  const newAvail = Math.max(0, item.availableQuantity - alloc.quantity);
                  const newRes = Math.max(0, item.reservedQuantity - alloc.quantity);
                  const newStatus = computeInventoryStatus(newAvail, newRes, item.minimumStockLevel);
                  await tx
                    .update(inventory)
                    .set({
                      availableQuantity: newAvail,
                      reservedQuantity: newRes,
                      status: newStatus,
                      updatedAt: new Date(),
                    })
                    .where(eq(inventory.id, item.id));

                  await tx.insert(inventoryTransactions).values({
                    inventoryId: item.id,
                    requestId: dlv.requestId,
                    transactionType: 'Dispatch',
                    quantityDelta: -alloc.quantity,
                    previousQty: item.availableQuantity,
                    newQty: newAvail,
                    performedBy: req.dbUser!.email,
                    notes: `Delivered via ${dlv.deliveryCode}`,
                  });
                }
              }

              const actualMins = Math.max(25, Math.round(dlv.estimatedEtaMinutes * 0.94));
              await tx
                .update(deliveries)
                .set({
                  status: 'Delivered',
                  progressPct: 100,
                  estimatedEtaMinutes: 0,
                  actualDeliveryMinutes: actualMins,
                  deliveredAt: new Date(),
                  reportSummary: `Completed delivery in ${actualMins} mins. All reserved supplies handed over at destination.`,
                })
                .where(eq(deliveries.id, dlv.id));

              await tx
                .update(emergencyRequests)
                .set({ status: 'Delivered', updatedAt: new Date() })
                .where(eq(emergencyRequests.id, dlv.requestId));

              if (dlv.vehicleId) {
                await tx
                  .update(vehicles)
                  .set({
                    status: 'Available',
                    assignedDeliveryId: null,
                    currentLat: newLat,
                    currentLng: newLng,
                    currentLocationName: activeRoute?.destinationName ?? 'Destination Drop Point',
                    etaMinutes: 0,
                    updatedAt: new Date(),
                  })
                  .where(eq(vehicles.id, dlv.vehicleId));
              }

              await tx.insert(notifications).values({
                type: 'Delivery',
                severity: 'Success',
                title: `Delivery Completed · ${dlv.deliveryCode}`,
                message: `Relief supplies delivered to ${activeRoute?.destinationName ?? 'sector'} in ${actualMins} minutes.`,
                relatedEntityId: dlv.deliveryCode,
              });

              await tx.insert(auditLogs).values({
                userId: req.dbUser!.id,
                userEmail: req.dbUser!.email,
                userRole: req.dbUser!.role,
                action: 'COMPLETE_DELIVERY',
                entityType: 'Delivery',
                entityId: dlv.deliveryCode,
                details: `Delivery completed (${actualMins} min); vehicle released to Available.`,
              });
              return true;
            } else {
              await tx
                .update(deliveries)
                .set({ progressPct: nextPct, estimatedEtaMinutes: remainingEta })
                .where(eq(deliveries.id, dlv.id));

              if (dlv.vehicleId) {
                await tx
                  .update(vehicles)
                  .set({
                    currentLat: newLat,
                    currentLng: newLng,
                    currentLocationName: `En Route (${nextPct}% · Simulated GPS)`,
                    etaMinutes: remainingEta,
                    updatedAt: new Date(),
                  })
                  .where(eq(vehicles.id, dlv.vehicleId));
              }
              return false;
            }
          });

          updates.push({
            deliveryId: dlv.id,
            deliveryCode: dlv.deliveryCode,
            progressPct: nextPct,
            completed,
            lat: newLat,
            lng: newLng,
          });
        }

        broadcastEvent('gps:tick', { updates });
        res.json({ updatedCount: updates.length, updates });
      } catch (err) {
        console.error('GPS tick error:', err);
        res.status(500).json({ error: 'Failed to advance simulated GPS telemetry' });
      }
    },
  );

  // Warehouses & Inventory
  router.get('/warehouses', async (_req, res) => {
    try {
      const [whRows, invRows, vehRows] = await Promise.all([
        db.select().from(warehouses).orderBy(warehouses.id),
        db.select().from(inventory),
        db.select().from(vehicles),
      ]);
      res.json({
        warehouses: whRows.map((w) => {
          const items = invRows.filter((i) => i.warehouseId === w.id);
          const totalUnits = items.reduce((s, i) => s + i.availableQuantity, 0);
          return {
            ...w,
            skuCount: items.length,
            totalUnits,
            lowStockCount: items.filter((i) => i.status === 'Low Stock' || i.status === 'Critical').length,
            assignedVehicles: vehRows.filter((v) => v.warehouseId === w.id).length,
            items,
          };
        }),
      });
    } catch (err) {
      console.error('Warehouses fetch failed:', err);
      res.status(500).json({ error: 'Failed to load warehouses' });
    }
  });

  router.post(
    '/warehouses',
    requireRole(['Administrator', 'Warehouse Manager']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          code?: string;
          name?: string;
          city?: string;
          region?: string;
          latitude?: number;
          longitude?: number;
          managerName?: string;
          contactPhone?: string;
          capacityUnits?: number;
        };
        if (!body.code || !body.name || !body.city || !body.region) {
          res.status(400).json({ error: 'Warehouse code, name, city, and region are required' });
          return;
        }
        const inserted = await db
          .insert(warehouses)
          .values({
            code: body.code.trim().toUpperCase(),
            name: body.name.trim(),
            city: body.city.trim(),
            region: body.region.trim(),
            latitude: Number(body.latitude ?? 13.0),
            longitude: Number(body.longitude ?? 80.1),
            managerName: body.managerName?.trim() || req.dbUser!.fullName,
            contactPhone: body.contactPhone?.trim() || '+91-44-0000-0000',
            capacityUnits: Math.max(500, Number(body.capacityUnits ?? 10000)),
            status: 'Operational',
          })
          .returning();

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'CREATE_WAREHOUSE',
          entityType: 'Warehouse',
          entityId: inserted[0].code,
          details: `Added warehouse ${inserted[0].name}`,
        });

        res.status(201).json({ warehouse: inserted[0] });
      } catch (err) {
        console.error('Create warehouse error:', err);
        res.status(500).json({ error: 'Failed to create warehouse' });
      }
    },
  );

  router.get('/inventory', async (_req, res) => {
    try {
      const [invRows, whRows, txRows] = await Promise.all([
        db.select().from(inventory).orderBy(inventory.id),
        db.select().from(warehouses),
        db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.createdAt)).limit(40),
      ]);
      const whMap = new Map(whRows.map((w) => [w.id, w]));
      res.json({
        inventory: invRows.map((item) => ({
          ...item,
          freeQuantity: Math.max(0, item.availableQuantity - item.reservedQuantity),
          warehouse: whMap.get(item.warehouseId) ?? null,
        })),
        transactions: txRows,
      });
    } catch (err) {
      console.error('Inventory fetch error:', err);
      res.status(500).json({ error: 'Failed to load inventory' });
    }
  });

  router.post(
    '/inventory',
    requireRole(['Administrator', 'Warehouse Manager']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          warehouseId?: number;
          productName?: string;
          category?: string;
          availableQuantity?: number;
          minimumStockLevel?: number;
          unit?: string;
        };
        if (!body.warehouseId || !body.productName || !body.category) {
          res.status(400).json({ error: 'Warehouse, product name, and category are required' });
          return;
        }
        const qty = Math.max(0, Number(body.availableQuantity ?? 0));
        const minLvl = Math.max(1, Number(body.minimumStockLevel ?? 50));
        const status = computeInventoryStatus(qty, 0, minLvl);

        const created = await db.transaction(async (tx) => {
          const ins = await tx
            .insert(inventory)
            .values({
              warehouseId: Number(body.warehouseId),
              productName: body.productName!.trim(),
              category: body.category!,
              availableQuantity: qty,
              reservedQuantity: 0,
              minimumStockLevel: minLvl,
              unit: body.unit?.trim() || 'units',
              status,
            })
            .returning();
          await tx.insert(inventoryTransactions).values({
            inventoryId: ins[0].id,
            transactionType: 'Restock',
            quantityDelta: qty,
            previousQty: 0,
            newQty: qty,
            performedBy: req.dbUser!.email,
            notes: 'Initial inventory record created',
          });
          return ins[0];
        });

        broadcastEvent('inventory:updated', created);
        res.status(201).json({ item: created });
      } catch (err) {
        console.error('Add inventory error:', err);
        res.status(500).json({ error: 'Failed to add inventory item' });
      }
    },
  );

  router.patch(
    '/inventory/:id',
    requireRole(['Administrator', 'Warehouse Manager']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid inventory ID' });
          return;
        }
        const { availableQuantity, minimumStockLevel, notes } = req.body as {
          availableQuantity?: number;
          minimumStockLevel?: number;
          notes?: string;
        };

        const updated = await db.transaction(async (tx) => {
          const existing = await tx.select().from(inventory).where(eq(inventory.id, id)).limit(1);
          if (existing.length === 0) throw new Error('Inventory item not found');
          const curr = existing[0];
          const nextAvail =
            availableQuantity !== undefined ? Math.max(curr.reservedQuantity, Number(availableQuantity)) : curr.availableQuantity;
          const nextMin = minimumStockLevel !== undefined ? Math.max(1, Number(minimumStockLevel)) : curr.minimumStockLevel;
          const nextStatus = computeInventoryStatus(nextAvail, curr.reservedQuantity, nextMin);

          const resRows = await tx
            .update(inventory)
            .set({
              availableQuantity: nextAvail,
              minimumStockLevel: nextMin,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(eq(inventory.id, id))
            .returning();

          if (nextAvail !== curr.availableQuantity) {
            await tx.insert(inventoryTransactions).values({
              inventoryId: id,
              transactionType: nextAvail > curr.availableQuantity ? 'Restock' : 'Adjustment',
              quantityDelta: nextAvail - curr.availableQuantity,
              previousQty: curr.availableQuantity,
              newQty: nextAvail,
              performedBy: req.dbUser!.email,
              notes: notes?.trim() || 'Manual warehouse stock adjustment',
            });
          }

          if (nextStatus === 'Low Stock' || nextStatus === 'Critical') {
            await tx.insert(notifications).values({
              type: 'Inventory',
              severity: nextStatus === 'Critical' ? 'Critical' : 'Warning',
              title: `${nextStatus} Alert · ${curr.productName}`,
              message: `${curr.productName} available stock (${nextAvail - curr.reservedQuantity} free) is below minimum (${nextMin}).`,
              relatedEntityId: String(curr.id),
            });
          }

          return resRows[0];
        });

        broadcastEvent('inventory:updated', updated);
        res.json({ item: updated });
      } catch (err) {
        console.error('Update inventory error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to update inventory',
        });
      }
    },
  );

  router.delete(
    '/inventory/:id',
    requireRole(['Administrator', 'Warehouse Manager']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid inventory ID' });
          return;
        }
        const existing = await db.select().from(inventory).where(eq(inventory.id, id)).limit(1);
        if (existing.length === 0) {
          res.status(404).json({ error: 'Inventory item not found' });
          return;
        }
        if (existing[0].reservedQuantity > 0) {
          res.status(400).json({ error: 'Cannot remove inventory item with active reserved quantities' });
          return;
        }
        await db.delete(inventory).where(eq(inventory.id, id));
        broadcastEvent('inventory:deleted', { id });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete inventory error:', err);
        res.status(500).json({ error: 'Failed to delete inventory item' });
      }
    },
  );

  // Vehicles & Drivers
  router.get('/vehicles', async (_req, res) => {
    try {
      const [vehRows, driverRows, whRows] = await Promise.all([
        db.select().from(vehicles).orderBy(vehicles.id),
        db.select().from(drivers),
        db.select().from(warehouses),
      ]);
      const dMap = new Map(driverRows.map((d) => [d.id, d]));
      const wMap = new Map(whRows.map((w) => [w.id, w]));
      res.json({
        vehicles: vehRows.map((v) => ({
          ...v,
          driver: v.driverId ? dMap.get(v.driverId) ?? null : null,
          warehouse: v.warehouseId ? wMap.get(v.warehouseId) ?? null : null,
        })),
        drivers: driverRows,
      });
    } catch (err) {
      console.error('Vehicles fetch error:', err);
      res.status(500).json({ error: 'Failed to load fleet vehicles' });
    }
  });

  router.post(
    '/vehicles',
    requireRole(['Administrator', 'Logistics Operator']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          vehicleCode?: string;
          vehicleType?: string;
          warehouseId?: number;
          maxCapacityKg?: number;
          driverName?: string;
          driverPhone?: string;
        };
        if (!body.vehicleCode || !body.vehicleType || !body.warehouseId) {
          res.status(400).json({ error: 'Vehicle code, type, and home warehouse are required' });
          return;
        }
        const wh = await db
          .select()
          .from(warehouses)
          .where(eq(warehouses.id, Number(body.warehouseId)))
          .limit(1);
        if (wh.length === 0) {
          res.status(404).json({ error: 'Selected warehouse not found' });
          return;
        }

        const created = await db.transaction(async (tx) => {
          let driverId: number | null = null;
          if (body.driverName && body.driverName.trim()) {
            const drv = await tx
              .insert(drivers)
              .values({
                name: body.driverName.trim(),
                licenseNumber: `TN-${Math.floor(10 + Math.random() * 89)}-${Date.now().toString().slice(-6)}`,
                phone: body.driverPhone?.trim() || '+91-98400-00000',
                status: 'On Duty',
              })
              .returning();
            driverId = drv[0].id;
          }
          const ins = await tx
            .insert(vehicles)
            .values({
              vehicleCode: body.vehicleCode!.trim().toUpperCase(),
              vehicleType: body.vehicleType!,
              driverId,
              warehouseId: wh[0].id,
              currentLat: wh[0].latitude,
              currentLng: wh[0].longitude,
              currentLocationName: wh[0].name,
              maxCapacityKg: Math.max(500, Number(body.maxCapacityKg ?? 5000)),
              status: 'Available',
              gpsMode: 'Simulated',
            })
            .returning();
          return ins[0];
        });

        broadcastEvent('vehicle:updated', created);
        res.status(201).json({ vehicle: created });
      } catch (err) {
        console.error('Create vehicle error:', err);
        res.status(500).json({ error: 'Failed to register vehicle' });
      }
    },
  );

  router.patch(
    '/vehicles/:id',
    requireRole(['Administrator', 'Logistics Operator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid vehicle ID' });
          return;
        }
        const { status, gpsMode } = req.body as { status?: string; gpsMode?: string };
        const updated = await db
          .update(vehicles)
          .set({
            ...(status ? { status } : {}),
            ...(gpsMode ? { gpsMode } : {}),
            updatedAt: new Date(),
          })
          .where(eq(vehicles.id, id))
          .returning();
        if (updated.length === 0) {
          res.status(404).json({ error: 'Vehicle not found' });
          return;
        }
        broadcastEvent('vehicle:updated', updated[0]);
        res.json({ vehicle: updated[0] });
      } catch (err) {
        console.error('Update vehicle error:', err);
        res.status(500).json({ error: 'Failed to update vehicle' });
      }
    },
  );

  // Deliveries & Routes
  router.get('/deliveries', async (_req, res) => {
    try {
      const [dlvRows, reqRows, vehRows, whRows, routeRows] = await Promise.all([
        db.select().from(deliveries).orderBy(desc(deliveries.createdAt)),
        db.select().from(emergencyRequests),
        db.select().from(vehicles),
        db.select().from(warehouses),
        db.select().from(deliveryRoutes),
      ]);
      const rMap = new Map(reqRows.map((r) => [r.id, r]));
      const vMap = new Map(vehRows.map((v) => [v.id, v]));
      const wMap = new Map(whRows.map((w) => [w.id, w]));

      res.json({
        deliveries: dlvRows.map((d) => ({
          ...d,
          allocations: JSON.parse(d.allocationPlanJson),
          request: rMap.get(d.requestId) ?? null,
          vehicle: d.vehicleId ? vMap.get(d.vehicleId) ?? null : null,
          warehouse: d.warehouseId ? wMap.get(d.warehouseId) ?? null : null,
          routes: routeRows.filter((rt) => rt.deliveryId === d.id),
        })),
      });
    } catch (err) {
      console.error('Deliveries fetch error:', err);
      res.status(500).json({ error: 'Failed to load deliveries' });
    }
  });

  router.post(
    '/deliveries/:id/select-route',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const deliveryId = parsePositiveIntId(req.params['id']);
        if (!deliveryId) {
          res.status(400).json({ error: 'Invalid delivery ID' });
          return;
        }
        const { routeId } = req.body as { routeId?: number };
        if (!routeId) {
          res.status(400).json({ error: 'routeId is required' });
          return;
        }
        const routes = await db
          .select()
          .from(deliveryRoutes)
          .where(eq(deliveryRoutes.deliveryId, deliveryId));
        const target = routes.find((r) => r.id === routeId);
        if (!target) {
          res.status(404).json({ error: 'Route not found for this delivery' });
          return;
        }

        for (const rt of routes) {
          await db
            .update(deliveryRoutes)
            .set({ isRecommended: rt.id === routeId })
            .where(eq(deliveryRoutes.id, rt.id));
        }

        await db
          .update(deliveries)
          .set({ estimatedEtaMinutes: target.estimatedMinutes })
          .where(eq(deliveries.id, deliveryId));

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'SELECT_DELIVERY_ROUTE',
          entityType: 'Delivery',
          entityId: String(deliveryId),
          details: `Selected route ${target.routeName} (${target.distanceKm} km, risk ${target.riskLevel})`,
        });

        res.json({ selectedRoute: target });
      } catch (err) {
        console.error('Select route error:', err);
        res.status(500).json({ error: 'Failed to select route' });
      }
    },
  );

  // AI Agents & Logs
  router.get('/agents', async (_req, res) => {
    try {
      const [agentsRows, logsRows] = await Promise.all([
        db.select().from(aiAgents).orderBy(aiAgents.id),
        db.select().from(agentExecutionLogs).orderBy(desc(agentExecutionLogs.createdAt)).limit(40),
      ]);
      const aMap = new Map(agentsRows.map((a) => [a.id, a]));
      res.json({
        agents: agentsRows,
        logs: logsRows.map((l) => ({
          ...l,
          agentName: aMap.get(l.agentId)?.name ?? 'Agent',
          agentKey: aMap.get(l.agentId)?.agentKey ?? 'agent',
        })),
      });
    } catch (err) {
      console.error('Agents fetch error:', err);
      res.status(500).json({ error: 'Failed to load AI agents' });
    }
  });

  // Rescue Teams, Volunteers & Assignments
  router.get('/rescue', async (_req, res) => {
    try {
      const [teamRows, volRows, assignRows, reqRows] = await Promise.all([
        db.select().from(rescueTeams).orderBy(rescueTeams.id),
        db.select().from(volunteers).orderBy(desc(volunteers.createdAt)),
        db.select().from(rescueAssignments).orderBy(desc(rescueAssignments.updatedAt)),
        db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)),
      ]);
      const tMap = new Map(teamRows.map((t) => [t.id, t]));
      const rMap = new Map(reqRows.map((r) => [r.id, r]));
      res.json({
        teams: teamRows,
        volunteers: volRows.map((v) => ({
          ...v,
          team: v.teamId ? tMap.get(v.teamId) ?? null : null,
        })),
        assignments: assignRows.map((a) => ({
          ...a,
          team: tMap.get(a.teamId) ?? null,
          request: rMap.get(a.requestId) ?? null,
        })),
        requests: reqRows,
      });
    } catch (err) {
      console.error('Rescue fetch error:', err);
      res.status(500).json({ error: 'Failed to load rescue coordination data' });
    }
  });

  router.post(
    '/rescue/teams',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          teamCode?: string;
          name?: string;
          specialization?: string;
          qualifications?: string;
          memberCount?: number;
          baseRegion?: string;
          contactPhone?: string;
        };
        if (!body.teamCode || !body.name || !body.specialization || !body.baseRegion) {
          res.status(400).json({ error: 'Team code, name, specialization, and base region are required' });
          return;
        }
        const inserted = await db
          .insert(rescueTeams)
          .values({
            teamCode: body.teamCode.trim().toUpperCase(),
            name: body.name.trim(),
            specialization: body.specialization.trim(),
            qualifications: body.qualifications?.trim() || 'Standard Field Search & First Aid',
            memberCount: Math.max(2, Number(body.memberCount ?? 6)),
            baseRegion: body.baseRegion.trim(),
            status: 'Available',
            contactPhone: body.contactPhone?.trim() || '+91-98400-10000',
          })
          .returning();

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'REGISTER_RESCUE_TEAM',
          entityType: 'RescueTeam',
          entityId: inserted[0].teamCode,
          details: `Registered rescue squad ${inserted[0].name} (${inserted[0].specialization})`,
        });

        broadcastEvent('rescue:updated', { team: inserted[0] });
        res.status(201).json({ team: inserted[0] });
      } catch (err) {
        console.error('Create rescue team error:', err);
        res.status(500).json({ error: 'Failed to register rescue team' });
      }
    },
  );

  router.post(
    '/rescue/volunteers',
    requireRole(['Administrator', 'Emergency Coordinator', 'Volunteer']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          fullName?: string;
          email?: string;
          phone?: string;
          skills?: string;
          region?: string;
          teamId?: number | null;
        };
        if (!body.fullName || !body.skills || !body.region) {
          res.status(400).json({ error: 'Full name, skills, and region are required' });
          return;
        }
        const inserted = await db
          .insert(volunteers)
          .values({
            fullName: body.fullName.trim(),
            email: body.email?.trim() || req.dbUser!.email,
            phone: body.phone?.trim() || '+91-98400-20000',
            skills: body.skills.trim(),
            region: body.region.trim(),
            teamId: body.teamId ? Number(body.teamId) : null,
            availability: body.teamId ? 'Deployed' : 'Available',
          })
          .returning();

        broadcastEvent('rescue:updated', { volunteer: inserted[0] });
        res.status(201).json({ volunteer: inserted[0] });
      } catch (err) {
        console.error('Create volunteer error:', err);
        res.status(500).json({ error: 'Failed to register volunteer' });
      }
    },
  );

  router.post(
    '/rescue/assign',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const { teamId, requestId, missionTitle, notes } = req.body as {
          teamId?: number;
          requestId?: number;
          missionTitle?: string;
          notes?: string;
        };
        if (!teamId || !requestId || !missionTitle) {
          res.status(400).json({ error: 'teamId, requestId, and missionTitle are required' });
          return;
        }

        const assignment = await db.transaction(async (tx) => {
          const teamRows = await tx.select().from(rescueTeams).where(eq(rescueTeams.id, Number(teamId))).limit(1);
          const reqRows = await tx
            .select()
            .from(emergencyRequests)
            .where(eq(emergencyRequests.id, Number(requestId)))
            .limit(1);
          if (teamRows.length === 0 || reqRows.length === 0) {
            throw new Error('Selected rescue team or emergency request not found');
          }

          await tx
            .update(rescueTeams)
            .set({ status: 'Assigned', updatedAt: new Date() })
            .where(eq(rescueTeams.id, teamRows[0].id));

          if (['REPORTED', 'VERIFIED', 'PRIORITIZED'].includes(reqRows[0].lifecycleStage)) {
            await tx
              .update(emergencyRequests)
              .set({ lifecycleStage: 'ASSIGNED', updatedAt: new Date() })
              .where(eq(emergencyRequests.id, reqRows[0].id));
          }

          const inserted = await tx
            .insert(rescueAssignments)
            .values({
              teamId: teamRows[0].id,
              requestId: reqRows[0].id,
              missionTitle: missionTitle.trim(),
              taskProgress: 'Assigned',
              progressPct: 15,
              assignedBy: req.dbUser!.email,
              notes: (notes ?? '').trim(),
            })
            .returning();

          await tx.insert(incidentUpdates).values({
            requestId: reqRows[0].id,
            stage: 'ASSIGNED',
            authorEmail: req.dbUser!.email,
            authorRole: req.dbUser!.role,
            note: `Assigned ${teamRows[0].name} (${teamRows[0].teamCode}) — ${missionTitle.trim()}`,
          });

          await tx.insert(notifications).values({
            type: 'Emergency',
            severity: 'Info',
            title: `Rescue Team Assigned · ${teamRows[0].teamCode}`,
            message: `${teamRows[0].name} deployed to ${reqRows[0].locationName} (${reqRows[0].requestCode}).`,
            relatedEntityId: reqRows[0].requestCode,
          });

          await tx.insert(auditLogs).values({
            userId: req.dbUser!.id,
            userEmail: req.dbUser!.email,
            userRole: req.dbUser!.role,
            action: 'ASSIGN_RESCUE_TEAM',
            entityType: 'RescueAssignment',
            entityId: `${teamRows[0].teamCode}->${reqRows[0].requestCode}`,
            details: `Dispatched ${teamRows[0].name} on mission: ${missionTitle.trim()}`,
          });

          return inserted[0];
        });

        broadcastEvent('rescue:updated', { assignment });
        res.status(201).json({ assignment });
      } catch (err) {
        console.error('Rescue assign error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to assign rescue team',
        });
      }
    },
  );

  router.patch(
    '/rescue/assignments/:id',
    requireRole(['Administrator', 'Emergency Coordinator', 'Rescue Personnel']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid assignment ID' });
          return;
        }
        const { taskProgress, progressPct, notes } = req.body as {
          taskProgress?: string;
          progressPct?: number;
          notes?: string;
        };

        const updated = await db.transaction(async (tx) => {
          const existing = await tx
            .select()
            .from(rescueAssignments)
            .where(eq(rescueAssignments.id, id))
            .limit(1);
          if (existing.length === 0) return null;

          const curr = existing[0];
          const nextProg = taskProgress ?? curr.taskProgress;
          const nextPct =
            progressPct !== undefined
              ? Math.min(100, Math.max(0, Number(progressPct)))
              : nextProg === 'Completed'
                ? 100
                : nextProg === 'On Site'
                  ? 65
                  : nextProg === 'En Route'
                    ? 35
                    : curr.progressPct;

          const rows = await tx
            .update(rescueAssignments)
            .set({
              taskProgress: nextProg,
              progressPct: nextPct,
              ...(notes !== undefined ? { notes: notes.trim() } : {}),
              updatedAt: new Date(),
            })
            .where(eq(rescueAssignments.id, id))
            .returning();

          if (nextProg === 'Completed') {
            await tx
              .update(rescueTeams)
              .set({ status: 'Available', updatedAt: new Date() })
              .where(eq(rescueTeams.id, curr.teamId));
            await tx.insert(incidentUpdates).values({
              requestId: curr.requestId,
              stage: 'RESPONDING',
              authorEmail: req.dbUser!.email,
              authorRole: req.dbUser!.role,
              note: `Field rescue mission "${curr.missionTitle}" completed.`,
            });
          } else if (nextProg === 'On Site' || nextProg === 'En Route') {
            await tx
              .update(rescueTeams)
              .set({ status: 'Responding', updatedAt: new Date() })
              .where(eq(rescueTeams.id, curr.teamId));
          }

          return rows[0];
        });

        if (!updated) {
          res.status(404).json({ error: 'Rescue assignment not found' });
          return;
        }
        broadcastEvent('rescue:updated', { assignment: updated });
        res.json({ assignment: updated });
      } catch (err) {
        console.error('Update rescue assignment error:', err);
        res.status(500).json({ error: 'Failed to update rescue assignment' });
      }
    },
  );

  // Emergency Shelters
  router.get('/shelters', async (_req, res) => {
    try {
      const rows = await db.select().from(shelters).orderBy(shelters.id);
      res.json({ shelters: rows });
    } catch (err) {
      console.error('Shelters fetch error:', err);
      res.status(500).json({ error: 'Failed to load shelters' });
    }
  });

  router.post(
    '/shelters',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          code?: string;
          name?: string;
          region?: string;
          latitude?: number;
          longitude?: number;
          capacity?: number;
          facilities?: string;
        };
        if (!body.code || !body.name || !body.region) {
          res.status(400).json({ error: 'Shelter code, name, and region are required' });
          return;
        }
        const inserted = await db
          .insert(shelters)
          .values({
            code: body.code.trim().toUpperCase(),
            name: body.name.trim(),
            region: body.region.trim(),
            latitude: Number(body.latitude ?? 13.05),
            longitude: Number(body.longitude ?? 80.12),
            capacity: Math.max(20, Number(body.capacity ?? 250)),
            occupied: 0,
            status: 'Open',
            facilities: body.facilities?.trim() || 'Medical Bay · Drinking Water · Power Backup',
          })
          .returning();

        broadcastEvent('rescue:updated', { shelter: inserted[0] });
        res.status(201).json({ shelter: inserted[0] });
      } catch (err) {
        console.error('Create shelter error:', err);
        res.status(500).json({ error: 'Failed to create shelter' });
      }
    },
  );

  router.patch(
    '/shelters/:id',
    requireRole(['Administrator', 'Emergency Coordinator', 'Volunteer', 'Rescue Personnel']),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveIntId(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Invalid shelter ID' });
          return;
        }
        const existing = await db.select().from(shelters).where(eq(shelters.id, id)).limit(1);
        if (existing.length === 0) {
          res.status(404).json({ error: 'Shelter not found' });
          return;
        }
        const curr = existing[0];
        const { occupied, status } = req.body as { occupied?: number; status?: string };
        const nextOcc =
          occupied !== undefined ? Math.max(0, Math.min(curr.capacity, Number(occupied))) : curr.occupied;
        const autoStatus =
          status ??
          (nextOcc >= curr.capacity
            ? 'Full'
            : nextOcc >= Math.floor(curr.capacity * 0.75)
              ? 'Near Capacity'
              : 'Open');

        const updated = await db
          .update(shelters)
          .set({
            occupied: nextOcc,
            status: autoStatus,
            updatedAt: new Date(),
          })
          .where(eq(shelters.id, id))
          .returning();

        broadcastEvent('rescue:updated', { shelter: updated[0] });
        res.json({ shelter: updated[0] });
      } catch (err) {
        console.error('Update shelter error:', err);
        res.status(500).json({ error: 'Failed to update shelter occupancy' });
      }
    },
  );

  // Map Snapshot
  router.get('/map/snapshot', async (_req, res) => {
    try {
      const [disRows, reqRows, whRows, vehRows, dlvRows, routeRows, shelterRows, teamRows] = await Promise.all([
        db.select().from(disasters),
        db.select().from(emergencyRequests),
        db.select().from(warehouses),
        db.select().from(vehicles),
        db.select().from(deliveries),
        db.select().from(deliveryRoutes),
        db.select().from(shelters),
        db.select().from(rescueTeams),
      ]);
      res.json({
        disasters: disRows,
        requests: reqRows,
        warehouses: whRows,
        vehicles: vehRows,
        deliveries: dlvRows,
        routes: routeRows,
        shelters: shelterRows,
        rescueTeams: teamRows,
      });
    } catch (err) {
      console.error('Map snapshot error:', err);
      res.status(500).json({ error: 'Failed to load map snapshot' });
    }
  });

  // Analytics & Export
  router.get('/analytics', async (req, res) => {
    try {
      const days = Math.max(1, Number((req.query['days'] as string) ?? '30'));
      const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000);

      const [reqRows, dlvRows, invRows, whRows, vehRows, agentRows, logRows] = await Promise.all([
        db.select().from(emergencyRequests).where(gte(emergencyRequests.createdAt, cutoff)),
        db.select().from(deliveries).where(gte(deliveries.createdAt, cutoff)),
        db.select().from(inventory),
        db.select().from(warehouses),
        db.select().from(vehicles),
        db.select().from(aiAgents),
        db.select().from(agentExecutionLogs).where(gte(agentExecutionLogs.createdAt, cutoff)),
      ]);

      const completed = dlvRows.filter((d) => d.status === 'Delivered');
      const avgDeliveryMin =
        completed.length > 0
          ? Math.round(
              completed.reduce((s, d) => s + (d.actualDeliveryMinutes ?? d.estimatedEtaMinutes), 0) /
                completed.length,
            )
          : 0;

      const totalStock = invRows.reduce((s, i) => s + i.availableQuantity, 0);
      const reservedStock = invRows.reduce((s, i) => s + i.reservedQuantity, 0);
      const supplyUtilizationPct =
        totalStock > 0 ? Math.round((reservedStock / totalStock) * 100) : 0;

      const activeFleet = vehRows.filter((v) => v.status === 'In Transit' || v.status === 'Assigned').length;
      const operationalFleet = vehRows.filter((v) => v.status !== 'Maintenance').length;
      const vehicleUtilizationPct =
        operationalFleet > 0 ? Math.round((activeFleet / operationalFleet) * 100) : 0;

      const warehouseDistribution = whRows.map((w) => {
        const wItems = invRows.filter((i) => i.warehouseId === w.id);
        return {
          name: w.code,
          fullName: w.name,
          available: wItems.reduce((s, i) => s + Math.max(0, i.availableQuantity - i.reservedQuantity), 0),
          reserved: wItems.reduce((s, i) => s + i.reservedQuantity, 0),
        };
      });

      const requestTrend = ['Pending', 'Planned', 'In Transit', 'Delivered'].map((status) => ({
        status,
        count: reqRows.filter((r) => r.status === status).length,
      }));

      const agentStats = agentRows.map((a) => ({
        name: a.agentKey.toUpperCase(),
        executions: a.executionCount,
        avgLatencyMs: a.avgLatencyMs,
        logsInPeriod: logRows.filter((l) => l.agentId === a.id).length,
      }));

      res.json({
        summary: {
          totalRequests: reqRows.length,
          completedDeliveries: completed.length,
          avgDeliveryMinutes: avgDeliveryMin,
          supplyUtilizationPct,
          vehicleUtilizationPct,
        },
        warehouseDistribution,
        requestTrend,
        agentStats,
      });
    } catch (err) {
      console.error('Analytics fetch error:', err);
      res.status(500).json({ error: 'Failed to load analytics' });
    }
  });

  router.get('/reports/export.csv', async (_req, res) => {
    try {
      const [dlvRows, reqRows] = await Promise.all([
        db.select().from(deliveries).orderBy(desc(deliveries.createdAt)),
        db.select().from(emergencyRequests),
      ]);
      const rMap = new Map(reqRows.map((r) => [r.id, r]));

      const lines = [
        'DeliveryCode,RequestCode,Location,Priority,Status,ProgressPct,EstimatedEtaMin,ActualMin,ApprovedBy,Summary',
      ];
      for (const d of dlvRows) {
        const r = rMap.get(d.requestId);
        const escape = (v: string | number | null | undefined) =>
          `"${String(v ?? '').replace(/"/g, '""')}"`;
        lines.push(
          [
            escape(d.deliveryCode),
            escape(r?.requestCode ?? ''),
            escape(r?.locationName ?? ''),
            escape(r?.priority ?? ''),
            escape(d.status),
            escape(d.progressPct),
            escape(d.estimatedEtaMinutes),
            escape(d.actualDeliveryMinutes ?? ''),
            escape(d.approvedBy ?? ''),
            escape(d.reportSummary),
          ].join(','),
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="resq-ai-operations-report.csv"');
      res.send(lines.join('\n'));
    } catch (err) {
      console.error('CSV export error:', err);
      res.status(500).json({ error: 'Failed to export CSV report' });
    }
  });

  // Notifications
  router.get('/notifications', async (_req, res) => {
    try {
      const rows = await db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(60);
      res.json({ notifications: rows });
    } catch (err) {
      console.error('Notifications fetch error:', err);
      res.status(500).json({ error: 'Failed to load notifications' });
    }
  });

  router.post('/notifications/mark-read', async (req, res) => {
    try {
      const { id } = req.body as { id?: number };
      if (id) {
        await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
      } else {
        await db.update(notifications).set({ isRead: true });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Mark read error:', err);
      res.status(500).json({ error: 'Failed to update notification state' });
    }
  });

  router.post(
    '/announcements',
    requireRole(['Administrator', 'Emergency Coordinator']),
    async (req: AuthRequest, res) => {
      try {
        const { title, message, severity } = req.body as {
          title?: string;
          message?: string;
          severity?: 'Info' | 'Warning' | 'Critical' | 'Success';
        };
        if (!title || !message) {
          res.status(400).json({ error: 'Announcement title and message are required' });
          return;
        }
        const inserted = await db
          .insert(notifications)
          .values({
            type: 'Emergency',
            severity: severity ?? 'Warning',
            title: `Broadcast · ${title.trim()}`,
            message: `${message.trim()} (Issued by ${req.dbUser!.fullName})`,
            relatedEntityId: 'CMD-BROADCAST',
          })
          .returning();

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'COMMAND_BROADCAST',
          entityType: 'Announcement',
          entityId: String(inserted[0].id),
          details: `Broadcasted alert: ${title.trim()}`,
        });

        broadcastEvent('announcement', inserted[0]);
        res.status(201).json({ notification: inserted[0] });
      } catch (err) {
        console.error('Announcement broadcast error:', err);
        res.status(500).json({ error: 'Failed to broadcast command announcement' });
      }
    },
  );

  // Users, Roles & Audit Logs
  router.get('/roles', async (_req, res) => {
    try {
      const rows = await db.select().from(roles).orderBy(roles.id);
      res.json({ roles: rows });
    } catch (err) {
      console.error('Roles fetch error:', err);
      res.status(500).json({ error: 'Failed to load roles' });
    }
  });

  router.get('/users', requireRole(['Administrator']), async (_req, res) => {
    try {
      const rows = await db.select().from(users).orderBy(users.id);
      res.json({ users: rows });
    } catch (err) {
      console.error('Users fetch error:', err);
      res.status(500).json({ error: 'Failed to load users' });
    }
  });

  router.patch(
    '/users/:id/role',
    requireRole(['Administrator']),
    async (req: AuthRequest, res) => {
      try {
        const targetId = parsePositiveIntId(req.params['id']);
        if (!targetId) {
          res.status(400).json({ error: 'Invalid user ID' });
          return;
        }
        const { role, status } = req.body as { role?: AppRole; status?: string };
        const validRoles: AppRole[] = [
          'Administrator',
          'Emergency Coordinator',
          'Warehouse Manager',
          'Logistics Operator',
          'Rescue Personnel',
          'Volunteer',
          'Regular User',
        ];
        if (role && !validRoles.includes(role)) {
          res.status(400).json({ error: 'Invalid role specified' });
          return;
        }

        let roleId: number | undefined;
        if (role) {
          const rRows = await db.select().from(roles).where(eq(roles.name, role)).limit(1);
          roleId = rRows[0]?.id;
        }

        const updated = await db
          .update(users)
          .set({
            ...(role ? { role, roleId } : {}),
            ...(status ? { status } : {}),
            updatedAt: new Date(),
          })
          .where(eq(users.id, targetId))
          .returning();

        if (updated.length === 0) {
          res.status(404).json({ error: 'User not found' });
          return;
        }

        await db.insert(auditLogs).values({
          userId: req.dbUser!.id,
          userEmail: req.dbUser!.email,
          userRole: req.dbUser!.role,
          action: 'UPDATE_USER_ROLE',
          entityType: 'User',
          entityId: updated[0].email,
          details: `Updated role=${updated[0].role}, status=${updated[0].status}`,
        });

        res.json({ user: updated[0] });
      } catch (err) {
        console.error('Update user role error:', err);
        res.status(500).json({ error: 'Failed to update user role' });
      }
    },
  );

  router.get('/audit-logs', async (_req, res) => {
    try {
      const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(60);
      res.json({ auditLogs: rows });
    } catch (err) {
      console.error('Audit logs error:', err);
      res.status(500).json({ error: 'Failed to load audit logs' });
    }
  });

  router.get('/system/status', async (_req, res) => {
    const geminiKey = process.env['GEMINI_API_KEY']?.trim();
    const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY' && geminiKey.length > 10);
    const dbCount = await db.select({ count: sql<number>`count(*)::int` }).from(warehouses);
    res.json({
      weatherMode: isLiveWeatherConfigured() ? 'Live OpenWeather Feed' : 'Simulation Mode (No Live Weather Key)',
      aiMode: geminiConfigured ? 'Gemini AI (gemini-4-hydrogen) + Deterministic Fallback' : 'Deterministic Rule Engine',
      gpsMode: 'Simulated GPS Telemetry (Device Integration Ready)',
      wsClients: getActiveClientCount(),
      warehousesOnline: dbCount[0]?.count ?? 0,
    });
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return router;
}
