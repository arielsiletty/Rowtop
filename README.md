# Rowtop

Rowtop mencatat pinjaman pribadi dalam gram emas dan menggunakan USDC di Stellar testnet. Saat ini repositori berisi fondasi kontrak Soroban; alur pinjaman belum diimplementasikan.

## Build dan test kontrak

Gunakan [rustup](https://rustup.rs/) dan [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) `30.1.0`. `rust-toolchain.toml` menetapkan Rust `1.100.1`, target `wasm32v1-none`, dan komponen lint. Jalankan dari root:

```sh
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
stellar contract build --locked --optimize=false
```

WASM dibangun di `target/wasm32v1-none/release/rowtop_contract.wasm`. Fixture SEP-40 hanya dikompilasi untuk tes lokal.

## ABI konfigurasi dan estimasi

| Fungsi | Input dan hasil |
| --- | --- |
| `__constructor` | `oracle: Address`, `token: Address`, `max_age: Option<u64>`. Berjalan saat deployment. `None` memakai **900 detik**; `Some(0)` ditolak. Oracle harus berupa kontrak Wasm yang sudah terpasang dan token harus berupa kontrak terpasang dengan `decimals() = 7`. Alamat harus berbeda satu sama lain dan dari alamat Rowtop. Konfigurasi tersimpan di instance kontrak. Gunakan alamat Reflector dan USDC Circle testnet di bawah. |
| `quote` | `amount: i128` dalam unit terkecil USDC (`1 USDC = 10.000.000` unit), mengembalikan `i128` dalam mikrogram (`1 g = 1.000.000 µg`), dibulatkan ke bawah. Nol diperbolehkan untuk estimasi. Fungsi ini tidak menulis storage dan tidak memerlukan otorisasi. |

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
| 9 | `Overflow` | Perhitungan tidak muat dalam `i128` terperiksa. |

Saat deployment gagal di constructor, Soroban membungkus error kontrak sebagai error host. Lihat diagnostik simulasi CLI/RPC untuk kode asalnya.

**Metadata harga untuk frontend:** gunakan simulasi RPC `quote` sebagai sumber nilai µg, lalu simulasikan `lastprice(Other("XAU"))` dan `decimals()` pada alamat oracle dari konfigurasi deployment. Gunakan RPC yang sama dan tampilkan metadata hanya jika ketiga respons simulasi berhasil dan `latestLedger` sama. Ambil waktu tutup ledger tersebut lewat `getLedgers` untuk menampilkan umur harga. Jika ledger berbeda, ulangi ketiga simulasi; jangan pasangkan hasil dari ledger berbeda. Gunakan angka integer (misalnya `bigint` di TypeScript) untuk memformat `price` dengan skala `decimals`, tanpa menghitung ulang µg di frontend. Segarkan estimasi sebelum tanda tangan; snapshot simulasi bisa berubah sebelum transaksi masuk ledger.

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
