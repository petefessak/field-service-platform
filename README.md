# Field service platform (RangerMSP replacement)

Private platform replacing RangerMSP: office PSA, offline tech app, intranet and customer portal, with
ServiceChannel, QuickBooks Online, WorkMarket, Connecteam and Yeastar integrations.
Research and architecture: see the project research doc.

## Layout

| Path | What | Status |
| --- | --- | --- |
| `packages/shared` | Business rules shared by API, web and mobile: check-in rules, geofence, billing rounding, ServiceChannel check-in mapping | Done, unit tested |
| `apps/api` | Server (NestJS, Prisma, PostgreSQL): accounts, sites, tickets, visits, travel and on-site check-in/out, draft charges, integration outbox | Phase 1, tested against PostgreSQL |
| `apps/web` | Office app, intranet, customer portal (Next.js) | Not started |
| `apps/mobile` | Offline tech app (React Native) | Not started |

## Run locally

```bash
pnpm install
docker compose up -d postgres          # or any PostgreSQL 16
cp apps/api/.env.example apps/api/.env # set DATABASE_URL
cd apps/api
npx prisma migrate deploy
pnpm db:seed                           # prints x-staff-id values for demo users
AUTH_MODE=dev pnpm dev                 # API on http://localhost:3000/api
```

Tests: `pnpm -r test` (API tests need a `platform_test` database; set `TEST_DATABASE_URL` to override).

## Check-in rules (confirmed by Peter, 2 Dec 2026)

- A ticket (work order) has one or more visits: one per site trip, any number per day or across days.
- Each visit has a travel segment and an on-site segment, each with its own check-in and check-out.
- Both segments go to ServiceChannel for ServiceChannel tickets (WorkTypeId 2 travel, 1 on site).
- Geofencing is optional per site; a check-in outside the radius is flagged for review, never blocked.
- Office staff can check WorkMarket contractors in and out; the entry records who entered it and the actual time.
- Leaving site requires an outcome; it sets the ticket status (Completed, Waiting for parts, Return visit, ...).
- Travel and on-site time each create a draft charge (items `TRAVEL` and `LABOR`), rounded up to 15 minutes.

## Not done yet (by phase)

- Sign-in: the API accepts an `x-staff-id` header only when `AUTH_MODE=dev`; Keycloak (OpenID Connect) replaces it.
- Integration hub worker that actually sends queued ServiceChannel calls (events are queued and tested, not sent).
- Contracts, items, assets and charges endpoints; QuickBooks Online sync; email-to-ticket; RangerMSP migration.
- Web app, mobile app, intranet, portal.
