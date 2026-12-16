# Deploy Rowtop ke Railway

Panduan ini menjalankan frontend Rowtop di **Railway** tanpa domain sendiri. Railway menyediakan URL HTTPS publik berbentuk `https://<nama-service>.up.railway.app` yang dapat dibuka juri tanpa akun Railway.

Rowtop membutuhkan **satu instance** karena indeks riwayat menulis file JSON persisten dan rate limit/idempotensi relayer disimpan di memori proses. Jangan scale ke beberapa replica.

## Prasyarat

- Repo GitHub berisi branch rilis (`frontendv2`) sudah ter-push.
- Akun Railway dengan kredit/paket yang cukup selama masa penilaian.
- `RELAYER_API_KEY` OpenZeppelin Channels testnet yang valid. Jangan pernah commit nilai ini.
- Dockerfile dan `railway.json` di root repo ini sudah terbaca oleh Railway.

## Langkah deploy

1. Buka Railway, pilih **New Project → Deploy from GitHub repo**, lalu pilih repo Rowtop dan branch `frontendv2`.
2. Pastikan service memakai Dockerfile root:
   - Builder: **Dockerfile**
   - Dockerfile path: `Dockerfile`
   - Root directory: kosong / root repo
3. Buka service → **Settings → Volumes → Add Volume**:
   - Mount path: `/data`
4. Buka **Settings → Networking → Public Networking → Generate Domain**. Salin URL HTTPS yang diberikan, misalnya:
   ```text
   https://rowtop-production.up.railway.app
   ```
5. Isi **Variables** service. Ganti `<domain-railway>` dengan hostname dari langkah 4, tanpa `https://`:

   ```env
   NEXT_PUBLIC_APP_ORIGIN=https://<domain-railway>
   NEXT_PUBLIC_RP_ID=<domain-railway>
   RELAYER_API_KEY=<secret-relayer-key>
   RELAYER_BASE_URL=https://channels.openzeppelin.com/testnet
   ROWTOP_INDEX_PATH=/data/loan-index.json
   ROWTOP_INDEX_SYNC_INTERVAL_MS=60000
   ```

   Variabel publik lain sudah memiliki default testnet yang benar di kode dan `frontend/.env.example`. Jika ingin eksplisit, salin juga `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_NETWORK_PASSPHRASE`, `NEXT_PUBLIC_ROWTOP_CONTRACT_ID`, `NEXT_PUBLIC_ORACLE_CONTRACT_ID`, `NEXT_PUBLIC_USDC_CONTRACT_ID`, `NEXT_PUBLIC_WALLET_WASM_HASH`, `NEXT_PUBLIC_DEPLOYMENT_LEDGER`, dan `NEXT_PUBLIC_REPAY_SLIPPAGE_BPS`.

   **Jangan** memberi prefix `NEXT_PUBLIC_` pada `RELAYER_API_KEY` atau `ROWTOP_INDEX_PATH`.

6. Pastikan **Replicas = 1**, lalu deploy/redeploy. Perubahan `NEXT_PUBLIC_*` memerlukan rebuild/redeploy karena nilainya di-inline saat `next build`.
7. Buka `https://<domain-railway>/api/health`. Respons harus memuat:
   - `"ok": true`
   - `"network": "testnet"`
   - `"config.appOrigin": "https://<domain-railway>"`
   - `"config.rpId": "<domain-railway>"`
   - `"relayerConfigured": true`
8. Buka `https://<domain-railway>` di jendela incognito, buat dompet passkey baru di `/dompet`, lalu periksa `/pinjaman` dan detail pinjaman publik. Untuk transaksi penuh, dompet `C…` membutuhkan USDC testnet; lihat README utama.

## Checklist rilis

