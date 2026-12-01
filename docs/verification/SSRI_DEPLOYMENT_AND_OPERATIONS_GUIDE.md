# SSRI — Deployment and Operations Guide (Gate H)

Complements `docs/operations.md`, `docs/DEPLOYMENT_READINESS_GUIDE.md`, `docs/ADMIN_TECHNICAL_GUIDE.md`, `infra/WORKER_PRODUCTION_DEPLOY.md`.

## Services

| Service | Host | Notes |
|---------|------|-------|
| Frontend | Vercel | `ssri-gamma.vercel.app`; set `NEXT_PUBLIC_*` at **build** time |
| API | Render Web Service | Docker `model/Dockerfile` command `api` |
| Worker | Render Background Worker | **Required** for distributed jobs; same image, command `worker` |
| Postgres | Supabase +/or Render DB | Platform tables in Supabase; job store needs `SSRI_DATABASE_URL` |
| Redis | Upstash `rediss://` | `SSRI_REDIS_URL`, Celery broker/result |
| Objects | Cloudflare R2 `ssri-production` | Checkpoints, assessments, geophysics |

## Critical environment variable **names** (no values)

**API / worker:**  
`SSRI_API_ENVIRONMENT`, `SSRI_AUTH_ENABLED`, `SSRI_EXECUTION_MODE`, `SSRI_DATABASE_URL`, `SSRI_REDIS_URL`, `SSRI_CELERY_BROKER_URL`, `SSRI_CELERY_RESULT_BACKEND`, `SSRI_OBJECT_STORAGE_*`, `SSRI_LIVE_ACQUISITION_ENABLED`, GEE / OpenTopography credentials as configured, `SSRI_OUTPUT_ROOT`, geophysics paths/digests.

**Frontend:**  
`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, optional `NEXT_PUBLIC_MAP_STYLE_URL`, avoid long-lived `NEXT_PUBLIC_SSRI_API_KEY` when possible.

## Health checks

- `GET /api/v1/health` — liveness  
- `GET /api/v1/ready` — postgres, redis, queue, model registry, geophysics  

Expect `infrastructure.mode=distributed` in production.

## Worker

1. Deploy Background Worker per `infra/WORKER_PRODUCTION_DEPLOY.md`.  
2. Confirm queue `ssri_jobs` and task `ssri.execute_job`.  
3. Prefer concurrency 1 for GPU/CPU heavy training.  
4. `/ready` “queue reachable” ≠ proof a consumer is online — check Render worker logs/metrics.

## Common failures

| Symptom | Likely cause | Action |
|---------|--------------|--------|
| History list empty | Ephemeral disk | Open assessment by ID; ensure R2 mirror; consider durable index |
| Checkpoint unavailable | Disk wipe | R2 rematerialize on ready; check registry keys |
| Geophysics missing | Paths / digests | Materialize from R2 keys under `geophysics/processed/` |
| Assess 401 | Auth / expired JWT | Re-login |
| Training never completes | No worker | Start/fix Background Worker |
| Null CIs | Dropout=0 checkpoint | Expected; do not retrain solely for CIs |

## Recovery (safe)

- Rematerialize checkpoints / assessments / acquisition evidence from R2 via durable helpers (code paths already in API).  
- **Do not** delete production objects to “test” recovery.  
- Database backups: use Supabase / host provider backups — not scripted in this repo.

## Frontend deploy gate

Loader/UI changes require **explicit visual approval** before Vercel deploy. Screenshots: `docs/verification/ssri-loader-preview-*.png`.
