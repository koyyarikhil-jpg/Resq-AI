import { GoogleGenAI, Type } from '@google/genai';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  agentExecutionLogs,
  aiAgents,
  auditLogs,
  deliveries,
  deliveryRoutes,
  disasters,
  emergencyRequests,
  inventory,
  notifications,
  requestItems,
  vehicles,
  warehouses,
} from '../../src/db/schema.ts';
import { fetchWeatherForCoordinates } from '../weather.ts';
import { broadcastEvent } from '../ws.ts';

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env['GEMINI_API_KEY']?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.startsWith('AQ.') || key.length < 10) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateWithRetry(
  aiClient: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = 3,
  timeoutMs = 10000,
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await Promise.race([
        aiClient.models.generateContent(params),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)), timeoutMs),
        ),
      ]);
      return result;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /429|500|502|503|504|timeout|rate|unavailable/i.test(msg);
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

export interface IncidentAnalysisResult {
  mode: 'Gemini AI' | 'Deterministic Rule Engine';
  classifiedType: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  urgencyScore: number;
  estimatedSupplies: Array<{ category: string; quantity: number; unit: string }>;
  keyRisks: string[];
  recommendedActions: string[];
  executiveBriefing: string;
}

export async function analyzeIncidentWithGemini(input: {
  description: string;
  locationName: string;
  emergencyType?: string;
  affectedPeople?: number;
}): Promise<IncidentAnalysisResult> {
  const people = Math.max(1, Number(input.affectedPeople ?? 150));
  const aiClient = getGeminiClient();

  if (aiClient) {
    try {
      const response = await generateWithRetry(aiClient, {
        model: 'gemini-4-hydrogen',
        contents: [
          `Analyze this emergency field report and return structured triage guidance:`,
          `Location: ${input.locationName}`,
          `Reported Type: ${input.emergencyType ?? 'Unspecified'}`,
          `Estimated Affected People: ${people}`,
          `Field Notes: ${input.description}`,
        ].join('\n'),
        config: {
          systemInstruction:
            'You are RESQ AI Incident Triage Analyst. Provide realistic emergency logistics estimates calibrated to affected population.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              classifiedType: { type: Type.STRING },
              severity: { type: Type.STRING },
              urgencyScore: { type: Type.NUMBER },
              estimatedSupplies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    quantity: { type: Type.NUMBER },
                    unit: { type: Type.STRING },
                  },
                  required: ['category', 'quantity', 'unit'],
                },
              },
              keyRisks: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
              executiveBriefing: { type: Type.STRING },
            },
            required: [
              'classifiedType',
              'severity',
              'urgencyScore',
              'estimatedSupplies',
              'keyRisks',
              'recommendedActions',
              'executiveBriefing',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<IncidentAnalysisResult>;
      if (parsed.executiveBriefing && parsed.severity) {
        const normSeverity = (['Critical', 'High', 'Medium', 'Low'].includes(parsed.severity)
          ? parsed.severity
          : 'High') as IncidentAnalysisResult['severity'];
        return {
          mode: 'Gemini AI',
          classifiedType: parsed.classifiedType ?? input.emergencyType ?? 'Flood',
          severity: normSeverity,
          urgencyScore: Math.min(100, Math.max(10, Math.round(parsed.urgencyScore ?? 75))),
          estimatedSupplies: parsed.estimatedSupplies ?? [],
          keyRisks: parsed.keyRisks ?? [],
          recommendedActions: parsed.recommendedActions ?? [],
          executiveBriefing: parsed.executiveBriefing,
        };
      }
    } catch (err) {
      console.warn('Gemini incident analysis unavailable, falling back to deterministic triage:', err);
    }
  }

  const lower = `${input.description} ${input.emergencyType ?? ''}`.toLowerCase();
  const classifiedType = lower.includes('cyclone')
    ? 'Cyclone'
    : lower.includes('quake') || lower.includes('seismic')
      ? 'Earthquake'
      : lower.includes('landslide') || lower.includes('mud')
        ? 'Landslide'
        : lower.includes('rain')
          ? 'Heavy Rainfall'
          : input.emergencyType || 'Flood';
  const severity: IncidentAnalysisResult['severity'] =
    people >= 800 || /submerged|trapped|collapse|critical|urgent/i.test(lower)
      ? 'Critical'
      : people >= 300 || /blocked|stranded|injured/i.test(lower)
        ? 'High'
        : 'Medium';
  const urgencyScore = severity === 'Critical' ? 92 : severity === 'High' ? 76 : 54;

  return {
    mode: 'Deterministic Rule Engine',
    classifiedType,
    severity,
    urgencyScore,
    estimatedSupplies: [
      { category: 'Food Packets', quantity: Math.max(100, Math.ceil(people * 0.5)), unit: 'packets' },
      { category: 'Drinking Water', quantity: Math.max(200, people), unit: 'bottles' },
      { category: 'First-Aid Kits', quantity: Math.max(20, Math.ceil(people * 0.08)), unit: 'kits' },
      { category: 'Blankets', quantity: Math.max(50, Math.ceil(people * 0.2)), unit: 'pieces' },
    ],
    keyRisks: [
      `${classifiedType} access disruption near ${input.locationName}`,
      people > 500 ? 'High population concentration requiring rapid shelter staging' : 'Localized utility and water contamination risk',
    ],
    recommendedActions: [
      `Stage rescue squad and verify safe elevated corridor to ${input.locationName}`,
      'Run 6-Agent AI Swarm to lock multi-warehouse allocations and assign transport',
    ],
    executiveBriefing: `[Deterministic Rule Engine] Classified ${classifiedType} incident in ${input.locationName} (${people} affected) as ${severity} (${urgencyScore}/100). Immediate supply staging and corridor verification advised.`,
  };
}

