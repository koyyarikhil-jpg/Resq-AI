import { eq, sql } from 'drizzle-orm';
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
  shelters,
  vehicles,
  volunteers,
  warehouses,
} from '../src/db/schema.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const existingAgents = await db.select({ count: sql<number>`count(*)::int` }).from(aiAgents);
      if ((existingAgents[0]?.count ?? 0) === 0) {
        await db
          .insert(aiAgents)
          .values([
            {
              agentKey: 'weather',
              name: 'Agent A · Weather Intelligence',
              roleTitle: 'Meteorological & Hazard Analyst',
              status: 'Active',
              responsibilities:
                'Analyze rainfall, wind shear, flood crest telemetry, and assess weather-induced delivery corridor risks.',
              latestActivity: 'Monitoring Kaveri Basin monsoon squall cell (118 mm/hr)',
              lastInputJson: JSON.stringify({ region: 'Tamil Nadu Coastal & Basin', rainfallMm: 118, windKmh: 64 }),
              lastOutputJson: JSON.stringify({ riskIndex: 0.78, advisory: 'Avoid low-lying river causeways' }),
              executionCount: 14,
              avgLatencyMs: 120,
            },
            {
              agentKey: 'supply',
              name: 'Agent B · Supply Management',
              roleTitle: 'Multi-Warehouse Inventory Allocator',
              status: 'Active',
              responsibilities:
                'Track stock levels across regional depots, flag shortages, and match requests across multiple warehouses without overselling.',
              latestActivity: 'Indexed 11 resource lines across 3 regional hubs',
              lastInputJson: JSON.stringify({ warehouses: 3, activeSKUs: 11 }),
              lastOutputJson: JSON.stringify({ lowStockAlerts: 1, readinessPct: 94 }),
              executionCount: 19,
              avgLatencyMs: 95,
            },
            {
              agentKey: 'vehicle',
              name: 'Agent C · Vehicle Management',
              roleTitle: 'Fleet Capacity & Dispatch Matcher',
              status: 'Active',
              responsibilities:
                'Monitor fleet availability, cargo payload limits, amphibious capability, and driver readiness.',
              latestActivity: '4 relief vehicles staged and cleared for dispatch',
              lastInputJson: JSON.stringify({ totalFleet: 5, available: 3 }),
              lastOutputJson: JSON.stringify({ recommendedClass: '4x4 Amphibious Carrier' }),
              executionCount: 16,
              avgLatencyMs: 82,
            },
            {
              agentKey: 'route',
              name: 'Agent D · Route Optimisation',
              roleTitle: 'Safe Corridor & ETA Path Planner',
              status: 'Active',
              responsibilities:
                'Evaluate primary and alternative corridors against road closures, bridge washouts, and storm cells.',
              latestActivity: 'Computed elevated bypass corridor avoiding NH-45 flood zone',
              lastInputJson: JSON.stringify({ hazards: 2, candidateRoutes: 2 }),
              lastOutputJson: JSON.stringify({ safestCorridor: 'Elevated Bypass NH-48', etaMin: 74 }),
              executionCount: 15,
              avgLatencyMs: 140,
            },
            {
              agentKey: 'order',
              name: 'Agent E · Emergency Order',
              roleTitle: 'Triage & Urgency Classification',
              status: 'Active',
              responsibilities:
                'Ingest field requests, score population impact, classify priority tiers, and queue allocations.',
              latestActivity: 'Prioritized Critical flood relief order REQ-2026-001',
              lastInputJson: JSON.stringify({ affectedPeople: 1450, disasterSeverity: 'Critical' }),
              lastOutputJson: JSON.stringify({ priority: 'Critical', urgencyScore: 96 }),
              executionCount: 22,
              avgLatencyMs: 65,
            },
            {
              agentKey: 'orchestrator',
              name: 'Agent F · Central Orchestrator',
              roleTitle: 'Swarm Consensus & Relief Planner',
              status: 'Active',
              responsibilities:
                'Synthesize outputs from Agents A–E, resolve multi-warehouse conflicts, and build human-approvable dispatch plans.',
              latestActivity: 'Coordinating multi-depot flood response workflow',
              lastInputJson: JSON.stringify({ swarmAgents: 5, pendingApproval: true }),
              lastOutputJson: JSON.stringify({ status: 'Plan Ready for Command Approval' }),
              executionCount: 12,
              avgLatencyMs: 280,
            },
          ])
          .onConflictDoNothing({ target: aiAgents.agentKey });
      }

      const existingWarehouses = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(warehouses);
      if ((existingWarehouses[0]?.count ?? 0) === 0) {

      // Seed Warehouses A, B, C
      const insertedWarehouses = await db
        .insert(warehouses)
        .values([
          {
            code: 'WH-A',
            name: 'Warehouse A · Central Food & Hydration Hub',
            city: 'Chennai North',
            region: 'Tamil Nadu Coastal',
            latitude: 13.1143,
            longitude: 80.2485,
            managerName: 'Arvind Subramanian',
            contactPhone: '+91-44-2819-4401',
            capacityUnits: 15000,
            status: 'Operational',
          },
          {
            code: 'WH-B',
            name: 'Warehouse B · Medical & Trauma Depot',
            city: 'Vellore',
            region: 'Northern Interior',
            latitude: 12.9165,
            longitude: 79.1325,
            managerName: 'Dr. Meenakshi Rao',
            contactPhone: '+91-416-224-9910',
            capacityUnits: 8000,
            status: 'Operational',
          },
          {
            code: 'WH-C',
            name: 'Warehouse C · Shelter & Thermal Reserve',
            city: 'Kanchipuram',
            region: 'Central Basin',
            latitude: 12.8342,
            longitude: 79.7036,
            managerName: 'Karthik Natarajan',
            contactPhone: '+91-44-2722-6180',
            capacityUnits: 12000,
            status: 'Operational',
          },
        ])
        .returning();

      const whA = insertedWarehouses[0];
      const whB = insertedWarehouses[1];
      const whC = insertedWarehouses[2];

      // Seed Inventory across Warehouses A, B, C
      const insertedInventory = await db
        .insert(inventory)
        .values([
          {
            warehouseId: whA.id,
            productName: 'Food Packets',
            category: 'Food Packets',
            availableQuantity: 1200,
            reservedQuantity: 0,
            minimumStockLevel: 300,
            unit: 'packets',
            status: 'Adequate',
          },
          {
            warehouseId: whA.id,
            productName: 'Drinking Water Bottles',
            category: 'Drinking Water',
            availableQuantity: 2500,
            reservedQuantity: 0,
            minimumStockLevel: 500,
            unit: 'bottles',
            status: 'Adequate',
          },
          {
            warehouseId: whA.id,
            productName: 'Solar Lanterns & Chargers',
            category: 'Emergency Equipment',
            availableQuantity: 85,
            reservedQuantity: 0,
            minimumStockLevel: 100,
            unit: 'units',
            status: 'Low Stock',
          },
          {
            warehouseId: whB.id,
            productName: 'First-Aid Kits',
            category: 'First-Aid Kits',
            availableQuantity: 250,
            reservedQuantity: 0,
            minimumStockLevel: 80,
            unit: 'kits',
            status: 'Adequate',
          },
          {
            warehouseId: whB.id,
            productName: 'Essential Medicines Pack',
            category: 'Medicines',
            availableQuantity: 600,
            reservedQuantity: 0,
            minimumStockLevel: 150,
            unit: 'packs',
            status: 'Adequate',
          },
          {
            warehouseId: whB.id,
            productName: 'Water Purification Tablets',
            category: 'Medicines',
            availableQuantity: 1800,
            reservedQuantity: 0,
            minimumStockLevel: 400,
            unit: 'strips',
            status: 'Adequate',
          },
          {
            warehouseId: whC.id,
            productName: 'Blankets',
            category: 'Blankets',
            availableQuantity: 800,
            reservedQuantity: 0,
            minimumStockLevel: 200,
            unit: 'pieces',
            status: 'Adequate',
          },
          {
            warehouseId: whC.id,
            productName: 'Weatherproof Clothing Sets',
            category: 'Clothing',
            availableQuantity: 500,
            reservedQuantity: 0,
            minimumStockLevel: 150,
            unit: 'sets',
            status: 'Adequate',
          },
          {
            warehouseId: whC.id,
            productName: 'Inflatable Rescue Boats',
            category: 'Emergency Equipment',
            availableQuantity: 14,
            reservedQuantity: 0,
            minimumStockLevel: 10,
            unit: 'boats',
            status: 'Adequate',
          },
        ])
        .returning();

      await db.insert(inventoryTransactions).values(
        insertedInventory.slice(0, 4).map((item) => ({
          inventoryId: item.id,
          transactionType: 'Restock',
          quantityDelta: item.availableQuantity,
          previousQty: 0,
          newQty: item.availableQuantity,
          performedBy: 'System Initialization',
          notes: 'Initial strategic depot stock baseline',
        })),
      );

      // Seed Drivers & Vehicles
      const insertedDrivers = await db
        .insert(drivers)
        .values([
          { name: 'Suresh Menon', licenseNumber: 'TN-01-2019-4481', phone: '+91-98401-22110', status: 'On Duty' },
          { name: 'Priya Dharshini', licenseNumber: 'TN-09-2020-7712', phone: '+91-98401-33491', status: 'On Duty' },
          { name: 'Vikramjit Singh', licenseNumber: 'TN-23-2018-1190', phone: '+91-98401-55204', status: 'On Duty' },
          { name: 'Ananya Krishnan', licenseNumber: 'TN-21-2021-9032', phone: '+91-98401-77812', status: 'On Duty' },
          { name: 'Mohammed Farooq', licenseNumber: 'TN-07-2017-6620', phone: '+91-98401-88901', status: 'Off Duty' },
        ])
        .returning();

      const insertedVehicles = await db
        .insert(vehicles)
        .values([
          {
            vehicleCode: 'RESQ-TRK-01',
            vehicleType: '4x4 Amphibious Carrier',
            driverId: insertedDrivers[0].id,
            warehouseId: whA.id,
            currentLat: 13.1143,
            currentLng: 80.2485,
            currentLocationName: 'Warehouse A · Chennai North',
            maxCapacityKg: 6500,
            status: 'Available',
            etaMinutes: 0,
            gpsMode: 'Simulated',
          },
          {
            vehicleCode: 'RESQ-TRK-02',
            vehicleType: 'Heavy Relief Truck',
            driverId: insertedDrivers[1].id,
            warehouseId: whA.id,
            currentLat: 13.025,
            currentLng: 80.182,
            currentLocationName: 'Guindy Logistics Corridor',
            maxCapacityKg: 9000,
            status: 'In Transit',
            etaMinutes: 28,
            gpsMode: 'Simulated',
          },
          {
            vehicleCode: 'RESQ-MED-03',
            vehicleType: 'Refrigerated Medical Van',
            driverId: insertedDrivers[2].id,
            warehouseId: whB.id,
            currentLat: 12.9165,
            currentLng: 79.1325,
            currentLocationName: 'Warehouse B · Vellore',
            maxCapacityKg: 3500,
            status: 'Available',
            etaMinutes: 0,
            gpsMode: 'Simulated',
          },
          {
            vehicleCode: 'RESQ-SHL-04',
            vehicleType: 'Heavy Relief Truck',
            driverId: insertedDrivers[3].id,
            warehouseId: whC.id,
            currentLat: 12.8342,
            currentLng: 79.7036,
            currentLocationName: 'Warehouse C · Kanchipuram',
            maxCapacityKg: 8000,
            status: 'Available',
            etaMinutes: 0,
            gpsMode: 'Simulated',
          },
          {
            vehicleCode: 'RESQ-AUX-05',
            vehicleType: 'Cargo Pickup',
            driverId: insertedDrivers[4].id,
            warehouseId: whC.id,
            currentLat: 12.841,
            currentLng: 79.711,
            currentLocationName: 'Warehouse C Maintenance Bay',
            maxCapacityKg: 2200,
            status: 'Maintenance',
            etaMinutes: 0,
            gpsMode: 'Simulated',
          },
        ])
        .returning();

      // Seed Disasters & Affected Locations
      const insertedDisasters = await db
        .insert(disasters)
        .values([
          {
            code: 'DIS-2026-01',
            title: 'Kaveri Basin Riverine Flash Flood',
            type: 'Flood',
            severity: 'Critical',
            status: 'Active',
            region: 'Tiruvallur & Kaveri Basin',
            latitude: 13.0112,
            longitude: 79.9214,
            description:
              'Overflowing river embankment has submerged low-lying village access roads across Sector 4. Immediate food, clean water, trauma kits, and thermal blankets required.',
            weatherTempC: 25.8,
            weatherRainfallMm: 118.4,
            weatherWindKmh: 64.0,
            weatherCondition: 'Severe Monsoon Downpour (Simulated)',
            weatherSource: 'simulation',
            affectedPopulation: 1450,
          },
          {
            code: 'DIS-2026-02',
            title: 'Bay of Bengal Cyclonic Squall Warning',
            type: 'Cyclone',
            severity: 'High',
            status: 'Active',
            region: 'Cuddalore Coastline',
            latitude: 11.748,
            longitude: 79.7714,
            description:
              'High-velocity coastal squall approaching shoreline fishing settlements. Elevated winds impacting coastal highway transit.',
            weatherTempC: 27.1,
            weatherRainfallMm: 76.2,
            weatherWindKmh: 92.5,
            weatherCondition: 'Cyclonic Gale Winds (Simulated)',
            weatherSource: 'simulation',
            affectedPopulation: 3200,
          },
          {
            code: 'DIS-2026-03',
            title: 'Nilgiris Foothill Slope Landslide',
            type: 'Landslide',
            severity: 'Moderate',
            status: 'Monitoring',
            region: 'Western Ghats Foothills',
            latitude: 12.519,
            longitude: 78.625,
            description:
              'Soil saturation triggered a partial road blockage along Ghat Section 2. Emergency medical kits pre-staged.',
            weatherTempC: 21.4,
            weatherRainfallMm: 48.0,
            weatherWindKmh: 29.0,
            weatherCondition: 'Persistent Rain & Fog (Simulated)',
            weatherSource: 'simulation',
            affectedPopulation: 480,
          },
        ])
        .returning();

      const insertedLocations = await db
        .insert(affectedLocations)
        .values([
          {
            disasterId: insertedDisasters[0].id,
            name: 'Kaveri Basin Village (Sector 4)',
            district: 'Tiruvallur',
            latitude: 13.0112,
            longitude: 79.9214,
            severity: 'Critical',
            populationAffected: 1450,
            accessStatus: 'Flooded',
          },
          {
            disasterId: insertedDisasters[1].id,
            name: 'Cuddalore Harbor Ward 7',
            district: 'Cuddalore',
            latitude: 11.748,
            longitude: 79.7714,
            severity: 'High',
            populationAffected: 3200,
            accessStatus: 'Restricted',
          },
          {
            disasterId: insertedDisasters[2].id,
            name: 'Yelagiri Foothill Settlement',
            district: 'Tirupattur',
            latitude: 12.519,
            longitude: 78.625,
            severity: 'Moderate',
            populationAffected: 480,
            accessStatus: 'Restricted',
          },
        ])
        .returning();

      // Seed Emergency Requests (including the flagship Flood Scenario request + 1 in-transit + 1 delivered for analytics)
      const insertedRequests = await db
        .insert(emergencyRequests)
        .values([
          {
            requestCode: 'REQ-2026-001',
            disasterId: insertedDisasters[0].id,
            locationId: insertedLocations[0].id,
            requesterName: 'Inspector Rameshwar',
            organization: 'District Flood Relief Cell',
            locationName: 'Kaveri Basin Village (Sector 4)',
            latitude: 13.0112,
            longitude: 79.9214,
            emergencyType: 'Flood',
            affectedPeople: 1450,
            priority: 'Critical',
            status: 'Pending',
            notes:
              'Primary bridge submerged under 1.2m water. Multi-warehouse relief convoy needed for 1,450 stranded residents.',
          },
          {
            requestCode: 'REQ-2026-002',
            disasterId: insertedDisasters[1].id,
            locationId: insertedLocations[1].id,
            requesterName: 'Dr. Kavitha Sundar',
            organization: 'Coastal Trauma Network',
            locationName: 'Cuddalore Harbor Ward 7',
            latitude: 11.748,
            longitude: 79.7714,
            emergencyType: 'Cyclone',
            affectedPeople: 920,
            priority: 'High',
            status: 'In Transit',
            notes: 'Coastal shelter replenishment currently en route via inland NH-32 corridor.',
            orchestrationSummary:
              'Swarm verified Warehouse A & B allocations and routed RESQ-TRK-02 via inland highway to bypass coastal wind shear.',
          },
          {
            requestCode: 'REQ-2026-003',
            disasterId: insertedDisasters[2].id,
            locationId: insertedLocations[2].id,
            requesterName: 'T. Balaji',
            organization: 'Ghat Volunteer Corps',
            locationName: 'Yelagiri Foothill Settlement',
            latitude: 12.519,
            longitude: 78.625,
            emergencyType: 'Landslide',
            affectedPeople: 480,
            priority: 'Medium',
            status: 'Delivered',
            notes: 'Completed relief drop prior to dusk.',
            orchestrationSummary:
              'Delivered 150 food packets and 60 first-aid kits from Warehouse B in 52 minutes.',
          },
        ])
        .returning();

      // Request items for REQ-2026-001 (exact scenario from specification!)
      await db.insert(requestItems).values([
        {
          requestId: insertedRequests[0].id,
          itemName: 'Food Packets',
          category: 'Food Packets',
          quantityRequired: 500,
          quantityAllocated: 0,
          unit: 'packets',
        },
        {
          requestId: insertedRequests[0].id,
          itemName: 'Drinking Water Bottles',
          category: 'Drinking Water',
          quantityRequired: 1000,
          quantityAllocated: 0,
          unit: 'bottles',
        },
        {
          requestId: insertedRequests[0].id,
          itemName: 'First-Aid Kits',
          category: 'First-Aid Kits',
          quantityRequired: 100,
          quantityAllocated: 0,
          unit: 'kits',
        },
        {
          requestId: insertedRequests[0].id,
          itemName: 'Blankets',
          category: 'Blankets',
          quantityRequired: 200,
          quantityAllocated: 0,
          unit: 'pieces',
        },
        // Items for REQ-2026-002 (in transit)
        {
          requestId: insertedRequests[1].id,
          itemName: 'Food Packets',
          category: 'Food Packets',
          quantityRequired: 300,
          quantityAllocated: 300,
          unit: 'packets',
        },
        {
          requestId: insertedRequests[1].id,
          itemName: 'Drinking Water Bottles',
          category: 'Drinking Water',
          quantityRequired: 600,
          quantityAllocated: 600,
          unit: 'bottles',
        },
        // Items for REQ-2026-003 (delivered)
        {
          requestId: insertedRequests[2].id,
          itemName: 'First-Aid Kits',
          category: 'First-Aid Kits',
          quantityRequired: 60,
          quantityAllocated: 60,
          unit: 'kits',
        },
        {
          requestId: insertedRequests[2].id,
          itemName: 'Blankets',
          category: 'Blankets',
          quantityRequired: 120,
          quantityAllocated: 120,
          unit: 'pieces',
        },
      ]);

      // Seed active & completed deliveries
      const insertedDeliveries = await db
        .insert(deliveries)
        .values([
          {
            deliveryCode: 'DLV-2026-101',
            requestId: insertedRequests[1].id,
            vehicleId: insertedVehicles[1].id,
            warehouseId: whA.id,
            status: 'In Transit',
            progressPct: 62,
            estimatedEtaMinutes: 28,
            allocationPlanJson: JSON.stringify([
              { warehouseCode: 'WH-A', warehouseName: whA.name, productName: 'Food Packets', quantity: 300 },
              { warehouseCode: 'WH-A', warehouseName: whA.name, productName: 'Drinking Water Bottles', quantity: 600 },
            ]),
            approvedBy: 'Command Center Ops',
            dispatchedAt: new Date(Date.now() - 42 * 60 * 1000),
            reportSummary: 'Convoy progressing along inland NH-32 bypass; 62% complete.',
          },
          {
            deliveryCode: 'DLV-2026-098',
            requestId: insertedRequests[2].id,
            vehicleId: insertedVehicles[2].id,
            warehouseId: whB.id,
            status: 'Delivered',
            progressPct: 100,
            estimatedEtaMinutes: 55,
            actualDeliveryMinutes: 52,
            allocationPlanJson: JSON.stringify([
              { warehouseCode: 'WH-B', warehouseName: whB.name, productName: 'First-Aid Kits', quantity: 60 },
              { warehouseCode: 'WH-C', warehouseName: whC.name, productName: 'Blankets', quantity: 120 },
            ]),
            approvedBy: 'Command Center Ops',
            dispatchedAt: new Date(Date.now() - 5 * 3600 * 1000),
            deliveredAt: new Date(Date.now() - 4 * 3600 * 1000),
            reportSummary: 'All 180 emergency items received and signed off at Yelagiri Foothill Settlement.',
          },
        ])
        .returning();

      await db
        .update(vehicles)
        .set({ assignedDeliveryId: insertedDeliveries[0].id })
        .where(eq(vehicles.id, insertedVehicles[1].id));

      // Seed Delivery Routes
      await db.insert(deliveryRoutes).values([
        {
          deliveryId: insertedDeliveries[0].id,
          routeName: 'Inland NH-32 Elevated Corridor (Recommended)',
          originName: 'Warehouse A · Chennai North',
          destinationName: 'Cuddalore Harbor Ward 7',
          distanceKm: 184.5,
          estimatedMinutes: 195,
          riskLevel: 'Moderate',
          hazardsJson: JSON.stringify(['Crosswind gusts 45 km/h near Tindivanam']),
          waypointsJson: JSON.stringify([
            [13.1143, 80.2485],
            [12.6819, 79.9888],
            [12.23, 79.65],
            [11.748, 79.7714],
          ]),
          isRecommended: true,
          isApproved: true,
          weatherRiskNotes: 'Avoids East Coast Road storm surge zone.',
        },
        {
          deliveryId: insertedDeliveries[0].id,
          routeName: 'ECR Coastal Highway (High Risk - Blocked)',
          originName: 'Warehouse A · Chennai North',
          destinationName: 'Cuddalore Harbor Ward 7',
          distanceKm: 168.0,
          estimatedMinutes: 240,
          riskLevel: 'Critical',
          hazardsJson: JSON.stringify(['Storm surge flooding near Mahabalipuram', 'Downed power lines']),
          waypointsJson: JSON.stringify([
            [13.1143, 80.2485],
            [12.6208, 80.1945],
            [11.9416, 79.8083],
            [11.748, 79.7714],
          ]),
          isRecommended: false,
          isApproved: false,
          weatherRiskNotes: 'Rejected by Route Optimisation Agent due to 92 km/h coastal gusts.',
        },
      ]);

      // Seed Initial Agent Logs
      const agentsRows = await db.select().from(aiAgents);
      const orch = agentsRows.find((a) => a.agentKey === 'orchestrator');
      if (orch) {
        await db.insert(agentExecutionLogs).values([
          {
            agentId: orch.id,
            requestId: insertedRequests[1].id,
            orchestrationRunId: 'RUN-SEED-101',
            status: 'Success',
            mode: 'Deterministic Rule Engine',
            inputSummary: 'REQ-2026-002 · Cuddalore Harbor Ward 7 (920 affected)',
            outputSummary: 'Assigned RESQ-TRK-02 via NH-32 Elevated Corridor',
            recommendation: 'Approved dispatch via inland route avoiding coastal surge.',
            latencyMs: 245,
          },
        ]);
      }

      // Seed Notifications
      await db.insert(notifications).values([
        {
          type: 'Emergency',
          severity: 'Critical',
          title: 'Critical Flood Request · REQ-2026-001',
          message:
            'Kaveri Basin Village (Sector 4) requests 500 food packets, 1,000 water bottles, 100 first-aid kits, and 200 blankets for 1,450 residents.',
          isRead: false,
          relatedEntityId: 'REQ-2026-001',
        },
        {
          type: 'Inventory',
          severity: 'Warning',
          title: 'Low Stock Alert · Solar Lanterns',
          message: 'Warehouse A Solar Lanterns & Chargers (85 units) fell below minimum threshold (100 units).',
          isRead: false,
          relatedEntityId: 'WH-A',
        },
        {
          type: 'Delivery',
          severity: 'Info',
          title: 'Convoy In Transit · DLV-2026-101',
          message: 'RESQ-TRK-02 is 62% along NH-32 Elevated Corridor toward Cuddalore Harbor Ward 7.',
          isRead: false,
          relatedEntityId: 'DLV-2026-101',
        },
      ]);

      await db.insert(auditLogs).values([
        {
          userEmail: 'system@resq.ai',
          userRole: 'Administrator',
          action: 'INITIALIZE_BASELINE',
          entityType: 'System',
          entityId: 'SEED-V1',
          details: 'Initialized regional warehouses A/B/C, fleet vehicles, active disasters, and 6-agent AI swarm.',
        },
      ]);
      }

      // Idempotent seed for Rescue Teams, Shelters, Volunteers, Assignments, and Incident Lifecycle Updates
      const existingShelters = await db.select({ count: sql<number>`count(*)::int` }).from(shelters);
      if ((existingShelters[0]?.count ?? 0) === 0) {
        await db.insert(shelters).values([
          {
            code: 'SHL-TN-01',
            name: 'Tiruvallur High School Relief Camp',
            region: 'Tiruvallur & Kaveri Basin',
            latitude: 13.1394,
            longitude: 79.9072,
            capacity: 600,
            occupied: 412,
            status: 'Near Capacity',
            facilities: 'Medical Bay · Drinking Water · Solar Microgrid · Kitchen',
          },
          {
            code: 'SHL-CUD-02',
            name: 'Cuddalore Coastal Cyclone Shelter',
            region: 'Cuddalore Coastline',
            latitude: 11.756,
            longitude: 79.761,
            capacity: 850,
            occupied: 510,
            status: 'Open',
            facilities: 'Trauma First-Aid · Backup Generator · Dry Rations',
          },
          {
            code: 'SHL-KPM-03',
            name: 'Kanchipuram Community Relief Hall',
            region: 'Central Basin',
            latitude: 12.838,
            longitude: 79.708,
            capacity: 400,
            occupied: 115,
            status: 'Open',
            facilities: 'Blankets · Sanitation Units · Pediatric Care',
          },
        ]);
      }

      const existingTeams = await db.select({ count: sql<number>`count(*)::int` }).from(rescueTeams);
      let seededTeams: Array<{ id: number; teamCode: string; name: string }> = [];
      if ((existingTeams[0]?.count ?? 0) === 0) {
        seededTeams = await db
          .insert(rescueTeams)
          .values([
            {
              teamCode: 'SQD-ALPHA',
              name: 'Alpha Swift-Water Rescue Squad',
              specialization: 'Flood Swift-Water',
              qualifications: 'NDRF Certified · Boat Extraction · Rope Rigging',
              memberCount: 8,
              baseRegion: 'Chennai & Tiruvallur',
              status: 'Responding',
              contactPhone: '+91-98409-11001',
            },
            {
              teamCode: 'SQD-MED-02',
              name: 'Bravo Rapid Trauma Unit',
              specialization: 'Medical Trauma',
              qualifications: 'Emergency Triage · Paramedic EMT · Field Stabilization',
              memberCount: 6,
              baseRegion: 'Vellore & Kanchipuram',
              status: 'Available',
              contactPhone: '+91-98409-11002',
            },
            {
              teamCode: 'SQD-SAR-03',
              name: 'Charlie Urban Search & Evacuation',
              specialization: 'Urban Search & Rescue',
              qualifications: 'Structural Shoring · Thermal Drone · Night Extraction',
              memberCount: 10,
              baseRegion: 'Cuddalore Coastline',
              status: 'Available',
              contactPhone: '+91-98409-11003',
            },
          ])
          .returning({ id: rescueTeams.id, teamCode: rescueTeams.teamCode, name: rescueTeams.name });
      } else {
        seededTeams = await db
          .select({ id: rescueTeams.id, teamCode: rescueTeams.teamCode, name: rescueTeams.name })
          .from(rescueTeams);
      }

      const existingVols = await db.select({ count: sql<number>`count(*)::int` }).from(volunteers);
      if ((existingVols[0]?.count ?? 0) === 0) {
        await db.insert(volunteers).values([
          {
            fullName: 'Deepak Rajendran',
            email: 'deepak.vol@resq.local',
            phone: '+91-98412-40111',
            skills: 'Swift-water Boat Crew · Radio Comms',
            region: 'Tiruvallur',
            teamId: seededTeams[0]?.id ?? null,
            availability: 'Deployed',
          },
          {
            fullName: 'Nandini Subramani',
            email: 'nandini.vol@resq.local',
            phone: '+91-98412-40222',
            skills: 'Trauma Nursing · Shelter Triage',
            region: 'Cuddalore',
            teamId: seededTeams[1]?.id ?? null,
            availability: 'Available',
          },
          {
            fullName: 'Harishankar V.',
            email: 'harish.vol@resq.local',
            phone: '+91-98412-40333',
            skills: 'Supply Sorting · Forklift Operations',
            region: 'Chennai North',
            teamId: null,
            availability: 'Available',
          },
        ]);
      }

      const existingUpdates = await db.select({ count: sql<number>`count(*)::int` }).from(incidentUpdates);
      const reqList = await db.select().from(emergencyRequests);
      if ((existingUpdates[0]?.count ?? 0) === 0 && reqList.length > 0) {
        const updateRows: Array<{
          requestId: number;
          stage: string;
          authorEmail: string;
          authorRole: string;
          note: string;
        }> = [];
        for (const r of reqList) {
          if (r.requestCode === 'REQ-2026-001') {
            updateRows.push(
              {
                requestId: r.id,
                stage: 'REPORTED',
                authorEmail: 'field.cell@resq.ai',
                authorRole: 'Emergency Coordinator',
                note: 'Initial flood distress report logged for Kaveri Basin Sector 4 (1,450 residents affected).',
              },
              {
                requestId: r.id,
                stage: 'VERIFIED',
                authorEmail: 'command@resq.ai',
                authorRole: 'Administrator',
                note: 'District sensor telemetry confirmed 1.2m bridge inundation; prioritized Critical.',
              },
            );
          } else if (r.requestCode === 'REQ-2026-002') {
            updateRows.push({
              requestId: r.id,
              stage: 'RESPONDING',
              authorEmail: 'command@resq.ai',
              authorRole: 'Emergency Coordinator',
              note: 'Convoy RESQ-TRK-02 dispatched along NH-32 inland bypass corridor.',
            });
          } else {
            updateRows.push({
              requestId: r.id,
              stage: r.status === 'Delivered' ? 'RESOLVED' : 'REPORTED',
              authorEmail: 'system@resq.ai',
              authorRole: 'Administrator',
              note: r.status === 'Delivered' ? 'Relief delivery verified and incident closed.' : 'Incident logged.',
            });
          }
        }
        if (updateRows.length > 0) {
          await db.insert(incidentUpdates).values(updateRows);
        }
      }

      const existingAssignments = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(rescueAssignments);
      if ((existingAssignments[0]?.count ?? 0) === 0 && seededTeams.length > 0 && reqList.length > 0) {
        const floodReq = reqList.find((r) => r.requestCode === 'REQ-2026-001') ?? reqList[0];
        await db.insert(rescueAssignments).values({
          teamId: seededTeams[0].id,
          requestId: floodReq.id,
          missionTitle: 'Sector 4 Riverbank Evacuation & Boat Bridge',
          taskProgress: 'On Site',
          progressPct: 55,
          assignedBy: 'system@resq.ai',
          notes: 'Two inflatable swift-water boats staged at Tiruvallur Sector 4 embankment.',
        });
      }
    } catch (error) {
      seedPromise = null;
      throw error;
    }
  })();

  return seedPromise;
}
