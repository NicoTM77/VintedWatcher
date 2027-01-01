# Delivery

## Branches

| Branch | Purpose | Result |
| --- | --- | --- |
| `feature/*` | Work on one change, merged into `develop` by pull request | Checks only |
| `develop` | Ongoing development | `:dev` image after a successful pipeline |
| `main` | Stable versions only, merged from `develop` | Version and `:latest` images |

`main` is protected in GitHub: no force pushes, no deletion, and all checks must pass before merging.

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

Version 0.9.0 gets `0.9.0`, `0.9`, `0` and `latest`.

Each tag covers `linux/amd64` and `linux/arm64`.

## Pipeline

1. **Check:** formatting, linting, types, unit tests, and API tests against a real PostgreSQL.
2. **Build:** one image per platform, each on a native GitHub runner. [ARM64 runners are available for public repositories](https://github.blog/changelog/2025-08-07-arm64-hosted-runners-for-public-repositories-are-now-generally-available/), so slow emulation is not needed.
3. **Image test:** on both platforms the image starts with an empty database, runs its migrations, answers the health check and passes the browser tests.
4. **Publish:** exactly the tested images are pushed as `build-amd64` and `build-arm64`, then combined under the final tags. Tags only move if all earlier steps passed on both platforms.

Pull requests run steps 1 to 3 and publish nothing. Publishing uses the built-in `GITHUB_TOKEN` with package write permission in that job only. Third-party actions are pinned to a commit. Dependabot opens pull requests with updates against `develop`, weekly for packages and monthly for actions and the base image. CodeQL runs separately on every push and pull request, and must pass before merging into `main`.

## Docker image

- Multi-stage build. The server is bundled into one file, so the final image needs only the Node.js runtime, the server, the compiled frontend, sharp for previews and the PostgreSQL 18 client tools for backups. A later milestone adds Poppler for reading PDFs.
- Based on Node.js 26 Alpine. Milestone 1 confirmed that sharp works there on both platforms.
- Runs as a non-root user, listens on port 3000 and provides `/healthz`.
- Database migrations run at startup, before the server accepts requests.

## Deployment

The repository contains a [compose.yaml](../compose.yaml) with the app and PostgreSQL. Both containers are limited to 256 MB, and the app's file system is read-only except for `/data` with the uploads (volume `files`) and `/backup`. `BACKUP_PATH` sets the directory for backups. Without it they go to a volume on the same computer, which is only enough for testing.

The PostgreSQL client tools in the image must not be older than the database server, otherwise the backup fails. Both are updated to a new major version together.

Links from eBay can only be read with `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`. The operator creates them for free in the [eBay developer program](https://developer.ebay.com). Vinted needs no keys. The app container needs access to the internet for both.

Secrets live in an `.env` file that Git ignores. The repository contains only `.env.example`. The database has no public port.

### Environments

| | Testing | Production |
| --- | --- | --- |
| Location | Local computer or home network | Server in the EU, for example a VPS |
| Image | `:dev` | A fixed version such as `:1.2.3`, or `:latest` |
| Address | `localhost`, or HTTP with `ALLOW_HTTP=true` | HTTPS through a reverse proxy |
| Second factor | Optional with `REQUIRE_2FA=false` | Required |
| Data | Invented data | Real data |

Testing and production never share a database or a data directory. Before every update a backup is started in the settings, because migrations cannot be reversed.
