# Tech mobile app (iOS and Android)

Planned: React Native with Expo (TypeScript). Not started yet.

Hard requirement: works fully offline. Jobs, forms, photos and signatures are stored on the phone and uploaded when a connection returns.
Each check-in or check-out carries a `clientRequestId`, so the API ignores retries of a request it already processed (see `POST /api/visits/:id/check-in`).
Replaces FastField once released.
