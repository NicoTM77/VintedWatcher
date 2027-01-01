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
| PDF and Excel files | pdfkit, and fflate for packing |
| Backups | `pg_dump` and `pg_restore` of PostgreSQL 18 |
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

| Part | Target when idle | Measured after the start | Container limit |
| --- | --- | --- | --- |
| App | up to 150 MB | 52 MB | 256 MB |
| PostgreSQL | up to 100 MB | 16 MB | 256 MB |

Measured on ARM64 with an empty database. Under load the app stayed within the limit as well: twelve photos of up to 48 megapixels at once, an export of 5,000 items, and a backup with 50,000 purchases. A measurement on AMD64 and over a longer time follows in milestone 6.

Measures:

- The Node heap is capped with `--max-old-space-size`.
- Thumbnails are created one at a time, with the sharp cache turned off.
- Uploads and downloads are streamed, including backups.
- Exports of the table are created one at a time.
- Planned: large imports run one file at a time, and PDF text extraction runs in a separate short-lived process.
- Lists are paged in the database.
- PostgreSQL starts with `shared_buffers=32MB` and `max_connections=20`. The app uses a pool of 5 connections.

## Security

An installation may be reachable from the internet, so the login page is treated as exposed to attackers.

### Login

- One account. On first start the app writes a one-time setup code to the container log, which is needed to create it. An exposed new installation therefore cannot be claimed by a stranger.
- The login is built on the maintained library Better Auth instead of custom code. Milestone 1 confirmed that it works with this stack. The app uses about 50 MB when idle and peaked at 120 MB during 30 simultaneous logins.
- Second factor: passkeys, or a password plus a code from an authenticator app (TOTP). Single-use recovery codes are issued during setup.
- `REQUIRE_2FA` is on by default. It can be turned off for testing. The app then shows a permanent warning.
- Repeated failures slow down further attempts, per address and for the account. An address is refused after 10 failures in 15 minutes, no matter whether they come one after the other or at the same time, and may have 4 unfinished attempts at most. The account is never locked completely, so an attacker cannot lock out the owner.
- An address can send at most 300 requests per minute to each part of the login, whether they are failures or not.
- A code of the authenticator app works for one login only.
- Password checks inside a session, such as for changing the password, have the same limits. A stolen session cannot be used to guess the password.
- After 10 wrong authenticator codes in a row, codes are refused for 15 minutes. Only someone who knows the password can trigger this, and passkeys keep working.
- Sensitive actions need a login that is at most 10 minutes old: changing login methods, downloading or restoring a backup, and later unlocking a tax year.
- If all login methods are lost, the command `reset-login` inside the container removes them and prints a new setup code. There is no reset by email.

### HTTP and HTTPS

| | HTTPS or `localhost` | Plain HTTP in the home network |
| --- | --- | --- |
| Password and authenticator code | Yes | Yes |
| Passkeys | Yes | No, browsers block them |
| Installation as an app, and later sharing on Android | Yes | No |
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
- Downloading and restoring a backup are recorded too. A restore keeps the login history, so it cannot be used to erase traces.
- At most 20,000 failed logins are kept, so that strangers cannot fill the disk.
- Entries are deleted after 365 days by default (`LOGIN_HISTORY_DAYS`). This history is separate from the change log for tax records, which is kept.
- Failed logins are also written to the container log in a fixed format, so that tools such as fail2ban can use them.
- The real IP address is taken from the reverse proxy only if the proxy is listed in `TRUSTED_PROXIES`. If requests come through a proxy and the setting is empty, the app writes a warning to the log.

### General

- Session cookies are `HttpOnly` and `SameSite=Lax`, and requests that change data have their origin checked, whatever address they use. Strict security headers are sent, including a content security policy.
- Link import only contacts an allowlist of hosts. See [04-link-import.md](04-link-import.md#limits-on-outgoing-requests).
- Shipping labels and receipts contain names and addresses. They are never logged or sent to other services.
- The container runs as a non-root user with a read-only root file system. Only `/data`, `/backup` and a temporary directory are writable. Both containers run without additional privileges, with a limited number of processes and limited logs.
- Whoever can write to the backup storage can change a backup, and restoring it would run what it contains in the database. The storage needs the same protection as the server.
- CodeQL checks the program and the pipeline for security problems on every push and once a week. Results appear in the Security tab of the repository.
- The project uses AGPL-3.0, so the interface links to its source code.

## Backup

The app writes a backup every night to the directory `/backup`, by default at 3:00 German time (`BACKUP_TIME`). The administrator decides what is behind it, for example a mounted network share. The app has no cloud or network storage support of its own.

1. Create a compressed database dump with `pg_dump` and check that it is complete.
2. Copy files that the backup does not contain yet. Originals never change, so each one is copied once. Each copy is read again and compared with the checksum from the upload.
3. Give the dump its final name. Until then it ends in `.part`, so an interrupted backup is never taken for a complete one.

```text
/backup/vintedwatcher-backup.json     marker with the identity of the installation
/backup/database/<time in UTC>.dump   database, readable with pg_restore
/backup/database/<time in UTC>.json   checksum, app version, number of database changes
/backup/files/...                     same structure as in /data
```

- Dumps are kept for 7 days, 4 weeks and 12 months, and all of them for two days. Files are never removed from the backup by the app.
- Backups start once they are set up in the settings. This writes the marker file. If a network share is not mounted, the marker is missing and the backup fails visibly instead of filling the local disk. The marker of another installation is refused.
- A failed backup is repeated every hour. A backup that was missed while the server was off is made up for after the start.
- Missing or damaged receipts are reported, everything else is still saved. A damaged file never replaces its good copy.
- The overview shows a notice if backups are not set up, the storage is missing, the last backup failed or the last successful one is older than 48 hours. Otherwise it shows nothing.
- Backups run in the background, one at a time. The settings show the current step and the number of files.
- Backups are not encrypted by the app. They contain names and addresses, so the storage must be protected by the administrator.
- A backup on the same server does not protect against losing that server.
- `AUTH_SECRET` is not part of the backup. Without it, authenticator apps have to be set up again with `reset-login`.

### Download

Each saved state can be downloaded in the settings as one `.tar` file with the database and all files. It is put together while it is sent and needs no disk space. Unpacked, it is a complete backup directory.

### Restore

In the settings, or with the command `restore` on the server.

- The saved state is checked first. A damaged one or one from a newer app version is refused.
- In the app, the current state is saved before anything is changed. The command does not do this and refuses to overwrite records without `--replace`.
- The app answers no other requests until the restore is finished. Only the progress can be read, without a login, because the logins are replaced as well.
- The database is replaced in one transaction. If that fails, everything stays as it was. Newer database changes are applied afterwards.
- Every file is compared with its checksum. Missing and damaged ones are restored and counted.
- All sessions end, so that a device that was signed out after the backup does not get access again.
- A new installation that is connected to existing backups can restore them as long as it contains no records.

Measured in the container with 50,000 purchases and 600 MB of files on a fast disk: backup 2 seconds, restore 2 seconds, other requests answered within 50 ms, no memory problem at the limit of 256 MB. A slow network share takes longer.
