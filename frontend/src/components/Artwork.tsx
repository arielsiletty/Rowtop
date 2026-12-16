import React from "react";

/** Original Rowtop artwork: gram ledger, coins and passkey motif. */
export function HeroArt() {
  return (
    <svg
      className="hero-svg"
      viewBox="0 0 1180 430"
      role="img"
      aria-label="Ilustrasi buku catatan pinjaman gram emas, tumpukan koin, dan passkey"
    >
      <defs>
        <linearGradient id="rt-coin" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f45b69" />
          <stop offset="100%" stopColor="#a82b3f" />
        </linearGradient>
        <linearGradient id="rt-paper" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fffdf7" />
          <stop offset="100%" stopColor="#e8e0cf" />
        </linearGradient>
        <filter id="rt-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#20221f" floodOpacity="0.14" />
        </filter>
      </defs>

      <ellipse cx="590" cy="388" rx="440" ry="26" fill="#20221f" opacity="0.08" />
      <path
        d="M70 290C170 160 260 340 380 232C480 143 530 82 650 106C770 130 780 260 908 214C1010 178 1080 140 1125 122"
        fill="none"
        stroke="#f45b69"
        strokeWidth="6"
        strokeLinecap="round"
        opacity="0.35"
      />

      <g filter="url(#rt-shadow)" transform="translate(430 48) rotate(-4)">
        <rect x="0" y="0" width="320" height="318" rx="22" fill="url(#rt-paper)" stroke="#20221f" strokeWidth="3" />
        <rect x="22" y="22" width="276" height="44" rx="8" fill="#20221f" />
        <text x="42" y="52" fill="#f8f8f2" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="18" letterSpacing="1.5">
          CATATAN GRAM
        </text>
        <line x1="28" y1="100" x2="292" y2="100" stroke="#ded6c7" strokeWidth="2" />
        <text x="28" y="132" fill="#575247" fontFamily="Arial, sans-serif" fontSize="14" fontWeight="700">
          PINJAMAN #01 · AKTIF
        </text>
        <text x="28" y="190" fill="#20221f" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="58" letterSpacing="-2.5">
          5,000 g
        </text>
        <rect x="28" y="216" width="188" height="40" rx="9" fill="#f1ebdd" stroke="#ded6c7" />
        <text x="44" y="242" fill="#20221f" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="17">
          Cicil 100 USDC
        </text>
        <rect x="28" y="270" width="264" height="12" rx="6" fill="#e3dbca" />
        <rect x="28" y="270" width="168" height="12" rx="6" fill="#f45b69" />
        <circle cx="264" cy="262" r="17" fill="#f45b69" />
        <path d="M256 262h16m-6-6 6 6-6 6" fill="none" stroke="#20221f" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      <g filter="url(#rt-shadow)" transform="translate(70 188)">
        <ellipse cx="98" cy="132" rx="98" ry="26" fill="#20221f" opacity="0.14" />
        <g>
          <ellipse cx="98" cy="116" rx="88" ry="26" fill="#a82b3f" />
          <rect x="10" y="90" width="176" height="26" fill="#a82b3f" />
          <ellipse cx="98" cy="90" rx="88" ry="26" fill="url(#rt-coin)" stroke="#20221f" strokeWidth="2" />
          <text x="98" y="99" textAnchor="middle" fill="#20221f" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="25">
            g
          </text>
        </g>
        <g transform="translate(8 -38)">
          <ellipse cx="98" cy="116" rx="88" ry="26" fill="#a82b3f" />
          <rect x="10" y="90" width="176" height="26" fill="#a82b3f" />
          <ellipse cx="98" cy="90" rx="88" ry="26" fill="url(#rt-coin)" stroke="#20221f" strokeWidth="2" />
          <text x="98" y="99" textAnchor="middle" fill="#20221f" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="25">
            g
          </text>
        </g>
        <g transform="translate(18 -76)">
          <ellipse cx="98" cy="116" rx="88" ry="26" fill="#a82b3f" />
          <rect x="10" y="90" width="176" height="26" fill="#a82b3f" />
          <ellipse cx="98" cy="90" rx="88" ry="26" fill="url(#rt-coin)" stroke="#20221f" strokeWidth="2" />
          <text x="98" y="99" textAnchor="middle" fill="#20221f" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="25">
            g
          </text>
        </g>
      </g>

      <g filter="url(#rt-shadow)" transform="translate(866 108)">
        <rect x="0" y="0" width="242" height="238" rx="26" fill="#20221f" />
        <circle cx="121" cy="96" r="52" fill="#f45b69" />
        <path
          d="M96 103c0-18 11-31 25-31s25 13 25 31M103 106c0-13 8-23 18-23s18 10 18 23M110 109c0-8 5-14 11-14s11 6 11 14"
          fill="none"
          stroke="#20221f"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="121" cy="115" r="4" fill="#20221f" />
        <text x="121" y="180" textAnchor="middle" fill="#f8f8f2" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="20" letterSpacing="-0.5">
          passkey
        </text>
        <text x="121" y="204" textAnchor="middle" fill="#f8bac1" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="13">
          tanpa seed phrase
        </text>
      </g>

      <g transform="translate(792 308) rotate(7)" filter="url(#rt-shadow)">
        <rect x="0" y="0" width="206" height="62" rx="14" fill="#f45b69" stroke="#20221f" strokeWidth="2.5" />
        <circle cx="32" cy="31" r="15" fill="#f8f8f2" />
        <path d="M25 31l5 5 9-10" fill="none" stroke="#20221f" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <text x="58" y="28" fill="#20221f" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="14">
          SUCCESS
        </text>
        <text x="58" y="45" fill="#20221f" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11">
          dikonfirmasi RPC
        </text>
      </g>

      <g transform="translate(20 40)">
        <rect x="0" y="0" width="182" height="58" rx="14" fill="#f8f8f2" stroke="#ded6c7" />
        <circle cx="28" cy="29" r="12" fill="#f1ebdd" stroke="#20221f" strokeWidth="2" />
        <text x="48" y="26" fill="#575247" fontFamily="Arial, sans-serif" fontSize="11" fontWeight="700">
          RELAYER TESTNET
        </text>
        <text x="48" y="43" fill="#20221f" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="14">
          biaya 0 XLM
        </text>
      </g>
    </svg>
  );
}

