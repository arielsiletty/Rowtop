<p align="center">
  <img src="frontend/public/assets/rowtop-logo.png" alt="Rowtop logo" width="120" />
</p>

# Rowtop

**Borrow in grams. Repay in USDC.**

Rowtop records private gold-gram loans on Stellar testnet. The lender disburses testnet USDC at the live Reflector XAU price, and the borrower repays in testnet USDC while the Soroban contract tracks the remaining debt in micrograms of gold. Passkey wallets replace seed phrases, and the full lifecycle—proposal, acceptance, funding, repayment, forgiveness, and cancellation—settles on-chain.

![Stellar testnet](https://img.shields.io/badge/network-Stellar%20testnet-7B61FF)
![Soroban contract](https://img.shields.io/badge/contract-Soroban-0EA5E9)
![Next.js 16](https://img.shields.io/badge/frontend-Next.js%2016-000000)

[![Watch the Rowtop English explainer on YouTube](demo/rowtop-demo-en-thumbnail.jpg)](https://youtu.be/yvSpAGlCxII)

### ▶ [Watch the English explainer and product walkthrough on YouTube](https://youtu.be/yvSpAGlCxII)

A 1:03.9 SaaS-style walkthrough with English voiceover and burned-in English subtitles: the problem, how the loan works, the live product UI, and the testnet-only scope.

Local copy: [`demo/rowtop-demo-en.mp4`](demo/rowtop-demo-en.mp4) · [SRT captions](demo/rowtop-demo-en.srt) · [production notes](demo/README.md)

**Live app:** [rowtop-production.up.railway.app](https://rowtop-production.up.railway.app)

**Quick links:** [Run locally](#running-the-frontend-and-index) · [Demo and QA evidence](#testnet-demo-videos-and-qa-evidence) · [Contract ABI](#contract-abi) · [Deployment data](deployments/testnet.md) · [Railway guide](deploy/railway.md)

## Release summary

- **MVP:** private loans denominated in grams of gold (µg in the contract) on Stellar testnet. The lender disburses testnet USDC at the Reflector XAU execution price; the borrower repays testnet USDC and sees the grams reduced, remaining debt, price data, and transaction hashes. The wallet uses WebAuthn passkeys through Passkey Kit and the OpenZeppelin Channels testnet relayer. There is no browser extension, seed phrase, interest, penalty, fee, collateral, or real money.
- **Live app:** <https://rowtop-production.up.railway.app> — deployed on Railway as a single instance. `/api/health` reports `ok: true`, `network: "testnet"`, matching `appOrigin`/`rpId`, and `relayerConfigured: true`.
- **Primary demo deployment (Stellar testnet):** Rowtop contract `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD`, deployment ledger `6281232`; Reflector XAU oracle `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` with `max_age = 900` seconds; Circle USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Full public data is in [`deployments/testnet.md`](deployments/testnet.md).
- **Demo videos:** the [two-minute English explainer](demo/rowtop-explainer-2min-en.mp4) (EffectCraft, English voiceover and burned-in captions), the English walkthrough above, plus the legacy [Indonesian-captioned end-to-end walkthrough (2:07)](demo/rowtop-demo.mp4). Chapters and production details are in [`demo/README.md`](demo/README.md).
- **QA results:** onboarding a new user through loan approval took **57.34 seconds** (target ≤ 2 minutes). The full two-wallet browser flow for 5 g → 100 USDC repayment → forgiveness passed on loan #4 (5 `SUCCESS` transactions, `Repaid` status, 0 µg remaining, matching events and balances). All mandatory tests and mobile/desktop smoke tests passed; public evidence is in [`deployments/testnet.md`](deployments/testnet.md) and [Testnet demo, videos, and QA evidence](#testnet-demo-videos-and-qa-evidence).
- **Submission status:** P0 features are frozen. Linking the repository on the Stellar Passport builder profile, confirming public repo/demo access, and final submission are waiting for the owner's accounts; see [Submission status](#submission-status).

## Frontend: Passkey Kit, relayer, and history index

### Running the frontend and index

The frontend lives in [`frontend/`](frontend/) (Next.js 16.5.2, React 19, TypeScript). Prerequisites: [Bun](https://bun.sh/) for the `frontend/bun.lock` lockfile and a Node.js version compatible with Next.js 16.5.2.

```sh
cd frontend
bun install
cp .env.example .env.local
# Set the server-side RELAYER_API_KEY in .env.local; never commit .env.local
bun run dev -- -p 3000
```

Production build and server (`NEXT_PUBLIC_*` variables are inlined at build time, so set them before `bun run build`):

```sh
cd frontend
bun run typecheck
bun run test
bun run build
bun run start -- -p 3000
curl -fsS http://localhost:3000/api/health
```

`/api/health` reports `ok`, network `testnet`, public configuration, and `relayerConfigured` without exposing keys. Pages: `/` (home), `/dompet` (passkey wallet and testnet USDC transfer testing), `/pinjaman/baru` (new proposal), `/pinjaman/[id]` (detail, acceptance, funding, repayment, forgiveness, and history), `/pinjaman` (history list), `/cara-kerja`, and `/panduan`. To test both parties in one browser, create two passkey wallets on the same origin and switch the active wallet from the saved-wallet list. A loan link contains only the ID; acceptance still requires the borrower's passkey.

**Public deployment without a custom domain:** the repository includes [`Dockerfile`](Dockerfile), [`railway.json`](railway.json), and step-by-step instructions in [`deploy/railway.md`](deploy/railway.md). Railway can provide a public HTTPS URL such as `https://<service>.up.railway.app` that judges can open without a Railway account. Use a persistent `/data` volume, one replica, and set `NEXT_PUBLIC_APP_ORIGIN`/`NEXT_PUBLIC_RP_ID` to the Railway hostname before creating demo passkey wallets.

**History index:** the index runs automatically when the server starts (`frontend/src/instrumentation.ts`) and periodically according to `ROWTOP_INDEX_SYNC_INTERVAL_MS` (default 60 seconds). It reads `getEvents` from Soroban RPC starting at `NEXT_PUBLIC_DEPLOYMENT_LEDGER`, stores a persistent copy at `ROWTOP_INDEX_PATH` (default `.data/loan-index.json`, server-only, never committed), and can be triggered through `GET /api/index?refresh=1` or filtered with `?address=...` and `?loanId=...`. Loan balances and statuses are always re-read from `get_loan`; the index only supplies candidate IDs and the event timeline. In production, place `ROWTOP_INDEX_PATH` on a persistent volume and run a single instance/worker so index writes do not race. If ledger ranges fall out of RPC retention before being indexed, the UI shows a coverage warning; archive events before the RPC retention window expires.

### Public and server environment variables

A secret-free template is in [`frontend/.env.example`](frontend/.env.example).

| Public variable (`NEXT_PUBLIC_*`, visible in the browser) | Default / example | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_ORIGIN` | `http://localhost:3000` | Registered WebAuthn origin. Production must be `https://…` with no path. |
| `NEXT_PUBLIC_RP_ID` | `localhost` | WebAuthn RP hostname; must match the hostname of `NEXT_PUBLIC_APP_ORIGIN`. Changing the origin/RP ID invalidates existing passkeys. |
| `NEXT_PUBLIC_RPC_URL` | `https://soroban-testnet.stellar.org` | Official Soroban testnet RPC (validated by the app). |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` | Stellar testnet passphrase. |
| `NEXT_PUBLIC_ROWTOP_CONTRACT_ID` | `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD` | Rowtop contract used by the frontend. |
| `NEXT_PUBLIC_ORACLE_CONTRACT_ID` | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` | Reflector XAU oracle. |
| `NEXT_PUBLIC_USDC_CONTRACT_ID` | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | Circle USDC testnet SAC (7 decimals). |
| `NEXT_PUBLIC_WALLET_WASM_HASH` | `97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e` | Passkey Kit wallet WASM hash used when creating a wallet. |
| `NEXT_PUBLIC_DEPLOYMENT_LEDGER` | `6281232` | Starting ledger for history-index event backfill. |
| `NEXT_PUBLIC_REPAY_SLIPPAGE_BPS` | `100` | Repayment `min_ug` tolerance in basis points (100 = 1%, range 0–5000). |

| Server-only variable | Default / example | Purpose |
| --- | --- | --- |
| `RELAYER_BASE_URL` | `https://channels.openzeppelin.com/testnet` | OpenZeppelin Channels testnet endpoint; host/path validated. |
| `RELAYER_API_KEY` | **secret** (set in `.env.local`/secret manager) | Relayer API key. Never prefix with `NEXT_PUBLIC_`, and never write it in source, README, artifacts, or commits. Rotate it if leaked. |
| `RELAYER_TIMEOUT_MS` | `45000` | Relayer call timeout (5000–120000 ms). |
| `ROWTOP_INDEX_PATH` | `.data/loan-index.json` | Event-index file location, relative to `frontend/` or absolute. |
| `ROWTOP_INDEX_SYNC_INTERVAL_MS` | `60000` | Index synchronization interval (5000–3600000 ms). |

### Passkey Kit, WebAuthn, and relayer

The frontend uses [`passkey-kit`](https://github.com/stellar/passkey-kit) `0.20.1` to create smart wallets from WebAuthn passkeys, connect/restore sessions, and sign transactions. The browser stores only public metadata (contract address `C…`, public credential ID, transaction summaries); private credentials stay in the device authenticator. There is no seed phrase or wallet extension.

Transaction flow: the app simulates the contract call against Soroban RPC, requests the passkey signature, and sends the signed XDR to the server route `/api/relay`. That route validates the request, applies rate limiting and idempotency, then forwards it to OpenZeppelin Channels testnet using the server-side `RELAYER_API_KEY`. The browser never receives the relayer key. After the relayer accepts the transaction, the frontend checks final status through `/api/tx/[hash]` and Soroban RPC; `CONFIRMATION_TIMEOUT` or an uncertain status is not retried automatically, and the user is asked to check the hash first. Supporting routes: `/api/health`, `/api/index`, `/api/wallet-candidates`, `/api/tx/[hash]`, and `/api/relay`.

### Reflector and gold pricing

The Reflector oracle provides the XAU feed through the SEP-40 `lastprice(Other("XAU"))` and `decimals()` interface. A raw price `P` with `d` decimals is `P / 10^d` USD per troy ounce (31.1034768 g), assuming 1 USDC = 1 USD. The contract rejects stale prices (`StalePrice`, code 7), future prices, and invalid prices; the primary deployment limit is `900` seconds, and a price exactly 900 seconds old is still accepted. The frontend shows price age, USDC estimate, `min_ug` before signing, and price metadata on `funded`/`repaid` events. Gold markets can be closed on weekends, so the testnet feed may be stale; record demos during a weekday window with a fresh price.

## Testnet demo, videos, and QA evidence

### Videos

**English explainer and product walkthrough:** [Watch on YouTube](https://youtu.be/yvSpAGlCxII) or download [`demo/rowtop-demo-en.mp4`](demo/rowtop-demo-en.mp4). The video runs **1:03.9** (1920×1080, H.264, 30 fps, AAC stereo 48 kHz) with an English female voiceover and burned-in English subtitles. The sidecar subtitle file is [`demo/rowtop-demo-en.srt`](demo/rowtop-demo-en.srt), and the editable EffectCraft project is [`demo/effectcraft/rowtop-explainer.aep`](demo/effectcraft/rowtop-explainer.aep). It was recorded in the English web UI against the primary Stellar testnet deployment on 17 December 2026; the live price displayed on the new-loan page during recording was `118.0152452 USDC/g` (price age 229 seconds), while loan #5 retains its historical execution price of `3690.02 USD/ozt`. The feed price changes over time.

| Time | Scene |
| --- | --- |
| 00:00 | Intro: "Borrow in grams. Repay in USDC." with a repaid five-gram loan card. |
| 00:07 | How It Works: passkey wallet, gram loan, and testnet USDC settlement. |
| 00:19 | English web UI: home page with live gold pricing. |
| 00:25 | How It Works page in the English UI. |
| 00:32 | Wallet page: passkey accounts and testnet USDC. |
| 00:36 | Loan #5: completed cycle, 0.0000 g remaining, and five verified on-chain events. |
| 00:49 | New loan form. |
| 00:53 | Outro: testnet-only disclaimer and repository URL. |

**Two-minute English explainer:** [`demo/rowtop-explainer-2min-en.mp4`](demo/rowtop-explainer-2min-en.mp4) runs exactly **2:00.0** (1920×1080, H.264, 30 fps, AAC stereo 48 kHz) in a clean SaaS style: plain background, one message per scene, and only gentle fade, slide, and zoom motion. Nine EffectCraft compositions (problem, product intro, four features with zoomed live-UI screenshots, three steps, and outro) are in the editable project [`demo/effectcraft/rowtop-explainer-2min.ecproj`](demo/effectcraft/rowtop-explainer-2min.ecproj), with crop assets in [`demo/effectcraft/assets-2min/`](demo/effectcraft/assets-2min/). The English voiceover was generated with Fish Audio and mixed per scene; burned-in English captions are in [`demo/rowtop-explainer-2min-en.srt`](demo/rowtop-explainer-2min-en.srt) / [`demo/rowtop-explainer-2min-en.ass`](demo/rowtop-explainer-2min-en.ass). Screenshots were recaptured from the live English UI on 18 December 2026; the Feature 01 crop shows the live price `118.0152452 USDC/g` (price age 110 seconds at capture).

| Time | Scene |
| --- | --- |
| 00:00 | Opening question: inflation quietly shrinks what a repayment buys back. |
| 00:10 | The everyday problem: fixed amounts lose value over time. |
| 00:25 | Meet Rowtop: logo intro — borrow in grams, repay in USDC. |
| 00:40 | Feature 01: loans written in gold grams, with the live Reflector price. |
| 00:52 | Feature 02: passkey wallet — no seed phrase, no extension. |
| 01:05 | Feature 03: full loan lifecycle on-chain (Loan #5, Repaid). |
| 01:17 | Feature 04: every step leaves a verifiable record (events and hashes). |
| 01:30 | How it works: three simple steps. |
| 01:45 | Outro: debt stays honest in gold; live app call to action (Testnet only). |

**Legacy Indonesian-captioned walkthrough:** [`demo/rowtop-demo.mp4`](demo/rowtop-demo.mp4) runs **2:07** (1440×900, H.264, 25 fps, no audio, Indonesian step captions) and was recorded on Thursday, 17 December 2026, 04:50–04:54 WIT (16 December 2026, 19:50–19:54 UTC) during a fresh Reflector XAU feed window. The XAU price during recording was `3690.02 USD/ozt` (raw price `369002034817566606`, 14 decimals, tick `1797450600`; 189 seconds old at funding and 219 seconds old at repayment, below the 900-second limit). The live feed price may differ when you run it again.

| Time | Scene |
| --- | --- |
| 00:00 | Purchasing-power problem: debt is denominated in grams and repaid in testnet USDC. |
| 00:05 | The lender proposes a 5 g loan to the borrower's passkey address; USDC estimate comes from the fresh price. |
| 00:30 | The borrower opens the loan link, reviews the agreement, and accepts with a passkey. |
| 00:40 | The lender funds 5 g: 593.1845453 testnet USDC moves, status becomes Active, remaining debt stays 5.0000 g. |
| 01:00 | The borrower repays 100 USDC: the preview shows grams cut, `min_ug`, and remaining debt; the receipt matches the `repaid` event. |
| 01:30 | Price simulation in the labeled mock oracle environment: remaining grams stay fixed while the USDC equivalent changes. |
| 01:50 | The lender forgives the remaining 4.1571 g without a USDC transfer; status becomes Repaid. |
| 02:00 | History of five on-chain events with hashes and explorer links. |

The full loan flow in the legacy video was performed from the browser without a CLI, using two new passkey wallets on the primary deployment. Test-environment setup—funding testnet USDC into `C…` smart-wallet addresses—was done outside the user flow via a SAC transfer from a Circle Faucet-funded `G…` account, because the faucet does not accept `C…` addresses. Scene details and evidence are in [`demo/README.md`](demo/README.md). The English explainer is a narrated English-UI walkthrough of the same primary deployment and does not execute new transactions.

### Primary flow and onboarding timing evidence

- **Full browser flow (loan #4, primary deployment):** lender and borrower used two new passkey wallets on the same demo origin. The lender proposed 5 g, the borrower accepted, the lender funded **593.1845453 USDC** (price `3690.02 USD/ozt`, tick `1797448500`, age 219 seconds), the borrower repaid **100 USDC**, cutting **842.908 µg (0.8429 g)** and leaving **4.157.092 µg (4.1571 g)**, and the lender then forgave **4.157.092 µg** without a USDC transfer. Final status `Repaid`, remaining `0 µg`; all five events match transaction hashes/ledgers and lender/borrower balance deltas (`+1,000,000,000` / `-1,000,000,000` USDC units for the repayment). Hashes and evidence tables are in [`deployments/testnet.md`](deployments/testnet.md).
- **Onboarding:** a new user created a passkey wallet (16.73 seconds), opened the pre-addressed loan link, and accepted with the passkey. Measured from onboarding start (`2026-12-16T19:17:09.523Z`) to acceptance (`2026-12-16T19:18:06.867Z`) took **57.34 seconds**, meeting the 2-minute maximum target.
- **Video recording (loan #5, primary deployment):** the same flow was repeated on a fresh feed. All five transactions were `SUCCESS` with the same reconciliation result (fund 593.1845453 USDC, repay 100 USDC cutting 842.908 µg, remaining 4.157.092 µg, forgive 4.157.092 µg → 0 µg, `Repaid`), tick `1797450600`.

### Mandatory tests and edge cases

| Case | Result and evidence |
| --- | --- |
| Cancel before funding | Mock loan #2 was cancelled by the lender while `Accepted`/before `fund`; status `Cancelled`, with no USDC transfer. |
| Repayment after due date | Mock loan #5 with `due_ts = 1797450000` could still be repaid after maturity (`repaid` event at `ledger_ts = 1797450099`, 99 seconds after due); status remained `Active`, remaining `936.144 µg`, transaction `SUCCESS`. |
| Overpayment | A request for 9999 USDC was previewed and drew only the payoff amount, **683.0037044 USDC**; remaining `0 µg`, status `Repaid`, balance deltas and `repaid` event matched. |
| Wrong role | A third-party wallet on the loan detail page shows "Active wallet is not a party to this loan" with the instruction "Switch wallet on the Wallet page"; action inputs are unavailable. The contract also rejects unauthorized callers in the contract suite. |
| Failing `min_ug` | After the price changed, the preview updated (`min_ug` 695.398 → 632.180 µg, grams cut 0.6954 → 0.6322 g), the UI asked for a fresh approval, and contract simulation rejected the call with `Error(Contract, #23)`; the loan stayed unchanged. |
| Stale price | With a stale mock oracle timestamp, the UI disabled funding/inputs and hid values; contract simulation rejected the call with `Error(Contract, #7)`. |
| Double funding | After `Active`, funding inputs are no longer shown; a second `fund` simulation is rejected with `Error(Contract, #14)` and the loan remains intact. |
| Passkey cancelled | A rejected passkey prompt shows `WEBAUTHN_CANCELLED` ("Passkey prompt rejected"), with no signed transaction copy and no chain mutation (`get_loan` remains `LoanNotFound`, code 13). |
| Passkey prompt timeout | After fixing Passkey Kit error classification for a wrapped `ValidationError` (8003), a prompt timeout shows `WEBAUTHN_TIMEOUT` ("Passkey prompt timed out") with no chain mutation. A regression unit test was added. |
| Transaction timeout | The relayer returns a hash but RPC stays `pending`: the UI shows `CONFIRMATION_TIMEOUT` ("RPC confirmation has not completed"), the hash, a "Check status on RPC" button, a "Do not resubmit" warning, and a disabled reset button until the status is checked; there is no automatic retry. |

### Price simulation in the labeled mock oracle

Price simulation runs in a **separate mock oracle environment**, not against the primary demo deployment or Reflector: mock oracle `CCOX3MEAI3BZGLQCDNN7AM6CZETAXSUTU4O5HT4YYP2XX4PONPFDLVFZ`, mock Rowtop contract `CA6KB3QITDWKQPA43UHZGP4IN4MH4WSOVPP353M3OFDMRHKDDXZKOWFS`, and test token `CAZEOAI2VPKYFB6Z7LWCQMUJG46LMLILWKZEW5WG3DRDGIYYXWEI2V36` (QA only). The mock environment is labeled `SIMULASI HARGA · ORACLE MOCK (bukan Reflector / deployment demo utama)` in the UI and overlay/badge, including during the legacy video's simulation segment.

- Mock loan of 5.0000 g: the XAU price was changed from `3690.02` to `4428.02 USD/ozt` (raw price `369002034817566606` → `442802441781079927`, 14 decimals). Remaining grams stayed at **5.0000 g**, while the USDC equivalent changed from **593.1845453** to **711.8214543 USDC**.
- The video segment uses a 1.0000 g test loan on the same mock deployment: remaining grams stayed at **1.0000 g**, while the USDC equivalent changed from **118.6369091** to **142.3642909 USDC**.

### Mobile/desktop smoke tests, localization, and release audit

- **Desktop 1440×900 and mobile 390×844:** `/`, `/cara-kerja`, `/panduan`, `/dompet`, `/pinjaman`, `/pinjaman/baru`, and `/pinjaman/5` returned 200, content markers were present, there was no horizontal overflow, and there were no console/page errors. The mobile menu opened with all links; passkey wallet creation on the mobile viewport succeeded with a virtual WebAuthn authenticator.
- **Indonesian/English copy:** ID/EN copy checks on the home page, How It Works, loan detail, form validation, and wrong-role messages all passed. Loan detail shows `Pinjaman #5`/`Loan #5` and `Lunas`/`Repaid`, and makes no sharia-compliance claim.
- **Four-decimal gram display:** values visible on loan detail are consistently `5.0000 g`, `0.8429 g`, `4.1571 g`, and `0.0000 g`.
- **Actionable error messages:** ID/EN validation gives the reason and limit (`minimal 0,01 g` / `minimum 0.01 g`, passkey address must start with `C`), while wrong-role screens include the instruction to switch wallets on the Wallet page and hide action inputs.
- **Secret audit:** Git-tracked files, `.next/static` build artifacts, the README, and `demo/` were checked for the `RELAYER_API_KEY` value from `.env.local` and common secret patterns; no keys or seed phrases were found. `.env.local` is ignored by Git and `.env.example` contains placeholders only.
- **Release checks:** `cargo fmt --check` clean, `cargo test --locked` passed 24 contract tests, `cargo clippy --locked --all-targets -- -D warnings` clean, `stellar contract build --locked --optimize=false` succeeded (WASM SHA-256 `3d444b64b729b3468e59bf544a69d9bed4afc8fa8ee3a70acf8e91885dfaf798`), `bun run typecheck` clean, `bun run test` passed 13 files / 137 tests, and `bun run build` succeeded. There is no separate frontend lint script in `package.json`; frontend checks use typecheck, unit tests, and production build, while contract linting uses `cargo fmt`/`clippy`.

### Remaining issues and testnet limitations

- Stellar testnet and testnet USDC only: no mainnet, real money, interest, penalties, fees, collateral, collections, or liquidation. Due dates are informational in the MVP; late repayments are still accepted.
- `passkey-kit` has not been audited; do not use it for valuable assets. Passkeys are bound to the origin/RP ID, so moving to a new domain requires new wallets.
- The Reflector XAU feed can become stale outside market hours or on weekends; demos must be recorded on weekdays with a fresh feed. Test USDC requires a faucet/trustline-funded `G…` account; `C…` contract wallets receive USDC via SAC transfers from that account.
- The history index is a persistent JSON file copy with a single-process scheduler; multi-instance deployments need coordination or shared storage. Events that leave RPC retention before indexing require an external archive; the UI warns about coverage gaps.
- Relayer rate limits and idempotency are held in process memory; restarting clears that state. The server-side relayer key must be available to submit passkey transactions.
- The demo is live at [rowtop-production.up.railway.app](https://rowtop-production.up.railway.app), can also run locally as described above, and the English explainer is available on [YouTube](https://youtu.be/yvSpAGlCxII). Passkeys are bound to this Railway origin, so a future custom domain would require new wallets. Public repo/demo access verification and submission are awaiting the owner.

### Submission status

- P0 features are frozen after release checks and demo videos. The public Railway app is deployed and health-checked.
- **Awaiting owner action (not yet confirmed):** link the GitHub repository on the Stellar Passport builder profile, confirm the repo/demo are accessible to judges, verify the official deadline on the organizer page, then submit to the DeFi & Savings category and save the confirmation. The PRD schedules submission by **20 December 2026**; the official deadline could not be verified from this environment and must be checked again at submission time.
- Official submission status remains **pending** until the owner confirms completion.

## Contract build and tests

Use [rustup](https://rustup.rs/) and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) `30.1.0`. `rust-toolchain.toml` pins Rust `1.100.1`, target `wasm32v1-none`, and lint components. Run from the repository root:

```sh
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
stellar contract build --locked --optimize=false
```

The WASM is built at `target/wasm32v1-none/release/rowtop_contract.wasm`. The SEP-40 fixture is compiled for local tests only.

Public configuration, transaction hashes, and reproduction steps are in the [Stellar testnet deployment](deployments/testnet.md).

## Contract ABI

| Function | Inputs and result |
| --- | --- |
| `__constructor` | `oracle: Address`, `token: Address`, `max_age: Option<u64>`. Runs at deployment. `None` uses **900 seconds**; `Some(0)` is rejected. The oracle must be an installed Wasm contract and the token must be an installed contract with `decimals() = 7`. All addresses must be distinct from each other and from Rowtop. Configuration is stored in contract instance storage. Use the Reflector and Circle USDC testnet addresses below. |
| `quote` | `amount: i128` in USDC base units (`1 USDC = 10,000,000` units) returns `i128` micrograms (`1 g = 1,000,000 µg`), rounded down. Zero is allowed for estimates. This function writes no storage and requires no authorization. |
| `propose` | `lender: Address`, `borrower: Address`, `principal_ug: i128`, `due_ts: u64` → `loan_id: u64`. The lender authorizes the proposal. Addresses must differ, principal must be at least **10,000 µg (0.01 g)**, and the due date (Unix seconds) must be after ledger time. IDs are sequential per deployment starting at 1. |
| `accept` | `loan_id: u64` → `()`. The stored borrower authorizes the `Proposed` → `Accepted` transition. The link only needs the ID; acceptance still requires borrower authorization. |
| `fund` | `loan_id: u64`, `max_amount: i128` → `()`. Only the stored lender can fund an `Accepted` loan. `max_amount` must be positive and is denominated in USDC base units. The contract uses the execution-time price and rounds the principal value up. If the amount is within the limit, the contract transfers the actual amount from lender to borrower and sets status to `Active` in the same transaction. Remaining micrograms are unchanged. |
| `repay` | `loan_id: u64`, `amount: i128`, `min_ug: i128` → `ug_paid: i128`. Only the stored borrower can repay an `Active` loan with a positive balance. `amount` is the positive payment limit in USDC base units. `min_ug` is the minimum acceptable reduction in µg and must not be negative. The transfer to the lender and the loan mutation happen in the same transaction. |
| `forgive` | `loan_id: u64`, `ug: i128` → `()`. Only the stored lender can forgive an `Active` loan balance. `ug` must be positive and no greater than the remaining µg. A zero remainder sets status to `Repaid`. No oracle price is needed and no USDC is transferred. |
| `cancel` | `loan_id: u64` → `()`. Only the stored lender can cancel a `Proposed` or `Accepted` loan. Status becomes permanently `Cancelled`; principal and remaining values are kept for audit. No oracle price is needed and no USDC is transferred. |
| `get_loan` | `loan_id: u64` → `Loan`. Public read without authorization; a submitted transaction can extend TTL. RPC simulation used only to read values does not extend on-chain TTL. |

`Loan` stores `lender`, `borrower`, `principal_ug`, `remaining_ug` (initially equal to principal), `due_ts`, and `status: LoanStatus`. ABI statuses: `Proposed`, `Accepted`, `Active`, `Repaid` (settled, including when the balance reaches zero through forgiveness), and `Cancelled`. After proposal, the due date is informational in the MVP: acceptance and funding can still happen after that date, and late repayments are allowed.

**Funding authorization:** simulate `fund` with the SDK/RPC and keep the returned authorization tree: `fund(loan_id, max_amount)` and the token sub-invocation `transfer(lender, borrower, amount)` for the same lender. Authorization for the lender address included as a Soroban entry covers the exact transfer amount. If the price changes so the transfer amount differs after that entry was signed, simulate again and request a new signature, even if the new amount is still below `max_amount`.

**Repayment and payoff:** the contract takes one XAU price at execution and computes the payoff value of the remaining debt, rounded up. If `amount` meets or exceeds that value, the contract draws only the payoff amount, reduces all remaining µg, and sets status to `Repaid`. Below the payoff threshold, the contract draws `amount` and reduces remaining µg by the converted result rounded down. The transaction is rejected if the reduction is zero or below `min_ug`.

**Repayment simulation:** use the `repay` simulation result to estimate `ug_paid` using the loan's remaining balance, then simulate again with the user's chosen `min_ug` before signing. Keep the `transfer(borrower, lender, actual_amount)` sub-invocation from the borrower's authorization tree. If the price or remaining balance changes so the transfer amount differs, the signed Soroban authorization entries need a fresh simulation and signature.

**Forgive all:** submit the last `remaining_ug` the lender saw as `ug`. If another repayment or forgiveness has already reduced the balance, the transaction is rejected. Re-read the loan and confirm the latest remaining value before sending again.

### History event schema (v1)

Every successful loan mutation emits exactly one Rowtop event with topics `[Symbol(event_name), loan_id: u64]`. Filter RPC by the Rowtop contract ID and, if needed, both topics. All events use a map with these shared fields:

| Field | Type and meaning |
| --- | --- |
| `lender`, `borrower` | `Address` — parties stored on the loan; use for per-wallet indexing. |
| `status` | `LoanStatus` after the mutation. |
| `remaining_ug` | `i128` — remaining balance in µg after the mutation. For `Cancelled`, this is an audit snapshot and must not be counted as active debt. |
| `amount` | `i128` — actual USDC in base units (7 decimals); `0` for events without a transfer. |
| `ledger_ts` | `u64` — ledger time in Unix seconds. |

| Event | Status after mutation | Additional fields |
| --- | --- | --- |
| `proposed` | `Proposed` | `principal_ug: i128` in µg, `due_ts: u64` in Unix seconds |
| `accepted` | `Accepted` | — |
| `funded` | `Active` | `principal_ug: i128` in µg, price metadata |
| `repaid` | `Active` or `Repaid` | `ug_paid: i128` in µg, price metadata |
| `forgiven` | `Active` or `Repaid` | `ug_forgiven: i128` in µg |
| `cancelled` | `Cancelled` | `principal_ug: i128` in µg |

Price metadata appears only on `funded` and `repaid`: `price: i128` is the raw XAU price, `price_decimals: u32` is the decimal scale, and `price_ts: u64` is the oracle time in Unix seconds. Other events have no price fields. Distinguish repayment via transfer (`repaid`) from forgiveness (`forgiven`) even though both end in `Repaid`.

The schema version is mapped from the indexed deployment's WASM ABI, not from a field on the event. For deployments with a different schema, use a decoder matching that deployment's ABI. Take the transaction hash from `txHash` in RPC event metadata; if lookup is needed, match the event against successful transaction metadata for the same contract and ledger.

### Frontend history index

The Next.js frontend stores a copy of Rowtop events in server-side persistent storage (`frontend/.data/loan-index.json`, configurable through server-only `ROWTOP_INDEX_PATH`; do not commit its contents). On server start, the indexer reads `getEvents` filtered by the Rowtop contract ID from `NEXT_PUBLIC_DEPLOYMENT_LEDGER`, then atomically rewrites normalized events deduplicated by event ID along with a `lastScannedLedger` checkpoint. The indexer runs periodically and is also triggered through `/api/index`; per-wallet lists use the index only as a source of candidate IDs, while every loan's balance and status are re-read from `get_loan`.

If RPC metadata does not include a transaction hash, the indexer tries looking up a successful transaction in the same ledger; if it is still unavailable, the event is stored without a hash and marked for resynchronization rather than guessed. Events that have fallen outside the RPC retention window (`oldestLedger`) are not deleted from the local copy. If ledger ranges leave retention before being indexed, the checkpoint records the gap and the UI shows a coverage warning. Sources for closing gaps are Stellar Expert testnet transaction history or event archive exports; this MVP does not import archives automatically.

### Pricing and errors

`quote` uses `lastprice(Other("XAU"))`: raw price `P` represents `P / 10^d` USD per troy ounce (31.1034768 g), with `d` from `decimals()` in the range `0..=18` (Reflector testnet uses 14). Age is computed as ledger time minus the oracle timestamp, both in Unix seconds. A price whose age is exactly `max_age` is still accepted. Assumption: 1 USDC = 1 USD.

| Contract code | Error | Meaning |
| --- | --- | --- |
| 1 | `InvalidConfig` | Deployment configuration is invalid or unavailable. |
| 2 | `NegativeAmount` | Amount is less than zero. |
| 3 | `OracleUnavailable` | SEP-40 call failed or the response does not match the ABI. |
| 4 | `PriceMissing` | The feed has not returned an XAU price. |
| 5 | `InvalidPrice` | Price is zero or negative. |
| 6 | `FuturePrice` | Price timestamp is later than ledger time. |
| 7 | `StalePrice` | Price is older than the deployment limit. |
| 8 | `UnsupportedDecimals` | Decimals are outside the supported range. |
| 9 | `Overflow` | Conversion exceeds `i128` or the loan ID reached the `u64` limit. |
| 10 | `InvalidParties` | Lender and borrower addresses are the same. |
| 11 | `PrincipalTooSmall` | Principal is below 10,000 µg. |
| 12 | `InvalidDueDate` | Due date is equal to or earlier than ledger time. |
| 13 | `LoanNotFound` | Loan ID does not exist. |
| 14 | `InvalidLoanStatus` | Loan status does not allow the operation (for example, accepting again). |
| 15 | `MissingLoanCounter` | The ID counter is unavailable; proposal stops without creating a new counter. |
| 16 | `InvalidMaxAmount` | Funding limit is zero or negative. |
| 17 | `FundingLimitExceeded` | Funding amount exceeds `max_amount`. |
| 18 | `TransferFailed` | USDC transfer call failed, for example due to insufficient sender balance. |
| 19 | `InvalidRepaymentAmount` | Repayment amount is zero or negative. |
| 20 | `InvalidMinUg` | Minimum balance-reduction limit is negative. |
| 21 | `InvalidRemainingBalance` | An `Active` loan has no positive remaining balance. |
| 22 | `RepaymentTooSmall` | Repayment amount is too small to reduce the balance by 1 µg at the current price. |
| 23 | `RepaymentSlippage` | Actual balance reduction is below `min_ug`. |
| 24 | `InvalidForgivenessAmount` | Forgiveness amount is zero or negative. |
| 25 | `ForgivenessExceedsBalance` | Forgiveness amount exceeds the remaining balance. Read the latest remaining value before retrying. |

When deployment fails in the constructor, Soroban wraps the contract error as a host error. Check CLI/RPC simulation diagnostics for the original code.

**Price metadata for the frontend:** use the RPC `quote` simulation as the source of µg values, then simulate `lastprice(Other("XAU"))` and `decimals()` on the oracle address from deployment configuration. Use the same RPC and display metadata only if all three simulation responses succeed and share the same `latestLedger`. Read that ledger's close time via `getLedgers` to display price age. If ledgers differ, repeat all three simulations; never pair results from different ledgers. Format `price` with scale `decimals` using integers (for example `bigint` in TypeScript), without recomputing µg in the frontend. Refresh estimates before signing; the simulation snapshot can change before the transaction lands.

### Testnet TTL maintenance

Configuration shares TTL with the contract instance. The `LastLoanId` counter and each `Loan(id)` are separate persistent entries. The contract extends entries to the network TTL limit when remaining TTL is at or below half the limit:

- Deployment: instance, WASM code, and counter.
- `propose`: instance, WASM code, counter, and the new loan.
- `accept`, `fund`, `repay`, `forgive`, `cancel`, and `get_loan`: instance, WASM code, and the accessed loan.

Monitor `liveUntilLedgerSeq` relative to the latest ledger, especially when the contract is rarely used. For a specific loan, prepare the following keys with `LOAN_ID` as a decimal number, `ROWTOP_ID` as the testnet contract address, and `WASM_HASH` as the installed code hash:

```sh
COUNTER_KEY=$(stellar xdr encode --type ScVal '{"vec":[{"symbol":"LastLoanId"}]}')
LOAN_KEY=$(stellar xdr encode --type ScVal "{\"vec\":[{\"symbol\":\"Loan\"},{\"u64\":${LOAN_ID}}]}")

stellar ledger entry fetch contract-data --network testnet --contract "$ROWTOP_ID" \
  --instance --key-xdr "$COUNTER_KEY" --key-xdr "$LOAN_KEY"
stellar ledger entry fetch contract-code --network testnet --wasm-hash "$WASM_HASH"
```

For live entries approaching expiration, use `extend`. `OPERATOR` is a testnet account alias that can sign and pay fees; `EXTEND_LEDGERS` is the target remaining-ledger count within the current network limit.

```sh
stellar contract extend --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --ledgers-to-extend "$EXTEND_LEDGERS"
stellar contract extend --network testnet --source "$OPERATOR" \
  --wasm-hash "$WASM_HASH" --ledgers-to-extend "$EXTEND_LEDGERS"
stellar contract extend --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --key-xdr "$COUNTER_KEY" --key-xdr "$LOAN_KEY" \
  --ledgers-to-extend "$EXTEND_LEDGERS"
```

For archived entries, clients supporting automatic restoration can use the RPC simulation footprint. If explicit restoration is needed, run `restore` only for archived entries, then check TTL again and re-run the original transaction simulation:

```sh
stellar contract restore --network testnet --source "$OPERATOR" --wasm-hash "$WASM_HASH"
stellar contract restore --network testnet --source "$OPERATOR" --id "$ROWTOP_ID"
stellar contract restore --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --key-xdr "$COUNTER_KEY"
stellar contract restore --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --key-xdr "$LOAN_KEY"
```

Restore the counter at the same deployment address before proposing again. The counter is initialized only at deployment; if it is unavailable, the contract does not allocate new IDs.

## Testnet simulation

Use an existing public testnet account address as `SOURCE`. Every invocation below is simulated without signing or sending a transaction.

```sh
ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
SOURCE=$ISSUER
ORACLE=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W
USDC=$(stellar contract id asset --network testnet --asset "USDC:$ISSUER")

stellar contract info interface --network testnet --contract-id "$ORACLE"
for method in assets base decimals resolution; do
  stellar contract invoke --network testnet --id "$ORACLE" --source "$SOURCE" --send no -- "$method"
done
stellar contract invoke --network testnet --id "$ORACLE" --source "$SOURCE" --send no -- lastprice --asset '{"Other":"XAU"}'

stellar contract info interface --network testnet --contract-id "$USDC"
stellar contract invoke --network testnet --id "$USDC" --source "$SOURCE" --send no -- decimals
```

In this example, `SOURCE` uses the public [Circle testnet USDC issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses) address. `ISSUER` stays the same if `SOURCE` is changed.

To obtain test USDC, fund a `G…` account with [Friendbot](https://developers.stellar.org/docs/networks/testnet), create a trustline for the `USDC` asset from the Circle testnet issuer, then request USDC from the [Circle Faucet](https://faucet.circle.com/) on Stellar Testnet. `C…` contract wallets do not use trustlines; if the faucet does not accept `C…`, send USDC from a funded `G…` account through the Stellar Asset Contract. The sender authorizes `transfer`; issuer authorization rules still apply.
