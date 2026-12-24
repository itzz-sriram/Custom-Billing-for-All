# Operations, backup and limits

## Runtime

- One Node process (`next start`, default port 3000) serving SSR pages, React client bundles and `/api/*`. No separate worker process is required for the implemented features.
- PostgreSQL 14+ with `DATABASE_URL`; pool size 10 per process (set in `src/db/index.ts`).
- Reverse proxy requirement in production: HTTPS termination with `X-Forwarded-Proto: https` so the session cookie is marked `Secure`; pass `Host`/`X-Forwarded-Host` through so the same-origin check works. The proxy must not rewrite paths under `/api`, `/app`, `/platform`.
- Liveness/readiness: `GET /api/health` performs `select 1` and returns `{status:"ok"}` or `503`. No internal details are exposed.
- Timezone: the server clock is UTC; business dates use the branch/tenant IANA zone. Keep the host clock NTP-synced.
- Logs: stdout/stderr only. API errors include a correlation id, route name, safe error code and truncated message; no secrets, cookies or customer PII are logged. Pipe logs to the platform's log collector.

## Configuration and secrets

| Variable | Use |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `UB_DEMO_MODE` | `0` removes demo credential hints from the sign-in page; default shows them (this is a pilot/demo build) |
| `UB_SECURE_COOKIES` | `1` forces Secure cookies when the proxy does not set `X-Forwarded-Proto` |

No other secrets are read today. Future provider credentials (payments, tax, object storage, mail) must be read from the environment or a secret manager and stored encrypted at rest — never in code or committed `.env` files.

## Database lifecycle

- Schema: `npx drizzle-kit push --force` for this pilot. **Not** a production migration process: it can drop/alter objects without review. Before production, generate forward-only SQL migrations (`drizzle-kit generate`), review them, run them under a lock with a separate migrator role, test empty + upgrade, and take a backup first.
- Triggers/guards: installed by `scripts/db-integrity.ts` (called by the seed and verify). Re-run it after any schema change that recreates tables. Confirm with `select tgname from pg_trigger where not tgisinternal;`.
- Roles: the app currently connects with the owner/superuser-style URL provided by the environment. **Before production:** create a non-owner `app_runtime` role with DML-only privileges, a separate `migrator` role owning DDL, enable RLS with `FORCE`, and grant only what is needed. This is the top security follow-up.
- Seed: `npx tsx scripts/seed.ts` creates fictional demo data only if the demo tenants are absent. Never run it against a production database.

## Backup and restore (policy, not yet drilled)

- **RPO/RTO:** not yet agreed with a business owner. A pilot target of RPO ≤ 24 h (daily logical dump) and RTO ≤ 4 h is realistic on a managed database; production billing should target point-in-time recovery with RPO ≤ 15 min.
- **What to back up:** the PostgreSQL database (all schemas incl. `number_sequences`, journals, stock movements, sequences and audit), plus the environment/secret store and any future object storage. Encryption at rest and in transit; restricted access; backups in a separate failure domain.
- **Restore procedure (when storage exists):** restore into an isolated instance, run `scripts/verify.ts`-style reconciliation (trial balance zero, stock = ledger, AR = customer dues, invoice number uniqueness, counts per tenant), verify tenant isolation with two test users, then re-point the app. Pause outbound integrations (none are active) until reconciled.
- **Not a DR plan:** tenant CSV export is not backups. No restore has been executed in this environment; do not claim recovery capability until a timed, evidenced drill is recorded here.
- **No backup has been taken by this application.** Local demo data is reproducible from the seed.

## Incident and maintenance runbook (minimum)

1. **Health failure:** check `/api/health`; if the database is down, restore service before anything else; the app is read-only without it (no fallback in-memory store).
2. **Suspected tenant compromise:** use the platform console to suspend the tenant with a written reason (blocks all API/page access, preserves evidence); rotate the owner's credentials outside the app; review audit events for the tenant; unsuspend after remediation.
3. **Suspected data tampering:** append-only triggers block normal tampering via SQL; compare `stock_balances` to `stock_movements`, trial balance to zero, and re-run `verify.ts` on a copy. Investigate with the DB audit logs of the provider.
4. **Failed deployment:** keep the previous image; migrations are forward-only, so roll back the app only if the schema change is backward compatible, otherwise roll forward with a fix. Take a database snapshot before schema changes.
5. **Clock/timezone errors:** correct the host clock, verify branch timezones, and do not "fix" posted business dates; use credit notes or adjustments with reasons.

## Performance notes and targets

Measured targets (verify by load test before claiming): POS lookup p95 ≤ 500 ms, cash finalise p95 ≤ 2 s excluding providers, 20 concurrent cashiers, 100k variants, 1M invoice lines. No load test has been run.

Design choices that support those targets: indexes on `(tenant_id, invoice_date)`, `(tenant_id, customer_id)`, `(tenant_id, status, branch)`, `(tenant_id, variant_id, created_at)`, uniqueness indexes for effect keys; tenant-first filtering; bounded lists and exports; no N+1 inside posting paths; one transaction per command. Known risks: reports aggregate inline with correlated subqueries and will need materialised/projection tables at high volume; dashboard and customer lists run several aggregate queries per request; `generate_series` trend query is small. The invoice list uses OFFSET pagination (fine at demo size; switch to keyset for large tenants). Exports are synchronous.

## Free-tier / hosting evaluation (verify before relying on it)

No hosting provider is configured in this environment and no free tier was tested. If you deploy the pilot on a free tier, verify **current** official documentation for: time-limited credits and what happens at expiry, whether the database suspends or deletes data on inactivity, connection limits vs. the pool, storage and egress, whether background workers are available, backup retention, region/residency, HTTPS/custom domains, cold-start behaviour and any forced upgrade. Free tiers are not designed for unattended 24/7 billing; a paid managed PostgreSQL with PITR and an always-on app process is the minimum for production. None of the core local billing flows needs a paid service — the database is the only dependency.

## Known limits (also surfaced in the app under Help & limits)

Online-only billing; India tax pack only; no e-invoice/e-way/GSTR filing; single GST registration; one variant per item; weighted-average only; no transfers/counts/lots/serials; manual tenders only, no gateway; no expenses entry/reconciliation/cash-flow/balance sheet; no invitations/custom roles/branch permissions; no RLS; no webhooks/API keys; no server PDF/labels/printer bridge; no offline queue; no automated E2E/accessibility/load/restore evidence; outbox has no worker.
