# Offline posture and protocol (honest status)

## Current release: online-only billing, by design

Offline billing, offline tenders, queued document issuance or offline lookup are **not enabled**. The application is an installable PWA shell with a network-dependent transactional core. This is a deliberate, labelled limitation rather than a partial offline mode that could lose or duplicate money.

What exists and works:

1. **Web manifest** (`/manifest.webmanifest`): installable name, icons (1024 PNG + SVG), standalone display, theme colours, start URL `/`.
2. **Shell-only service worker** (`/sw.js`, version `ub-shell-v1`): precaches `/offline`, `/manifest.webmanifest` and `/icon.svg`; network-first navigation with an offline fallback page; **never** intercepts `/api/*`, never caches authenticated pages, document tokens, exports or JSON; version change deletes older caches.
3. **Offline page** (`/offline`): explains that billing needs the server, that no sale has been recorded and that nothing is queued.
4. **In-app honesty**: the shell top bar shows Online/Offline from `navigator.onLine`; the POS shows a warning and disables Charge/Hold when offline; API failures with no connection surface "In this release, billing needs a live server connection". Draft and sale totals are never computed or stored in browser storage. No IndexedDB, localStorage or Cache Storage is used for business data.
5. **Installability guidance** in Help & Limits; no claim is made that installed means offline.

Consequences (must be communicated to users): a lost connection stops billing; leaving a payment screen open across an outage loses the unsaved basket unless it was held on the server; a closed browser never loses accepted sales because none are accepted client-side; reprints are available from issued invoices.

## Why not a thin offline layer

A service-worker cache alone cannot protect invoice numbering, stock, credit limits, tax rates, shifts or duplicate submissions. A safe offline mode needs server-issued leases, bounded offline numbering and an exactly-once reconciliation protocol. Shipping a queue without those would be worse than being honest.

## Design backlog for Phase 4 (not built, not claimed)

The following is the agreed protocol to implement and test before any offline billing is advertised:

- Server-signed, tenant/user/device/register-bound **lease** with expiry, allowed actions, optional stock quota and reserved document number ranges; the client cannot extend it. Lease issuance requires online auth, an approved device/register, branch permissions and an open shift.
- **Device enrolment and pairing** with revocation, local lock screen and device binding; no hardware-ID-only authentication.
- **Bootstrap/delta cache** of the minimum catalogue, prices, tax, units, customer fields and register policy, namespaced by tenant + user + device; no credentials, payment secrets, ledger or owner reports on the device.
- **Offline sale** only for cash/manual tenders where the lease allows it: validate lease, shift, cached price/tax and policy; build a canonical command with a random operationId and local sequence; compute against leased stock quota; show offline mode, snapshot age and allowances. Persist command + local document atomically **before** showing success or printing; if storage fails, stop.
- **Provisional numbering** (`OFF-<register>-<short>-<seq>`), clearly not a tax invoice, with final legal numbers issued by the server on sync, or a verified jurisdiction design with non-overlapping allocations and gap reconciliation. Regulated actions (e-invoice, gateway, new credit) remain blocked offline.
- **Reconnect**: re-authenticate, refresh policy, submit in dependency order with exactly-once `(operationId, payload hash)` handling, one transaction per sale, per-operation results and preserved original timestamps and period rule.
- **Conflict handling**, none of which silently drops or duplicates: same command → stored result; same id different content → integrity reject; last stock sold elsewhere → leased quota or conflict; stale price/tax → honour locked terms only within the lease, otherwise conflict; closed period → evidence retained, approved adjustment only; revoked/expired lease → quarantine server-side for owner review with cash evidence kept; customer credit/coupons unavailable offline.
- **Resolution** requires reason, permission, audit and a compensating command linked to the original; a queued paid sale is never deleted.
- **Release gate**: two devices, real disconnect, browser kill, service-worker upgrade with pending queue, response timeout, catalogue change, storage failure, with documented limits, max lease/queue and unsupported functions.

Until that gate passes, POS stays online-only and the UI says so on every relevant screen (sign-in page, shell, POS, help, offline page).

## Storage and device notes

- Installing to the home screen uses browser storage for the shell only; clearing site data loses nothing financial.
- No printer, drawer, scanner or scale hardware is accessed by the app. Barcode scanners acting as keyboards work through the focused search box; printing uses the browser's print dialog.
- Service-worker registration is enabled only in production builds; it never registers in development to avoid stale-asset confusion.
