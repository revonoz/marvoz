export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    process.env.MARVOZ_WORKER !== "off"
  ) {
    const { startWorker } = await import("./lib/sales/worker");
    startWorker();
  }
}
