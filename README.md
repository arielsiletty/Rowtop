# Rowtop

Rowtop mencatat pinjaman pribadi dalam gram emas untuk pencairan dan cicilan USDC di Stellar testnet. Kontrak Soroban mendukung alur pinjaman dari pengajuan sampai lunas, termasuk pembatalan sebelum pencairan dan pengikhlasan setelah pencairan.

## Ringkasan rilis

- **MVP:** pinjaman pribadi dicatat dalam gram emas (µg di kontrak) di Stellar testnet. Pemberi pinjaman mencairkan USDC testnet sesuai harga XAU Reflector saat eksekusi; peminjam mencicil dengan USDC testnet dan melihat gram terpotong, sisa utang, harga, serta hash transaksi. Dompet memakai passkey WebAuthn lewat Passkey Kit dan relayer OpenZeppelin Channels testnet; tidak ada ekstensi, seed phrase, bunga, denda, biaya, jaminan, atau uang riil.
- **Video demo (2:07, takarir langkah berbahasa Indonesia):** [`demo/rowtop-demo.mp4`](demo/rowtop-demo.mp4). Rincian adegan, waktu rekam, dan bukti ada di [`demo/README.md`](demo/README.md).
- **Deployment demo utama (Stellar testnet):** kontrak Rowtop `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD`, ledger deployment `6281232`; oracle Reflector XAU `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` dengan `max_age = 900` detik; USDC Circle SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Data publik lengkap ada di [`deployments/testnet.md`](deployments/testnet.md).
- **Hasil QA:** onboarding pengguna baru sampai menyetujui pinjaman teralamatkan **57,34 detik** (target ≤ 2 menit). Alur penuh browser dengan dua dompet passkey untuk 5 g → 100 USDC → ikhlaskan lolos di pinjaman #4 (5 transaksi `SUCCESS`, status `Repaid`, sisa 0 µg, event dan saldo cocok). Semua uji wajib dan smoke test mobile/desktop lolos; bukti publik ada di [`deployments/testnet.md`](deployments/testnet.md) dan bagian [Demo testnet, video, dan bukti QA](#demo-testnet-video-dan-bukti-qa).
- **Status submission:** fitur P0 dibekukan. Penautan GitHub pada profil builder Stellar Passport, verifikasi akses publik repo/demo, dan submit akhir menunggu akun pemilik; lihat [Status submission](#status-submission).

## Frontend: Passkey Kit, relayer, dan indeks riwayat

### Menjalankan frontend dan indeks

Frontend ada di [`frontend/`](frontend/) (Next.js 16.5.2, React 19, TypeScript). Prasyarat: [Bun](https://bun.sh/) untuk lockfile `frontend/bun.lock` dan Node.js yang kompatibel dengan Next.js 16.5.2.

```sh
cd frontend
bun install
cp .env.example .env.local
# isi RELAYER_API_KEY server-side di .env.local; jangan pernah commit .env.local
bun run dev -- -p 3000
```

Build produksi dan jalankan server (variabel `NEXT_PUBLIC_*` di-inline saat build, jadi setel sebelum `bun run build`):

```sh
cd frontend
bun run typecheck
bun run test
bun run build
bun run start -- -p 3000
curl -fsS http://localhost:3000/api/health
```

`/api/health` melaporkan `ok`, jaringan `testnet`, konfigurasi publik, dan `relayerConfigured` tanpa membocorkan kunci. Halaman utama: `/` (beranda), `/dompet` (dompet passkey dan uji transfer USDC), `/pinjaman/baru` (pengajuan), `/pinjaman/[id]` (detail, persetujuan, pencairan, cicilan, pengikhlasan, riwayat), `/pinjaman` (daftar riwayat), `/cara-kerja`, dan `/panduan`. Untuk menguji dua pihak di satu browser, buat dua dompet passkey pada origin yang sama lalu ganti dompet aktif dari daftar dompet tersimpan. Tautan pinjaman hanya berisi ID; persetujuan tetap memerlukan passkey borrower.

**Deploy publik tanpa domain sendiri:** repo menyertakan [`Dockerfile`](Dockerfile), [`railway.json`](railway.json), dan panduan langkah demi langkah di [`deploy/railway.md`](deploy/railway.md). Railway dapat membuat URL HTTPS publik `https://<service>.up.railway.app` yang dapat dibuka juri tanpa akun Railway; gunakan volume persisten `/data`, satu replica, dan setel `NEXT_PUBLIC_APP_ORIGIN`/`NEXT_PUBLIC_RP_ID` ke hostname Railway sebelum membuat dompet passkey demo.

**Indeks riwayat** berjalan otomatis saat server mulai (`frontend/src/instrumentation.ts`) dan berkala sesuai `ROWTOP_INDEX_SYNC_INTERVAL_MS` (default 60 detik). Indeks membaca event `getEvents` Soroban RPC sejak `NEXT_PUBLIC_DEPLOYMENT_LEDGER`, menyimpan salinan persisten di `ROWTOP_INDEX_PATH` (default `.data/loan-index.json`, server-only, jangan commit), dan dapat dipicu lewat `GET /api/index?refresh=1` atau difilter dengan `?address=...` dan `?loanId=...`. Saldo dan status setiap pinjaman selalu dibaca ulang dari `get_loan`; indeks hanya sumber ID kandidat dan timeline event. Untuk deployment produksi, letakkan `ROWTOP_INDEX_PATH` di volume persisten dan jalankan satu instance/worker agar penulisan indeks tidak berebut. Jika ada rentang ledger yang terlewat sebelum keluar dari retensi RPC, UI menampilkan peringatan cakupan; arsipkan event sebelum jendela retensi RPC habis.

### Variabel lingkungan publik dan server

Template tanpa rahasia ada di [`frontend/.env.example`](frontend/.env.example).

| Variabel publik (`NEXT_PUBLIC_*`, terlihat di browser) | Nilai default / contoh | Fungsi |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_ORIGIN` | `http://localhost:3000` | Origin WebAuthn yang terdaftar. Produksi harus `https://…` tanpa path. |
| `NEXT_PUBLIC_RP_ID` | `localhost` | Hostname RP WebAuthn; harus sama dengan hostname `NEXT_PUBLIC_APP_ORIGIN`. Mengganti origin/RP ID membuat passkey lama tidak cocok. |
| `NEXT_PUBLIC_RPC_URL` | `https://soroban-testnet.stellar.org` | Soroban RPC testnet resmi (divalidasi oleh aplikasi). |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` | Passphrase jaringan testnet. |
| `NEXT_PUBLIC_ROWTOP_CONTRACT_ID` | `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD` | Kontrak Rowtop yang dipakai frontend. |
| `NEXT_PUBLIC_ORACLE_CONTRACT_ID` | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` | Oracle Reflector XAU. |
| `NEXT_PUBLIC_USDC_CONTRACT_ID` | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | USDC Circle SAC testnet (7 desimal). |
| `NEXT_PUBLIC_WALLET_WASM_HASH` | `97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e` | Hash WASM dompet Passkey Kit yang dipakai saat membuat dompet. |
| `NEXT_PUBLIC_DEPLOYMENT_LEDGER` | `6281232` | Ledger awal backfill event untuk indeks riwayat. |
| `NEXT_PUBLIC_REPAY_SLIPPAGE_BPS` | `100` | Toleransi `min_ug` cicilan dalam basis poin (100 = 1%, rentang 0–5000). |

| Variabel server-only | Nilai default / contoh | Fungsi |
| --- | --- | --- |
| `RELAYER_BASE_URL` | `https://channels.openzeppelin.com/testnet` | Endpoint OpenZeppelin Channels testnet; host/path divalidasi. |
| `RELAYER_API_KEY` | **rahasia** (isi di `.env.local`/secret manager) | Kunci API relayer server. Jangan pernah memberi prefix `NEXT_PUBLIC_`, jangan tulis di source, README, artefak, atau commit. Jika bocor, rotasi kunci. |
| `RELAYER_TIMEOUT_MS` | `45000` | Batas waktu panggilan relayer (5000–120000 ms). |
| `ROWTOP_INDEX_PATH` | `.data/loan-index.json` | Lokasi salinan indeks event; relatif terhadap `frontend/` atau absolut. |
| `ROWTOP_INDEX_SYNC_INTERVAL_MS` | `60000` | Interval sinkronisasi indeks (5000–3600000 ms). |

### Passkey Kit, WebAuthn, dan relayer

Frontend memakai [`passkey-kit`](https://github.com/stellar/passkey-kit) `0.20.1` untuk membuat dompet pintar dari passkey WebAuthn, menyambung/memulihkan sesi, dan menandatangani transaksi. Browser hanya menyimpan metadata publik (alamat kontrak `C…`, ID kredensial publik, ringkasan transaksi); kredensial privat tetap di autentikator perangkat. Tidak ada seed phrase atau ekstensi dompet.

Alur transaksi: aplikasi menyimulasikan panggilan kontrak ke Soroban RPC, meminta tanda tangan passkey, lalu mengirim XDR yang sudah ditandatangani ke route server `/api/relay`. Route tersebut memvalidasi permintaan, menerapkan rate limit dan idempotensi, lalu meneruskan ke OpenZeppelin Channels testnet memakai `RELAYER_API_KEY` server-side. Browser tidak pernah menerima kunci relayer. Setelah relayer menerima transaksi, frontend memeriksa status akhir lewat `/api/tx/[hash]` dan Soroban RPC; status `CONFIRMATION_TIMEOUT`/tidak pasti tidak di-retry otomatis dan meminta pengguna memeriksa hash terlebih dahulu. Route pendukung: `/api/health`, `/api/index`, `/api/wallet-candidates`, `/api/tx/[hash]`, dan `/api/relay`.

### Reflector dan harga emas

Oracle Reflector menyediakan feed XAU melalui antarmuka SEP-40 `lastprice(Other("XAU"))` dan `decimals()`. Harga mentah `P` dengan `d` desimal adalah `P / 10^d` USD per troy ounce (31,1034768 g), dengan asumsi 1 USDC = 1 USD. Kontrak menolak harga basi (`StalePrice`, kode 7), harga masa depan, atau harga tidak valid; batas umur deployment utama adalah `900` detik dan harga dengan umur tepat 900 detik masih diterima. Frontend menampilkan umur harga, estimasi USDC, `min_ug` sebelum tanda tangan, dan metadata harga pada event `funded`/`repaid`. Pasar emas dapat tutup akhir pekan sehingga feed testnet bisa dianggap basi; gunakan jendela harga segar pada hari kerja untuk demo.

## Demo testnet, video, dan bukti QA

### Video demo (~2 menit)

[`demo/rowtop-demo.mp4`](demo/rowtop-demo.mp4) berdurasi **2:07** (1440×900, H.264, 25 fps, takarir langkah berbahasa Indonesia) dan direkam pada Kamis, 17 Desember 2026 pukul 04.50–04.54 WIT (16 Desember 2026 19.50–19.54 UTC) di jendela feed segar Reflector. Harga XAU saat rekaman: `3690,02 USD/ozt` (harga mentah `369002034817566606`, 14 desimal, tick `1797450600`; umur 189 detik saat pencairan dan 219 detik saat cicilan, di bawah batas 900 detik). Harga feed nyata dapat berbeda saat Anda menjalankan ulang.

| Waktu | Adegan |
| --- | --- |
| 00:00 | Masalah daya beli: utang tetap gram, cicilan USDC testnet. |
| 00:05 | Lender mengajukan pinjaman 5 g ke alamat passkey borrower; estimasi USDC dari harga segar. |
| 00:30 | Borrower membuka tautan pinjaman, memeriksa kesepakatan, lalu menyetujui dengan passkey. |
| 00:40 | Lender mencairkan 5 g: 593.1845453 USDC testnet berpindah, status menjadi Aktif, sisa tetap 5.0000 g. |
| 01:00 | Borrower mencicil 100 USDC: pratinjau menampilkan gram terpotong, `min_ug`, sisa; bukti cocok dengan event `repaid`. |
| 01:30 | Simulasi harga di lingkungan oracle mock berlabel: sisa gram tetap, ekuivalen USDC berubah. |
| 01:50 | Lender mengikhlaskan sisa 4.1571 g tanpa transfer USDC; status menjadi Lunas. |
| 02:00 | Riwayat lima event on-chain dengan hash dan tautan explorer. |

Seluruh langkah pinjaman di video dilakukan dari browser tanpa CLI dengan dua dompet passkey baru di deployment utama. Penyiapan lingkungan uji—mengisi USDC testnet ke alamat dompet `C…`—dilakukan di luar alur pengguna dengan transfer SAC dari akun `G…` yang sudah didanai Circle Faucet, karena faucet tidak menerima alamat `C…`. Rincian adegan dan bukti ada di [`demo/README.md`](demo/README.md).

### Bukti alur utama dan timing onboarding

- **Alur penuh browser (pinjaman #4, deployment utama):** lender dan borrower memakai dua dompet passkey baru di origin demo yang sama. Lender mengajukan 5 g, borrower menyetujui, lender mencairkan **593.1845453 USDC** (harga `3690,02 USD/ozt`, tick `1797448500`, umur 219 detik), borrower mencicil **100 USDC** sehingga **842.908 µg (0.8429 g)** terpotong dan sisa menjadi **4.157.092 µg (4.1571 g)**, lalu lender mengikhlaskan **4.157.092 µg** tanpa transfer USDC. Status akhir `Repaid`, sisa `0 µg`; kelima event cocok dengan hash/ledger transaksi dan delta saldo lender/borrower (`+1.000.000.000` / `-1.000.000.000` unit USDC untuk cicilan). Hash dan tabel bukti ada di [`deployments/testnet.md`](deployments/testnet.md).
- **Onboarding:** pengguna baru membuat dompet passkey (16,73 detik), membuka tautan pinjaman yang sudah dialamatkan, lalu menyetujui dengan passkey. Diukur **57,34 detik** dari mulai onboarding (`2026-12-16T19:17:09.523Z`) sampai persetujuan (`2026-12-16T19:18:06.867Z`), memenuhi target maksimum 2 menit.
- **Rekaman video (pinjaman #5, deployment utama):** alur yang sama diulang pada feed segar; lima transaksi `SUCCESS`, hasil rekonsiliasi sama (fund 593.1845453 USDC, repay 100 USDC memotong 842.908 µg, sisa 4.157.092 µg, ikhlaskan 4.157.092 µg → 0 µg, `Repaid`), tick `1797450600`.

### Uji wajib dan kasus tepi

| Kasus | Hasil dan bukti |
| --- | --- |
| Batal sebelum pencairan | Pinjaman mock #2 dibatalkan lender saat `Accepted`/sebelum `fund`; status `Cancelled`, tanpa transfer USDC. |
| Cicilan lewat jatuh tempo | Pinjaman mock #5 dengan `due_ts = 1797450000` tetap bisa dicicil setelah jatuh tempo (event `repaid` pada `ledger_ts = 1797450099`, 99 detik setelah due); status `Active`, sisa `936.144 µg`, transaksi `SUCCESS`. |
| Kelebihan bayar | Permintaan 9999 USDC dipratinjau dan ditarik hanya sebesar pelunasan **683,0037044 USDC**; sisa `0 µg`, status `Repaid`, delta saldo dan event `repaid` cocok. |
| Peran salah | Dompet pihak ketiga di detail pinjaman menampilkan "Dompet aktif bukan pihak pinjaman ini" beserta arahan "Ganti dompet di halaman Dompet"; input aksi tidak tersedia. Kontrak juga menolak otorisasi pihak salah di suite kontrak. |
| `min_ug` gagal | Setelah harga berubah, pratinjau diperbarui (`min_ug` 695.398 → 632.180 µg, gram terpotong 0.6954 → 0.6322 g), UI meminta persetujuan ulang, dan simulasi kontrak menolak `Error(Contract, #23)`; pinjaman tidak berubah. |
| Harga basi | Dengan timestamp oracle mock yang basi, UI menonaktifkan input/pencairan dan menyembunyikan nilai; simulasi kontrak menolak `Error(Contract, #7)`. |
| Fund ganda | Setelah `Active`, input fund tidak lagi ditampilkan; simulasi `fund` kedua ditolak `Error(Contract, #14)` dan pinjaman tetap utuh. |
| Passkey dibatalkan | Prompt passkey yang ditolak menampilkan `WEBAUTHN_CANCELLED` ("Prompt passkey ditolak"), tanpa salinan transaksi tertandatangani dan tanpa mutasi chain (`get_loan` tetap `LoanNotFound`, kode 13). |
| Prompt passkey timeout | Setelah perbaikan klasifikasi error Passkey Kit yang dibungkus `ValidationError` (8003), timeout prompt menampilkan `WEBAUTHN_TIMEOUT` ("Waktu prompt passkey habis"), tanpa mutasi chain. Unit test regresi ditambahkan. |
| Transaksi timeout | Relayer mengembalikan hash tetapi RPC tetap `pending`: UI menampilkan `CONFIRMATION_TIMEOUT` ("Konfirmasi RPC belum selesai"), hash, tombol "Cek status di RPC", peringatan "Jangan kirim ulang", dan tombol reset nonaktif sampai status diperiksa; tidak ada retry otomatis. |

### Simulasi harga di oracle mock berlabel

Simulasi harga dilakukan di **lingkungan oracle mock terpisah**, bukan deployment demo utama dan bukan Reflector: oracle mock `CCOX3MEAI3BZGLQCDNN7AM6CZETAXSUTU4O5HT4YYP2XX4PONPFDLVFZ`, kontrak Rowtop mock `CA6KB3QITDWKQPA43UHZGP4IN4MH4WSOVPP353M3OFDMRHKDDXZKOWFS`, dan token uji `CAZEOAI2VPKYFB6Z7LWCQMUJG46LMLILWKZEW5WG3DRDGIYYXWEI2V36` (hanya QA). UI menampilkan label `SIMULASI HARGA · ORACLE MOCK (bukan Reflector / deployment demo utama)` dan video memakai badge berlabel sama selama segmen simulasi.

- Pinjaman mock 5.0000 g: harga XAU diubah dari `3690,02` ke `4428,02 USD/ozt` (harga mentah `369002034817566606` → `442802441781079927`, 14 desimal). Sisa gram tetap **5.0000 g**, sedangkan ekuivalen USDC berubah dari **593.1845453** menjadi **711.8214543 USDC**.
- Segmen video memakai pinjaman uji 1.0000 g di deployment mock yang sama: sisa gram tetap **1.0000 g**, ekuivalen USDC berubah dari **118.6369091** menjadi **142.3642909 USDC**.

### Smoke test mobile/desktop, bahasa, dan audit rilis

- **Desktop 1440×900 dan mobile 390×844:** halaman `/`, `/cara-kerja`, `/panduan`, `/dompet`, `/pinjaman`, `/pinjaman/baru`, dan `/pinjaman/5` mengembalikan 200, penanda konten tampil, tanpa overflow horizontal, dan tanpa error console/page. Menu mobile terbuka dengan tautan lengkap; pembuatan dompet passkey di viewport mobile berhasil dengan autentikator WebAuthn virtual.
- **Bahasa Indonesia/Inggris:** pemeriksaan salinan ID/EN pada beranda, cara kerja, detail pinjaman, validasi formulir, dan pesan peran salah semuanya cocok; detail pinjaman menampilkan `Pinjaman #5`/`Loan #5`, `Lunas`/`Repaid`, dan tidak mengklaim kepatuhan syariah.
- **Tampilan 4 desimal gram:** nilai yang terlihat di detail pinjaman konsisten `5.0000 g`, `0.8429 g`, `4.1571 g`, `0.0000 g`.
- **Pesan galat dapat ditindaklanjuti:** validasi ID/EN menampilkan alasan dan batas (`minimal 0,01 g` / `minimum 0.01 g`, alamat passkey harus diawali `C`), sedangkan peran salah menyertakan arahan mengganti dompet di halaman Dompet dan menyembunyikan input aksi.
- **Audit rahasia:** file yang dilacak Git, artefak build `.next/static`, README, dan `demo/` diperiksa terhadap nilai kunci relayer `.env.local` serta pola rahasia umum; tidak ada kunci/seed phrase yang ditemukan. `.env.local` diabaikan Git dan `.env.example` hanya berisi placeholder.
- **Pemeriksaan rilis:** `cargo fmt --check` bersih, `cargo test --locked` lulus 24 tes kontrak, `cargo clippy --locked --all-targets -- -D warnings` bersih, `stellar contract build --locked --optimize=false` berhasil (SHA-256 WASM `3d444b64b729b3468e59bf544a69d9bed4afc8fa8ee3a70acf8e91885dfaf798`), `bun run typecheck` bersih, `bun run test` lulus 13 file/137 tes, dan `bun run build` berhasil. Tidak ada skrip lint frontend terpisah di `package.json`; pemeriksaan frontend memakai typecheck, unit test, dan build produksi, sedangkan lint kontrak memakai `cargo fmt`/`clippy`.

### Masalah tersisa dan batasan testnet

- Hanya Stellar testnet dan USDC testnet; tidak ada mainnet, uang riil, bunga, denda, biaya, jaminan, penagihan paksa, atau likuidasi. Jatuh tempo bersifat informatif untuk MVP; cicilan setelah jatuh tempo tetap diterima.
- `passkey-kit` belum diaudit; jangan pakai untuk aset bernilai. Passkey terikat pada origin/RP ID, sehingga pindah domain memerlukan dompet baru.
- Feed XAU Reflector dapat basi di luar jendela pasar atau akhir pekan; demo harus direkam pada hari kerja dengan feed segar. USDC uji memerlukan akun `G…` yang didanai faucet/trustline; dompet kontrak `C…` menerima USDC lewat transfer SAC dari akun tersebut.
- Indeks riwayat adalah salinan persisten file JSON dengan scheduler satu proses; deployment multi-instance memerlukan koordinasi/penyimpanan bersama. Event yang keluar dari retensi RPC sebelum terindeks memerlukan arsip eksternal; UI memberi peringatan cakupan.
- Rate limit dan idempotensi relayer disimpan di memori proses; restart membersihkan status tersebut. Kunci relayer server wajib tersedia agar transaksi passkey dapat dikirim.
- Demo saat ini dijalankan lokal sesuai petunjuk di atas dan video tersedia di repo; URL hosting publik belum dikonfigurasi. Verifikasi akses publik repo/demo dan submission menunggu pemilik.

### Status submission

- Fitur P0 dibekukan setelah pemeriksaan rilis dan video demo.
- **Menunggu tindakan pemilik (belum dikonfirmasi):** menautkan repositori GitHub pada profil builder Stellar Passport, memastikan repo/demo dapat diakses penilai, memverifikasi tenggat resmi di halaman penyelenggara, lalu submit kategori DeFi & Savings dan menyimpan konfirmasi. PRD menjadwalkan submit paling lambat **20 Desember 2026**; verifikasi tenggat resmi belum dapat dilakukan dari lingkungan ini dan harus dicek ulang saat submit.
- Status submission resmi tetap **tertunda** sampai pemilik memberikan konfirmasi.

## Build dan test kontrak

Gunakan [rustup](https://rustup.rs/) dan [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) `30.1.0`. `rust-toolchain.toml` menetapkan Rust `1.100.1`, target `wasm32v1-none`, dan komponen lint. Jalankan dari root:

```sh
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
stellar contract build --locked --optimize=false
```

WASM dibangun di `target/wasm32v1-none/release/rowtop_contract.wasm`. Fixture SEP-40 hanya dikompilasi untuk tes lokal.

Konfigurasi publik, hash transaksi, dan langkah reproduksi ada di [deployment Stellar testnet](deployments/testnet.md).

## ABI kontrak

| Fungsi | Input dan hasil |
| --- | --- |
| `__constructor` | `oracle: Address`, `token: Address`, `max_age: Option<u64>`. Berjalan saat deployment. `None` memakai **900 detik**; `Some(0)` ditolak. Oracle harus berupa kontrak Wasm yang sudah terpasang dan token harus berupa kontrak terpasang dengan `decimals() = 7`. Alamat harus berbeda satu sama lain dan dari alamat Rowtop. Konfigurasi tersimpan di instance kontrak. Gunakan alamat Reflector dan USDC Circle testnet di bawah. |
| `quote` | `amount: i128` dalam unit terkecil USDC (`1 USDC = 10.000.000` unit), mengembalikan `i128` dalam mikrogram (`1 g = 1.000.000 µg`), dibulatkan ke bawah. Nol diperbolehkan untuk estimasi. Fungsi ini tidak menulis storage dan tidak memerlukan otorisasi. |
| `propose` | `lender: Address`, `borrower: Address`, `principal_ug: i128`, `due_ts: u64` → `loan_id: u64`. Lender mengotorisasi pengajuan. Alamat harus berbeda, pokok minimal **10.000 µg (0,01 g)**, dan jatuh tempo (detik Unix) harus setelah waktu ledger. ID berurutan per deployment mulai dari 1. |
| `accept` | `loan_id: u64` → `()`. Borrower yang tersimpan mengotorisasi perubahan `Proposed` → `Accepted`. Tautan cukup berisi ID; persetujuan tetap memerlukan otorisasi borrower. |
| `fund` | `loan_id: u64`, `max_amount: i128` → `()`. Hanya lender yang tersimpan dapat mencairkan pinjaman berstatus `Accepted`. `max_amount` harus positif dan dinyatakan dalam unit terkecil USDC. Kontrak memakai harga saat eksekusi dan membulatkan nilai pokok ke atas. Bila nominal berada dalam batas, kontrak mentransfer nominal aktual dari lender ke borrower dan menetapkan status `Active` dalam transaksi yang sama. Sisa mikrogram tetap sama. |
| `repay` | `loan_id: u64`, `amount: i128`, `min_ug: i128` → `ug_paid: i128`. Hanya borrower yang tersimpan dapat membayar pinjaman `Active` dengan sisa positif. `amount` adalah batas pembayaran positif dalam unit terkecil USDC. `min_ug` adalah batas minimum pengurangan saldo dalam µg dan tidak boleh negatif. Transfer ke lender dan mutasi pinjaman terjadi dalam transaksi yang sama. |
| `forgive` | `loan_id: u64`, `ug: i128` → `()`. Hanya lender yang tersimpan dapat mengikhlaskan saldo pinjaman `Active`. `ug` harus positif dan tidak melebihi sisa µg. Sisa nol menetapkan status `Repaid`. Tidak memerlukan harga oracle dan tidak mentransfer USDC. |
| `cancel` | `loan_id: u64` → `()`. Hanya lender yang tersimpan dapat membatalkan pinjaman `Proposed` atau `Accepted`. Status menjadi `Cancelled` secara permanen; pokok dan sisa dicatat untuk audit. Tidak memerlukan harga oracle dan tidak mentransfer USDC. |
| `get_loan` | `loan_id: u64` → `Loan`. Pembacaan publik tanpa otorisasi; transaksi yang dikirim dapat memperpanjang TTL. Simulasi RPC untuk membaca nilai tidak memperpanjang TTL di chain. |

`Loan` menyimpan `lender`, `borrower`, `principal_ug`, `remaining_ug` (awalnya sama dengan pokok), `due_ts`, dan `status: LoanStatus`. Status ABI: `Proposed`, `Accepted`, `Active`, `Repaid` (lunas, termasuk jika saldo habis lewat pengikhlasan), dan `Cancelled`. Setelah pengajuan, tanggal jatuh tempo bersifat informatif untuk MVP: persetujuan dan pencairan tetap bisa dilakukan setelah tanggal itu dan cicilan terlambat tetap diperbolehkan.

**Otorisasi pencairan:** simulasikan `fund` dengan SDK/RPC dan pertahankan pohon otorisasi yang dikembalikan: `fund(loan_id, max_amount)` dan sub-invokasi token `transfer(lender, borrower, amount)` untuk lender yang sama. Otorisasi untuk alamat lender yang disertakan sebagai entri Soroban mencakup nominal transfer tepat. Jika harga berubah sehingga nominal transfer berbeda setelah penandatanganan entri itu, simulasikan ulang dan minta tanda tangan baru, meskipun nominal baru masih di bawah `max_amount`.

**Cicilan dan pelunasan:** kontrak mengambil satu harga XAU saat eksekusi dan menghitung nilai pelunasan sisa utang dengan pembulatan ke atas. Jika `amount` mencapai atau melebihi nilai itu, kontrak hanya menarik nilai pelunasan, mengurangi seluruh sisa µg, dan menetapkan status `Repaid`. Di bawah ambang, kontrak menarik `amount` dan mengurangi sisa µg dengan hasil konversi yang dibulatkan ke bawah. Transaksi ditolak jika pengurangan nol atau di bawah `min_ug`.

**Simulasi cicilan:** gunakan hasil simulasi `repay` untuk estimasi `ug_paid` yang mempertimbangkan sisa pinjaman, lalu simulasikan kembali dengan `min_ug` pilihan pengguna sebelum tanda tangan. Pertahankan sub-invokasi `transfer(borrower, lender, amount_aktual)` dari pohon otorisasi borrower. Jika harga atau sisa pinjaman berubah sehingga nominal transfer berbeda, entri otorisasi Soroban yang sudah ditandatangani perlu simulasi dan tanda tangan ulang.

**Ikhlaskan semua:** kirim `remaining_ug` terakhir yang dilihat lender sebagai `ug`. Jika cicilan atau pengikhlasan lain sudah mengurangi saldo, transaksi ditolak. Baca ulang pinjaman dan minta konfirmasi atas sisa terbaru sebelum mengirim lagi.

### Skema event riwayat (v1)

Setiap mutasi pinjaman yang berhasil menerbitkan tepat satu event Rowtop bertopik `[Symbol(nama_event), loan_id: u64]`. Filter RPC berdasarkan ID kontrak Rowtop dan, jika diperlukan, kedua topik tersebut. Semua event menggunakan map dengan field bersama:

| Field | Tipe dan arti |
| --- | --- |
| `lender`, `borrower` | `Address` — pihak yang tersimpan pada pinjaman; gunakan untuk indeks per dompet. |
| `status` | `LoanStatus` setelah mutasi. |
| `remaining_ug` | `i128` — sisa saldo dalam µg setelah mutasi. Pada `Cancelled`, nilai ini adalah snapshot audit, sehingga jangan dihitung sebagai utang aktif. |
| `amount` | `i128` — USDC aktual dalam unit terkecil (7 desimal); `0` untuk event tanpa transfer. |
| `ledger_ts` | `u64` — waktu ledger dalam detik Unix. |

| Event | Status setelah mutasi | Field tambahan |
| --- | --- | --- |
| `proposed` | `Proposed` | `principal_ug: i128` dalam µg, `due_ts: u64` dalam detik Unix |
| `accepted` | `Accepted` | — |
| `funded` | `Active` | `principal_ug: i128` dalam µg, metadata harga |
| `repaid` | `Active` atau `Repaid` | `ug_paid: i128` dalam µg, metadata harga |
| `forgiven` | `Active` atau `Repaid` | `ug_forgiven: i128` dalam µg |
| `cancelled` | `Cancelled` | `principal_ug: i128` dalam µg |

Metadata harga hanya ada pada `funded` dan `repaid`: `price: i128` adalah harga mentah XAU, `price_decimals: u32` adalah skala desimal, dan `price_ts: u64` adalah waktu oracle dalam detik Unix. Pada event lain field harga tidak ada. Bedakan lunas lewat transfer (`repaid`) dan lunas lewat pengikhlasan (`forgiven`) meskipun keduanya berstatus `Repaid`.

Versi skema dipetakan dari ABI WASM deployment yang diindeks, bukan field pada event. Untuk deployment dengan skema berbeda, gunakan decoder sesuai ABI deployment itu. Ambil hash transaksi dari `txHash` pada metadata event RPC; jika perlu lookup, cocokkan event dengan metadata transaksi yang berhasil untuk kontrak dan ledger yang sama.

### Indeks riwayat frontend

Frontend Next.js menyimpan salinan event Rowtop di penyimpanan persisten server (`frontend/.data/loan-index.json`, dapat diubah lewat `ROWTOP_INDEX_PATH` server-only; jangan commit isinya). Saat server mulai, pengindeks membaca `getEvents` dengan filter ID kontrak Rowtop sejak `NEXT_PUBLIC_DEPLOYMENT_LEDGER`, lalu menyimpan ulang event yang sudah dinormalisasi, deduplikasi berdasarkan ID event, dan checkpoint `lastScannedLedger` secara atomik. Pengindeks berjalan berkala dan juga dipicu lewat `/api/index`; daftar per dompet hanya memakai indeks sebagai sumber ID kandidat, sedangkan saldo dan status setiap pinjaman selalu dibaca ulang dari `get_loan`.

Jika metadata RPC tidak memuat hash transaksi, indeks mencoba lookup ke transaksi sukses pada ledger yang sama; bila tetap tidak tersedia, event disimpan tanpa hash dan ditandai menunggu sinkronisasi ulang, tanpa menebak. Event yang sudah keluar dari jendela retensi RPC (`oldestLedger`) tidak dihapus dari salinan lokal. Bila ada rentang ledger yang tidak sempat diindeks sebelum keluar dari retensi, checkpoint mencatat celah tersebut dan UI menampilkan peringatan cakupan. Sumber arsip yang diperlukan untuk menutup celah adalah riwayat transaksi Stellar Expert testnet atau ekspor arsip event; MVP ini tidak mengimpor arsip secara otomatis.

### Harga dan error

`quote` memakai `lastprice(Other("XAU"))`: harga mentah `P` mewakili `P / 10^d` USD per troy ounce (31,1034768 g), dengan `d` dari `decimals()` dan rentang `0..=18` (Reflector testnet memakai 14). Umur dihitung dari waktu ledger dikurangi timestamp oracle, keduanya dalam detik Unix. Harga dengan umur tepat `max_age` masih diterima. Asumsi: 1 USDC = 1 USD.

| Kode kontrak | Error | Arti |
| --- | --- | --- |
| 1 | `InvalidConfig` | Konfigurasi deployment tidak valid atau tidak tersedia. |
| 2 | `NegativeAmount` | Jumlah lebih kecil dari nol. |
| 3 | `OracleUnavailable` | Panggilan SEP-40 gagal atau respons tidak sesuai ABI. |
| 4 | `PriceMissing` | Feed belum mengembalikan harga XAU. |
| 5 | `InvalidPrice` | Harga nol atau negatif. |
| 6 | `FuturePrice` | Timestamp harga melampaui waktu ledger. |
| 7 | `StalePrice` | Harga lebih tua dari batas deployment. |
| 8 | `UnsupportedDecimals` | Desimal di luar rentang yang didukung. |
| 9 | `Overflow` | Konversi melampaui batas `i128` atau ID pinjaman mencapai batas `u64`. |
| 10 | `InvalidParties` | Alamat lender dan borrower sama. |
| 11 | `PrincipalTooSmall` | Pokok di bawah 10.000 µg. |
| 12 | `InvalidDueDate` | Jatuh tempo sama dengan atau lebih awal dari waktu ledger. |
| 13 | `LoanNotFound` | ID pinjaman tidak ditemukan. |
| 14 | `InvalidLoanStatus` | Status pinjaman tidak mengizinkan operasi (misalnya persetujuan ulang). |
| 15 | `MissingLoanCounter` | Penghitung ID tidak tersedia; pengajuan dihentikan tanpa membuat penghitung baru. |
| 16 | `InvalidMaxAmount` | Batas pencairan nol atau negatif. |
| 17 | `FundingLimitExceeded` | Nominal pencairan melebihi `max_amount`. |
| 18 | `TransferFailed` | Panggilan transfer USDC gagal, misalnya karena saldo pengirim tidak mencukupi. |
| 19 | `InvalidRepaymentAmount` | Jumlah cicilan nol atau negatif. |
| 20 | `InvalidMinUg` | Batas minimum pengurangan saldo negatif. |
| 21 | `InvalidRemainingBalance` | Pinjaman `Active` tidak memiliki sisa positif. |
| 22 | `RepaymentTooSmall` | Jumlah cicilan tidak cukup untuk mengurangi 1 µg pada harga saat ini. |
| 23 | `RepaymentSlippage` | Pengurangan saldo aktual di bawah `min_ug`. |
| 24 | `InvalidForgivenessAmount` | Jumlah yang akan diikhlaskan nol atau negatif. |
| 25 | `ForgivenessExceedsBalance` | Jumlah yang akan diikhlaskan melebihi sisa saldo. Ambil sisa terbaru sebelum mencoba lagi. |

Saat deployment gagal di constructor, Soroban membungkus error kontrak sebagai error host. Lihat diagnostik simulasi CLI/RPC untuk kode asalnya.

**Metadata harga untuk frontend:** gunakan simulasi RPC `quote` sebagai sumber nilai µg, lalu simulasikan `lastprice(Other("XAU"))` dan `decimals()` pada alamat oracle dari konfigurasi deployment. Gunakan RPC yang sama dan tampilkan metadata hanya jika ketiga respons simulasi berhasil dan `latestLedger` sama. Ambil waktu tutup ledger tersebut lewat `getLedgers` untuk menampilkan umur harga. Jika ledger berbeda, ulangi ketiga simulasi; jangan pasangkan hasil dari ledger berbeda. Gunakan angka integer (misalnya `bigint` di TypeScript) untuk memformat `price` dengan skala `decimals`, tanpa menghitung ulang µg di frontend. Segarkan estimasi sebelum tanda tangan; snapshot simulasi bisa berubah sebelum transaksi masuk ledger.

### Pemeliharaan TTL di testnet

Konfigurasi berbagi TTL dengan instance kontrak. Penghitung `LastLoanId` dan setiap `Loan(id)` adalah entri persistent terpisah. Kontrak memperpanjang entri hingga batas TTL jaringan saat sisa TTL mencapai setengah batas atau kurang:

- Deployment: instance, kode WASM, dan penghitung.
- `propose`: instance, kode WASM, penghitung, dan pinjaman baru.
- `accept`, `fund`, `repay`, `forgive`, `cancel`, dan `get_loan`: instance, kode WASM, dan pinjaman yang diakses.

Pantau `liveUntilLedgerSeq` relatif terhadap ledger terbaru, terutama saat kontrak jarang dipakai. Untuk pinjaman tertentu, siapkan kunci XDR berikut dengan `LOAN_ID` sebagai angka desimal, `ROWTOP_ID` sebagai alamat kontrak testnet, dan `WASM_HASH` sebagai hash kode yang terpasang:

```sh
COUNTER_KEY=$(stellar xdr encode --type ScVal '{"vec":[{"symbol":"LastLoanId"}]}')
LOAN_KEY=$(stellar xdr encode --type ScVal "{\"vec\":[{\"symbol\":\"Loan\"},{\"u64\":${LOAN_ID}}]}")

stellar ledger entry fetch contract-data --network testnet --contract "$ROWTOP_ID" \
  --instance --key-xdr "$COUNTER_KEY" --key-xdr "$LOAN_KEY"
stellar ledger entry fetch contract-code --network testnet --wasm-hash "$WASM_HASH"
```

Untuk entri aktif yang mendekati kedaluwarsa, gunakan `extend`. `OPERATOR` adalah alias akun testnet yang dapat menandatangani dan membayar biaya; `EXTEND_LEDGERS` adalah target sisa ledger dalam batas jaringan saat ini.

```sh
stellar contract extend --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --ledgers-to-extend "$EXTEND_LEDGERS"
stellar contract extend --network testnet --source "$OPERATOR" \
  --wasm-hash "$WASM_HASH" --ledgers-to-extend "$EXTEND_LEDGERS"
stellar contract extend --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --key-xdr "$COUNTER_KEY" --key-xdr "$LOAN_KEY" \
  --ledgers-to-extend "$EXTEND_LEDGERS"
```

Untuk entri terarsip, klien yang mendukung pemulihan otomatis dapat memakai footprint hasil simulasi RPC. Jika perlu pemulihan eksplisit, jalankan `restore` hanya untuk entri yang terarsip, lalu cek ulang TTL dan ulangi simulasi transaksi semula:

```sh
stellar contract restore --network testnet --source "$OPERATOR" --wasm-hash "$WASM_HASH"
stellar contract restore --network testnet --source "$OPERATOR" --id "$ROWTOP_ID"
stellar contract restore --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --key-xdr "$COUNTER_KEY"
stellar contract restore --network testnet --source "$OPERATOR" \
  --id "$ROWTOP_ID" --key-xdr "$LOAN_KEY"
```

Pulihkan penghitung pada alamat deployment yang sama sebelum mengajukan lagi. Penghitung hanya diinisialisasi saat deployment; jika tidak tersedia, kontrak tidak mengalokasikan ID baru.

## Simulasi testnet

Gunakan alamat publik akun testnet yang sudah ada sebagai `SOURCE`. Setiap invokasi di bawah disimulasikan tanpa tanda tangan atau pengiriman transaksi.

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

Di contoh ini `SOURCE` memakai alamat publik [issuer USDC testnet Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses). Nilai `ISSUER` tetap sama jika `SOURCE` diganti.

Untuk memperoleh USDC uji, danai akun `G…` dengan [Friendbot](https://developers.stellar.org/docs/networks/testnet), buat trustline untuk aset `USDC` dari issuer Circle testnet, lalu minta USDC dari [Circle Faucet](https://faucet.circle.com/) pada Stellar Testnet. Dompet kontrak `C…` tidak memakai trustline; bila faucet tidak menerima `C…`, kirim USDC dari akun `G…` yang sudah mempunyai saldo melalui Stellar Asset Contract. Pengirim mengotorisasi `transfer`; aturan otorisasi issuer tetap berlaku.