export function PasskeyFeatureArt() {
  return (
    <svg className="feature-svg" viewBox="0 0 600 360" role="img" aria-label="Ilustrasi perangkat dengan passkey dan metadata publik">
      <rect width="600" height="360" fill="#f1ebdd" />
      <circle cx="500" cy="62" r="96" fill="#f45b69" opacity="0.22" />
      <rect x="180" y="28" width="240" height="322" rx="32" fill="#20221f" />
      <rect x="196" y="54" width="208" height="246" rx="18" fill="#f8f8f2" />
      <circle cx="300" cy="138" r="44" fill="#f45b69" />
      <path d="M280 144c0-15 9-26 20-26s20 11 20 26M286 146c0-11 6-19 14-19s14 8 14 19M293 149c0-7 3-12 7-12s7 5 7 12" fill="none" stroke="#20221f" strokeWidth="3.5" strokeLinecap="round" />
      <text x="300" y="216" textAnchor="middle" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="18" fill="#20221f">
        passkey
      </text>
      <text x="300" y="242" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="12" fill="#575247">
        WebAuthn · origin terikat
      </text>
      <rect x="218" y="264" width="164" height="20" rx="10" fill="#e3dbca" />
      <rect x="218" y="264" width="106" height="20" rx="10" fill="#f45b69" />
      <g transform="translate(38 178)">
        <rect width="128" height="88" rx="16" fill="#f8f8f2" stroke="#ded6c7" />
        <text x="18" y="30" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#575247">METADATA PUBLIK</text>
        <text x="18" y="50" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="14" fill="#20221f">C… dompet</text>
        <text x="18" y="70" fontFamily="Arial, sans-serif" fontSize="11" fill="#575247">hash · waktu · status</text>
      </g>
      <g transform="translate(434 218)">
        <rect width="128" height="88" rx="16" fill="#20221f" />
        <text x="18" y="30" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#f8bac1">KREDENSIAL PRIVAT</text>
        <text x="18" y="52" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="14" fill="#f8f8f2">tetap di</text>
        <text x="18" y="70" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="14" fill="#f8f8f2">perangkat</text>
      </g>
    </svg>
  );
}

export function RelayFeatureArt() {
  return (
    <svg className="feature-svg" viewBox="0 0 600 360" role="img" aria-label="Ilustrasi simulasi Soroban, tanda tangan passkey, dan pengiriman relayer">
      <rect width="600" height="360" fill="#f1ebdd" />
      <g transform="translate(28 76)">
        <rect width="150" height="96" rx="16" fill="#f8f8f2" stroke="#ded6c7" />
        <text x="18" y="32" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#575247">01 · SIMULASI</text>
        <text x="18" y="56" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="16" fill="#20221f">Soroban RPC</text>
        <rect x="18" y="68" width="76" height="8" rx="4" fill="#f45b69" />
      </g>
      <path d="M184 124h42m-8-7 8 7-8 7" fill="none" stroke="#20221f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(232 76)">
        <rect width="150" height="96" rx="16" fill="#20221f" />
        <text x="18" y="32" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#f8bac1">02 · TANDA TANGAN</text>
        <text x="18" y="56" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="16" fill="#f8f8f2">Passkey</text>
        <rect x="18" y="68" width="76" height="8" rx="4" fill="#f45b69" />
      </g>
      <path d="M388 124h42m-8-7 8 7-8 7" fill="none" stroke="#20221f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(436 76)">
        <rect width="138" height="96" rx="16" fill="#f8f8f2" stroke="#ded6c7" />
        <text x="16" y="32" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#575247">03 · RELAYER</text>
        <text x="16" y="56" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="16" fill="#20221f">Server</text>
        <rect x="16" y="68" width="76" height="8" rx="4" fill="#f45b69" />
      </g>
      <g transform="translate(150 224)">
        <rect width="300" height="82" rx="18" fill="#f45b69" stroke="#20221f" strokeWidth="2.5" />
        <text x="24" y="34" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="12" fill="#20221f">API KEY HANYA DI ENV SERVER</text>
        <text x="24" y="58" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="17" fill="#20221f">browser → /api/relay → Channels</text>
      </g>
      <circle cx="62" cy="54" r="22" fill="#f45b69" />
      <circle cx="538" cy="310" r="30" fill="#20221f" opacity="0.08" />
    </svg>
  );
}

