# Vynqe decision handoff

A manager reviews a recommendation before an external workflow can act on it. An approval creates one durable action. A rejection records the reason and stops there. A workflow receipt confirms acceptance. Only a downstream provider can confirm delivery to a customer.

[Start locally](#start-locally) · [Submit a recommendation](#recommendation-ingestion) · [Permissions](#route-permissions) · [Run tests](#develop-and-verify) · [Stop or reset](#verify-and-stop-the-stack)

## Assignment deliverables

[Download the complete submission as one ZIP](https://github.com/Sumit-1325/vynqe-decision-handoff/archive/refs/heads/main.zip). Extract it before running the project. The [narrated demo](Demo%20Video.mp4) shows signup, approval, webhook handoff and rejection.

| Deliverable | Where to find it |
| --- | --- |
| Runnable source | [Frontend](frontend/), [backend](backend/), [webhook receiver](mock/) and [Docker Compose](compose.yaml) |
| Setup instructions | [Start locally](#start-locally) |
| API examples | [Postman collection, environment and demo guide](backend/postman/) |
| Database | [Schema and migrations](backend/prisma/) |
| Automated tests | [Test commands and prerequisites](#develop-and-verify) |
| Idempotency and error handling | [Decision review](#review-a-decision), [webhook recovery](#webhook-delivery-and-recovery) and [failure scenarios](backend/postman/LIMITATIONS_AND_DEMO.md) |
| Short demo | [Demo Video.mp4](Demo%20Video.mp4) |

## Start locally

Use Node.js 24.11 or newer within major 24, npm 11 and Docker Compose with Linux containers. Start Docker first. If you downloaded the ZIP, extract it and open a terminal in the folder containing `compose.yaml`. To get the source with Git instead, run

```sh
git clone https://github.com/Sumit-1325/vynqe-decision-handoff.git
cd vynqe-decision-handoff
```

Run the following command from the project root to create `backend/.env`. Skip it if the file already exists.

```sh
npm --prefix backend run setup:env
```

Setup generates a unique `DEMO_PASSWORD` in `backend/.env`. Keep this file private. The first seed uses this password for all five demo accounts.

Run the remaining commands from the project root. The last command populates the dashboards with sample decisions.

```sh
docker compose --env-file backend/.env up -d --wait postgres redis
npm --prefix backend ci --ignore-scripts
npm --prefix backend run db:generate
npm --prefix backend run db:migrate
npm --prefix backend run db:seed
docker compose --env-file backend/.env up -d --build --wait
npm --prefix backend run db:demo
```

### Demo credentials

1. Open [Sign in](http://localhost:8080/login) and enter **`manager@alpha.test`**.
2. Open `backend/.env` and copy only the value after `DEMO_PASSWORD=`. On Windows, you can copy it directly from PowerShell in the project root with the following command.

   ```powershell
   node -e "process.stdout.write(require('node:util').parseEnv(require('node:fs').readFileSync('backend/.env', 'utf8')).DEMO_PASSWORD)" | Set-Clipboard
   ```

3. Paste the password and sign in. Open **Pending recommendations** and select **Review**. Use a second decision to try rejection after approving the first.

**If login fails**, confirm you ran `npm --prefix backend run db:seed`. All [five seeded accounts](#populate-local-demo-accounts) use the password from the first seed. If you changed or regenerated `backend/.env` afterward, use the original password. Running the seed again preserves existing accounts and passwords.

The recording used a temporary database. The signup account and `manager@vynqe.test` existed only during recording. Use `manager@alpha.test` for the populated dashboard. To reproduce signup, create a new account with your own email and password. New organizations start with an empty dashboard. Invited users also choose their own passwords.

Skip the first command if `backend/.env` already exists. The setup script creates an ignored `backend/.env` from [the backend template](backend/.env.example), filling blank secrets independently with 32 random bytes each. It refuses to overwrite existing settings. Keep the generated hex passwords safe. Changing the file after initialization does not rotate passwords in the existing database volume. Do not share expanded Compose configuration.

| Local address                                   | Purpose                           |
| ----------------------------------------------- | --------------------------------- |
| [localhost:8080](http://localhost:8080/)       | React build served by Nginx       |
| [Swagger UI](http://localhost:8080/docs/)      | Interactive API reference         |
| [OpenAPI](http://localhost:8080/openapi.json)  | Machine-readable specification    |
| [Liveness](http://localhost:3000/health/live)   | API process status                |
| [Readiness](http://localhost:3000/health/ready) | PostgreSQL and Redis connectivity |

The single [compose.yaml](compose.yaml) runs the frontend, API, publisher, worker, mock, PostgreSQL and Redis. Pass `--env-file backend/.env` to every Compose command from the root. To see service status, run `docker compose --env-file backend/.env ps`.

[backend/.env.example](backend/.env.example) documents the database settings. `POSTGRES_HOST_PORT` defaults to 5433 on 127.0.0.1. `POSTGRES_DB` defaults to `vynqe`. The bootstrap account uses `POSTGRES_USER` and `POSTGRES_PASSWORD`. The runtime account uses `APP_DB_USER` and `APP_DB_PASSWORD`. Compose expands `DATABASE_URL` using the restricted account and the internal host `postgres`. Both connection URLs are for the Docker network. Redis and mock ports remain internal. Compose selects the local Nginx build, bound to the loopback interface on port 8080. Local HTTP requires no certificates or browser exceptions. Use demo credentials only.

Compose uses the backend environment for interpolation and passes only the listed settings to each container. The browser requires no environment file. Keep private credentials out of frontend code and Vite settings.

## Initialize the database

The setup sequence above starts PostgreSQL before applying migrations so the publisher can use the lease function on its first poll. Migration and seed scripts use the local PostgreSQL port from `backend/.env`. They run on the host so the API image never needs migration credentials.

The [Prisma schema](backend/prisma/schema.prisma) describes the records and relationships. The [SQL migrations](backend/prisma/migrations/) enforce review rules, composite tenant keys, unique dispatch records and forced row-level security. Use `db:migrate` to apply the migrations and grant the configured runtime account its limited permissions. Avoid schema pushes that omit these SQL rules.

The local seed creates Alpha Retail with an administrator, manager and viewer, Beta Foods with a manager, and a separate platform administrator. Each tenant gets a versioned mock destination and one ingestion key. The accounts are `admin@alpha.test`, `manager@alpha.test`, `viewer@alpha.test`, `manager@beta.test` and `platform@vynqe.test`. The generated `DEMO_PASSWORD`, `ALPHA_API_KEY` and `BETA_API_KEY` stay in the ignored backend environment file. If upgrading an older local setup, add these three settings with independently generated random values before seeding. Repeating the seed with unchanged settings preserves existing IDs and password hashes. Use it only for a local demo.

## Sign up or join an organization

On an existing installation keep the environment and volumes. Apply migration 009 and the new runtime grants before rebuilding.

```sh
docker compose --env-file backend/.env up -d --wait postgres redis
npm --prefix backend run db:generate
npm --prefix backend run db:migrate
docker compose --env-file backend/.env up -d --build --wait
```

1. From [Sign in](http://localhost:8080/login) choose **Create an account**. Enter your full name, email, organization name and matching passwords. Use at least 8 characters after trimming leading and trailing spaces. The actual password is preserved. Names can have up to 120 characters.
2. Signup always creates a distinct organization with a generated slug, even when the display name already exists. The owner signs in as Organization Admin and sees an empty dashboard. Super Admins see the new workspace under **Organizations**. Ingestion credentials remain limited to the seeded tenants.
3. Under **Users**, select **Invite user**, enter an unused email and choose Manager or Viewer. Copy the local link and share it privately. **Resend** replaces the previous link. **Revoke** disables it.
4. Open the link in a private browser window, set a name and matching passwords, then sign in with the invited email. A Manager can review decisions. A Viewer can inspect them. Neither can administer users.

### Onboarding API

Paths are relative to `/api/v1`. Public registration requests require an allowed Origin and share a 15-minute IP limit based on `LOGIN_LIMIT`. Invitation management requires a Bearer token with `users:manage`. See [Swagger](http://localhost:8080/docs/) for schemas.

| Method and path | Input and result |
| --- | --- |
| POST `/auth/signup` | `name`, `email`, `organization_name`, `password`, `confirm_password`. Returns 201 with a session and HttpOnly refresh cookie. |
| POST `/invitations` | `email` and `membership_role` of MANAGER or VIEWER. Returns 201 with `id` and `invitation_url` locally. |
| GET `/invitations` | Lists unexpired pending invitations for the current tenant without secrets. |
| POST `/invitations/{id}/resend` | Returns 200 with a replacement link valid for 24 hours. |
| DELETE `/invitations/{id}` | Revokes a pending invitation and returns 204. |
| POST `/invitations/accept` | `token`, `name`, `password`, `confirm_password`. Returns 201 with the new user ID. Sign in separately. |

The database creates the organization, owner, webhook version and audit records in one transaction. Login follows commit using the existing JWT and refresh flow. If a response is lost, sign in before attempting registration again. Duplicate email returns 409. Invalid fields return 422. Missing, used, expired or revoked invitations return 404. The database locks the invitation while creating the user and recording acceptance.

**Local delivery only.** Public signup has no email verification step. Treat links like passwords. A random 32-byte token travels in the URL fragment and is removed from the address bar when the form opens. Reopen the original link after reloading. Only its SHA-256 digest is stored. Creation and resend return 503 outside the configured localhost demo until a delivery provider is integrated.

### Postman and onboarding tests

Import [the collection](backend/postman/Vynqe.postman_collection.json) and [local environment](backend/postman/Local.postman_environment.json). Follow the [demo guide and failure matrix](backend/postman/LIMITATIONS_AND_DEMO.md) to set private local credentials. Run 01 alone for a smoke check or 01–05 together on a disposable seeded stack. Folders 06–23 require separate runs and scenario setup. Keep populated environments, cookies and run history private.

Use `npm --prefix backend run test:db` for signup races, rollback, RLS and single-use checks. The `test:release` suite uses separate Chrome contexts for signup and invitation acceptance, then checks Manager navigation, denied access and repeat login.

## Populate local demo accounts

After `db:seed`, run `npm --prefix backend run db:demo` with the local stack running. This adds sample decisions over seven days to Alpha and Beta only. Repeating the command preserves existing reviews. Approved examples use the local worker and mock. Each organization includes one simulated HTTP 400 for a manual retry. Use the generated `DEMO_PASSWORD` in `backend/.env` for these accounts.

| Role | Email | View |
| --- | --- | --- |
| Super Admin | platform@vynqe.test | Organization directory and queue |
| Organization Admin | admin@alpha.test | Alpha decisions, users and settings |
| Manager | manager@alpha.test | Alpha reviews and retries |
| Viewer | viewer@alpha.test | Alpha read-only history |
| Manager | manager@beta.test | Beta reviews and retries |

## Try the review workflow

1. Open [Sign in](http://localhost:8080/login) as `manager@alpha.test` with the generated `DEMO_PASSWORD` in `backend/.env`. The initial list is empty unless you loaded the demo decisions.
2. From the repository root, run this PowerShell example. It reads only the local Alpha key into the request header.

```powershell
$key = (Get-Content backend/.env | Where-Object { $_ -match '^ALPHA_API_KEY=' }) -replace '^ALPHA_API_KEY=', ''
$body = @{
  customer_ref = 'C1001'
  decision = 'nudge'
  reason_codes = @('ELIGIBLE_FOR_REACTIVATION')
  recommended_action = 'SEND_REACTIVATION_MESSAGE'
} | ConvertTo-Json

$result = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/v1/decisions' -Headers @{ 'X-API-Key' = $key } -ContentType 'application/json' -Body $body
Remove-Variable key
"http://localhost:8080/decisions/$($result.decision_id)"
```

3. Open the printed link. Choose **Approve**, confirm and watch the timeline for the receipt and tracking ID. Repeating the approval through [Swagger](http://localhost:8080/docs/) returns the same action.
4. Submit again for a second decision. Select **Reject**, choose **Other** and supply a comment. The timeline ends without a dispatch.
5. Open the first link as `viewer@alpha.test` to check read access or `manager@beta.test` to check tenant isolation. Beta receives a 404.

## How a handoff works

```text
React → Nginx → Express → PostgreSQL (review, action, outbox)
                              ↓
                         Publisher → Redis / BullMQ → Worker → Mock workflow
                                                        ↓              ↓
                                                   Attempts        Receipts
```

Calling the webhook inside a review request would tie response time to the receiver and leave a gap if the process crashed after committing. Publishing directly to Redis would also require two independent writes. The transactional outbox keeps the approval and pending work together. It adds a publisher process and a short polling delay. Workers may send more than once, so the receiver must deduplicate by action ID. The local mock implements this contract. There is no live messaging provider.

## Dashboard and recommendations

Select a dashboard card to open its matching list. By default, totals cover all time and daily volume covers the last seven calendar days in UTC. Failed handoffs are included in approvals. Choose **Date and action filters** to apply the same selection to the chart, cards and pending list. Expand **Daily counts (UTC)** for the underlying values.

### Filter contract

`GET /api/v1/dashboard` and `GET /api/v1/decisions` accept these tenant filters together.

| Parameter | Meaning |
| --- | --- |
| `from`, `to` | Supply both creation dates as YYYY-MM-DD. Include both endpoints, up to 31 calendar days in UTC. |
| `action` | Exact, case-sensitive recommended action. |
| `q` | Case-insensitive text in the customer reference, decision or recommended action, or a full decision or tracking UUID. |
| `review_status`, `handoff_status` | Current review and handoff states. See [OpenAPI](http://localhost:8080/docs/) for allowed values. |

Only the decision list uses `cursor` and `limit` (default 20, maximum 100). Keep filters unchanged when using a returned cursor. Platform dashboards always show organization totals.

### Queue monitoring

Sign in as `platform@vynqe.test` to view [Queue monitoring](http://localhost:8080/queue). The page reads `GET /api/v1/queue` every five seconds. Counts reflect jobs currently retained in BullMQ. Completed and failed jobs are automatically removed, so use tenant handoff history for business outcomes. The endpoint excludes job identities and payloads.

The local stack runs one worker and one publisher. Each reports every five seconds. A signal becomes stale at 15 seconds and expires after 60 seconds. If Redis cannot confirm the measurements, the API returns `available: false` and null counts and process states. The page lets you pause updates or refresh manually.

### Review and local sessions

Open **Review** to inspect the customer, reasons and proposed action. Managers and organization administrators can confirm approval or reject with a reason. Viewers can inspect the result. A conflicting review reloads the saved decision. A lost response triggers a status check before another review is permitted. Approvals move from **Pending dispatch** to **Queued** when Redis acknowledges publication. The decision page shows the workflow receipt or the next scheduled attempt. A receipt confirms workflow acceptance only. Customer delivery remains unconfirmed.

Use [Docker on port 8080](http://localhost:8080/login) or [Vite on port 5173](http://localhost:5173/login). For live frontend edits, keep the API running, install dependencies once with `npm --prefix frontend ci --ignore-scripts`, then run `npm --prefix frontend run dev`. Vite proxies API requests to port 3000. Both addresses support direct sign-in with independent sessions. After frontend edits, rebuild the local site with `docker compose --env-file backend/.env up -d --build web`.

The browser keeps the access token in memory. On reload it renews the session using the HttpOnly cookie and waits for `/me` before displaying workspace content. Tabs use Web Locks to serialize cookie rotation where supported. Sign-out clears the query cache and broadcasts a session change without sharing credentials. If sign-out fails, retry to confirm server revocation.

## Administration

Sign in as `platform@vynqe.test` to open [Organizations](http://localhost:8080/organizations). Creating an organization saves the first administrator and the default workflow destination in the same transaction. Supply an initial password of 12–1024 characters and share it privately. Only seeded organizations have recommendation ingestion credentials.

Suspending an organization revokes its sessions and blocks new sign-ins, ingestion and dispatch claims. Requests already sent to the workflow may still complete. Restoring an organization resumes eligible work and requires members to sign in again.

Sign in as `admin@alpha.test` to open [Users](http://localhost:8080/users) or [Webhook settings](http://localhost:8080/webhook). A role change or deactivation ends the affected user's sessions. At least one active organization administrator must remain. User writes use `membership_role` for the target account. The server derives the caller's role and organization from the session.

The demo offers the configured `MOCK_ALIAS` only. Publishing checks the current version and creates a new one for future approvals. No URL or secret is accepted from the browser. Existing handoffs retain the version assigned at approval. Apply migration 008 with `npm --prefix backend run db:migrate` before starting an upgraded stack.

## Reviewing handoffs

[Handoff history](http://localhost:8080/handoffs) lists approved recommendations. Search by customer or paste a full tracking ID. Open **View** to follow the decision from intake through review and each workflow attempt. Times are in UTC. Attempt numbers restart at one for each manual retry cycle.

Viewers have read-only history. Managers and organization administrators can also open [Failed handoffs](http://localhost:8080/handoffs?status=HANDOFF_FAILED) and [Audit logs](http://localhost:8080/audit). The audit log shows the newest events first. Filter by event type or follow a decision link to see the chronological timeline.

The authenticated API exposes `GET /api/v1/decisions/{id}/history` and `GET /api/v1/audit?event=MANUAL_RETRY&limit=20`. For the next audit page, pass the returned `next_cursor` as `cursor` with the same filter. The session determines the organization. Responses omit webhook bodies, credentials and internal audit metadata.

## Project layout

| Path                                                 | Responsibility                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [frontend/](frontend/)                               | The website, including React source, HTML, Vite configuration and Nginx rules.         |
| [backend/src/app.ts](backend/src/app.ts)             | Builds the Express app and connects middleware, routes and API documentation.          |
| [backend/src/entries/](backend/src/entries/)         | Starts the API, publisher and worker processes.                                        |
| [backend/src/config/](backend/src/config/)           | Loads environment settings, defines each service's schema and shares validation rules. |
| [backend/src/middleware/](backend/src/middleware/)   | Handles request IDs, request logging and HTTP errors across features.                  |
| [backend/src/routes/](backend/src/routes/)           | Maps URL paths to handlers and mounts the API documentation.                           |
| [backend/src/controllers/](backend/src/controllers/) | Reads requests and sends HTTP status codes and JSON responses.                         |
| [backend/src/services/](backend/src/services/)       | Applies application rules, such as which dependencies each process needs.              |
| [backend/src/clients/](backend/src/clients/)         | Checks PostgreSQL and Redis connectivity.                                              |
| [backend/tests/](backend/tests/)                     | Tests configuration, redaction and HTTP behavior.                                      |
| [mock/](mock/)                                       | Runs the separate workflow simulator.                                                  |
| [backend/postgres/](backend/postgres/)               | Creates the PostgreSQL application role on first startup.                              |

For example, `GET /health/ready` goes through the health route to its controller. The controller asks the clients for connectivity results and the service for a readiness decision. It then returns HTTP 200 or 503.

Each application has its own `package.json`, lockfile, TypeScript, ESLint and Prettier settings. Run npm commands inside the application folder or use `--prefix` from the root. Docker Compose calls the website `web` and the HTTP service `api`.

## Sign in and renew a session

To switch an existing installation to HTTP, set `APP_ORIGIN=http://localhost:8080` in `backend/.env` and run `docker compose --env-file backend/.env up -d --build --wait`. Open the new address and sign in again. Use the same hostname and port when opening [Swagger](http://localhost:8080/docs/). All authentication POSTs check the exact Origin. The local Compose configuration additionally accepts `http://localhost:5173`. HTTPS deployments accept only the configured origin. Browser requests from this page supply it automatically.

| Endpoint                  | Behavior                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| POST /api/v1/auth/login   | Send JSON with only `email` and `password`. Receive `access_token`, `user` and an HttpOnly refresh cookie.                          |
| GET /api/v1/me            | Supply the access token through Swagger's Bearer authorization. Returns the current user's public fields, organization and role. |
| POST /api/v1/auth/refresh | Send the browser cookie, receive a new access token and cookie, and replace the previous access token.                           |
| POST /api/v1/auth/logout  | Revoke the current family and expire the cookie. Subsequent requests with the old access token return 401.                       |

For a local check, log in as `manager@alpha.test` with the generated demo password. Use the returned access token for `/me`. Refresh once, replace the token, then log out and repeat `/me`. Keep credentials and tokens out of logs, source control and browser storage.

- Access tokens use HS256 with a 10-minute default lifetime. Protected requests check the signature, issuer, audience, expiry, current session, membership and role.
- The browser keeps the refresh value in an HttpOnly, SameSite=Strict host cookie. Local Docker and Vite use separate cookies named `vynqe-local-refresh` and `vynqe-vite-refresh`, both scoped to `/api/v1/auth`. HTTPS uses the Secure `__Host-vynqe-refresh` cookie with path `/`. PostgreSQL retains its digest. Rotation keeps the original seven-day deadline. Logout, reuse of a consumed token, role changes, deactivation and suspension invalidate affected sessions. Coordinate refresh across tabs because a second concurrent request with the old cookie revokes the family.
- The login limiter defaults to 10 failed attempts per source IP per 15 minutes in the API process. Behind the local proxy clients share its IP. A multi-instance deployment needs trusted proxy configuration and shared rate-limit storage. Use managed TLS and dedicated secret storage outside local development.

### Production HTTPS

The Compose stack is for local development. For deployment, build the frontend with `docker build --target production -t vynqe-web:production ./frontend`. This target listens only on port 443. Mount the trusted certificate chain and private key read-only at `/etc/nginx/tls/fullchain.pem` and `/etc/nginx/tls/privkey.pem`. Connect Nginx to the internal API at `api:3000` and set the API's `APP_ORIGIN` to the public HTTPS origin without a trailing slash. Keep the API port private. The only HTTP value accepted for `APP_ORIGIN` is `http://localhost:8080`, which enables both local ports.

### Route permissions

Login, refresh and `GET /api/v1/me` return the user's current permissions. The browser can use these to show available actions. Each protected route checks access independently using the verified session.

```ts
router.get('/me', requireSession(auth), authorize(PERMISSIONS.PROFILE_READ), controller.me);
```

The [permission map](backend/src/constants/permissions.ts) defines access for this and future routes.

| Role | Access beyond own profile and sign-out |
| --- | --- |
| Viewer | Tenant dashboard, decisions and handoff history |
| Manager | Viewer access plus approval, rejection, failure inspection, retry and audit |
| Organization Admin | Manager access plus user and webhook management |
| Super Admin | Platform counts, organization management and queue health only |

Missing or invalid credentials return 401. Denied actions and attempts to override the acting identity return 403. Tenant repositories use a `TenantClient` from [withTenant](backend/src/db/tenant.ts) with the verified organization ID. PostgreSQL limits row access for that transaction. A foreign record looks like a missing record (404).

### Recommendation ingestion

The seed assigns one high-entropy machine key to each demo organization. PostgreSQL stores a unique SHA-256 digest on the organization. The application login can resolve a digest to an active organization ID through a restricted function. It cannot read the stored hashes. Repeating the seed does not replace an existing credential.

In a trusted local shell, set `ALPHA_API_KEY` from your local secret store before running this example. A successful request returns 201 with the decision ID, pending status, creation time and contract version. Omit `approval_required` or set it to true. Each submission creates a new decision.

```sh
curl -X POST http://localhost:3000/api/v1/decisions \
  -H "Content-Type: application/json" \
  -H "X-API-Key: $ALPHA_API_KEY" \
  -d '{
    "customer_ref": "C1001",
    "decision": "nudge",
    "reason_codes": ["ELIGIBLE_FOR_REACTIVATION"],
    "recommended_action": "SEND_REACTIVATION_MESSAGE",
    "approval_required": true
  }'
```

Use `BETA_API_KEY` to submit for Beta. Omit tenant and role fields. Only the ingestion endpoint accepts this header. Browser authentication uses JWTs. No dashboard or public API lists, issues or edits machine credentials.

### Review a decision

Use the Bearer token from the manager or organization administrator login in Swagger. Replace `{id}` with the returned `decision_id`. All paths below start with `/api/v1`.

| Operation | Result |
| --- | --- |
| `GET /decisions?review_status=PENDING_APPROVAL&limit=20` | Newest first. Pass `next_cursor` as `cursor` for the next page. The limit ranges from 1 to 100. |
| `GET /decisions/{id}` | Recommendation, reviewer and current handoff state. Foreign and missing IDs both return 404. |
| `POST /decisions/{id}/approve` with `{}` | First approval returns 202. A repeat returns 200 with the original action and tracking IDs. |
| `POST /decisions/{id}/reject` with `{"reason":"OTHER","comment":"Already resolved"}` | Returns 200 and creates no action. Other requires a nonblank comment. |

The list accepts `handoff_status` and `q` for customer, decision text, recommended action or exact decision UUID. Viewers can read records. A failed permission check returns 403. Validation errors return 422. Conflicting reviews, including another rejection, return 409 with the saved status.

Only an update that finds a pending decision can create work. The approval transaction pins the latest destination version and saves the payload, action, tracking ID, audit event and first outbox entry together. A failed insert rolls back the review. After a timeout or 503, retrieve the decision before retrying. The same approval can be submitted again safely. A pending dispatch is not proof of delivery.

### Dispatch and recovery

The [publisher](backend/src/jobs/publisher.ts) polls PostgreSQL once a second and leases up to 20 due rows for 15 seconds. Concurrent publishers skip locked rows. A restricted database function returns only tenant, action, cycle and lease information. The BullMQ job contains just the first three values. Its ID combines the action UUID and cycle number.

After Redis acknowledges the job, the publisher checks the original lease deadline and records publication. Every 30 seconds it rechecks eligible unfinished work by adding the same ID. BullMQ keeps an existing job or recreates a missing one. An expired publisher cannot overwrite a newer lease. Suspended organizations and future retry times are excluded.

The [worker](backend/src/jobs/worker.ts) uses PostgreSQL to claim the current action cycle and record an attempt before invoking the delivery adapter. Only a matching, unexpired claim can commit the result. Attempt numbers survive job replacement. If a final claim expires with an unconfirmed outcome, the action becomes `UNKNOWN`.

### Webhook delivery and recovery

The worker checks the versioned destination against `MOCK_ALIAS` and posts the approved snapshot to the internal mock. It signs the tenant ID and body with `MOCK_CREDENTIAL`. The mock verifies this signature before accessing its receipt table through a separate database login. It uses the action ID as the idempotency key. Replaying the same payload returns the original receipt, while changing the payload returns HTTP 409.

On an existing installation, run `npm --prefix backend run db:migrate` before recreating the services. This provisions the mock login and adds a generated `MOCK_DB_PASSWORD` to the local backend environment file if missing.

By default each cycle starts immediately and retries transient failures after 30, 60, 120 and 240 seconds. A longer valid Retry-After extends the wait. Set `RETRY_DELAY_MS=1000` in `backend/.env` and recreate the worker for shorter demos. A permanent rejection ends the cycle immediately. After fixing the cause, an authorized reviewer can choose **Retry handoff** and confirm, or send an authenticated `POST /api/v1/actions/{id}/retry` with an empty JSON object. This starts a new cycle with the original action, tracking ID and payload. Only one concurrent retry succeeds.

For a failure demo in PowerShell, run the first two commands, approve a new recommendation and wait for failure. Then restore the mock with the last two commands and retry from the decision page.

```powershell
$env:MOCK_MODE = 'reject'
docker compose --env-file backend/.env up -d --force-recreate mock
Remove-Item Env:MOCK_MODE
docker compose --env-file backend/.env up -d --force-recreate mock
```

Other mock modes include `temporary` (503), `rate_limit` (429), `timeout_once` (lose the first response after acceptance) and `invalid_receipt`. An unconfirmed timeout can be replayed only when the receiver supports deduplication. An invalid acknowledgement or unresolved ambiguous result leaves the action in `UNKNOWN`. Verify the outcome with the workflow operator. Automatic and manual retries are blocked in this state.

### Tenant boundary

Application code must pass a verified organization ID to [withTenant](backend/src/db/tenant.ts) and use the transaction client for every query. PostgreSQL clears the setting at transaction end. A missing setting hides tenant records. The runtime login has no access to the platform log or mock receipt schema. These policies protect against missing query filters. The API still needs to authenticate callers and authorize the organization before setting context.

Install mock dependencies with `npm --prefix mock ci --ignore-scripts` before running `npm --prefix backend run test:db`. This builds the mock and creates a disposable database per suite, seeding each twice with random credentials. Isolation tests reuse a single connection. Session tests race refresh requests. Dispatch and recovery tests use disposable Redis containers through Docker. Recovery tests run the worker against the HTTP mock and check database receipts. Each suite drops only its temporary database. The normal test suite runs without a database.

## Develop and verify

Docker installs the dependencies inside the images. For local development or checks, install just the packages you need.

```sh
npm --prefix backend run check

npm --prefix frontend ci --ignore-scripts
npm --prefix frontend run check
npm --prefix frontend test

npm --prefix mock ci --ignore-scripts
npm --prefix mock run check
```

Each `check` runs ESLint, Prettier, strict TypeScript and a build. The backend also runs Vitest and Supertest. Use `npm --prefix backend test` for tests alone and `npm --prefix frontend run dev` for Vite hot reload with the Compose API running. Use `npm run format` inside any app to format its files.

Run `npm --prefix backend run test:release` from the repository root after installing dependencies in all three folders and starting PostgreSQL as described above. This check needs Docker and Google Chrome. Allow a few minutes for the builds and worker recovery.

The release check serves the built frontend and API on a temporary loopback port. Only the test browser maps `localhost:8080` to that port. It signs in with all four roles, exercises approval, rejection and logout, then tests Redis downtime and a worker crash after the receiver saves a receipt. The test uses its own database, Redis container and worker process. Recovery must reuse the original receipt across two HTTP requests.

Frontend tests use Playwright with installed Google Chrome and start Vite on port 5188. They intercept API requests to simulate expired cookies, competing reviews, lost responses and handoff status changes. Fixtures live under `frontend/src/tests`. Dashboard and review screens live under `frontend/src/features`. Navigation and route guards use the permissions returned by the API.

## Verification results

The [3-minute 5-second narrated demo](Demo%20Video.mp4) covers organization signup, user invitations, Manager and Viewer access, recommendation ingestion, approval, webhook handoff, rejection and audit logs.

| Check | Result |
| --- | --- |
| Backend unit tests | 46 passed |
| PostgreSQL integration tests | 66 passed across seven suites |
| Playwright browser tests | 30 passed |
| Live release scenarios | 2 passed covering signup, invitations, all roles, Redis recovery and worker restart |
| Postman via Newman | Running API smoke check passed 37 assertions across 11 requests. The separate disposable run passed 1,274 assertions across 370 distinct requests and 403 HTTP executions including polls. |

The browser suite ran with `npm --prefix frontend test -- --workers=1 --timeout=60000`. All 144 automated tests passed with no skips. The original installation rehearsal used eight migrations. The onboarding release applied migration 009 to the existing development database and all nine migrations to fresh test databases. The published instructions use the default ports. Production TLS and downstream customer delivery were outside the local test.

## Verify and stop the stack

To exercise failure handling on this local stack, stop Redis briefly. The first readiness response should report HTTP 200 with `degraded`, PostgreSQL true and Redis false. After Redis returns, allow a few seconds for reconnection and expect `ok`.

```sh
docker compose --env-file backend/.env stop redis
curl http://localhost:3000/health/ready
docker compose --env-file backend/.env start redis
docker compose --env-file backend/.env up -d --wait
curl http://localhost:3000/health/ready
docker compose --env-file backend/.env down
```

Stopping the stack retains PostgreSQL and Redis volumes. The bootstrap script runs only on first database initialization. Use `docker compose --env-file backend/.env logs --tail 30 api worker publisher` to inspect service status.

### Reset a disposable local installation

**This permanently deletes the project's PostgreSQL and Redis volumes, including decisions, accounts and receipts.** For an ordinary restart use the commands above. To start with empty volumes, run the following command and repeat [Start locally](#start-locally) with the existing environment file. Skip `setup:env` unless creating new credentials in a fresh checkout.

```sh
docker compose --env-file backend/.env down --volumes
```
