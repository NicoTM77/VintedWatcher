# VintedWatcher

Self-hosted web app that records purchases and sales on Vinted, eBay and elsewhere for German tax purposes. One account, your own server, no connection to your Vinted account.

**Status:** early development. Purchases, items, sales and files can be recorded. Tax reports are still missing, so do not use it for real bookkeeping yet. The plan is in [docs](docs/README.md).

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

The images support AMD64 and ARM64. `dev` is the current development version. `latest` and fixed versions follow with the first release.

### Update

```sh
docker compose pull && docker compose up -d
```

- Uploaded files are stored in the volume `files`. If your `compose.yaml` is from version 0.1, download it again, because the app does not start without this volume.

### Backup

The app backs up the database and all files every night. Nothing is backed up until you set it up once:

1. Set `BACKUP_PATH` in `.env` to an existing directory, ideally on another device such as a mounted network share. It must belong to user 1000: `sudo chown 1000:1000 /mnt/nas/vintedwatcher`. If your `compose.yaml` does not contain `/backup` yet, download it again.
2. Run `docker compose up -d`, then open the settings and choose "Set up backup".

- If a network share was not connected when the app started, run `docker compose restart app` after connecting it.
- Keep a copy of `.env` somewhere else. It is not part of the backup.
- The backups are not encrypted and contain names and addresses.

**Restore:** choose a saved state in the settings. The app saves the current state first.

**Move to a new server:** start a new installation with the old `AUTH_SECRET` and set `BACKUP_PATH` to the backup directory, or to the directory with an unpacked download. Create an account, which will be replaced, and restore the newest state in the settings.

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
