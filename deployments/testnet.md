# Deployment Rowtop — Stellar Testnet

Deployment dengan **Reflector XAU dan USDC Circle testnet** diverifikasi pada 16 Desember 2026. Gunakan konfigurasi publik ini untuk integrasi.

| Parameter | Nilai |
| --- | --- |
| Kontrak Rowtop | `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD` |
| RPC | `https://soroban-testnet.stellar.org` |
| Network passphrase | `Test SDF Network ; September 2015` |
| Protokol saat pemeriksaan | `30` |
| Ledger deployment | `6281232` |
| Transaksi deployment | [`bb4496f1fde2dddebf094ba8b987cc3dcec731f1f864b80aca5ffa7a3cf32a43`](https://stellar.expert/explorer/testnet/tx/bb4496f1fde2dddebf094ba8b987cc3dcec731f1f864b80aca5ffa7a3cf32a43) |
| Oracle Reflector | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` |
| `max_age` | `900` detik |
| USDC Circle SAC (7 desimal) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Issuer USDC Circle | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` |
| Sumber dan SHA-256 WASM | Commit `11bc36d`, `3d444b64b729b3468e59bf544a69d9bed4afc8fa8ee3a70acf8e91885dfaf798` |
| ABI | 9 fungsi, 25 kode error, 6 event skema v1. [Spesifikasi pemakaian](../README.md#abi-kontrak). |

Alamat publik akun uji: lender `GDSSNRGHWXT4ENWUOXK2GT7RXPECOCB2EXA6IK4JX23PQ5DEQNGN4LWX`, borrower `GAEGK55DMVN52KMBFNYREIVPK2UKGBWKNKBNKVAMCZANBNSBYNKEXIRC`. Akun didanai dengan Friendbot dan keduanya memasang trustline Circle. Lender memperoleh 702 USDC testnet dari pertukaran XLM testnet dengan Circle USDC, dalam transaksi [`93c6c5dbe29fd2a83bb79fe7828cb8ca06891107bd44beca67fc7f6895ba1ddf`](https://stellar.expert/explorer/testnet/tx/93c6c5dbe29fd2a83bb79fe7828cb8ca06891107bd44beca67fc7f6895ba1ddf) dan [`631e6fd57f555bc6d3897d28544510138a687cfa051c56463c79527c7bda96b0`](https://stellar.expert/explorer/testnet/tx/631e6fd57f555bc6d3897d28544510138a687cfa051c56463c79527c7bda96b0). Likuiditas jalur itu bisa berubah.

## Bukti transaksi Circle

`getTransaction` mengonfirmasi `SUCCESS` untuk seluruh transaksi di bawah. Pada pemeriksaan awal, `getEvents` dari ledger deployment mengembalikan delapan event Rowtop; topik, ledger, `txHash`, dan payload cocok dengan hasil Stellar CLI.

| Pinjaman | Event | Ledger | Status · sisa µg | Tx hash |
| --- | --- | ---: | --- | --- |
| 1 | `proposed` | 6281264 | `Proposed` · 5.000.000 | `cfaaaf2c6d6afdbfceeca138404c6b044eb90c0ed4cece723e1d520182f954f8` |
| 1 | `accepted` | 6281266 | `Accepted` · 5.000.000 | `f6cd57ad12f4f61473eb40a4a3b1b20f594de41d4074342e883cd45523b02df3` |
| 1 | `funded` | 6281269 | `Active` · 5.000.000 | `39a3a8a776abaa0eccb0826d9df1cf5ced97fe085dc4c7156ac0ea89217ff040` |
| 1 | `repaid` | 6281273 | `Active` · 4.157.092 | `31349939b9fffa46c245f37ea049b55bba6025c94f21b60bd3cef974646a8ce5` |
| 1 | `forgiven` | 6281277 | `Repaid` · 0 | `c6b855d737001a0ce0169f6dcd68f0a7d8bd82cf07bb551c77eeab5bee66d108` |
| 2 | `proposed` | 6281280 | `Proposed` · 10.000 | `8a8fe00302174a51453b9da9f99d8f554792e56e6d5af481ff14bac20bcad641` |
| 2 | `accepted` | 6281282 | `Accepted` · 10.000 | `c220c7be5e413e2aa4c76f97a7c3d7b2482d2aae3ed74746597fe760d10b857c` |
| 2 | `cancelled` | 6281284 | `Cancelled` · 10.000 (audit) | `c6efd24fdfda7032ddd76217145681f74dd9cc98c71c5f0c040ebc9932900605` |

Pencairan 5 g mentransfer **593.1845453 USDC**. Cicilan **100 USDC** memotong **842.908 µg**, lalu lender mengikhlaskan **4.157.092 µg**. Kedua transfer memakai harga mentah `369002034817566606` dengan 14 desimal (**3690,02034817566606 USD/ozt**); tick `1797429900` berumur 99 detik saat pencairan dan 119 detik saat cicilan. Uji simulasi RPC menolak pencairan ulang (`#14`) dan `min_ug` yang terlalu tinggi (`#23`).

| Tahap | Lender (USDC) | Borrower (USDC) |
| --- | ---: | ---: |
| Sebelum alur | 702 | 0 |
| Setelah pencairan | 108,8154547 | 593.1845453 |
| Setelah cicilan | 208,8154547 | 493,1845453 |
| Setelah pengikhlasan dan pembatalan | 208,8154547 | 493,1845453 |

## Bukti QA browser Task 11 (pinjaman #4 dan #5)

Pengujian browser end-to-end pada 17 Desember 2026 memakai dua dompet passkey baru di origin demo yang sama, Passkey Kit, relayer server-side, dan feed Reflector XAU utama. Seluruh langkah pinjaman dilakukan dari browser tanpa CLI; pengisian USDC testnet ke alamat `C…` adalah persiapan lingkungan uji (transfer SAC dari akun `G…` yang sudah didanai faucet, karena faucet tidak menerima alamat `C…`). `getTransaction` mengonfirmasi `SUCCESS` untuk sepuluh transaksi di bawah dan event yang diindeks cocok dengan hash, ledger, status, sisa µg, nominal USDC, serta metadata harga.

| Pinjaman | Event | Ledger | Status · sisa µg | Tx hash |
| ---: | --- | ---: | --- | --- |
| 4 | `proposed` | 6285002 | `Proposed` · 5.000.000 | `068a932657acca7dfde355163cfaa7c0dadf2bbb72232033a9e2d18a148e1eba` |
| 4 | `accepted` | 6285006 | `Accepted` · 5.000.000 | `5b6fc985b4251c7df83c0bea0278c60595ffa4f43b21795e10543a9f7cbfd827` |
| 4 | `funded` | 6285013 | `Active` · 5.000.000 | `64f93fee76f53c6eac2af3bbdc8bf281d8124f4c8f2b5ca36ed25beca9d1d2c3` |
| 4 | `repaid` | 6285018 | `Active` · 4.157.092 | `03fe56c9b87a1aac19b4dbd3e6eeadf6d976fe42c2b935ffcdd9578fb3567237` |
| 4 | `forgiven` | 6285022 | `Repaid` · 0 | `6dcf7d05aa3644932d10f113a8a43e0166f7e6b1f5b67f8690a86449bb41fb5f` |
| 5 | `proposed` | 6285417 | `Proposed` · 5.000.000 | `37fa1859aa987b10a13c24c7ce7ed1b6abe3cfe0e3b22915794955695d9ec23f` |
| 5 | `accepted` | 6285422 | `Accepted` · 5.000.000 | `292676e8c3fa5006c1b0b4c2c2a50ea98f423b704e77600847230a1cb6624a02` |
| 5 | `funded` | 6285427 | `Active` · 5.000.000 | `a62b973ac34f7097b4fa27c7173fe75de478812c1556457d4a2892c54fa86b49` |
| 5 | `repaid` | 6285433 | `Active` · 4.157.092 | `afb11455b04dc5553f12d51fa70cf931542c4ee913416d82b2a9890bc3a32aed` |
| 5 | `forgiven` | 6285445 | `Repaid` · 0 | `9f02ee0231cdd6a7e446886101ceaf0616e6aeb888b4711fb55c770f274eab94` |

- **Rekonsiliasi #4 (alur utama):** pencairan menarik `5931845453` unit USDC (593.1845453 USDC) pada harga `369002034817566606` / 14 desimal (`3690,02 USD/ozt`), tick `1797448500` (umur 219 detik saat fund, 244 detik saat repay). Cicilan `1000000000` unit (100 USDC) memotong `842908 µg` (0.8429 g) dengan `min_ug` yang ditandatangani `834478 µg`; sisa `4157092 µg` (4.1571 g), status tetap `Active`. Pengikhlasan `4157092 µg` membuat sisa `0`, status `Repaid`, tanpa transfer USDC. Delta saldo lender/borrower saat cicilan masing-masing `+1000000000` dan `-1000000000` unit.
- **Rekonsiliasi #5 (video demo):** nominal dan sisa sama dengan #4; harga memakai tick `1797450600` (umur 189 detik saat fund, 219 detik saat repay). Video publik: [`../demo/rowtop-demo.mp4`](../demo/rowtop-demo.mp4).
- **Onboarding:** pengguna baru membuat dompet passkey (16,73 detik), membuka tautan pinjaman yang sudah dialamatkan, lalu menyetujui dengan passkey; total **57,34 detik** (`2026-12-16T19:17:09.523Z` sampai `2026-12-16T19:18:06.867Z`), di bawah target 2 menit.
- **Uji tepi dan smoke:** pembatalan sebelum fund, cicilan lewat jatuh tempo, kelebihan bayar (hanya menarik nilai pelunasan), peran salah, kegagalan `min_ug` (#23), harga basi (#7), fund ganda (#14), passkey dibatalkan (`WEBAUTHN_CANCELLED`), prompt passkey timeout (`WEBAUTHN_TIMEOUT`), dan transaksi timeout (`CONFIRMATION_TIMEOUT`) diuji di lingkungan mock testnet terpisah; ringkasan ada di README. Smoke mobile 390×844 dan desktop 1440×900 lulus untuk semua halaman publik, ID/EN, 4 desimal gram, pesan galat, dan tanpa overflow horizontal.

## Lingkungan oracle mock QA (bukan deployment demo utama)

Untuk menguji perubahan harga dan kasus tepi tanpa menunggu pasar, QA memakai deployment terpisah yang diberi label jelas di UI dan video: oracle mock `CCOX3MEAI3BZGLQCDNN7AM6CZETAXSUTU4O5HT4YYP2XX4PONPFDLVFZ`, kontrak Rowtop mock `CA6KB3QITDWKQPA43UHZGP4IN4MH4WSOVPP353M3OFDMRHKDDXZKOWFS`, dan token uji `CAZEOAI2VPKYFB6Z7LWCQMUJG46LMLILWKZEW5WG3DRDGIYYXWEI2V36`. Jangan arahkan frontend demo utama ke alamat mock ini.

- Perubahan harga mock dari `369002034817566606` (3690,02 USD/ozt) ke `442802441781079927` (4428,02 USD/ozt) mempertahankan sisa pinjaman uji 5.0000 g, sedangkan ekuivalen USDC berubah dari 593.1845453 menjadi 711.8214543 USDC. Segmen video mock memakai pinjaman uji 1.0000 g: sisa tetap 1.0000 g, nilai USDC berubah dari 118.6369091 menjadi 142.3642909 USDC.
- Harga basi ditolak kontrak dengan `Error(Contract, #7)` dan UI menonaktifkan pencairan. Perubahan harga di antara pratinjau dan tanda tangan membuat `min_ug` gagal (`Error(Contract, #23)`); UI memperbarui pratinjau dan meminta persetujuan ulang. Fund kedua ditolak `Error(Contract, #14)`. Cicilan pinjaman mock #5 setelah `due_ts = 1797450000` sukses pada ledger 6285289 dengan event `repaid` bertimestamp ledger `1797450099` (99 detik setelah jatuh tempo); status tetap `Active` dan sisa `936.144 µg`.

### Uji terpisah: RTMOCK (bukan USDC Circle)

Kontrak Rowtop `CBYKWZ4WCFISAIDX6GVCWFLX62T2WE3VZ2PR53YEAWKUCZ4UAT73E4YA` menggunakan WASM dan Reflector yang sama dengan aset uji `RTMOCK` (`CDXMAK3P5VS34L46N4APTXWR3IXWDGIZD7IXERYZSD2F5BL52YSFX6TF`). Jangan gunakan deployment ini sebagai konfigurasi frontend Circle.

| Tindakan | Ledger | Tx hash |
| --- | ---: | --- |
| Deploy | 6281245 | `d3475e6665086aece3fba971855567c25f55f31750273b323827da05c301830f` |
| Ajukan 5 g | 6281304 | `d0f23e8e1ebb0ac14346d960ebf0ba5cbe7fa32e3f4cb0ebed2079fafe6b0cf8` |
| Setujui | 6281306 | `0e94dc97ccec6f9877d369de096ed4ba91ae9153405e407fb848e207b3e48dd3` |
| Cairkan 593.1845453 RTMOCK | 6281308 | `494fc5ae91a87a7cd25bfd76dee63238e926feb30b8e1e87947393a6e140d433` |
| Bayar dengan batas 1.000 RTMOCK | 6281311 | `90051b903bca18b5e66b136f2ccec8b6392236f5f6f782775ded6dbbf68edda9` |

Pelunasan hanya menarik **593.1845453 RTMOCK**: saldo borrower menjadi 0, lender kembali ke 1.000 RTMOCK, dan pinjaman menjadi `Repaid` dengan sisa 0 µg. Harga basi, aktor yang salah, dan rollback transfer diuji dengan fixture lokal yang dapat mengontrol kondisi tersebut.

## Deploy ulang dan jalankan smoke test

Jalankan [build dari root](../README.md#build-dan-test-kontrak). Siapkan alias `lender` dan `borrower` untuk dua identitas testnet berbeda, danai keduanya lewat Friendbot, buat trustline Circle pada keduanya, lalu isi saldo USDC lender. Untuk skenario 5 g, saldo harus mencukupi `MAX_AMOUNT` dalam unit terkecil USDC. Periksa kesegaran tick Reflector terhadap waktu ledger dan jalankan pada jendela harga segar.

```sh
ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
ORACLE=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W
USDC=$(stellar contract id asset --network testnet --asset "USDC:$ISSUER")
LENDER=$(stellar keys address lender)
BORROWER=$(stellar keys address borrower)
WASM=target/wasm32v1-none/release/rowtop_contract.wasm

stellar tx new change-trust --network testnet --source lender --line "USDC:$ISSUER"
stellar tx new change-trust --network testnet --source borrower --line "USDC:$ISSUER"
ROWTOP_ID=$(stellar contract deploy --network testnet --source lender --wasm "$WASM" \
  -- --oracle "$ORACLE" --token "$USDC" --max-age 900)
```

Jalankan contoh berikut dari shell yang sama, dengan `jq` tersedia. `MAX_AMOUNT` dan batas slippage harus sesuai jumlah yang disetujui lender dan borrower; angka di bawah mengikuti uji di atas.

```sh
invoke() {
  actor=$1
  send=$2
  shift 2
  stellar contract invoke --network testnet --id "$ROWTOP_ID" \
    --source "$actor" --send "$send" -- "$@"
}

DUE_TS=$(($(date +%s) + 86400))
MAX_AMOUNT=7000000000
LOAN_ID=$(invoke lender yes propose --lender "$LENDER" --borrower "$BORROWER" \
  --principal-ug 5000000 --due-ts "$DUE_TS")
invoke borrower yes accept --loan-id "$LOAN_ID"
invoke lender no quote --amount 1000000000
invoke lender yes fund --loan-id "$LOAN_ID" --max-amount "$MAX_AMOUNT"
ESTIMATE=$(invoke borrower no repay --loan-id "$LOAN_ID" --amount 1000000000 --min-ug 0 | jq -er 'tonumber')
MIN_UG=$((ESTIMATE * 99 / 100))
invoke borrower yes repay --loan-id "$LOAN_ID" --amount 1000000000 --min-ug "$MIN_UG"
REMAINING=$(invoke lender no get_loan --loan-id "$LOAN_ID" | jq -er '.remaining_ug')
invoke lender yes forgive --loan-id "$LOAN_ID" --ug "$REMAINING"
invoke lender no get_loan --loan-id "$LOAN_ID"

CANCEL_ID=$(invoke lender yes propose --lender "$LENDER" --borrower "$BORROWER" \
  --principal-ug 10000 --due-ts "$DUE_TS")
invoke borrower yes accept --loan-id "$CANCEL_ID"
invoke lender yes cancel --loan-id "$CANCEL_ID"
invoke lender no get_loan --loan-id "$CANCEL_ID"

for address in "$LENDER" "$BORROWER"; do
  stellar contract invoke --network testnet --id "$USDC" --source "$LENDER" \
    --send no -- balance --id "$address"
done
```

## Handoff ABI, simulasi, dan riwayat RPC

Contoh berikut menargetkan deployment yang diverifikasi. `get_loan` menghasilkan envelope tanpa tanda tangan; untuk mutasi, pertahankan footprint dan entri otorisasi dari `simulateTransaction`. Pakai `bigint` untuk nilai `i128`/`u64` dan periksa status hasil pengiriman sebelum menampilkan pembayaran sebagai sukses.

```sh
ROWTOP_ID=CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD
RPC=https://soroban-testnet.stellar.org
SOURCE=GDSSNRGHWXT4ENWUOXK2GT7RXPECOCB2EXA6IK4JX23PQ5DEQNGN4LWX

stellar contract info interface --network testnet --contract-id "$ROWTOP_ID"
stellar contract invoke --network testnet --id "$ROWTOP_ID" --source "$SOURCE" \
  --build-only -- get_loan --loan-id 1 > unsigned-get-loan.xdr
jq -nc --rawfile transaction unsigned-get-loan.xdr \
  '{jsonrpc:"2.0",id:1,method:"simulateTransaction",params:{transaction:($transaction|rtrimstr("\n"))}}' |
  curl -fsS "$RPC" -H 'Content-Type: application/json' --data-binary @-

stellar events --network testnet --start-ledger 6281232 --count 30 \
  --type contract --id "$ROWTOP_ID" --output json
jq -nc --arg id "$ROWTOP_ID" \
  '{jsonrpc:"2.0",id:1,method:"getEvents",params:{startLedger:6281232,filters:[{type:"contract",contractIds:[$id]}],pagination:{limit:30}}}' |
  curl -fsS "$RPC" -H 'Content-Type: application/json' --data-binary @-
```

Untuk decoder, gunakan ABI yang sama dengan deploy dan baca `txHash` dari `getEvents`. Simpan event beserta ID/cursor-nya sebelum keluar dari jendela retensi RPC; bila ledger awal sudah lebih lama dari `oldestLedger`, lanjutkan dari salinan indeks/arsip yang tersedia. Verifikasi akses RPC ini dilakukan ketika ledger deployment masih berada dalam jendela retensi.

## Verifikasi TTL dan pemulihan

`stellar contract extend` memperpanjang TTL `LastLoanId` dari ledger `9391631` dan `Loan(1)` dari `9391663` menjadi `9391702`. Transaksi `9efc01e6e86377838b4e7a5894307c02f9cea79bc4f07f63d226a5d82550aa48` sukses pada ledger `6281303`. Perintah dan encoding kunci ada di [prosedur TTL](../README.md#pemeliharaan-ttl-di-testnet).

Pemulihan arsip diuji lokal menggunakan salinan entri deployment yang diambil dari RPC: instance, kode WASM, `LastLoanId`, dan `Loan(1)`. Simulasi `RestoreFootprint` mengabaikan entri aktif dan menghasilkan footprint keempat entri setelah ledger fixture dimajukan melewati TTL-nya. Setelah TTL hasil restore diterapkan ke snapshot lokal, pinjaman 1 tetap `Repaid` dengan sisa 0 µg, dan pengajuan berikutnya mendapat ID 3. Tidak ada transaksi restore atas arsip di testnet karena entri deployment masih aktif.