export function RpcFeatureArt() {
  return (
    <svg className="feature-svg" viewBox="0 0 600 360" role="img" aria-label="Ilustrasi status transaksi yang dipastikan lewat RPC">
      <rect width="600" height="360" fill="#f1ebdd" />
      <g transform="translate(54 44)">
        <rect width="492" height="272" rx="22" fill="#f8f8f2" stroke="#ded6c7" strokeWidth="2" />
        <rect x="24" y="24" width="444" height="46" rx="10" fill="#20221f" />
        <text x="44" y="53" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="15" fill="#f8f8f2">STATUS TRANSAKSI</text>
        <circle cx="442" cy="47" r="7" fill="#f45b69" />
        <g transform="translate(26 94)">
          <rect width="440" height="46" rx="10" fill="#e8f3e6" stroke="#b8d5b0" />
          <circle cx="28" cy="23" r="10" fill="#2f7d3b" />
          <path d="M23 23l4 4 7-8" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <text x="50" y="28" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="15" fill="#20221f">Berhasil — SUCCESS di Soroban RPC</text>
        </g>
        <g transform="translate(26 150)">
          <rect width="440" height="46" rx="10" fill="#f5e6e8" stroke="#e3bcc2" />
          <circle cx="28" cy="23" r="10" fill="#a82b3f" />
          <path d="M24 19l8 8m0-8-8 8" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
          <text x="50" y="28" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="15" fill="#20221f">Ditolak — prompt passkey ditutup</text>
        </g>
        <g transform="translate(26 206)">
          <rect width="440" height="46" rx="10" fill="#f6eedf" stroke="#e2d2ae" />
          <circle cx="28" cy="23" r="10" fill="#b68525" />
          <text x="23" y="28" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="12" fill="#fff">?</text>
          <text x="50" y="28" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="15" fill="#20221f">Belum pasti — jangan kirim ulang otomatis</text>
        </g>
      </g>
    </svg>
  );
}

export function ClosingArt() {
  return (
    <svg className="closing-svg" viewBox="0 0 560 330" role="img" aria-label="Ilustrasi dompet passkey Rowtop">
      <circle cx="280" cy="170" r="148" fill="#f45b69" opacity="0.16" />
      <g transform="translate(140 46)" filter="url(#rt-shadow)">
        <rect width="280" height="240" rx="30" fill="#20221f" />
        <rect x="24" y="30" width="232" height="54" rx="12" fill="#f45b69" />
        <text x="42" y="64" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="21" fill="#20221f">rowtop wallet</text>
        <text x="28" y="126" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="12" fill="#f8bac1">ALAMAT PUBLIK</text>
        <text x="28" y="152" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="20" fill="#f8f8f2">CDKW…FULD</text>
        <rect x="28" y="176" width="224" height="38" rx="10" fill="#33362f" />
        <circle cx="50" cy="195" r="8" fill="#f45b69" />
        <text x="68" y="200" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="13" fill="#f8f8f2">Passkey aktif · testnet</text>
      </g>
      <g transform="translate(76 206)" filter="url(#rt-shadow)">
        <rect width="166" height="82" rx="16" fill="#f8f8f2" stroke="#ded6c7" />
        <text x="18" y="30" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#575247">USDC TESTNET</text>
        <text x="18" y="58" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="24" fill="#20221f">0.01</text>
      </g>
      <g transform="translate(352 224)" filter="url(#rt-shadow)">
        <rect width="156" height="74" rx="16" fill="#20221f" />
        <text x="18" y="30" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#f8bac1">STATUS</text>
        <text x="18" y="54" fontFamily="Poppins, Arial, sans-serif" fontWeight="800" fontSize="18" fill="#f8f8f2">Terkonfirmasi</text>
      </g>
    </svg>
  );
}
