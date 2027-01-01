# Delivery

## Branches

| Branch | Purpose | Result |
| --- | --- | --- |
| `feature/*` | Work on one change, merged into `develop` by pull request | Checks only |
| `develop` | Ongoing development | `:dev` image after a successful pipeline |
| `main` | Stable versions only, merged from `develop` | Version and `:latest` images |

Both long-lived branches should be protected in GitHub: no force pushes, and checks must pass before merging.

## Versions

Versions follow semantic versioning. The version in the root `package.json` is the only source.

1. The version is raised on `develop`.
2. A pull request from `develop` to `main` is opened. A check fails if the version already has a tag.
3. After the merge, the pipeline builds the images and, only if everything succeeds, creates the Git tag `v1.2.3` and a GitHub release.

## Image tags

Image: `ghcr.io/nicotm77/vintedwatcher` (GHCR requires lowercase names).

| Trigger | Tags |
| --- | --- |
| Push to `develop` | `dev`, `dev-<short commit>` |
| Push to `main` | `1.2.3`, `1.2`, `1`, `latest` |

Each tag covers `linux/amd64` and `linux/arm64`.

## Pipeline

1. **Check:** formatting, linting, types, unit tests, and API tests against a real PostgreSQL.
2. **Build:** one image per platform, each on a native GitHub runner. [ARM64 runners are available for public repositories](https://github.blog/changelog/2025-08-07-arm64-hosted-runners-for-public-repositories-are-now-generally-available/), so slow emulation is not needed.
3. **Smoke test:** each image starts with an empty database, runs its migrations and answers the health check. Browser tests run on AMD64.
4. **Publish:** both platform images are combined under the final tags. Tags only move if all earlier steps passed on both platforms.

Pull requests run steps 1 to 3 and publish nothing. Publishing uses the built-in `GITHUB_TOKEN` with package write permission in that job only. Third-party actions are pinned to a commit, and Dependabot proposes updates.

After the first publish, the package visibility must be checked in GitHub and set to public if needed.

## Docker image

- Multi-stage build. The final image contains the Node.js runtime, production dependencies, the server, the compiled frontend, the PostgreSQL 18 client tools for backups and Poppler for reading PDFs.
- Based on Node.js 26 Alpine. Milestone 1 confirms that sharp works there on both platforms.
- Runs as a non-root user, listens on port 3000 and provides `/healthz`.
- Database migrations run at startup, before the server accepts requests.

## Deployment

The repository will contain a `compose.yaml` like this outline:

```yaml
services:
  app:
    image: ghcr.io/nicotm77/vintedwatcher:latest
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: postgres://vintedwatcher:${DB_PASSWORD}@db:5432/vintedwatcher
      PUBLIC_URL: ${PUBLIC_URL}
      TRUSTED_PROXIES: ${TRUSTED_PROXIES:-}
      REQUIRE_2FA: ${REQUIRE_2FA:-true}
      EBAY_CLIENT_ID: ${EBAY_CLIENT_ID:-}
      EBAY_CLIENT_SECRET: ${EBAY_CLIENT_SECRET:-}
    volumes:
      - files:/data
      - ${BACKUP_DIR:-./backup}:/backup
    ports:
      - "127.0.0.1:3000:3000"
    read_only: true
    tmpfs:
      - /tmp
    mem_limit: 256m
    restart: unless-stopped

  db:
    image: postgres:18-alpine
    command: postgres -c shared_buffers=32MB -c max_connections=20
    environment:
      POSTGRES_USER: vintedwatcher
      POSTGRES_PASSWORD: ${DB_PASSWORD}
      POSTGRES_DB: vintedwatcher
    volumes:
      - db:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U vintedwatcher"]
      interval: 10s
    mem_limit: 256m
    restart: unless-stopped

volumes:
  files:
  db:
```

Secrets live in an `.env` file that Git ignores. The repository contains only `.env.example`. The database has no public port.

### Environments

| | Testing | Production |
| --- | --- | --- |
| Location | Local computer or home network | Server in the EU, for example a VPS |
| Image | `:dev` | A fixed version such as `:1.2.3`, or `:latest` |
| Address | `localhost`, or HTTP with `ALLOW_HTTP=true` | HTTPS through a reverse proxy |
| Second factor | Optional with `REQUIRE_2FA=false` | Required |
| Data | Invented data | Real data |

Testing and production never share a database or a data directory. A database backup is taken before every update, because migrations cannot always be reversed.
