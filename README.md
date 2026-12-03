# Field service platform (RangerMSP replacement)

Private platform replacing RangerMSP: office PSA, offline tech app, intranet and customer portal, with
ServiceChannel, QuickBooks Online, WorkMarket, Connecteam and Yeastar integrations.
Research and architecture: see the project research doc.

## Layout

| Path | What | Status |
| --- | --- | --- |
| `packages/shared` | Business rules shared by API, web and mobile: check-in rules, geofence, billing rounding, ServiceChannel check-in mapping | Done, unit tested |
| `apps/api` | Server (NestJS, Prisma, PostgreSQL): accounts, sites, tickets, visits, travel and on-site check-in/out, draft charges, integration outbox | Phase 1, tested against PostgreSQL |
| `apps/web` | Office app (Next.js): tickets, dispatch board, accounts and sites, techs and contractors. Intranet and portal come later | Office screens done |
| `apps/mobile` | Offline tech app (React Native) | Not started |

## Run locally

```bash
pnpm install
docker compose up -d                   # PostgreSQL + Keycloak (staff realm imported on first start)
cp apps/api/.env.example apps/api/.env # set DATABASE_URL
cd apps/api
npx prisma migrate deploy
pnpm db:seed                           # demo users; prints x-staff-id values for dev mode
pnpm dev                               # API on http://localhost:3000/api, Keycloak sign-in
```

Office app, in a second terminal:

```bash
cp apps/web/.env.example apps/web/.env.local
cd apps/web && pnpm dev                # http://localhost:3001
```

For a quick look without Keycloak, run the API with `AUTH_MODE=dev`, set `NEXT_PUBLIC_AUTH_MODE=dev`
in `apps/web/.env.local`, and paste an `x-staff-id` from the seed output on the sign-in screen.

Keycloak admin console: http://localhost:8080 (admin / admin, local only).
`scripts/keycloak-smoke.sh` signs a throwaway user in through the real Keycloak and calls `/api/me`.

## Sign-in

- Staff sign in through Keycloak (realm `staff`, `infra/keycloak/staff-realm.json`): office app client `office-web`,
  mobile client `tech-mobile`, both browser sign-in with PKCE; tokens carry audience `platform-api`.
- Realm policy: 12+ character passwords, lockout after 5 failed attempts, verified email required,
  no self-registration, 5-minute access tokens, 8-hour idle session.
- Access is by invitation: an admin creates the staff record with an email and role. The first sign-in with
  that verified email links the Keycloak account. A Keycloak account alone gets no access, and roles are
  managed in the platform, not in Keycloak.
- `AUTH_MODE=dev` (tests and local work only) accepts an `x-staff-id` header instead.

Tests: `pnpm -r test` (API tests need a `platform_test` database; set `TEST_DATABASE_URL` to override).

## Check-in rules (confirmed by Peter, 2 Dec 2026)

- A ticket (work order) has one or more visits: one per site trip, any number per day or across days.
- Each visit has a travel segment and an on-site segment, each with its own check-in and check-out.
- Both segments go to ServiceChannel for ServiceChannel tickets (WorkTypeId 2 travel, 1 on site).
- Geofencing is optional per site; a check-in outside the radius is flagged for review, never blocked.
- Office staff can check WorkMarket contractors in and out; the entry records who entered it and the actual time.
- Leaving site requires an outcome; it sets the ticket status (Completed, Waiting for parts, Return visit, ...).
- Travel and on-site time each create a draft charge (items `TRAVEL` and `LABOR`), rounded up to 15 minutes.

## OneStep GPS (truck locations)

Set `ONESTEPGPS_API_KEY` on the API server (see `apps/api/.env.example`). The server then pulls every truck's
latest position from OneStep (`GET /device?latest_point=true`) every 2 minutes and keeps 90 days of positions.
In the office app, **Trucks** lists them and lets a dispatcher assign each truck to a tech; the dispatch board
shows each tech's truck as driving or parked.

When someone checks a tech in on site without a phone location (office entry, or location turned off), the
server looks for that tech's truck position within 5 minutes of the check-in time and checks it against the
site geofence. Inside: no flag, and the visit shows "truck GPS at site". Outside: flagged with the distance.
Truck positions are not sent to ServiceChannel; only phone locations are (confirmed by Peter, 3 Dec 2026).

**Routing new calls.** New tickets nobody has been sent to show in the **New calls** lane on the dispatch board.
A ticket's page lists **Nearest techs**: every tech with a truck, ordered by fresh position, then available
before busy, then distance to the site. Each row shows miles, a rough drive time (straight line x 1.35 at
30 mph, `ROUTING_AVG_MPH`), what the tech is doing now, jobs in the next 8 hours, a Google Maps
**Directions** link from the truck to the site, and **Send now**, which schedules a visit for now.

## Not done yet (by phase)

- Production Keycloak: HTTPS, its own database, email server for verification and password resets,
  optional two-factor; portal realm for customers; SAML/OIDC clients for ScreenConnect, ownCloud and Yeastar.
- Admin screen to invite staff (today: insert a StaffUser row with email and role).
- Integration hub worker that actually sends queued ServiceChannel calls (events are queued and tested, not sent).
- Contracts, items, assets and charges endpoints; QuickBooks Online sync; email-to-ticket; RangerMSP migration.
- Office app: invoices and charge approval, contracts, reports, admin settings, attachments and signatures.
- Mobile app, intranet, portal.
