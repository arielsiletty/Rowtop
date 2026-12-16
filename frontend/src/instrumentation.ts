/**
 * Next.js server startup validation. Public config is validated eagerly so a
 * misconfigured origin/RP ID/network refuses to start before any passkey is
 * created. Server relayer config is validated when present; a missing key only
 * disables the relay endpoint (health reports it) rather than breaking rendering.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getPublicConfig, getRelayerConfig, isRelayerConfigured } = await import("./lib/config");
  try {
    getPublicConfig();
  } catch (error) {
    console.error(
      `[rowtop] Konfigurasi publik tidak valid: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    throw error;
  }
  if (!isRelayerConfigured()) {
    console.warn("[rowtop] Relayer server belum dikonfigurasi; endpoint /api/relay akan menolak pengiriman.");
  } else {
    try {
      getRelayerConfig();
    } catch (error) {
      console.error(
        `[rowtop] Konfigurasi relayer tidak valid: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      throw error;
    }
  }

  // Start the persistent event indexer at server boot so events are captured
  // well before the Soroban RPC retention window expires. Never run during the
  // production build phase (there is no long-lived server to index).
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    const { startLoanIndexScheduler } = await import("./lib/rowtop/indexer");
    startLoanIndexScheduler();
  }
}
