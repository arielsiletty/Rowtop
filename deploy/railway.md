# Deploying Rowtop to Railway

This guide runs the Rowtop frontend on **Railway** without a custom domain. Railway provides a public HTTPS URL in the form `https://<service-name>.up.railway.app` that judges can open without a Railway account.

**Current public deployment:** <https://rowtop-production.up.railway.app> (service `rowtop-production`, branch `main`). The production app origin and WebAuthn RP ID are `https://rowtop-production.up.railway.app` / `rowtop-production.up.railway.app`. Keep this domain stable once demo passkey wallets have been created.

Rowtop requires **one instance** because the history index writes a persistent JSON file and the relayer rate limiter/idempotency cache live in process memory. Do not scale to multiple replicas.

## Prerequisites

- The GitHub repository containing the release branch (`main`) has been pushed.
- A Railway account with enough credit/plan for the evaluation period.
- A valid OpenZeppelin Channels testnet `RELAYER_API_KEY`. Never commit this value.
- The root `Dockerfile` and `railway.json` are already present in the repository.

## Deployment steps

1. Open Railway, choose **New Project → Deploy from GitHub repo**, then select the Rowtop repository and the `main` branch.
2. Make sure the service uses the root Dockerfile:
   - Builder: **Dockerfile**
   - Dockerfile path: `Dockerfile`
   - Root directory: blank / repository root
3. Open the service → **Settings → Volumes → Add Volume**:
   - Mount path: `/data`
4. Open **Settings → Networking → Public Networking → Generate Domain**. Copy the HTTPS URL Railway provides, for example:
   ```text
   https://rowtop-production.up.railway.app
   ```
5. Fill in the service **Variables**. Replace `<railway-domain>` with the hostname from step 4, without `https://`:

   ```env
   NEXT_PUBLIC_APP_ORIGIN=https://<railway-domain>
   NEXT_PUBLIC_RP_ID=<railway-domain>
   RELAYER_API_KEY=<secret-relayer-key>
   RELAYER_BASE_URL=https://channels.openzeppelin.com/testnet
   ROWTOP_INDEX_PATH=/data/loan-index.json
   ROWTOP_INDEX_SYNC_INTERVAL_MS=60000
   ```

   Other public variables already have the correct testnet defaults in code and `frontend/.env.example`. To be explicit, you may also copy `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_NETWORK_PASSPHRASE`, `NEXT_PUBLIC_ROWTOP_CONTRACT_ID`, `NEXT_PUBLIC_ORACLE_CONTRACT_ID`, `NEXT_PUBLIC_USDC_CONTRACT_ID`, `NEXT_PUBLIC_WALLET_WASM_HASH`, `NEXT_PUBLIC_DEPLOYMENT_LEDGER`, and `NEXT_PUBLIC_REPAY_SLIPPAGE_BPS`.

   **Never** prefix `RELAYER_API_KEY` or `ROWTOP_INDEX_PATH` with `NEXT_PUBLIC_`.

6. Confirm **Replicas = 1**, then deploy/redeploy. Changes to `NEXT_PUBLIC_*` require a rebuild/redeploy because the values are inlined during `next build`.
7. Open `https://<railway-domain>/api/health`. The response must contain:
   - `"ok": true`
   - `"network": "testnet"`
   - `"config.appOrigin": "https://<railway-domain>"`
   - `"config.rpId": "<railway-domain>"`
   - `"relayerConfigured": true`
8. Open `https://<railway-domain>` in an incognito window, create a new passkey wallet at `/dompet`, then check `/pinjaman` and public loan details. For full transactions, a `C…` wallet needs testnet USDC; see the main README.

## Release checklist

- [ ] The service uses the root Dockerfile and branch `main`.
- [ ] Volume `/data` is mounted and `ROWTOP_INDEX_PATH=/data/loan-index.json`.
- [ ] Only **1 replica**; the service does not sleep during the evaluation period.
- [ ] Public Networking is enabled and a Railway domain has been generated.
- [ ] `NEXT_PUBLIC_APP_ORIGIN` exactly matches the public URL, with no trailing slash.
- [ ] `NEXT_PUBLIC_RP_ID` exactly matches the URL hostname, without `https://` or a path.
- [ ] `RELAYER_API_KEY` is a server-side Variable only, not `NEXT_PUBLIC_*`, and not in the repo.
- [ ] `NEXT_PUBLIC_ORACLE_CONTRACT_ID` remains Reflector `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`, not the QA mock oracle.
- [ ] `/api/health` returns `ok: true` and `relayerConfigured: true`.
- [ ] Pages `/`, `/dompet`, `/pinjaman/baru`, `/pinjaman/4`, and `/pinjaman/5` open from outside without a Railway login.
- [ ] Demo videos and on-chain evidence in the README/deployments remain accessible from the public repo.

## Important notes about passkeys and domains

- Passkeys are bound to the origin and RP ID. Do not change the Railway URL after creating demo wallets. If the service is deleted and the domain changes, old passkey wallets can no longer be used.
- Do not use an apex → www redirect or another domain after the page has loaded; the origin must remain consistent.
- A custom domain is optional. If you later move to a custom domain, treat all old passkeys as invalid and create new demo wallets.
- Never point this public deployment at mock contracts/oracles. Mocks are only for QA and the labeled video segment.

## Troubleshooting

- **Build fails with `NEXT_PUBLIC_APP_ORIGIN and NEXT_PUBLIC_RP_ID are required`**: fill in both variables under Variables, then redeploy.
- **Build fails with `must use https://`**: `NEXT_PUBLIC_APP_ORIGIN` must be the public HTTPS URL, not `http://localhost`.
- **Health check fails / 502**: make sure the container listens on `$PORT` (the Dockerfile runs `bun run start` on port 3000 and Railway can inject `PORT`), and that the healthcheck path is `/api/health`.
- **`relayerConfigured: false`**: `RELAYER_API_KEY` is blank/wrong or `RELAYER_BASE_URL` is invalid.
- **Passkey creation fails**: check that `NEXT_PUBLIC_APP_ORIGIN` and `NEXT_PUBLIC_RP_ID` match the HTTPS domain you opened, then rebuild.
- **History does not appear after restart**: check the `/data` mount and `ROWTOP_INDEX_PATH`. If the index is lost, the server backfills from `NEXT_PUBLIC_DEPLOYMENT_LEDGER` while events are still within RPC retention; back up `loan-index.json` regularly.
- **Application stops during the evaluation period**: check Railway credit/plan and make sure the service is not set to sleep.

## Local verification without Docker

If Docker is unavailable on the local machine, at minimum validate the frontend build:

```sh
cd frontend
bun install --frozen-lockfile
NEXT_PUBLIC_APP_ORIGIN=https://rowtop.example.com \
NEXT_PUBLIC_RP_ID=rowtop.example.com \
bun run build
```

The Railway build uses the same commands (`bun install --frozen-lockfile` and `bun run build`). With Docker installed, the same image can be tested locally:

```sh
docker build \
  --build-arg NEXT_PUBLIC_APP_ORIGIN=https://rowtop.example.com \
  --build-arg NEXT_PUBLIC_RP_ID=rowtop.example.com \
  -t rowtop-frontend .
```
