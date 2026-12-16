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
