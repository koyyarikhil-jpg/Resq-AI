export type AppRole =
  | 'Administrator'
  | 'Emergency Coordinator'
  | 'Warehouse Manager'
  | 'Logistics Operator'
  | 'Rescue Personnel'
  | 'Volunteer'
  | 'Regular User';

export type PageId =
  | 'dashboard'
  | 'disasters'
  | 'map'
  | 'agents'
  | 'requests'
  | 'rescue'
  | 'inventory'
  | 'warehouses'
  | 'vehicles'
  | 'deliveries'
  | 'routes'
  | 'analytics'
  | 'notifications'
  | 'users'
  | 'settings'
  | 'account';

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  department: string;
  role: AppRole;
  status: string;
  createdAt?: string;
}

export interface Disaster {
  id: number;
  code: string;
  title: string;
  type: string;
  severity: 'Low' | 'Moderate' | 'High' | 'Critical';
  status: string;
  region: string;
  latitude: number;
  longitude: number;
  description: string;
  weatherTempC: number;
  weatherRainfallMm: number;
  weatherWindKmh: number;
  weatherCondition: string;
  weatherSource: 'live_api' | 'simulation';
  affectedPopulation: number;
  createdAt: string;
}

export interface RequestItem {
  id: number;
  requestId: number;
  itemName: string;
  category: string;
  quantityRequired: number;
  quantityAllocated: number;
  unit: string;
}

export interface DeliveryRoute {
  id: number;
  deliveryId: number;
  routeName: string;
  originName: string;
  destinationName: string;
  distanceKm: number;
  estimatedMinutes: number;
  riskLevel: 'Low' | 'Moderate' | 'High' | 'Critical';
  hazardsJson: string;
  waypointsJson: string;
  isRecommended: boolean;
  isApproved: boolean;
  weatherRiskNotes: string;
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  city: string;
  region: string;
  latitude: number;
  longitude: number;
  managerName: string;
  contactPhone: string;
  capacityUnits: number;
  status: string;
  skuCount?: number;
  totalUnits?: number;
  lowStockCount?: number;
  assignedVehicles?: number;
  items?: InventoryItem[];
}

export interface InventoryItem {
  id: number;
  warehouseId: number;
  productName: string;
  category: string;
  availableQuantity: number;
  reservedQuantity: number;
  freeQuantity?: number;
  minimumStockLevel: number;
  unit: string;
  status: string;
  updatedAt: string;
  warehouse?: Warehouse | null;
}

export interface Driver {
  id: number;
  name: string;
  licenseNumber: string;
  phone: string;
  status: string;
}

export interface Vehicle {
  id: number;
  vehicleCode: string;
  vehicleType: string;
  driverId: number | null;
  warehouseId: number | null;
  currentLat: number;
  currentLng: number;
  currentLocationName: string;
  maxCapacityKg: number;
  status: 'Available' | 'Assigned' | 'In Transit' | 'Delivered' | 'Maintenance';
  assignedDeliveryId: number | null;
  etaMinutes: number;
  gpsMode: string;
  driver?: Driver | null;
  warehouse?: Warehouse | null;
}

export interface Delivery {
  id: number;
  deliveryCode: string;
  requestId: number;
  vehicleId: number | null;
  warehouseId: number | null;
  status: string;
  progressPct: number;
  estimatedEtaMinutes: number;
  actualDeliveryMinutes: number | null;
  allocationPlanJson: string;
  approvedBy: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  reportSummary: string;
  createdAt: string;
  request?: EmergencyRequest | null;
  vehicle?: Vehicle | null;
  warehouse?: Warehouse | null;
  routes?: DeliveryRoute[];
  allocations?: Array<{
    warehouseCode: string;
    warehouseName: string;
    productName: string;
    quantity: number;
    unit?: string;
  }>;
}

export interface IncidentUpdate {
  id: number;
  requestId: number;
  stage: string;
  authorEmail: string;
  authorRole: string;
  note: string;
  createdAt: string;
}

export interface RescueTeam {
  id: number;
  teamCode: string;
  name: string;
  specialization: string;
  qualifications: string;
  memberCount: number;
  baseRegion: string;
  status: string;
  contactPhone: string;
  updatedAt: string;
}

export interface Volunteer {
  id: number;
  fullName: string;
  email: string;
  phone: string;
  skills: string;
  region: string;
  teamId: number | null;
  availability: string;
  createdAt: string;
  team?: RescueTeam | null;
}

export interface RescueAssignment {
  id: number;
  teamId: number;
  requestId: number;
  missionTitle: string;
  taskProgress: string;
  progressPct: number;
  assignedBy: string;
  notes: string;
  assignedAt: string;
  updatedAt: string;
  team?: RescueTeam | null;
  request?: EmergencyRequest | null;
}

export interface Shelter {
  id: number;
  code: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  capacity: number;
  occupied: number;
  status: string;
  facilities: string;
  updatedAt: string;
}

export interface IncidentAnalysis {
  mode: 'Gemini AI' | 'Deterministic Rule Engine';
  classifiedType: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  urgencyScore: number;
  estimatedSupplies: Array<{ category: string; quantity: number; unit: string }>;
  keyRisks: string[];
  recommendedActions: string[];
  executiveBriefing: string;
}

export interface EmergencyRequest {
  id: number;
  requestCode: string;
  disasterId: number | null;
  requesterName: string;
  organization: string;
  locationName: string;
  latitude: number;
  longitude: number;
  emergencyType: string;
  affectedPeople: number;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  status: string;
  lifecycleStage?: string;
  notes: string;
  attachmentDataUrl?: string | null;
  orchestrationSummary: string;
  createdAt: string;
  items?: RequestItem[];
  deliveries?: Delivery[];
  updates?: IncidentUpdate[];
  assignments?: RescueAssignment[];
}

export interface AiAgent {
  id: number;
  agentKey: string;
  name: string;
  roleTitle: string;
  status: string;
  responsibilities: string;
  latestActivity: string;
  lastInputJson: string;
  lastOutputJson: string;
  executionCount: number;
  avgLatencyMs: number;
  updatedAt: string;
}

export interface AgentLog {
  id: number;
  agentId: number;
  agentName?: string;
  agentKey?: string;
  requestId: number | null;
  orchestrationRunId: string;
  status: string;
  mode: string;
  inputSummary: string;
  outputSummary: string;
  recommendation: string;
  latencyMs: number;
  createdAt: string;
}

export interface AppNotification {
  id: number;
  type: string;
  severity: 'Info' | 'Warning' | 'Critical' | 'Success';
  title: string;
  message: string;
  isRead: boolean;
  relatedEntityId: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  userEmail: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}
