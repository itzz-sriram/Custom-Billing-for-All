# ADR-0001 — Stack substitution and scope for the sandbox delivery

- **Status:** accepted for this delivery (forced by the hosting environment)
- **Date:** 2026-12-22
- **Deciders:** engineering (single-agent delivery)

## Context

The brief locks a React + TypeScript Vite SPA, ASP.NET Core .NET 10 Web API, EF Core 10 with Npgsql, a multi-project solution and Docker/Testcontainers/Playwright tooling. The provided workspace is a Next.js 16.4.6 (App Router) + React 19.2.6 + TypeScript 5.9.3 + PostgreSQL + Drizzle ORM template with locked dependencies (`package.json` may only be changed through the package installer) and a local PostgreSQL instance. No .NET SDK, Docker daemon or browser automation runtime is available in the sandbox, and the preview platform builds and health-checks a Next.js application.

## Decision

1. Build the product as a **single Next.js modular monolith backed by PostgreSQL through Drizzle ORM**, keeping the requested architectural boundaries:
   - `src/lib/pricing.ts` — pure, versioned domain pricing/tax engine (no I/O).
   - `src/lib/services/*` — application services owning transaction boundaries, authorisation, idempotency and posting; they take an explicit `Actor` and are callable from scripts/tests without HTTP.
   - `src/lib/server/*` — request helpers: session auth, tenant/member resolution, ProblemDetails, same-origin checks.
   - `src/app/api/v1/**` — REST route handlers; `src/app/**` — server-rendered pages and client components.
   - `src/db/schema.ts` — the complete relational schema; `scripts/*` — integrity triggers, seed, verification.
2. Preserve every invariant that is independent of language/framework: decimal-string money, `numeric` columns, single-transaction posting, idempotency keys with canonical hashes, immutable issued documents, balanced journals enforced in the database, stock ledger equal to balances, negative stock denied under locks, period locks on all posting paths, tenant-scoped access on every query, explicit ProblemDetails error codes.
3. Deliver a hard, honest Phase 0–3 slice (plus a shell-only PWA and a read-only platform console) rather than a broad façade over unimplemented modules. Offline sync, gateways, e-invoicing, growth and industry modules are labelled as deferred in the UI and docs.
4. Do not install a second runtime or fake .NET services. The README and docs state the stack substitution explicitly.

## Consequences

- **Positive:** one build/run command; services are directly testable in-process (the verification suite exercises real services against real PostgreSQL); server components can read the database without an intermediate HTTP hop; decimal, trigger and constraint guarantees are identical.
- **Negative versus the brief:** no ASP.NET Identity/OIDC, EF migrations or xUnit/Testcontainers; the REST surface is a subset (route handlers exist for commands; reads are server-rendered rather than a complete OpenAPI-described GET API); no generated TS client. Schema changes use `drizzle-kit push` during the pilot instead of reviewed migration files. These are recorded as gaps in `docs/architecture.md`, `docs/testing.md` and `docs/phased-checklist.md`.
- **Migration path:** the domain layer (`pricing.ts`, accounting rules, service contracts, error codes, request/response shapes) is framework-agnostic. If the .NET/Vite stack is later mandated, these contracts and the database schema can be re-hosted; the SQL guards and DDL carry over unchanged.

## Assumptions made (safe defaults; confirm real ones with the business)

| Topic | Assumption |
|---|---|
| Country / tax pack | India only; GSTIN optional; bills of supply for unregistered businesses; other countries refused at onboarding rather than half-supported |
| Currency | INR default; other currencies selectable at onboarding and stored on documents, but formatting and rounding are 2-decimal and no FX is performed |
| Timezone | `Asia/Kolkata`, Indian fiscal year April–March; branch inherits tenant timezone |
| Place of supply | Seller branch state by default; customer state drives inter-state IGST when recorded; no ship-to override yet |
| Registrations | One GST registration per tenant; branch state used as seller state |
| Discount policy | Any discount requires a reason; discounts above 10% of bill (configurable) require `sales.discount.override` |
| Credit | Counter credit requires explicit approval + `sales.credit.approve` + limit headroom; draft credit invoices pass no tender and leave the full balance on the customer; credit days set the due date |
| Tenders | POS tenders are manually recorded receipts (cash/UPI/card/bank); no gateway; non-cash may not exceed the amount due; cash over-tender becomes change |
| Opening stock | Posted at a supplied cost against Opening balance equity, only when the operator has `inventory.adjust` + `catalog.cost.read` |
| Input tax | Recorded only when both tenant and supplier have a GSTIN; reverse charge not modelled |
| Tenders vs revenue | Receipts are separate journals; change is never revenue; rounding has its own account |
| Cost/margin | COGS posts only for stock-tracked items; service/untracked cost is a memo used in reports with explicit notes |
| Public pricing | Starter free pilot and Growth ₹999/month are planning metadata; no online subscription billing |
| Demo credentials | Fictional accounts with a published password, hidden by `UB_DEMO_MODE=0`; demo GSTINs are generated from a check-digit helper and are not real |
| Name | "Universal Billing" is the working product name; tenant branding is the business name; white-label naming is deferred |
| E-invoice | B2B tax invoices carry `ManualReview`; no IRN/QR is generated or implied |

## Other decisions

- **ADR-0002 (implicit):** single `public` schema with context-prefixed table names instead of nine PostgreSQL schemas; simpler for Drizzle tooling. Tenant isolation is by `tenant_id` on every table.
- **ADR-0003 (implicit):** idempotency records are stored in the same transaction as the business effect, not in a cache; replay returns the stored JSON body with HTTP 200.
- **ADR-0004 (implicit):** partial returns prorate each component by multiplying before dividing, rounding half-up at paise and clamping to the remaining amount; the final return of the remainder takes the exact residual. A full return therefore always equals the original line exactly, and partial returns can never over-credit.
- **ADR-0005 (implicit):** no client-side price, tax or total is ever trusted; client components compute only labelled estimates for display and always send variant + quantity. Quotes carry a hash and expire after 15 minutes.
