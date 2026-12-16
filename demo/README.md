# Video demo Rowtop

File: [`rowtop-demo.mp4`](rowtop-demo.mp4)

- Durasi: **2:07** (127,64 detik), 1440×900, H.264, 25 fps, tanpa audio; setiap langkah memiliki takarir berbahasa Indonesia di bagian atas layar.
- Rekaman: Kamis, 17 Desember 2026 pukul 04.50–04.54 WIT (16 Desember 2026 19.50–19.54 UTC), pada jendela feed segar Reflector XAU di hari kerja.
- Deployment: kontrak Rowtop utama `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD`, oracle Reflector `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` (`max_age = 900` detik), USDC Circle testnet `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` — alamat lengkap dan data publik ada di [`../deployments/testnet.md`](../deployments/testnet.md).
- Harga saat rekaman: `3690,02 USD/ozt` (harga mentah `369002034817566606`, 14 desimal, tick `1797450600`; umur 189 detik saat pencairan dan 219 detik saat cicilan). Harga feed nyata dapat berbeda saat dijalankan ulang.

## Alur dalam video

| Waktu | Adegan |
| --- | --- |
| 00:00 | Masalah daya beli: nilai tabungan tergerus inflasi; utang dicatat dalam gram emas dan dicicil dengan USDC testnet. |
| 00:05 | Lender mengajukan 5 g ke alamat passkey borrower; estimasi USDC memakai harga XAU segar Reflector. |
| 00:30 | Borrower membuka tautan pinjaman, membaca kesepakatan, lalu menyetujui dengan passkey. |
| 00:40 | Lender mencairkan 5 g: 593.1845453 USDC testnet berpindah, status menjadi Aktif, sisa tetap 5.0000 g. |
| 01:00 | Borrower mencicil 100 USDC: pratinjau menampilkan `min_ug`, gram terpotong 0.8429 g, sisa 4.1571 g; bukti cocok dengan event `repaid` yang terindeks. |
| 01:30 | Simulasi harga di lingkungan **oracle mock berlabel** (badge dan takarir): sisa gram tetap, ekuivalen USDC berubah. |
| 01:50 | Lender mengikhlaskan sisa 4.1571 g tanpa transfer USDC; status menjadi Lunas. |
| 02:00 | Riwayat lima event on-chain dengan hash dan tautan explorer testnet. |

## Bukti pinjaman #5 (pinjaman yang direkam)

Seluruh langkah pinjaman dilakukan dari browser tanpa CLI dengan dua dompet passkey baru di origin demo yang sama. Pengisian USDC testnet ke alamat `C…` adalah persiapan lingkungan uji (transfer SAC dari akun `G…` yang sudah didanai Circle Faucet, karena faucet tidak menerima alamat `C…`), bukan bagian alur pengguna.

| Event | Ledger | Tx hash | Status · sisa |
| --- | ---: | --- | --- |
| `proposed` | 6285417 | `37fa1859aa987b10a13c24c7ce7ed1b6abe3cfe0e3b22915794955695d9ec23f` | `Proposed` · 5.000.000 µg |
| `accepted` | 6285422 | `292676e8c3fa5006c1b0b4c2c2a50ea98f423b704e77600847230a1cb6624a02` | `Accepted` · 5.000.000 µg |
| `funded` | 6285427 | `a62b973ac34f7097b4fa27c7173fe75de478812c1556457d4a2892c54fa86b49` | `Active` · 5.000.000 µg; 593.1845453 USDC |
| `repaid` | 6285433 | `afb11455b04dc5553f12d51fa70cf931542c4ee913416d82b2a9890bc3a32aed` | `Active` · 4.157.092 µg; 100 USDC, `ug_paid = 842.908` |
| `forgiven` | 6285445 | `9f02ee0231cdd6a7e446886101ceaf0616e6aeb888b4711fb55c770f274eab94` | `Repaid` · 0 µg; 4.157.092 µg diikhlaskan, tanpa transfer USDC |

Semua transaksi di atas dikonfirmasi `SUCCESS` lewat `getTransaction` Soroban RPC. Event `funded` dan `repaid` memuat harga `369002034817566606` dengan `price_decimals = 14` dan `price_ts = 1797450600`.

## Segmen simulasi harga berlabel

Segmen 01:30–01:47 memakai **lingkungan oracle mock terpisah**, bukan Reflector dan bukan deployment demo utama: oracle mock `CCOX3MEAI3BZGLQCDNN7AM6CZETAXSUTU4O5HT4YYP2XX4PONPFDLVFZ` dan Rowtop mock `CA6KB3QITDWKQPA43UHZGP4IN4MH4WSOVPP353M3OFDMRHKDDXZKOWFS`. Badge `SIMULASI HARGA · ORACLE MOCK (bukan Reflector / deployment demo utama)` tampil selama segmen. Pinjaman uji 1.0000 g mempertahankan sisa gram **1.0000 g**, sedangkan ekuivalen USDC berubah dari **118.6369091** menjadi **142.3642909 USDC** saat harga oracle mock diubah.

Bukti QA lengkap (alur utama pinjaman #4, timing onboarding 57,34 detik, kasus tepi, smoke mobile/desktop, dan batasan) ada di [`../README.md`](../README.md) dan [`../deployments/testnet.md`](../deployments/testnet.md).
