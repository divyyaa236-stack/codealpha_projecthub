# Architecture

The application is a modular monolith: Express serves the static HTML frontend and REST API, while separate services perform database authorization and operations.

- `public/` — HTML, CSS, browser JavaScript
- `src/routes/` — HTTP resource boundaries
- `src/services/` — authorization and domain operations
- `src/middleware/` — Supabase token verification
- `src/validators/` — strict Zod request schemas
- `src/sockets/` — authenticated project subscriptions
- `database/migrations/` — PostgreSQL schema and RLS
- `tests/` — Node and Playwright tests

A Supabase admin client is used only in the trusted server. All domain operations repeat membership and role checks even though RLS also protects data. Browser code receives no service-role credentials.
