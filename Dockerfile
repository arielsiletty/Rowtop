# syntax=docker/dockerfile:1

# Rowtop frontend image. Build context is the repository root so Railway can
# use the checked-in railway.json without a separate monorepo root setting.

FROM oven/bun:1.4.3 AS deps
WORKDIR /app
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile

FROM oven/bun:1.4.3 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY frontend/ ./

# NEXT_PUBLIC_* values are inlined by Next.js at build time. Railway passes
# service variables to Docker builds as build arguments, so declare each one.
ARG NEXT_PUBLIC_APP_ORIGIN
ARG NEXT_PUBLIC_RP_ID
ARG NEXT_PUBLIC_RPC_URL
ARG NEXT_PUBLIC_NETWORK_PASSPHRASE
ARG NEXT_PUBLIC_ROWTOP_CONTRACT_ID
ARG NEXT_PUBLIC_ORACLE_CONTRACT_ID
ARG NEXT_PUBLIC_USDC_CONTRACT_ID
ARG NEXT_PUBLIC_WALLET_WASM_HASH
ARG NEXT_PUBLIC_DEPLOYMENT_LEDGER
ARG NEXT_PUBLIC_REPAY_SLIPPAGE_BPS

ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_ORIGIN="$NEXT_PUBLIC_APP_ORIGIN" \
    NEXT_PUBLIC_RP_ID="$NEXT_PUBLIC_RP_ID" \
    NEXT_PUBLIC_RPC_URL="$NEXT_PUBLIC_RPC_URL" \
    NEXT_PUBLIC_NETWORK_PASSPHRASE="$NEXT_PUBLIC_NETWORK_PASSPHRASE" \
    NEXT_PUBLIC_ROWTOP_CONTRACT_ID="$NEXT_PUBLIC_ROWTOP_CONTRACT_ID" \
    NEXT_PUBLIC_ORACLE_CONTRACT_ID="$NEXT_PUBLIC_ORACLE_CONTRACT_ID" \
    NEXT_PUBLIC_USDC_CONTRACT_ID="$NEXT_PUBLIC_USDC_CONTRACT_ID" \
    NEXT_PUBLIC_WALLET_WASM_HASH="$NEXT_PUBLIC_WALLET_WASM_HASH" \
    NEXT_PUBLIC_DEPLOYMENT_LEDGER="$NEXT_PUBLIC_DEPLOYMENT_LEDGER" \
    NEXT_PUBLIC_REPAY_SLIPPAGE_BPS="$NEXT_PUBLIC_REPAY_SLIPPAGE_BPS"

RUN if [ -z "$NEXT_PUBLIC_APP_ORIGIN" ] || [ -z "$NEXT_PUBLIC_RP_ID" ]; then \
      echo "NEXT_PUBLIC_APP_ORIGIN dan NEXT_PUBLIC_RP_ID wajib diisi saat build" >&2; \
      exit 1; \
    fi \
    && case "$NEXT_PUBLIC_APP_ORIGIN" in \
      https://*) ;; \
      *) echo "NEXT_PUBLIC_APP_ORIGIN harus memakai https:// untuk deployment publik" >&2; exit 1 ;; \
    esac

RUN bun run build

FROM oven/bun:1.4.3 AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Railway mounts the persistent volume at /data. Keep the container user able
# to create the index file there; the MVP runs a single instance.
USER root
COPY --from=builder /app ./
RUN mkdir -p /data

EXPOSE 3000
CMD ["bun", "run", "start"]
