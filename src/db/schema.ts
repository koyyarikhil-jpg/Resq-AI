import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. Roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // Administrator, Emergency Coordinator, Warehouse Manager, Logistics Operator
  description: text('description').notNull(),
  permissionsJson: text('permissions_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    department: text('department').default('Operations Command').notNull(),
    roleId: integer('role_id').references(() => roles.id),
    role: text('role').default('Emergency Coordinator').notNull(),
    status: text('status').default('Active').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_email').on(table.email)],
);

// 3. Disasters
export const disasters = pgTable(
  'disasters',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    title: text('title').notNull(),
    type: text('type').notNull(), // Flood, Earthquake, Cyclone, Landslide, Heavy Rainfall, Other
    severity: text('severity').notNull(), // Low, Moderate, High, Critical
    status: text('status').default('Active').notNull(), // Active, Monitoring, Contained, Resolved
    region: text('region').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    description: text('description').notNull(),
    weatherTempC: doublePrecision('weather_temp_c').default(28).notNull(),
    weatherRainfallMm: doublePrecision('weather_rainfall_mm').default(0).notNull(),
    weatherWindKmh: doublePrecision('weather_wind_kmh').default(18).notNull(),
    weatherCondition: text('weather_condition').default('Overcast').notNull(),
    weatherSource: text('weather_source').default('simulation').notNull(), // 'live_api' | 'simulation'
    affectedPopulation: integer('affected_population').default(0).notNull(),
    reportedByUserId: integer('reported_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_disasters_severity_status').on(table.severity, table.status)],
);

