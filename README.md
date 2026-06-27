# Yuktrix Tech backend

Independent Express + TypeScript REST API. All routes are versioned below
`/api/v1`.

## Setup

```powershell
Copy-Item .env.example .env
npm install
npm run dev
```

The API starts at `http://localhost:4000`. Verify it with:

```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
```

## Commands

- `npm run dev` — watch mode
- `npm run typecheck` — strict TypeScript check
- `npm run lint` — ESLint
- `npm run build` — compile to `dist/`
- `npm run verify` — all release checks

Only the configured `FRONTEND_ORIGIN` is allowed by CORS.

## Repository and deployment

This folder is an independent Git repository. `render.yaml` is an optional v1
adapter, while the multi-stage `Dockerfile` can run on AWS, a VPS, or any
container platform. Business logic does not depend on Render.
