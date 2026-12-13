# CDS Dues Management System

A full-stack web application for digitizing membership, monthly/custom dues, payment allocations, leadership succession, and financial reporting for NYSC Community Development Service (CDS) groups at the Local Government Area (LGA) level.

## Features

- **Member Management:** Register Corp Members (with permanent Call-up Number & optional Registration Number), search/filter by State Code or name, update permitted details, and process relocations with automatic departure-month financial waivers.
- **Monthly CDS Dues:** Historical rate tracking (`due_amount_history`), automated monthly obligation generation, and data-driven executive exemptions.
- **Custom Dues:** Create project/excursion dues assigned to all active members or selected members, with aggregated collection summaries (`get_custom_dues_summary`) and per-member obligation tracking.
- **Payments & Credit Allocation:** Record full or partial payments, allocate a single payment across multiple obligations, and retain/reuse unapplied payment credit using integer-kobo arithmetic (`BigInt`).
- **AI-Assisted Bulk Payment Recording:** Paste natural-language payment notes, parse via configurable LLM provider (Gemini, Groq, Cloudflare Workers AI), validate every State Code and obligation in the backend, and execute only after explicit administrator approval.
- **Public Member Lookup:** Rate-limited (`30 req / 15 min` per IP) self-service dues lookup using State Code or Call-up Number plus the last 4 digits of the Call-up Number.
- **Governance & Audit Trails:** Data-driven leadership assignments, role-based access control (`owner`, `admin`, `treasurer`, `payment_recorder`, `viewer`), administrative succession history, and audit logging.

## Technology Stack

- **Frontend:** HTML, CSS, JavaScript (ES Modules), Vite, Tailwind CSS v4, `@supabase/supabase-js`
- **Backend:** Node.js, Express 5 (ES Modules), `@supabase/supabase-js`, `express-rate-limit`, `cors`, `dotenv`
- **Database & Auth:** Supabase PostgreSQL + Supabase Auth
- **Geographical Data:** 37 Nigerian states (including FCT) and 774 LGAs sourced from `open-admin-data/nigeria-administrative-divisions` (`data/all-lga.json`), licensed under **CC BY 4.0**.

## Architecture Overview

```text
Frontend (Vite + Tailwind v4)  ──HTTP/JSON + Bearer JWT──▶  Express Backend (Node.js)  ──Service Role / RPC──▶  Supabase PostgreSQL
```

- Supabase Auth handles administrator sign-in and JWT issuance.
- The Express backend enforces authentication, group-level role authorization, financial validation, and executes database RPCs/queries. The Supabase `service_role` key is never exposed to the frontend.

## Project Structure

```text
├── apps/
│   ├── client/          # Vite + Tailwind v4 frontend
│   └── server/          # Express 5 backend + tests
├── docs/                # Technical & operational documentation
├── supabase/
│   └── migrations/      # Numbered SQL migrations (001–007)
├── package.json         # Root Prettier formatting scripts
└── README.md
```

## Prerequisites

- Node.js `v20+` (verified on `v24.13.0`)
- npm `v10+`
- A Supabase project with migrations `001`–`007` applied

## Installation & Environment Setup

1. **Install dependencies:**

   ```powershell
   npm install
   cd apps/server; npm install
   cd ../client; npm install
   ```

2. **Configure Backend Environment (`apps/server/.env`):**
   Copy `apps/server/.env.example` to `apps/server/.env` and fill in your values:
   - `PORT=3000`
   - `NODE_ENV=development`
   - `CORS_ORIGIN=http://localhost:5173`
   - `SUPABASE_URL=...`
   - `SUPABASE_SERVICE_ROLE_KEY=...`
   - SendByte transactional email: `SENDBYTE_API_KEY=sk_live_...`, `SENDBYTE_FROM=CDS Management System <no-reply@yourdomain.ng>` (optional `SENDBYTE_API_URL` override)
   - Optional AI bulk payment keys: `AI_PROVIDER=gemini`, `GEMINI_API_KEY=...` (or `GROQ_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`)

3. **Configure Frontend Environment (`apps/client/.env`):**
   Copy `apps/client/.env.example` to `apps/client/.env` and fill in:
   - `VITE_SUPABASE_URL=...`
   - `VITE_SUPABASE_ANON_KEY=...`
   - `VITE_API_BASE_URL=` (leave blank in local dev to use the Vite `/api` proxy)

## Local Development

- **Start Backend (from `apps/server`):**

  ```powershell
  npm run dev
  ```

  Runs on `http://localhost:3000` via `nodemon`.

- **Start Frontend (from `apps/client`):**

  ```powershell
  npm run dev
  ```

  Runs on `http://localhost:5173` with `/api` proxied to `http://localhost:3000`.

- **Format Code (from root):**
  ```powershell
  npm run format
  ```

## Testing

Run the backend unit, integration, and security test suite from `apps/server`:

```powershell
npm test
```

Verify the frontend production bundle from `apps/client`:

```powershell
npm run build
```

## Documentation

See the `docs/` directory for full documentation:

- [System Architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [API Documentation](docs/API_DOCUMENTATION.md)
- [Business Rules](docs/BUSINESS_RULES.md)
- [Security](docs/SECURITY.md)
- [Development Guide](docs/DEVELOPMENT_GUIDE.md)
- [Deployment Guide](docs/DEPLOYMENT_GUIDE.md)
- [Testing Guide](docs/TESTING.md)
- [Changelog](docs/CHANGELOG.md)
- [Contributing](docs/CONTRIBUTING.md)
