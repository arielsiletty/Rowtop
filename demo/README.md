# Rowtop demo videos

**Live app:** <https://rowtop-production.up.railway.app>

[![Watch the Rowtop English explainer on YouTube](rowtop-demo-en-thumbnail.jpg)](https://youtu.be/yvSpAGlCxII)

**[▶ Watch the English explainer and product walkthrough on YouTube](https://youtu.be/yvSpAGlCxII)**

This directory contains three Rowtop videos:

- [`rowtop-explainer-2min-en.mp4`](rowtop-explainer-2min-en.mp4) — **two-minute English explainer (2:00.0)**, SaaS-style EffectCraft scenes with English voiceover and burned-in English subtitles, plus sidecar captions [`rowtop-explainer-2min-en.srt`](rowtop-explainer-2min-en.srt).
- [Watch the English explainer on YouTube](https://youtu.be/yvSpAGlCxII) — **English explainer and product walkthrough (1:03.9)**, with English voiceover, burned-in English subtitles, and sidecar captions [`rowtop-demo-en.srt`](rowtop-demo-en.srt). Local file: [`rowtop-demo-en.mp4`](rowtop-demo-en.mp4).
- [`rowtop-demo.mp4`](rowtop-demo.mp4) — legacy **Indonesian-captioned** end-to-end walkthrough (2:07), retained for reference.

All contract addresses and public transaction evidence are in [`../deployments/testnet.md`](../deployments/testnet.md).

## Two-minute English explainer

File: [`rowtop-explainer-2min-en.mp4`](rowtop-explainer-2min-en.mp4) · SRT captions: [`rowtop-explainer-2min-en.srt`](rowtop-explainer-2min-en.srt) · ASS burn-in styling: [`rowtop-explainer-2min-en.ass`](rowtop-explainer-2min-en.ass) · EffectCraft project: [`effectcraft/rowtop-explainer-2min.ecproj`](effectcraft/rowtop-explainer-2min.ecproj) · screenshot crops: [`effectcraft/assets-2min/`](effectcraft/assets-2min/)

- **Duration / format:** exactly **2:00.0** (120.0 seconds), 1920×1080, 30 fps, H.264 (CRF 18, `+faststart`), AAC stereo 48 kHz. SHA-256 `60e417b4bcb83989ed2888dbb6305b6992009c2b7a6354003dc1a3b9bb0b3bd1`.
- **Style:** clean SaaS explainer — plain `#f8f8f2` background, brand ink `#20221f` and coral `#f45b69`/`#a82b3f`, Inter type, one message per scene (headline ≤ 8 words), and only gentle fade, slide, and slow zoom motion. No 3D, glitch, or particles.
- **Motion graphics:** nine EffectCraft compositions in one editable project (`OpeningProblem`, `DailyProblem`, `MeetRowtop`, `F1Grams`, `F2Passkey`, `F3Lifecycle`, `F4History`, `HowItWorksSteps`, `OutroCTA`), each rendered at 1920×1080 / 30 fps and joined with 0.5 s crossfades via FFmpeg.
- **Screenshots:** recaptured from the live English UI at <https://rowtop-production.up.railway.app> (1920×1080, English locale) on 18 December 2026 and cropped to the relevant detail (current gold price, wallet card, Loan #5 summary, and Funded/Repayment events). The Feature 01 crop shows the fresh live price `118.0152452 USDC/g` (price age 110 seconds at capture); feed prices change over time.
- **Audio:** English voiceover generated with Fish Audio (`Japan Fluttershy`, `100ce8f2105e4f39953337433bedf4c1`, `s3-pro`, English), nine scene segments (~247 words total script) fitted to their scenes with per-segment `atempo`/`loudnorm` and mixed at 48 kHz stereo (mean −16.8 dB, peak −4.4 dB). The first generated segment was verified by transcription before generating the rest.
- **Captions:** 30 single-line English cues burned into the video, with matching SRT sidecar and ASS styling.

| Time | Chapter |
| --- | --- |
| 00:00 | Opening question: has inflation quietly eaten your repayment? |
| 00:10 | The everyday problem: fixed amounts lose value over time. |
| 00:25 | Meet Rowtop: logo intro — borrow in grams, repay in USDC. |
| 00:40 | Feature 01: loans written in gold grams (live price screenshot, slow zoom). |
| 00:52 | Feature 02: passkey wallet — no seed phrase (wallet screenshot). |
| 01:05 | Feature 03: full loan lifecycle on-chain (Loan #5 screenshot). |
| 01:17 | Feature 04: every step leaves a record (Funded/Repayment events and hashes). |
| 01:30 | How it works: three simple steps. |
| 01:45 | Outro: debt stays honest in gold; live app call to action (Testnet only). |

## English explainer and product walkthrough

YouTube: [Watch on YouTube](https://youtu.be/yvSpAGlCxII) · File: [`rowtop-demo-en.mp4`](rowtop-demo-en.mp4) · SRT captions: [`rowtop-demo-en.srt`](rowtop-demo-en.srt) · ASS burn-in styling: [`rowtop-demo-en.ass`](rowtop-demo-en.ass) · EffectCraft project: [`effectcraft/rowtop-explainer.aep`](effectcraft/rowtop-explainer.aep)

- **Duration / format:** **1:03.9** (63.9 seconds), 1920×1080, 30 fps, H.264 video, AAC stereo 48 kHz audio, `+faststart`.
- **Audio:** English female voiceover generated with Fish Audio (`Kanna`), mixed at 48 kHz stereo and normalized for speech clarity.
- **Captions:** English subtitles burned into the video, with an editable SRT sidecar and the exact ASS/libass styling used for burn-in.
- **Motion graphics:** three EffectCraft compositions in one editable project (`Intro`, `HowItWorks`, `Outro`), rendered at 1920×1080 / 30 fps and composited with the web capture and voiceover via FFmpeg.
- **Web capture:** 1920×1080, 30 fps headless Chromium/Playwright capture of the local production frontend (`http://localhost:3000`) with the English locale selected, against the primary Stellar testnet deployment.
- **Live price shown:** the new-loan page displayed `118.0152452 USDC/g` (fresh price, age 229 seconds) during recording. Loan #5 keeps its historical on-chain execution price of `3690.02 USD/ozt`. Reflector feed prices change over time.

| Time | Chapter |
| --- | --- |
| 00:00 | EffectCraft intro: "Borrow in grams. Repay in USDC." with a repaid five-gram loan card. |
| 00:07 | How It Works: passkey wallet, gram loan, and testnet USDC settlement. |
| 00:19 | English home page with live gold pricing. |
| 00:25 | English How It Works page. |
| 00:32 | Wallet page: passkey accounts and testnet USDC. |
| 00:36 | Loan #5: completed cycle, remaining debt `0.0000 g`, and five verified on-chain events. |
| 00:49 | New loan form with live price and USDC estimate. |
| 00:53 | Outro: testnet-only disclaimer and repository URL. |

The English video is a narrated product/UI walkthrough of the primary deployment; it does not sign or submit new transactions. The inspected loan #5 is the completed testnet loan detailed below. The legacy video documents the live end-to-end execution.

## Legacy Indonesian-captioned walkthrough

File: [`rowtop-demo.mp4`](rowtop-demo.mp4)

- **Duration:** **2:07** (127.64 seconds), 1440×900, H.264, 25 fps, no audio; each step has an Indonesian caption at the top of the screen.
- **Recorded:** Thursday, 17 December 2026, 04:50–04:54 WIT (16 December 2026, 19:50–19:54 UTC), during a weekday window with a fresh Reflector XAU feed.
- **Deployment:** primary Rowtop contract `CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD`, Reflector oracle `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` (`max_age = 900` seconds), and Circle testnet USDC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Complete addresses and public data are in [`../deployments/testnet.md`](../deployments/testnet.md).
- **Price during recording:** `3690.02 USD/ozt` (raw price `369002034817566606`, 14 decimals, tick `1797450600`; age 189 seconds at funding and 219 seconds at repayment). The live feed price may differ when you run it again.

| Time | Scene |
| --- | --- |
| 00:00 | Purchasing-power problem: savings value erodes with inflation; debt is recorded in grams of gold and repaid with testnet USDC. |
| 00:05 | The lender proposes a 5 g loan to the borrower's passkey address; the USDC estimate uses the fresh Reflector XAU price. |
| 00:30 | The borrower opens the loan link, reads the agreement, and accepts with a passkey. |
| 00:40 | The lender funds 5 g: 593.1845453 testnet USDC moves; status becomes Active and remaining debt stays 5.0000 g. |
| 01:00 | The borrower repays 100 USDC: the preview shows `min_ug`, 0.8429 g cut, and 4.1571 g remaining; the receipt matches the indexed `repaid` event. |
| 01:30 | Price simulation in the labeled **mock oracle environment** (badge and caption): remaining grams stay fixed while the USDC equivalent changes. |
| 01:50 | The lender forgives the remaining 4.1571 g without a USDC transfer; status becomes Repaid. |
| 02:00 | History of five on-chain events with hashes and testnet explorer links. |

## Loan #5 evidence (the loan used in both videos)

All loan steps in the legacy video were performed from the browser without a CLI, using two new passkey wallets on the same demo origin. Loading testnet USDC into the `C…` smart-wallet address is test-environment preparation (a SAC transfer from a Circle Faucet-funded `G…` account, because the faucet does not accept `C…` addresses), not part of the user flow.

| Event | Ledger | Transaction hash | Status · remaining |
| --- | ---: | --- | --- |
| `proposed` | 6285417 | `37fa1859aa987b10a13c24c7ce7ed1b6abe3cfe0e3b22915794955695d9ec23f` | `Proposed` · 5,000,000 µg |
| `accepted` | 6285422 | `292676e8c3fa5006c1b0b4c2c2a50ea98f423b704e77600847230a1cb6624a02` | `Accepted` · 5,000,000 µg |
| `funded` | 6285427 | `a62b973ac34f7097b4fa27c7173fe75de478812c1556457d4a2892c54fa86b49` | `Active` · 5,000,000 µg; 593.1845453 USDC |
| `repaid` | 6285433 | `afb11455b04dc5553f12d51fa70cf931542c4ee913416d82b2a9890bc3a32aed` | `Active` · 4,157,092 µg; 100 USDC, `ug_paid = 842.908` |
| `forgiven` | 6285445 | `9f02ee0231cdd6a7e446886101ceaf0616e6aeb888b4711fb55c770f274eab94` | `Repaid` · 0 µg; 4,157,092 µg forgiven, no USDC transfer |

All transactions above were confirmed `SUCCESS` through Soroban RPC `getTransaction`. The `funded` and `repaid` events carry price `369002034817566606`, `price_decimals = 14`, and `price_ts = 1797450600`.

## Labeled mock-oracle segment

The 01:30–01:47 segment of the legacy video uses a **separate mock oracle environment**, not Reflector and not the primary demo deployment: mock oracle `CCOX3MEAI3BZGLQCDNN7AM6CZETAXSUTU4O5HT4YYP2XX4PONPFDLVFZ` and mock Rowtop contract `CA6KB3QITDWKQPA43UHZGP4IN4MH4WSOVPP353M3OFDMRHKDDXZKOWFS`. The badge `SIMULASI HARGA · ORACLE MOCK (bukan Reflector / deployment demo utama)` is visible throughout the segment. A 1.0000 g test loan keeps a remaining balance of **1.0000 g**, while its USDC equivalent changes from **118.6369091** to **142.3642909 USDC** when the mock oracle price is changed.

Complete QA evidence (primary loan #4, 57.34-second onboarding timing, edge cases, mobile/desktop smoke tests, and limitations) is in [`../README.md`](../README.md) and [`../deployments/testnet.md`](../deployments/testnet.md).
