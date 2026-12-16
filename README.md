# Rowtop

Rowtop mencatat pinjaman pribadi dalam gram emas untuk pencairan dan cicilan USDC di Stellar testnet. Kontrak Soroban mendukung alur pinjaman dari pengajuan sampai lunas, termasuk pembatalan sebelum pencairan dan pengikhlasan setelah pencairan.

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