// 4. Affected Locations
export const affectedLocations = pgTable(
  'affected_locations',
  {
    id: serial('id').primaryKey(),
    disasterId: integer('disaster_id')
      .references(() => disasters.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    district: text('district').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    severity: text('severity').notNull(),
    populationAffected: integer('population_affected').default(0).notNull(),
    accessStatus: text('access_status').default('Restricted').notNull(), // Open, Restricted, Flooded, Blocked
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_affected_locations_disaster').on(table.disasterId)],
);

// 5. Emergency Requests / Incidents
export const emergencyRequests = pgTable(
  'emergency_requests',
  {
    id: serial('id').primaryKey(),
    requestCode: text('request_code').notNull().unique(),
    disasterId: integer('disaster_id').references(() => disasters.id),
    locationId: integer('location_id').references(() => affectedLocations.id),
    requesterName: text('requester_name').notNull(),
    organization: text('organization').notNull(),
    locationName: text('location_name').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    emergencyType: text('emergency_type').notNull(),
    affectedPeople: integer('affected_people').notNull(),
    priority: text('priority').notNull(), // Critical, High, Medium, Low
    status: text('status').default('Pending').notNull(), // Pending, Analyzing, Planned, Approved, Dispatched, In Transit, Delivered, Rejected
    lifecycleStage: text('lifecycle_stage').default('REPORTED').notNull(), // REPORTED, VERIFIED, PRIORITIZED, ASSIGNED, RESPONDING, RESOLVED
    notes: text('notes').default('').notNull(),
    attachmentDataUrl: text('attachment_data_url'),
    orchestrationSummary: text('orchestration_summary').default('').notNull(),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_requests_priority_status').on(table.priority, table.status)],
);

// 6. Request Items
export const requestItems = pgTable(
  'request_items',
  {
    id: serial('id').primaryKey(),
    requestId: integer('request_id')
      .references(() => emergencyRequests.id, { onDelete: 'cascade' })
      .notNull(),
    itemName: text('item_name').notNull(),
    category: text('category').notNull(),
    quantityRequired: integer('quantity_required').notNull(),
    quantityAllocated: integer('quantity_allocated').default(0).notNull(),
    unit: text('unit').default('units').notNull(),
  },
  (table) => [index('idx_request_items_request').on(table.requestId)],
);

// 7. Warehouses
export const warehouses = pgTable('warehouses', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  region: text('region').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  managerName: text('manager_name').notNull(),
  contactPhone: text('contact_phone').notNull(),
  capacityUnits: integer('capacity_units').default(10000).notNull(),
  status: text('status').default('Operational').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Inventory
export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    warehouseId: integer('warehouse_id')
      .references(() => warehouses.id, { onDelete: 'cascade' })
      .notNull(),
    productName: text('product_name').notNull(),
    category: text('category').notNull(), // Drinking Water, Food Packets, Medicines, First-Aid Kits, Blankets, Clothing, Emergency Equipment
    availableQuantity: integer('available_quantity').default(0).notNull(),
    reservedQuantity: integer('reserved_quantity').default(0).notNull(),
    minimumStockLevel: integer('minimum_stock_level').default(100).notNull(),
    unit: text('unit').default('units').notNull(),
    status: text('status').default('Adequate').notNull(), // Adequate, Low Stock, Critical, Out of Stock
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_inventory_warehouse_product').on(table.warehouseId, table.productName)],
);

// 9. Inventory Transactions
export const inventoryTransactions = pgTable(
  'inventory_transactions',
  {
    id: serial('id').primaryKey(),
    inventoryId: integer('inventory_id')
      .references(() => inventory.id, { onDelete: 'cascade' })
      .notNull(),
    requestId: integer('request_id').references(() => emergencyRequests.id),
    transactionType: text('transaction_type').notNull(), // Restock, Reserve, Release, Dispatch, Adjustment
    quantityDelta: integer('quantity_delta').notNull(),
    previousQty: integer('previous_qty').notNull(),
    newQty: integer('new_qty').notNull(),
    performedBy: text('performed_by').notNull(),
    notes: text('notes').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_inv_tx_inventory').on(table.inventoryId)],
);

// 10. Drivers
export const drivers = pgTable('drivers', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  licenseNumber: text('license_number').notNull().unique(),
  phone: text('phone').notNull(),
  status: text('status').default('On Duty').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Vehicles
export const vehicles = pgTable(
  'vehicles',
  {
    id: serial('id').primaryKey(),
    vehicleCode: text('vehicle_code').notNull().unique(),
    vehicleType: text('vehicle_type').notNull(), // Heavy Relief Truck, 4x4 Amphibious Carrier, Refrigerated Medical Van, Cargo Pickup
    driverId: integer('driver_id').references(() => drivers.id),
    warehouseId: integer('warehouse_id').references(() => warehouses.id),
    currentLat: doublePrecision('current_lat').notNull(),
    currentLng: doublePrecision('current_lng').notNull(),
    currentLocationName: text('current_location_name').notNull(),
    maxCapacityKg: integer('max_capacity_kg').notNull(),
    status: text('status').default('Available').notNull(), // Available, Assigned, In Transit, Delivered, Maintenance
    assignedDeliveryId: integer('assigned_delivery_id'),
    etaMinutes: integer('eta_minutes').default(0).notNull(),
    gpsMode: text('gps_mode').default('Simulated').notNull(), // Simulated | Device
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_vehicles_status').on(table.status)],
);

// 12. Deliveries
export const deliveries = pgTable(
  'deliveries',
  {
    id: serial('id').primaryKey(),
    deliveryCode: text('delivery_code').notNull().unique(),
    requestId: integer('request_id')
      .references(() => emergencyRequests.id)
      .notNull(),
    vehicleId: integer('vehicle_id').references(() => vehicles.id),
    warehouseId: integer('warehouse_id').references(() => warehouses.id),
    status: text('status').default('Planned').notNull(), // Planned, Awaiting Approval, Approved, Dispatched, In Transit, Delivered, Cancelled
    progressPct: integer('progress_pct').default(0).notNull(),
    estimatedEtaMinutes: integer('estimated_eta_minutes').default(60).notNull(),
    actualDeliveryMinutes: integer('actual_delivery_minutes'),
    allocationPlanJson: text('allocation_plan_json').default('[]').notNull(),
    approvedBy: text('approved_by'),
    dispatchedAt: timestamp('dispatched_at'),
    deliveredAt: timestamp('delivered_at'),
    reportSummary: text('report_summary').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_deliveries_request_status').on(table.requestId, table.status)],
);

// 13. Delivery Routes
export const deliveryRoutes = pgTable(
  'delivery_routes',
  {
    id: serial('id').primaryKey(),
    deliveryId: integer('delivery_id')
      .references(() => deliveries.id, { onDelete: 'cascade' })
      .notNull(),
    routeName: text('route_name').notNull(),
    originName: text('origin_name').notNull(),
    destinationName: text('destination_name').notNull(),
    distanceKm: doublePrecision('distance_km').notNull(),
    estimatedMinutes: integer('estimated_minutes').notNull(),
    riskLevel: text('risk_level').notNull(), // Low, Moderate, High, Critical
    hazardsJson: text('hazards_json').default('[]').notNull(),
    waypointsJson: text('waypoints_json').default('[]').notNull(),
    isRecommended: boolean('is_recommended').default(false).notNull(),
    isApproved: boolean('is_approved').default(false).notNull(),
    weatherRiskNotes: text('weather_risk_notes').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_delivery_routes_delivery').on(table.deliveryId)],
);

// 14. AI Agents
export const aiAgents = pgTable('ai_agents', {
  id: serial('id').primaryKey(),
  agentKey: text('agent_key').notNull().unique(), // weather, supply, vehicle, route, order, orchestrator
  name: text('name').notNull(),
  roleTitle: text('role_title').notNull(),
  status: text('status').default('Idle').notNull(), // Idle, Running, Active, Warning, Error
  responsibilities: text('responsibilities').notNull(),
  latestActivity: text('latest_activity').default('Ready for mission dispatch').notNull(),
  lastInputJson: text('last_input_json').default('{}').notNull(),
  lastOutputJson: text('last_output_json').default('{}').notNull(),
  executionCount: integer('execution_count').default(0).notNull(),
  avgLatencyMs: integer('avg_latency_ms').default(0).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 15. Agent Execution Logs
export const agentExecutionLogs = pgTable(
  'agent_execution_logs',
  {
    id: serial('id').primaryKey(),
    agentId: integer('agent_id')
      .references(() => aiAgents.id, { onDelete: 'cascade' })
      .notNull(),
    requestId: integer('request_id').references(() => emergencyRequests.id),
    orchestrationRunId: text('orchestration_run_id').notNull(),
    status: text('status').notNull(), // Success, Warning, Failed
    mode: text('mode').notNull(), // Gemini AI | Deterministic Rule Engine
    inputSummary: text('input_summary').notNull(),
    outputSummary: text('output_summary').notNull(),
    recommendation: text('recommendation').notNull(),
    latencyMs: integer('latency_ms').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_agent_logs_run').on(table.orchestrationRunId)],
);

// 16. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    type: text('type').notNull(), // Emergency, Disaster, Inventory, Vehicle, Route, Delivery, Agent
    severity: text('severity').notNull(), // Info, Warning, Critical, Success
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    relatedEntityId: text('related_entity_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_notifications_read').on(table.isRead)],
);

// 17. Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id),
    userEmail: text('user_email').notNull(),
    userRole: text('user_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: text('details').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_logs_entity').on(table.entityType, table.entityId)],
);

// 18. Incident Lifecycle Updates
export const incidentUpdates = pgTable(
  'incident_updates',
  {
    id: serial('id').primaryKey(),
    requestId: integer('request_id')
      .references(() => emergencyRequests.id, { onDelete: 'cascade' })
      .notNull(),
    stage: text('stage').notNull(), // REPORTED, VERIFIED, PRIORITIZED, ASSIGNED, RESPONDING, RESOLVED
    authorEmail: text('author_email').notNull(),
    authorRole: text('author_role').notNull(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_incident_updates_request').on(table.requestId)],
);

// 19. Emergency Shelters
export const shelters = pgTable('shelters', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  region: text('region').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  capacity: integer('capacity').default(250).notNull(),
  occupied: integer('occupied').default(0).notNull(),
  status: text('status').default('Open').notNull(), // Open, Near Capacity, Full, Closed
  facilities: text('facilities').default('Medical Bay · Drinking Water · Power Backup').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 20. Rescue Teams
export const rescueTeams = pgTable('rescue_teams', {
  id: serial('id').primaryKey(),
  teamCode: text('team_code').notNull().unique(),
  name: text('name').notNull(),
  specialization: text('specialization').notNull(), // Flood Swift-Water, Urban Search & Rescue, Medical Trauma, Evacuation Logistics
  qualifications: text('qualifications').notNull(),
  memberCount: integer('member_count').default(6).notNull(),
  baseRegion: text('base_region').notNull(),
  status: text('status').default('Available').notNull(), // Available, Assigned, Responding, Stand Down
  contactPhone: text('contact_phone').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 21. Volunteers
export const volunteers = pgTable('volunteers', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  skills: text('skills').notNull(),
  region: text('region').notNull(),
  teamId: integer('team_id').references(() => rescueTeams.id),
  availability: text('availability').default('Available').notNull(), // Available, Deployed, Off Duty
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 22. Rescue Assignments
export const rescueAssignments = pgTable(
  'rescue_assignments',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .references(() => rescueTeams.id, { onDelete: 'cascade' })
      .notNull(),
    requestId: integer('request_id')
      .references(() => emergencyRequests.id, { onDelete: 'cascade' })
      .notNull(),
    missionTitle: text('mission_title').notNull(),
    taskProgress: text('task_progress').default('Assigned').notNull(), // Assigned, En Route, On Site, Completed
    progressPct: integer('progress_pct').default(10).notNull(),
    assignedBy: text('assigned_by').notNull(),
    notes: text('notes').default('').notNull(),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_rescue_assignments_request').on(table.requestId)],
);

// Relations
export const emergencyRequestsRelations = relations(emergencyRequests, ({ many, one }) => ({
  items: many(requestItems),
  updates: many(incidentUpdates),
  assignments: many(rescueAssignments),
  disaster: one(disasters, {
    fields: [emergencyRequests.disasterId],
    references: [disasters.id],
  }),
  deliveries: many(deliveries),
}));

export const requestItemsRelations = relations(requestItems, ({ one }) => ({
  request: one(emergencyRequests, {
    fields: [requestItems.requestId],
    references: [emergencyRequests.id],
  }),
}));

export const warehousesRelations = relations(warehouses, ({ many }) => ({
  inventoryItems: many(inventory),
  vehicles: many(vehicles),
}));

export const inventoryRelations = relations(inventory, ({ one, many }) => ({
  warehouse: one(warehouses, {
    fields: [inventory.warehouseId],
    references: [warehouses.id],
  }),
  transactions: many(inventoryTransactions),
}));

export const vehiclesRelations = relations(vehicles, ({ one }) => ({
  driver: one(drivers, {
    fields: [vehicles.driverId],
    references: [drivers.id],
  }),
  warehouse: one(warehouses, {
    fields: [vehicles.warehouseId],
    references: [warehouses.id],
  }),
}));

export const deliveriesRelations = relations(deliveries, ({ one, many }) => ({
  request: one(emergencyRequests, {
    fields: [deliveries.requestId],
    references: [emergencyRequests.id],
  }),
  vehicle: one(vehicles, {
    fields: [deliveries.vehicleId],
    references: [vehicles.id],
  }),
  warehouse: one(warehouses, {
    fields: [deliveries.warehouseId],
    references: [warehouses.id],
  }),
  routes: many(deliveryRoutes),
}));
