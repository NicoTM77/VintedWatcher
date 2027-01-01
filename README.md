# VintedWatcher

Self-hosted web app that records purchases and sales on Vinted, eBay and elsewhere for German tax purposes. One account, your own server, no connection to your Vinted account.

**Status:** version 0.9 covers the daily work of recording. Tax reports, the ledger, the year lock and the import of existing records are still missing, so it does not replace your bookkeeping yet. It is not tax advice. The plan is in [docs](docs/README.md#milestones).

## What it does

- Records purchases, items, sales and other expenses, with receipts as photo or PDF. Business and private items are kept apart.
- Fills in a purchase from a Vinted or eBay link. eBay needs free keys from eBay and has not been tested with real ones yet.
- Creates an *Eigenbeleg* as PDF when there is no receipt, for example at a flea market.
- Shows what is left to do, and the figures of a year per month.
- Exports everything about purchase and sale of each item as Excel, CSV or PDF.
- Backs up database and files every night. Backups can be downloaded and restored in the app.
- Protects the login with passkeys or an authenticator app, and shows all logins.
- Runs on phone, tablet and computer, in German and English, and can be added to the home screen.

## Run it

You need Docker with Compose.

1. Download [compose.yaml](compose.yaml) and [.env.example](.env.example) into one folder and rename `.env.example` to `.env`.
2. Fill in `DB_PASSWORD` and `AUTH_SECRET` with two different values from `openssl rand -hex 32`.
3. Start it and read the setup code:

   ```sh
   docker compose up -d
   docker compose logs app
   ```

4. Open <http://localhost:3000>, enter the setup code and create the account.

The images support AMD64 and ARM64. `IMAGE_TAG` in `.env` selects the version:

| Tag | Version |
| --- | --- |
| `0.9.0` | Exactly this version |
| `0.9` | The newest 0.9 version, with corrections only |
| `latest` | The newest release |
| `dev` | Current development, for testing |

### Update

Choose "Back up now" in the settings first, because an older version cannot use a database that was already updated.

```sh
docker compose pull && docker compose up -d
```

Download the current [compose.yaml](compose.yaml) as well if yours is from a development version. It contains the storage for files and backups, and limits that protect the server.

### Backup

The app backs up the database and all files every night. Nothing is backed up until you set it up once:

1. Set `BACKUP_PATH` in `.env` to an existing directory, ideally on another device such as a mounted network share. It must belong to user 1000: `sudo chown 1000:1000 /mnt/nas/vintedwatcher`.
2. Run `docker compose up -d`, then open the settings and choose "Set up backup".

- If a network share was not connected when the app started, run `docker compose restart app` after connecting it.
- Keep a copy of `.env` somewhere else. It is not part of the backup.
- The backups are not encrypted and contain names and addresses.

**Restore:** choose a saved state in the settings. The app saves the current state first.

**Move to a new server:** start a new installation with the old `AUTH_SECRET` and set `BACKUP_PATH` to the backup directory, or to the directory with an unpacked download, which must belong to user 1000 as well. Create an account, which will be replaced, and restore the newest state in the settings.

**If the app does not start any more**, or without creating an account:

```sh
docker compose stop app
docker compose run --rm app restore          # lists the saved states
docker compose run --rm app restore latest   # add --replace to overwrite existing records
docker compose up -d
```

### Behind a reverse proxy

- Set `PUBLIC_URL` to the `https://` address and forward it to `127.0.0.1:3000`.
- The proxy must allow uploads of 20 MB, for example `client_max_body_size 20m` in nginx.
- The proxy must pass on `X-Forwarded-For`. Set `TRUSTED_PROXIES` to the address the app sees the proxy under, otherwise the login history shows the proxy and all visitors share one limit for failed logins. Strangers could then block your login with the password. The app writes a warning to the log if this is missing.
- Keep `LISTEN` on `127.0.0.1`, so that nobody can reach the app past the proxy, and keep `REQUIRE_2FA` on.
- A general limit for requests per visitor belongs into the proxy, for example `limit_req` in nginx.
- A passkey belongs to one domain. After a change of domain, sign in with the authenticator app or reset the login.

### Locked out

This removes the account's login, ends all sessions and prints a new setup code. Recorded data stays.

```sh
docker compose exec app node src/main.js reset-login
```

## Development

You need Node.js 26, pnpm 12 and Docker.

```sh
pnpm install
docker compose -f compose.dev.yaml up -d --wait
export DATABASE_URL=postgres://vintedwatcher:development@127.0.0.1:54329/vintedwatcher
export PUBLIC_URL=http://localhost:5173 AUTH_SECRET=$(openssl rand -hex 32)
pnpm dev:server   # in one terminal
pnpm dev:web      # in another, then open http://localhost:5173
```

| Command | Purpose |
| --- | --- |
| `pnpm lint`, `pnpm format` | Check or fix style |
| `pnpm typecheck` | Check types |
| `pnpm test` | Unit and API tests, needs the development database |
| `pnpm build && pnpm test:e2e` | Browser tests. Once before: `pnpm exec playwright install chromium` |

This repository is public. Tests and examples use invented data only.

## License

[AGPL-3.0](LICENSE)
