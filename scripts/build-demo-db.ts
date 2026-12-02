/**
 * Vercel build step: produce data/demo.db, a self-contained pre-seeded database bundled with the
 * serverless functions (see src/server/db/index.ts DEMO_MODE).
 */
process.env.DATABASE_PATH = "data/demo.db";
process.env.KLAS_TODAY ??= "2026-12-01";

async function main() {
  await import("./seed");
  const { sqlite } = await import("@/server/db");
  // Fold the write-ahead log into the main file so a single file can be copied at runtime.
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
  sqlite.pragma("journal_mode = DELETE");
  sqlite.close();
  console.log("Demo database ready: data/demo.db");
}

main();
