# RESQ AI — Autonomous Emergency Response & Supply Chain Logistics Swarm

RESQ AI is a full-stack emergency operations and relief logistics platform connecting real-time disaster monitoring, multi-warehouse inventory management, fleet tracking, route optimization, and a 6-agent AI orchestration swarm.

## Architecture & Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Motion, Lucide React, Recharts, Leaflet (OpenStreetMap + CARTO Dark Matter).
- **Backend**: Node.js + Express (`server.ts`) with WebSocket live broadcast hub (`ws`), rate limiting, and server-side Firebase Admin token verification.
- **Database**: PostgreSQL (Cloud SQL) via Drizzle ORM (`src/db/schema.ts`, 17 relational tables with foreign keys, indexes, and atomic transactions).
- **AI Swarm Engine**: Modular 6-agent pipeline (`server/agents/swarm.ts`) supporting `@google/genai` (`gemini-4-hydrogen`) for Central Orchestrator synthesis when `GEMINI_API_KEY` is configured, with a deterministic rule engine fallback clearly labeled in execution logs.

## Multi-Agent AI Swarm

1. **Agent A · Weather Intelligence**: Evaluates rainfall, wind speed, and storm risk (Live OpenWeather API when `OPENWEATHER_API_KEY` is set, or clearly labeled Simulation Mode).
2. **Agent B · Supply Management**: Matches requested supplies across regional warehouses (`WH-A`, `WH-B`, `WH-C`) without overselling.
3. **Agent C · Vehicle Management**: Evaluates fleet carrying capacity, amphibious readiness, and proximity.
4. **Agent D · Route Optimisation**: Evaluates primary elevated corridors vs. high-risk hazard routes with human risk acknowledgment required prior to dispatch.
5. **Agent E · Emergency Order**: Scores urgency and classifies priority (`Critical`, `High`, `Medium`, `Low`).
6. **Agent F · Central Orchestrator**: Consolidates all specialist recommendations into a unified relief dispatch plan awaiting human command approval.

## Environment Variables

See `.env.example` for configuration:
- `GEMINI_API_KEY` — Server-side Gemini API key (optional; deterministic rule engine activates automatically when omitted).
- `OPENWEATHER_API_KEY` — Optional live weather API key (simulation mode activates automatically when omitted).
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Provisioned automatically by Cloud SQL in AI Studio.

## Running & Building

```bash
npm run dev    # Starts Express + Vite + WebSocket server on port 3000
npm run lint   # Runs TypeScript type-checking
npm run build  # Builds production frontend assets into dist/
npm start      # Runs production server
```
