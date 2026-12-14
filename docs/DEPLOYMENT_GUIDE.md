# Deployment Guide

## 1. Production Architecture & Cloudflare Compatibility

```text
User Browser ──HTTPS──▶ Cloudflare Pages (apps/client)
                              │
                              ▼ HTTPS + Bearer JWT
                     Node.js Host (apps/server) ◀── Proxied via Cloudflare DNS
                              │
                              ▼
                     Supabase (Auth + PostgreSQL)
```

### Cloudflare Workers Compatibility Note

The backend (`apps/server`) is a **persistent Express 5 Node.js application** using `app.listen()`, `express-rate-limit` in-memory store, and Node built-ins. **It cannot run directly on Cloudflare Workers as-is** because Cloudflare Workers is a V8 isolate runtime rather than a persistent Node.js server.

**Recommended Hosting Strategy:**

1. **Frontend (`apps/client`) -> Cloudflare Pages** (native static Vite build, zero adaptation needed).
2. **Backend (`apps/server`) -> Managed Node.js Host** (e.g., Render, Railway, Fly.io, or a VPS with PM2/Docker), optionally fronted by Cloudflare DNS/Proxy (`trust proxy` is already enabled in `server.js`).
3. _(Alternative if Workers-only hosting is strictly required later)_: Wrap or migrate routes to a Workers-compatible router (such as Hono) using `nodejs_compat` and Cloudflare KV/Durable Objects for rate limiting.

## 2. Frontend Deployment (Cloudflare Pages)

- **Root directory:** `apps/client`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Environment variables:**
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_API_BASE_URL=https://api.yourdomain.com`

## 3. Backend Deployment (Node.js Host)

- **Root directory:** `apps/server`
- **Start command:** `npm start` (`node src/server.js`)
- **Required environment variables:**
  - `PORT=3000`
  - `NODE_ENV=production`
  - `CORS_ORIGIN=https://your-frontend.pages.dev`
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `SENDBYTE_API_KEY` (`sk_live_...` in production) and `SENDBYTE_FROM` (sender on a domain verified in SendByte); optional `SENDBYTE_API_URL`
  - Optional AI keys: `AI_PROVIDER`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`
    - ⚠️ `GEMINI_API_KEY` here must be the **funded Tier 1 (prepaid)** project key. Keep a **separate free-tier key** (from a different, unbilled Gemini project) in the local `apps/server/.env` for development/testing — never copy the local `.env` to production, and never use the production key locally. If this account's credits hit $0, Gemini returns HTTP 402 and AI Assist fails until credits are added (see AI Studio Billing).

## 4. Verification, Monitoring & Rollback

- Verify `GET /health` and `GET /health/database` return `200 OK` after deploy.
- Enable daily automated PostgreSQL backups in Supabase before running new migrations.
- **Rollback:** Revert to the previous Cloudflare Pages deployment / Node.js container tag; avoid destructive down-migrations on financial tables.
