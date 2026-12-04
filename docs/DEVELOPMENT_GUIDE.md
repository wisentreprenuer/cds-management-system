# Development Guide

## 1. Directory Structure

- `apps/client/` — Vite + Tailwind CSS v4 frontend (`src/api/`, `src/auth/`, `src/components/`, `src/config/`, `src/utils/`, `src/views/`).
- `apps/server/` — Express 5 ES-module backend (`src/config/`, `src/controllers/`, `src/middleware/`, `src/routes/`, `src/services/`, `src/utils/`, `tests/`).
- `supabase/migrations/` — Numbered SQL migrations (`001`–`007`).
- `docs/` — Project documentation.

## 2. Coding Conventions

- **Backend:** ES Modules (`import ... from '...js'`), separation of concerns (`routes` -> `controllers` -> `services`), `BigInt` kobo helpers (`src/utils/money.js`) for all currency math, standard `{ status, message, data }` JSON envelopes.
- **Frontend:** Vanilla JS ES Modules + Tailwind CSS v4, centralized HTTP client (`src/api/client.js`), XSS-safe `escapeHtml` on all rendered user data, semantic HTML tables and forms.
- **Formatting:** Prettier configured at root (`.prettierrc`). Run `npm run format` from the root before committing.

## 3. Adding a New Backend Endpoint

1. Add database logic or RPC wrapper in `apps/server/src/services/`.
2. Add request validation and response formatting in `apps/server/src/controllers/`, forwarding unexpected errors via `next(error)`.
3. Register route + `authenticateUser` + `authorizeGroupRole(...)` in `apps/server/src/routes/` and mount in `apps/server/src/server.js`.
4. Add unit/integration tests in `apps/server/tests/` and run `npm test`.

## 4. Database Migration Workflow

1. Create a sequentially numbered SQL file in `supabase/migrations/008_<description>.sql`.
2. Make migrations explicit, non-destructive, and safe for existing records.
3. For `SECURITY DEFINER` functions, set `SET search_path TO 'public', 'pg_temp'` and restrict `EXECUTE` to `service_role`.
4. Apply via Supabase SQL Editor or `supabase db push` and document in `docs/DATABASE_SCHEMA.md`.
