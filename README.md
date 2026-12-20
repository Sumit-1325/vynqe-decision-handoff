# Vynqe Decision Handoff

Vynqe lets managers review recommendations before an external workflow acts on them.<br>
Each organization has its own users, permissions and decision history.<br>
Approval queues a webhook. Rejection records the reason and stops the workflow.

**Demo video** — [Demo Video.mp4](Demo%20Video.mp4) is in the project root.

## Local setup

Use Node.js 24.11+ (24.x), npm 11 and Docker Compose. Start Docker in Linux container mode.

```sh
git clone https://github.com/Sumit-1325/vynqe-decision-handoff.git
cd vynqe-decision-handoff

# Automatically creates backend/.env with DEMO_PASSWORD=VynqeDemo2026
npm --prefix backend run setup:env -- --demo
docker compose --env-file backend/.env up -d --wait postgres redis
npm --prefix backend ci --ignore-scripts
npm --prefix backend run db:generate
npm --prefix backend run db:migrate
npm --prefix backend run db:seed
docker compose --env-file backend/.env up -d --build --wait
npm --prefix backend run db:demo
```

## Demo logins

Open [localhost:8080/login](http://localhost:8080/login). Start with **Alpha Manager** to review sample recommendations.

**Local demo setting in `backend/.env` — `DEMO_PASSWORD=VynqeDemo2026`**

| Role | Username | Password |
| --- | --- | --- |
| Super Admin | `platform@vynqe.test` | `VynqeDemo2026` |
| Alpha Admin | `admin@alpha.test` | `VynqeDemo2026` |
| Alpha Manager | `manager@alpha.test` | `VynqeDemo2026` |
| Alpha Viewer | `viewer@alpha.test` | `VynqeDemo2026` |
| Beta Manager | `manager@beta.test` | `VynqeDemo2026` |

**Local demo only.** The `--demo` flag sets this password for fresh installs. Existing accounts keep the original `DEMO_PASSWORD` from the first seed.

## Webhook delivery

Each approval creates one action. The receiver uses its ID to prevent duplicate processing. The worker retries temporary failures up to four times. After fixing a failed delivery, a reviewer can select **Retry handoff**.

## Quick reference

- [Postman collection](backend/postman/Vynqe.postman_collection.json) · [Local environment](backend/postman/Local.postman_environment.json)
- [Database migrations](backend/prisma/migrations/) · [Failure scenarios and recovery](backend/postman/LIMITATIONS_AND_DEMO.md)
- Run backend tests with `npm --prefix backend test`.
- Stop the stack with `docker compose --env-file backend/.env down`.
