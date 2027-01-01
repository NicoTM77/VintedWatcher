# VintedWatcher

Self-hosted web app that records purchases and sales on Vinted, eBay and elsewhere for German tax purposes. One account, your own server, no connection to your Vinted account.

**Status:** early development. The login is finished, recording purchases and sales is not. Do not use it for real bookkeeping yet. The plan is in [docs](docs/README.md).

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

### Behind a reverse proxy

- Set `PUBLIC_URL` to the `https://` address and forward it to `127.0.0.1:3000`.
- The proxy must pass on `X-Forwarded-For`. Set `TRUSTED_PROXIES` to the address the app sees the proxy under, otherwise the login history shows the proxy and all visitors share one limit for failed logins.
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
