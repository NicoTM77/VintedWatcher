# Architecture

## Overview

```mermaid
flowchart LR
    B[Browser or installed PWA] -->|HTTPS| R[Reverse proxy]
    R --> A[App container: API and web files]
    A --> P[(PostgreSQL container)]
    A --> D[(Data volume: files)]
    A -->|nightly| K[(Backup directory)]
    A -->|on user request| V[Vinted item page]
    A -->|on user request| E[eBay Browse API]
```

Two containers: the app and PostgreSQL. The app serves both the API and the compiled frontend. There is no Redis, queue or separate image service. The nightly backup runs inside the app container. The reverse proxy that provides HTTPS is supplied by the operator.

## Stack

Versions are the current major releases on 2027-01-01. Exact versions are pinned in the lockfile.

| Area | Choice |
| --- | --- |
| Runtime | Node.js 26 LTS |
| Language | TypeScript 7, strict mode |
| API | Fastify 5, REST with JSON under `/api/v1` |
| Login | Better Auth with passkey and two-factor plugins |
| Validation | Zod 4, schemas shared by frontend and backend |
| Database access | Drizzle ORM, SQL migrations stored in the repository |
| Frontend | React 19, Vite 8, Tailwind CSS 4 |
| Routing and server data | TanStack Router and TanStack Query |
| Image processing | sharp, for thumbnails |
| Logging | pino, JSON to standard output |
| Tests | Vitest for units and API, Playwright for browser flows |
| Formatting and linting | Biome |
| Packages | pnpm workspaces |

```text
apps/web          React frontend
apps/server       Fastify API, migrations, link importers
packages/shared   Zod schemas, types, money helpers
docs              This specification
```

## File storage

- The upload is streamed to a temporary file in `/data/tmp`, checked, then moved to its final path. It does not use `/tmp`, which is held in RAM in the container. Files are never held completely in memory.
- Originals are stored byte for byte and never modified. Thumbnails are separate files and can be regenerated.
- The path uses a generated ID, never the uploaded file name: `/data/files/originals/2027/01/<uuid>.jpg`.
- The database stores path, original name, type, size and SHA-256 checksum. The checksum reveals duplicates and damaged files.
- Accepted types for attachments: JPEG, PNG, WebP and PDF, up to 20 MB. Imports have their [own limits](07-vinted-file-import.md#limits-and-safety). The type is determined from the content. HEIC is refused with an explanation. The file field asks for JPEG, so that iOS can convert photos itself. This still needs a test on a real iPhone.
- Files are only delivered to a logged-in user, through the API.
- Images above 60 megapixels get no preview, or above 20 megapixels if their format must be decoded completely (PNG, WebP, progressive JPEG). The original is stored in any case.

## RAM budget

These are targets, not measurements. They are measured in milestone 6 on both platforms. A first test with photos of up to 48 megapixels, twelve of them at once, stayed within the 256 MB limit.

| Part | Idle | Container limit |
| --- | --- | --- |
| App | up to 150 MB | 256 MB |
| PostgreSQL | up to 100 MB | 256 MB |

Measures:

- The Node heap is capped with `--max-old-space-size`.
- Thumbnails are created one at a time, with the sharp cache turned off.
- Uploads, downloads and ZIP exports are streamed.
- Large imports run one file at a time. PDF text extraction runs in a separate short-lived process.
- Lists are paged in the database.
- PostgreSQL starts with `shared_buffers=32MB` and `max_connections=20`. The app uses a pool of 5 connections.

## Security

An installation may be reachable from the internet, so the login page is treated as exposed to attackers.

### Login

- One account. On first start the app writes a one-time setup code to the container log, which is needed to create it. An exposed new installation therefore cannot be claimed by a stranger.
- The login is built on the maintained library Better Auth instead of custom code. Milestone 1 confirmed that it works with this stack. The app uses about 50 MB when idle and peaked at 120 MB during 30 simultaneous logins.
- Second factor: passkeys, or a password plus a code from an authenticator app (TOTP). Single-use recovery codes are issued during setup.
- `REQUIRE_2FA` is on by default. It can be turned off for testing. The app then shows a permanent warning.
- Repeated failures slow down further attempts, per address and for the account. The account is never locked completely, so an attacker cannot lock out the owner.
- After 10 wrong authenticator codes in a row, codes are refused for 15 minutes. Only someone who knows the password can trigger this, and passkeys keep working.
- Sensitive actions need a login that is at most 10 minutes old: unlocking a tax year, changing login methods, downloading a full export.
- If all login methods are lost, the command `reset-login` inside the container removes them and prints a new setup code. There is no reset by email.

### HTTP and HTTPS

| | HTTPS or `localhost` | Plain HTTP in the home network |
| --- | --- | --- |
| Password and authenticator code | Yes | Yes |
| Passkeys | Yes | No, browsers block them |
| Installation as an app, sharing on Android | Yes | No |
| Photo upload | Yes | Yes |

- `PUBLIC_URL` sets the address and decides whether cookies are marked `Secure`.
- An `http://` address is refused at startup unless it is `localhost` or `ALLOW_HTTP=true` is set. That setting is for testing in a trusted network, because passwords and receipts travel unencrypted.
- A passkey belongs to one domain. Passkeys created during local testing do not work on the production domain.

### Installation as an app

- On an iPhone the page is added in Safari, on Android in Chrome. The settings explain the steps or offer a button, depending on the browser.
- Only the program is stored on the device, never records or receipts. Without a connection to the server the app shows no data.
- A new version is loaded in the background. A notice then offers to reload, because reloading on its own would lose what is being typed.

### Login history

- The `auth_event` table records successful and failed logins, logouts, changes to login methods and ended sessions, with time, method, IP address and browser.
- Settings show this history and all active sessions, which can be ended individually.
- The dashboard shows a notice after a login from a new device and after a series of failed attempts. No email is sent.
- Entries are deleted after 365 days by default (`LOGIN_HISTORY_DAYS`). This history is separate from the change log for tax records, which is kept.
- Failed logins are also written to the container log in a fixed format, so that tools such as fail2ban can use them.
- The real IP address is taken from the reverse proxy only if the proxy is listed in `TRUSTED_PROXIES`.

### General

- Session cookies are `HttpOnly` and `SameSite=Lax`, and requests that change data have their origin checked. Strict security headers are sent, including a content security policy.
- Link import only contacts an allowlist of hosts. See [04-link-import.md](04-link-import.md#limits-on-outgoing-requests).
- Shipping labels and receipts contain names and addresses. They are never logged or sent to other services.
- The container runs as a non-root user with a read-only root file system. Only `/data`, `/backup` and a temporary directory are writable.
- CodeQL checks the program and the pipeline for security problems on every push and once a week. Results appear in the Security tab of the repository.
- The project uses AGPL-3.0, so the interface links to its source code.

## Backup

The app writes a backup every night to the directory `/backup`. The administrator decides what is behind it, for example a mounted network share. The app has no cloud or network storage support of its own.

1. Create a compressed database dump.
2. Copy files that the backup does not contain yet. Originals never change, so each one is copied once.
3. Check the copied files against their checksums and record the result.

- Dumps are kept for 7 days, 4 weeks and 12 months. Files are never removed from the backup by the app.
- The directory must contain a marker file, created once with a command. If the network share is not mounted, the marker is missing and the backup fails visibly instead of filling the local disk.
- The dashboard warns if the last successful backup is older than 48 hours.
- Backups are not encrypted by the app. They contain names and addresses, so the storage must be protected by the administrator.
- A backup on the same server does not protect against losing that server.

Version 1.0.0 requires a successful restore test on an empty installation.