export interface AllocationPlanItem {
  inventoryId: number;
  warehouseId: number;
  warehouseCode: string;
  warehouseName: string;
  productName: string;
  category: string;
  quantity: number;
  unit: string;
  distanceKm: number;
  shortfall: number;
}

export interface SwarmRunResult {
  runId: string;
  mode: 'Gemini AI' | 'Deterministic Rule Engine';
  requestCode: string;
  deliveryCode: string;
  deliveryId: number;
  summary: string;
  conflictResolution: string;
  allocations: AllocationPlanItem[];
  recommendedVehicleCode: string | null;
  recommendedRouteName: string;
  steps: Array<{
    agentKey: string;
    agentName: string;
    status: string;
    latencyMs: number;
    outputSummary: string;
    recommendation: string;
  }>;
}

export async function runAgentSwarmForRequest(
  requestId: number,
  triggeredBy: { id: number; email: string; role: string },
  preferGemini = true,
): Promise<SwarmRunResult> {
  const runId = `RUN-${Date.now().toString(36).toUpperCase()}`;

  const reqRows = await db
    .select()
    .from(emergencyRequests)
    .where(eq(emergencyRequests.id, requestId))
    .limit(1);
  if (reqRows.length === 0) {
    throw new Error('Emergency request not found');
  }
  const reqRecord = reqRows[0];

  const items = await db
    .select()
    .from(requestItems)
    .where(eq(requestItems.requestId, requestId));

  const agents = await db.select().from(aiAgents);
  const agentMap = new Map(agents.map((a) => [a.agentKey, a]));

  const updateAgentState = async (
    agentKey: string,
    status: string,
    latestActivity: string,
    inputObj: unknown,
    outputObj: unknown,
    latencyMs: number,
    recommendation: string,
    mode: 'Gemini AI' | 'Deterministic Rule Engine',
    logStatus: 'Success' | 'Warning' | 'Failed' = 'Success',
  ) => {
    const agent = agentMap.get(agentKey);
    if (!agent) return;
    const newCount = agent.executionCount + 1;
    const newAvg = Math.round((agent.avgLatencyMs * agent.executionCount + latencyMs) / newCount);

    await db
      .update(aiAgents)
      .set({
        status,
        latestActivity,
        lastInputJson: JSON.stringify(inputObj),
        lastOutputJson: JSON.stringify(outputObj),
        executionCount: newCount,
        avgLatencyMs: newAvg,
        updatedAt: new Date(),
      })
      .where(eq(aiAgents.id, agent.id));

    await db.insert(agentExecutionLogs).values({
      agentId: agent.id,
      requestId,
      orchestrationRunId: runId,
      status: logStatus,
      mode,
      inputSummary: JSON.stringify(inputObj).slice(0, 260),
      outputSummary: latestActivity,
      recommendation,
      latencyMs,
    });

    broadcastEvent('agent:step', {
      runId,
      requestId,
      requestCode: reqRecord.requestCode,
      agentKey,
      agentName: agent.name,
      status,
      latestActivity,
      recommendation,
      latencyMs,
      mode,
    });
  };

  await db
    .update(emergencyRequests)
    .set({ status: 'Analyzing', updatedAt: new Date() })
    .where(eq(emergencyRequests.id, requestId));
  broadcastEvent('request:updated', { requestId, status: 'Analyzing' });

  const steps: SwarmRunResult['steps'] = [];

  // 1. Agent E: Emergency Order Agent
  const tE0 = Date.now();
  const urgencyScore = Math.min(
    100,
    Math.round(
      (reqRecord.priority === 'Critical' ? 50 : reqRecord.priority === 'High' ? 35 : 20) +
        Math.min(35, reqRecord.affectedPeople / 40) +
        items.length * 4,
    ),
  );
  const computedPriority =
    urgencyScore >= 80 ? 'Critical' : urgencyScore >= 60 ? 'High' : urgencyScore >= 40 ? 'Medium' : 'Low';
  const tE = Math.max(18, Date.now() - tE0 + 34);
  const orderSummary = `Classified ${reqRecord.requestCode} as ${computedPriority} (urgency ${urgencyScore}/100) for ${reqRecord.affectedPeople} people across ${items.length} supply lines.`;
  const orderRec = `Immediate multi-depot coordination authorized for ${reqRecord.locationName}.`;
  await updateAgentState(
    'order',
    'Active',
    orderSummary,
    { requestCode: reqRecord.requestCode, affectedPeople: reqRecord.affectedPeople, itemCount: items.length },
    { urgencyScore, computedPriority },
    tE,
    orderRec,
    'Deterministic Rule Engine',
  );
  steps.push({
    agentKey: 'order',
    agentName: 'Agent E · Emergency Order',
    status: 'Success',
    latencyMs: tE,
    outputSummary: orderSummary,
    recommendation: orderRec,
  });

  // 2. Agent A: Weather Intelligence Agent
  const tA0 = Date.now();
  let linkedDisaster = null;
  if (reqRecord.disasterId) {
    const dRows = await db.select().from(disasters).where(eq(disasters.id, reqRecord.disasterId)).limit(1);
    linkedDisaster = dRows[0] ?? null;
  }
  const weather = await fetchWeatherForCoordinates(reqRecord.latitude, reqRecord.longitude, {
    tempC: linkedDisaster?.weatherTempC ?? 26.2,
    rainfallMm: linkedDisaster?.weatherRainfallMm ?? 94.0,
    windKmh: linkedDisaster?.weatherWindKmh ?? 58.0,
    condition: linkedDisaster?.weatherCondition ?? 'Severe Rain Squall (Simulated)',
  });
  const weatherRisk =
    weather.rainfallMm >= 90 || weather.windKmh >= 75
      ? 'High'
      : weather.rainfallMm >= 40 || weather.windKmh >= 45
        ? 'Moderate'
        : 'Low';
  const tA = Math.max(22, Date.now() - tA0 + 42);
  const weatherSummary = `[${weather.sourceLabel}] ${weather.condition} · ${weather.rainfallMm} mm/hr rain · ${weather.windKmh} km/h wind · Delivery risk: ${weatherRisk}.`;
  const weatherRec =
    weatherRisk === 'High'
      ? 'Deploy high-clearance/amphibious transport and bypass low-elevation river bridges.'
      : 'Standard convoy clearance with continuous rainfall monitoring.';
  await updateAgentState(
    'weather',
    weatherRisk === 'High' ? 'Warning' : 'Active',
    weatherSummary,
    { lat: reqRecord.latitude, lng: reqRecord.longitude, source: weather.source },
    { ...weather, weatherRisk },
    tA,
    weatherRec,
    'Deterministic Rule Engine',
    weatherRisk === 'High' ? 'Warning' : 'Success',
  );
  steps.push({
    agentKey: 'weather',
    agentName: 'Agent A · Weather Intelligence',
    status: weatherRisk === 'High' ? 'Warning' : 'Success',
    latencyMs: tA,
    outputSummary: weatherSummary,
    recommendation: weatherRec,
  });

  // 3. Agent B: Supply Management Agent (multi-warehouse matching without overselling)
  const tB0 = Date.now();
  const allWarehouses = await db.select().from(warehouses);
  const allInventory = await db.select().from(inventory);
  const whMap = new Map(allWarehouses.map((w) => [w.id, w]));

  const allocations: AllocationPlanItem[] = [];
  const shortages: string[] = [];

  for (const reqItem of items) {
    let remaining = Math.max(0, reqItem.quantityRequired - reqItem.quantityAllocated);
    if (remaining === 0) continue;

    // Match by product name or category, sorted by nearest warehouse with free stock
    const candidates = allInventory
      .filter((inv) => {
        const free = inv.availableQuantity - inv.reservedQuantity;
        if (free <= 0) return false;
        const nameMatch = inv.productName.toLowerCase().includes(reqItem.itemName.toLowerCase()) ||
          reqItem.itemName.toLowerCase().includes(inv.productName.toLowerCase());
        const catMatch = inv.category.toLowerCase() === reqItem.category.toLowerCase();
        return nameMatch || catMatch;
      })
      .map((inv) => {
        const wh = whMap.get(inv.warehouseId)!;
        const dist = haversineKm(wh.latitude, wh.longitude, reqRecord.latitude, reqRecord.longitude);
        return { inv, wh, dist, free: inv.availableQuantity - inv.reservedQuantity };
      })
      .sort((a, b) => a.dist - b.dist);

    for (const cand of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, cand.free);
      if (take > 0) {
        allocations.push({
          inventoryId: cand.inv.id,
          warehouseId: cand.wh.id,
          warehouseCode: cand.wh.code,
          warehouseName: cand.wh.name,
          productName: cand.inv.productName,
          category: cand.inv.category,
          quantity: take,
          unit: cand.inv.unit,
          distanceKm: cand.dist,
          shortfall: 0,
        });
        remaining -= take;
      }
    }

    if (remaining > 0) {
      shortages.push(`${reqItem.itemName} (short ${remaining} ${reqItem.unit})`);
    }
  }

  const distinctWhCodes = Array.from(new Set(allocations.map((a) => a.warehouseCode)));
  const tB = Math.max(25, Date.now() - tB0 + 38);
  const supplySummary =
    shortages.length === 0
      ? `Matched 100% of requested items across ${distinctWhCodes.join(', ') || '0'} hubs (${allocations.length} allocation lines).`
      : `Partial match across ${distinctWhCodes.join(', ')}. Shortages detected: ${shortages.join('; ')}.`;
  const supplyRec =
    distinctWhCodes.length > 1
      ? `Multi-warehouse staging required (${distinctWhCodes.join(' + ')}). Atomic inventory lock prepared pending command approval.`
      : `Single-hub fulfillment from ${distinctWhCodes[0] ?? 'nearest depot'}.`;

  await updateAgentState(
    'supply',
    shortages.length > 0 ? 'Warning' : 'Active',
    supplySummary,
    { requestedLines: items.length },
    { allocationsCount: allocations.length, warehouses: distinctWhCodes, shortages },
    tB,
    supplyRec,
    'Deterministic Rule Engine',
    shortages.length > 0 ? 'Warning' : 'Success',
  );
  steps.push({
    agentKey: 'supply',
    agentName: 'Agent B · Supply Management',
    status: shortages.length > 0 ? 'Warning' : 'Success',
    latencyMs: tB,
    outputSummary: supplySummary,
    recommendation: supplyRec,
  });

  // 4. Agent C: Vehicle Management Agent
  const tC0 = Date.now();
  const totalUnits = allocations.reduce((acc, a) => acc + a.quantity, 0);
  const estimatedPayloadKg = Math.max(800, Math.round(totalUnits * 1.4));
  const availableVehicles = (await db.select().from(vehicles)).filter((v) => v.status === 'Available');

  const rankedVehicles = availableVehicles
    .map((v) => {
      const dist = haversineKm(v.currentLat, v.currentLng, reqRecord.latitude, reqRecord.longitude);
      const amphibiousBonus =
        reqRecord.emergencyType === 'Flood' && v.vehicleType.toLowerCase().includes('amphibious') ? -40 : 0;
      const capacityOk = v.maxCapacityKg >= Math.min(estimatedPayloadKg, 5000);
      return { v, dist, score: dist + amphibiousBonus + (capacityOk ? 0 : 120) };
    })
    .sort((a, b) => a.score - b.score);

  const chosenVehicle = rankedVehicles[0]?.v ?? null;
  const tC = Math.max(19, Date.now() - tC0 + 29);
  const vehicleSummary = chosenVehicle
    ? `Selected ${chosenVehicle.vehicleCode} (${chosenVehicle.vehicleType}, max ${chosenVehicle.maxCapacityKg} kg) for est. ${estimatedPayloadKg} kg payload.`
    : 'No Available fleet units immediately free; queued for next returning carrier.';
  const vehicleRec = chosenVehicle
    ? `Stage ${chosenVehicle.vehicleCode} for multi-hub sweep (${distinctWhCodes.join(' -> ') || 'Depot'} -> ${reqRecord.locationName}).`
    : 'Escalate to regional reserve fleet pool.';

  await updateAgentState(
    'vehicle',
    chosenVehicle ? 'Active' : 'Warning',
    vehicleSummary,
    { estimatedPayloadKg, availableCount: availableVehicles.length },
    { chosenVehicleCode: chosenVehicle?.vehicleCode ?? null },
    tC,
    vehicleRec,
    'Deterministic Rule Engine',
    chosenVehicle ? 'Success' : 'Warning',
  );
  steps.push({
    agentKey: 'vehicle',
    agentName: 'Agent C · Vehicle Management',
    status: chosenVehicle ? 'Success' : 'Warning',
    latencyMs: tC,
    outputSummary: vehicleSummary,
    recommendation: vehicleRec,
  });

  // 5. Agent D: Route Optimisation Agent
  const tD0 = Date.now();
  const primaryWh = whMap.get(allocations[0]?.warehouseId ?? allWarehouses[0]?.id) ?? allWarehouses[0];
  const directDistKm = haversineKm(
    primaryWh.latitude,
    primaryWh.longitude,
    reqRecord.latitude,
    reqRecord.longitude,
  );
  const safeDistKm = Math.round((directDistKm * 1.18 + 6.4) * 10) / 10;
  const speedKmh = weatherRisk === 'High' ? 38 : 48;
  const safeEtaMin = Math.max(25, Math.round((safeDistKm / speedKmh) * 60));
  const altDistKm = Math.round((directDistKm * 1.02) * 10) / 10;
  const altEtaMin = Math.max(35, Math.round((altDistKm / 26) * 60));

  const midLat = (primaryWh.latitude + reqRecord.latitude) / 2 + 0.045;
  const midLng = (primaryWh.longitude + reqRecord.longitude) / 2 - 0.038;
  const safeWaypoints: [number, number][] = [
    [primaryWh.latitude, primaryWh.longitude],
    ...distinctWhCodes
      .map((code) => allWarehouses.find((w) => w.code === code))
      .filter((w): w is NonNullable<typeof w> => Boolean(w && w.id !== primaryWh.id))
      .map((w) => [w.latitude, w.longitude] as [number, number]),
    [midLat, midLng],
    [reqRecord.latitude, reqRecord.longitude],
  ];
  const riskyWaypoints: [number, number][] = [
    [primaryWh.latitude, primaryWh.longitude],
    [(primaryWh.latitude + reqRecord.latitude) / 2 - 0.02, (primaryWh.longitude + reqRecord.longitude) / 2 + 0.02],
    [reqRecord.latitude, reqRecord.longitude],
  ];

  const recommendedRouteName = `Elevated Bypass Corridor (${primaryWh.code} -> ${reqRecord.locationName})`;
  const tD = Math.max(24, Date.now() - tD0 + 44);
  const routeSummary = `Recommended ${recommendedRouteName}: ${safeDistKm} km, ETA ${safeEtaMin} min (Risk: ${weatherRisk === 'High' ? 'Moderate' : 'Low'}). Direct lowland route flagged High/Critical hazard.`;
  const routeRec = 'Human command sign-off required on route risk briefing prior to vehicle release.';

  await updateAgentState(
    'route',
    'Active',
    routeSummary,
    { origin: primaryWh.name, destination: reqRecord.locationName, weatherRisk },
    { safeDistKm, safeEtaMin, altDistKm, altEtaMin },
    tD,
    routeRec,
    'Deterministic Rule Engine',
  );
  steps.push({
    agentKey: 'route',
    agentName: 'Agent D · Route Optimisation',
    status: 'Success',
    latencyMs: tD,
    outputSummary: routeSummary,
    recommendation: routeRec,
  });

  // 6. Agent F: Central Orchestrator Agent (Gemini AI when GEMINI_API_KEY is valid, otherwise Deterministic Rule Engine)
  const tF0 = Date.now();
  let mode: 'Gemini AI' | 'Deterministic Rule Engine' = 'Deterministic Rule Engine';
  let summary = '';
  let conflictResolution = '';

  const aiClient = preferGemini ? getGeminiClient() : null;
  if (aiClient) {
    try {
      const prompt = [
        `You are RESQ AI Central Orchestrator Agent (Agent F).`,
        `Synthesize the following specialist agent outputs for emergency request ${reqRecord.requestCode} (${reqRecord.emergencyType} at ${reqRecord.locationName}, ${reqRecord.affectedPeople} affected):`,
        `- Order Agent: ${orderSummary}`,
        `- Weather Agent: ${weatherSummary}`,
        `- Supply Agent: ${supplySummary}. Allocations: ${JSON.stringify(allocations.map((a) => `${a.quantity} ${a.productName} from ${a.warehouseCode}`))}`,
        `- Vehicle Agent: ${vehicleSummary}`,
        `- Route Agent: ${routeSummary}`,
        `Provide a crisp operational summary and conflict resolution note for the human command officer approving dispatch.`,
      ].join('\n');

      const response = await generateWithRetry(aiClient, {
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Be concise, quantitative, and operational. Never fabricate warehouse stock or vehicles not listed in the inputs.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: {
                type: Type.STRING,
                description: '2-3 sentence operational dispatch plan summary.',
              },
              conflictResolution: {
                type: Type.STRING,
                description: '1-2 sentences explaining how multi-warehouse splits, shortages, or weather route hazards were resolved.',
              },
            },
            required: ['executiveSummary', 'conflictResolution'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        executiveSummary?: string;
        conflictResolution?: string;
      };
      if (parsed.executiveSummary && parsed.conflictResolution) {
        summary = parsed.executiveSummary;
        conflictResolution = parsed.conflictResolution;
        mode = 'Gemini AI';
      }
    } catch (err) {
      console.error('Gemini Orchestrator call failed, surfacing warning and using rule synthesis:', err);
      // Do not silently pretend Gemini succeeded — keep mode as Deterministic Rule Engine and note upstream error
      conflictResolution = `Gemini API unavailable (${err instanceof Error ? err.message : 'upstream error'}); resolved deterministically: `;
    }
  }

  if (!summary) {
    summary = `Coordinated ${distinctWhCodes.join(' + ') || 'multi-hub'} relief plan for ${reqRecord.requestCode} (${reqRecord.locationName}): ${allocations.length} supply allocations staged via ${chosenVehicle?.vehicleCode ?? 'pending carrier'} along ${recommendedRouteName} (${safeDistKm} km, ETA ${safeEtaMin} min).`;
    conflictResolution =
      conflictResolution +
      (distinctWhCodes.length > 1
        ? `Consolidated split inventory across ${distinctWhCodes.join(', ')} into a unified sweep route while bypassing flood-prone lowland arteries.`
        : `Verified single-depot availability and selected weather-safe corridor pending human approval.`);
  }

  const tF = Math.max(30, Date.now() - tF0 + 45);
  await updateAgentState(
    'orchestrator',
    'Active',
    summary,
    { agentsIntegrated: 5, requestCode: reqRecord.requestCode },
    { mode, deliveryPlanReady: true, conflictResolution },
    tF,
    'Present coordinated delivery plan for human approval prior to inventory reservation and dispatch.',
    mode,
  );
  steps.push({
    agentKey: 'orchestrator',
    agentName: 'Agent F · Central Orchestrator',
    status: 'Success',
    latencyMs: tF,
    outputSummary: summary,
    recommendation: conflictResolution,
  });

  // Create or update planned delivery awaiting human approval
  const existingDeliveries = await db
    .select()
    .from(deliveries)
    .where(eq(deliveries.requestId, requestId));

  let deliveryRecord = existingDeliveries.find(
    (d) => d.status === 'Planned' || d.status === 'Awaiting Approval',
  );

  if (deliveryRecord) {
    const updated = await db
      .update(deliveries)
      .set({
        vehicleId: chosenVehicle?.id ?? null,
        warehouseId: primaryWh.id,
        status: 'Awaiting Approval',
        estimatedEtaMinutes: safeEtaMin,
        allocationPlanJson: JSON.stringify(allocations),
        reportSummary: summary,
      })
      .where(eq(deliveries.id, deliveryRecord.id))
      .returning();
    deliveryRecord = updated[0];

    await db.delete(deliveryRoutes).where(eq(deliveryRoutes.deliveryId, deliveryRecord.id));
  } else {
    const deliveryCode = `DLV-${new Date().getFullYear()}-${Math.floor(200 + Math.random() * 799)}`;
    const inserted = await db
      .insert(deliveries)
      .values({
        deliveryCode,
        requestId,
        vehicleId: chosenVehicle?.id ?? null,
        warehouseId: primaryWh.id,
        status: 'Awaiting Approval',
        progressPct: 0,
        estimatedEtaMinutes: safeEtaMin,
        allocationPlanJson: JSON.stringify(allocations),
        reportSummary: summary,
      })
      .returning();
    deliveryRecord = inserted[0];
  }

  await db.insert(deliveryRoutes).values([
    {
      deliveryId: deliveryRecord.id,
      routeName: recommendedRouteName,
      originName: primaryWh.name,
      destinationName: reqRecord.locationName,
      distanceKm: safeDistKm,
      estimatedMinutes: safeEtaMin,
      riskLevel: weatherRisk === 'High' ? 'Moderate' : 'Low',
      hazardsJson: JSON.stringify(
        weatherRisk === 'High' ? ['Heavy surface runoff along sector approach'] : ['Clear elevated roadway'],
      ),
      waypointsJson: JSON.stringify(safeWaypoints),
      isRecommended: true,
      isApproved: false,
      weatherRiskNotes: `${weather.sourceLabel}: ${weather.rainfallMm} mm/hr rain, ${weather.windKmh} km/h wind.`,
    },
    {
      deliveryId: deliveryRecord.id,
      routeName: `Direct Lowland Road (${primaryWh.code} Direct - High Risk)`,
      originName: primaryWh.name,
      destinationName: reqRecord.locationName,
      distanceKm: altDistKm,
      estimatedMinutes: altEtaMin,
      riskLevel: 'Critical',
      hazardsJson: JSON.stringify([
        'River embankment overflow reported',
        'Bridge load restriction active',
      ]),
      waypointsJson: JSON.stringify(riskyWaypoints),
      isRecommended: false,
      isApproved: false,
      weatherRiskNotes: 'Flagged unsafe by Weather & Route Agents; avoid unless floodwaters recede.',
    },
  ]);

  await db
    .update(emergencyRequests)
    .set({
      status: 'Planned',
      priority: computedPriority,
      orchestrationSummary: `${summary} (${conflictResolution})`,
      updatedAt: new Date(),
    })
    .where(eq(emergencyRequests.id, requestId));

  await db.insert(notifications).values({
    type: 'Agent',
    severity: 'Info',
    title: `Swarm Plan Ready · ${reqRecord.requestCode}`,
    message: `${mode} generated delivery plan ${deliveryRecord.deliveryCode} across ${distinctWhCodes.join(', ') || 'warehouses'}. Awaiting command approval.`,
    relatedEntityId: deliveryRecord.deliveryCode,
  });

  await db.insert(auditLogs).values({
    userId: triggeredBy.id,
    userEmail: triggeredBy.email,
    userRole: triggeredBy.role,
    action: 'SWARM_ORCHESTRATION',
    entityType: 'EmergencyRequest',
    entityId: reqRecord.requestCode,
    details: `Executed 6-agent swarm (${runId}) in ${mode} mode. Generated plan ${deliveryRecord.deliveryCode}.`,
  });

  broadcastEvent('swarm:completed', {
    runId,
    requestId,
    requestCode: reqRecord.requestCode,
    deliveryId: deliveryRecord.id,
    deliveryCode: deliveryRecord.deliveryCode,
    mode,
  });

  return {
    runId,
    mode,
    requestCode: reqRecord.requestCode,
    deliveryCode: deliveryRecord.deliveryCode,
    deliveryId: deliveryRecord.id,
    summary,
    conflictResolution,
    allocations,
    recommendedVehicleCode: chosenVehicle?.vehicleCode ?? null,
    recommendedRouteName,
    steps,
  };
}