- [ ] Service memakai Dockerfile root dan branch `frontendv2`.
- [ ] Volume `/data` terpasang dan `ROWTOP_INDEX_PATH=/data/loan-index.json`.
- [ ] Hanya **1 replica**; service tidak tidur selama masa penilaian.
- [ ] Public Networking aktif dan domain Railway sudah dibuat.
- [ ] `NEXT_PUBLIC_APP_ORIGIN` sama persis dengan URL publik, tanpa trailing slash.
- [ ] `NEXT_PUBLIC_RP_ID` sama persis dengan hostname URL, tanpa `https://` dan tanpa path.
- [ ] `RELAYER_API_KEY` hanya di Variables server-side, bukan `NEXT_PUBLIC_*`, bukan di repo.
- [ ] `NEXT_PUBLIC_ORACLE_CONTRACT_ID` tetap Reflector `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`, bukan oracle mock QA.
- [ ] `/api/health` mengembalikan `ok: true` dan `relayerConfigured: true`.
- [ ] Halaman `/`, `/dompet`, `/pinjaman/baru`, `/pinjaman/4`, dan `/pinjaman/5` terbuka dari luar tanpa login Railway.
- [ ] Video demo dan bukti on-chain di README/deployments tetap dapat diakses dari repo publik.

## Penting soal passkey dan domain

- Passkey terikat pada origin dan RP ID. Jangan mengganti URL Railway setelah membuat dompet demo. Jika service dihapus dan domain berubah, dompet passkey lama tidak dapat dipakai.
- Jangan memakai redirect `apex → www` atau domain lain setelah halaman dimuat; origin harus konsisten.
- Domain kustom tidak wajib. Jika nanti pindah ke domain kustom, anggap semua passkey lama tidak berlaku dan buat dompet demo baru.
- Jangan arahkan deployment publik ini ke kontrak/oracle mock. Mock hanya untuk QA dan segmen video berlabel.

## Troubleshooting

- **Build gagal `NEXT_PUBLIC_APP_ORIGIN dan NEXT_PUBLIC_RP_ID wajib diisi`**: isi kedua variabel di Variables, lalu redeploy.
- **Build gagal `harus memakai https://`**: `NEXT_PUBLIC_APP_ORIGIN` harus URL HTTPS publik, bukan `http://localhost`.
- **Health check gagal / 502**: pastikan container listen di `$PORT` (Dockerfile menjalankan `bun run start` di port `3000` dan Railway dapat meng-inject `PORT`), serta healthcheck path `/api/health`.
- **`relayerConfigured: false`**: `RELAYER_API_KEY` kosong/salah atau `RELAYER_BASE_URL` tidak valid.
- **Passkey gagal dibuat**: periksa `NEXT_PUBLIC_APP_ORIGIN` dan `NEXT_PUBLIC_RP_ID` sama dengan domain HTTPS yang dibuka, lalu rebuild.
- **Riwayat tidak muncul setelah restart**: periksa mount `/data` dan `ROWTOP_INDEX_PATH`. Jika indeks hilang, server akan backfill dari `NEXT_PUBLIC_DEPLOYMENT_LEDGER` selama event masih dalam retensi RPC; backup file `loan-index.json` secara berkala.
- **Aplikasi berhenti saat masa penilaian**: periksa kredit/paket Railway dan pastikan service tidak diset sleeping.

## Verifikasi lokal tanpa Docker

Jika Docker tidak tersedia di mesin lokal, minimal validasi build frontend:

```sh
cd frontend
bun install --frozen-lockfile
NEXT_PUBLIC_APP_ORIGIN=https://rowtop.example.com \
NEXT_PUBLIC_RP_ID=rowtop.example.com \
bun run build
```

Build Railway memakai perintah yang sama (`bun install --frozen-lockfile` dan `bun run build`). Dengan Docker terpasang, image yang sama dapat diuji lokal:

```sh
docker build \
  --build-arg NEXT_PUBLIC_APP_ORIGIN=https://rowtop.example.com \
  --build-arg NEXT_PUBLIC_RP_ID=rowtop.example.com \
  -t rowtop-frontend .
```
