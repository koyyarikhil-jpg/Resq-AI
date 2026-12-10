# RESQ AI — Autonomous Emergency Response & Supply Chain Logistics Swarm

RESQ AI is a full-stack emergency operations, incident triage, and relief logistics platform connecting real-time disaster monitoring, multi-warehouse inventory management, rescue squad & shelter coordination, fleet tracking, route optimization, and a 6-agent AI orchestration swarm.

## Architecture & Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Motion, Lucide React, Recharts, Leaflet (OpenStreetMap + CARTO Dark Matter + resilient tactical canvas fallback).
- **Backend**: Single unified **Node.js + Express** server (`server.ts`) with authenticated WebSocket live broadcast hub (`ws` + Firebase ID token auth + heartbeat), origin-checked CORS, rate limiting, OpenAPI 3.1 spec (`/api/openapi.json`), and Firebase Admin RBAC verification. *(Retained in Node.js/TypeScript rather than adding a duplicate Python/FastAPI service so Vite middleware, Drizzle ORM, WebSockets, and AI Studio port 3000 run seamlessly as one deployable unit.)*
- **Database**: PostgreSQL (Cloud SQL) via Drizzle ORM (`src/db/schema.ts`, **22 relational tables** with foreign keys, indexes, and atomic transactions).
- **AI Swarm & Triage Engine**: Modular 6-agent pipeline (`server/agents/swarm.ts`) + `/api/ai/analyze-incident` endpoint using `@google/genai` (`gemini-4-hydrogen`) with bounded timeouts/retries, falling back transparently to a labeled deterministic rule engine when `GEMINI_API_KEY` is absent or unavailable.

## Key Operational Capabilities

1. **Incident Lifecycle & Evidence Attachments**: Full stage progression (`REPORTED -> VERIFIED -> PRIORITIZED -> ASSIGNED -> RESPONDING -> RESOLVED`) with validated PNG/JPEG/WebP image evidence uploads (`<= 2 MB`), immutable timeline updates, and AI incident triage estimation.
2. **Multi-Agent AI Swarm**: 6 collaborative agents (`Weather Intelligence`, `Supply Management`, `Vehicle Management`, `Route Optimisation`, `Emergency Order`, `Central Orchestrator`) that coordinate multi-warehouse allocations (`WH-A`, `WH-B`, `WH-C`) without overselling and require human risk sign-off prior to atomic dispatch.
3. **Rescue Teams, Volunteers & Shelters**: Dedicated operational console (`/api/rescue`, `/api/shelters`) to register squads, assign rescue missions, update field progress (`Assigned -> En Route -> On Site -> Completed`), manage volunteer rosters, and monitor shelter occupancy.
4. **7-Tier Server-Enforced RBAC**: `Administrator`, `Emergency Coordinator`, `Warehouse Manager`, `Logistics Operator`, `Rescue Personnel`, `Volunteer`, and `Regular User`.
5. **Real-Time Telemetry & Broadcasts**: Authenticated WebSocket updates for swarm runs, dispatches, GPS simulation ticks, incident lifecycle changes, rescue assignments, and administrator broadcast announcements.

## Environment Variables

See `.env.example` for configuration:
- `GEMINI_API_KEY` — Server-side Gemini API key (optional; labeled deterministic rule engine activates automatically when omitted).
- `OPENWEATHER_API_KEY` — Optional live weather API key (simulation mode activates automatically when omitted).
- `APP_URL` — Public application origin for CORS validation.
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — PostgreSQL / Cloud SQL connection credentials.

## Running, Building & Render Deployment

```bash
npm run dev    # Starts Express + Vite + WebSocket server on port 3000
npm run lint   # Runs TypeScript type-checking
npm run build  # Builds production frontend assets into dist/
npm start      # Runs production server
```

For Render deployment, see `render.yaml` (`buildCommand: npm install && npm run build`, `startCommand: npm start`, `healthCheckPath: /api/health`).
