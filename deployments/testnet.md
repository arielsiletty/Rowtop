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

`getTransaction` mengonfirmasi `SUCCESS` untuk seluruh transaksi di bawah. `getEvents` dari ledger deployment mengembalikan delapan event Rowtop; topik, ledger, `txHash`, dan payload cocok dengan hasil Stellar CLI.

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

Pencairan 5 g mentransfer **593,1845453 USDC**. Cicilan **100 USDC** memotong **842.908 µg**, lalu lender mengikhlaskan **4.157.092 µg**. Kedua transfer memakai harga mentah `369002034817566606` dengan 14 desimal (**3690,02034817566606 USD/ozt**); tick `1797429900` berumur 99 detik saat pencairan dan 119 detik saat cicilan. Uji simulasi RPC menolak pencairan ulang (`#14`) dan `min_ug` yang terlalu tinggi (`#23`).

| Tahap | Lender (USDC) | Borrower (USDC) |
| --- | ---: | ---: |
| Sebelum alur | 702 | 0 |
| Setelah pencairan | 108,8154547 | 593,1845453 |
| Setelah cicilan | 208,8154547 | 493,1845453 |
| Setelah pengikhlasan dan pembatalan | 208,8154547 | 493,1845453 |

### Uji terpisah: RTMOCK (bukan USDC Circle)

Kontrak Rowtop `CBYKWZ4WCFISAIDX6GVCWFLX62T2WE3VZ2PR53YEAWKUCZ4UAT73E4YA` menggunakan WASM dan Reflector yang sama dengan aset uji `RTMOCK` (`CDXMAK3P5VS34L46N4APTXWR3IXWDGIZD7IXERYZSD2F5BL52YSFX6TF`). Jangan gunakan deployment ini sebagai konfigurasi frontend Circle.

| Tindakan | Ledger | Tx hash |
| --- | ---: | --- |
| Deploy | 6281245 | `d3475e6665086aece3fba971855567c25f55f31750273b323827da05c301830f` |
| Ajukan 5 g | 6281304 | `d0f23e8e1ebb0ac14346d960ebf0ba5cbe7fa32e3f4cb0ebed2079fafe6b0cf8` |
| Setujui | 6281306 | `0e94dc97ccec6f9877d369de096ed4ba91ae9153405e407fb848e207b3e48dd3` |
| Cairkan 593,1845453 RTMOCK | 6281308 | `494fc5ae91a87a7cd25bfd76dee63238e926feb30b8e1e87947393a6e140d433` |
| Bayar dengan batas 1.000 RTMOCK | 6281311 | `90051b903bca18b5e66b136f2ccec8b6392236f5f6f782775ded6dbbf68edda9` |

Pelunasan hanya menarik **593,1845453 RTMOCK**: saldo borrower menjadi 0, lender kembali ke 1.000 RTMOCK, dan pinjaman menjadi `Repaid` dengan sisa 0 µg. Harga basi, aktor yang salah, dan rollback transfer diuji dengan fixture lokal yang dapat mengontrol kondisi tersebut.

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
