# ProjectHub

A secure collaborative project-management application built with HTML, CSS, JavaScript, Node.js, Express, Supabase PostgreSQL/Auth, and WebSockets.

## Requirements

- Node.js 24+
- npm 11+
- A Supabase project with Email/Password authentication enabled
- Google Chrome on macOS 12 for the Playwright suite on this host; elsewhere install a browser supported by the installed Playwright version

## Setup

1. Copy `.env.example` to `.env` and configure only the values from your Supabase project.
2. Apply `database/migrations/001_initial_schema.sql` in the Supabase SQL editor after reviewing it and taking an appropriate backup.
3. Run `npm install`.
4. Run `npm start` and open `http://localhost:3000`.

Never place `SUPABASE_SERVICE_ROLE_KEY` in frontend code or expose it through an API response.

## Scripts

- `npm start` — start the HTTP and WebSocket server
- `npm run dev` — start with Node.js watch mode
- `npm test` — run Node.js tests
- `npm run test:e2e` — run Playwright tests
- `npm run check` — run syntax checks

## Supabase setup

Create a Supabase project and enable Email/Password authentication. Apply the migration to the intended project using the Supabase SQL editor or migration tooling. The migration does not reset or delete application data; review the `ALTER TABLE` statements and policies before applying it to an existing database.

Set the Supabase Auth Site URL to the deployed HTTPS origin and allow that exact origin as a redirect URL for password recovery. Email sign-up depends on Supabase email delivery and rate limits. Configure a verified SMTP provider for production and test confirmation email delivery; the hosted default email service can return `over_email_send_rate_limit`.

The migration grants `service_role` only the explicit profile, notification, and audit operations needed by backend-only code. It also narrows notification updates to `read_at`, enables project-member profile reads, and unassigns tasks when a member is removed. Do not use the service-role key from browser code.

## Security model

The backend verifies Supabase access tokens through Supabase Auth. Every project operation derives identity from the token and explicitly verifies project membership and role. Row Level Security is enabled for every exposed table. The migration stores only SHA-256 invitation token hashes and requires account-email matching on acceptance.

## Testing

Node tests use an isolated test store and test-only authentication headers. They verify core authorization and validation behavior. Live Supabase RLS tests require independent configured accounts and are not claimed as passing without credentials.

## Deployment

`render.yaml` is an optional Render Blueprint for this Node service; no service has been deployed by this repository. Creating a hosted service may incur charges depending on the selected plan.

For production, configure these hosting environment variables:

- `NODE_ENV=production`
- `SUPABASE_URL` — the project HTTPS URL, without `/rest/v1`
- `SUPABASE_ANON_KEY` — backend-only use by the auth and user-scoped clients
- `SUPABASE_SERVICE_ROLE_KEY` — backend only; never use as a user-operation fallback
- `ALLOWED_ORIGIN` — the exact HTTPS origin serving this application
- `PASSWORD_RESET_REDIRECT_URL` — an HTTPS URL allowed in Supabase Auth settings

The service rejects production startup if these values are missing or do not use HTTPS where required. `PORT` is read from the hosting platform. Terminate TLS at the hosting edge/reverse proxy and do not expose the Node HTTP listener outside the host network. The server serves the frontend and API from one origin, so no separate frontend API URL is needed.

Before deployment:

1. Review and apply the database migration to a test/preproduction project first; verify the installed schema and RLS before applying to production.
2. Configure Supabase Auth Site URL, redirect allowlist, email confirmation, and a production SMTP provider.
3. Configure the hosting environment values above using the platform's secret manager.
4. Run `npm ci`, `npm run check`, `npm test`, `npm run test:e2e`, and `npm audit`.
5. After deployment, request `/api/health`, test registration and confirmation email delivery, log in, and verify project/task operations using separate member accounts.

The `/api/health` route reports process status and whether Supabase URL/key configuration is present; it is not a live database or RLS readiness check.

## Backup and restoration

Use Supabase managed backups/PITR where available. Before any schema change, export the database or use a tested backup. Restore only through the Supabase recovery workflow; this application does not reset or delete data.
