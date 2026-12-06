import { join, resolve } from "node:path";
import { importGtfsSnapshot } from "../src/gtfs/importer.ts";
import { activateSnapshot, downloadFeed } from "../src/gtfs/snapshots.ts";
import { pidGtfsAdapter } from "../src/gtfs/pid/gtfs-adapter.ts";

const directory = resolve("data/gtfs/pid");
const args = process.argv.slice(2);

try {
  if (args[0] === "--activate" && args.length === 2) {
    await activateSnapshot(directory, args[1]);
    console.log("Active local PID snapshot:", args[1]);
  } else if (args.length === 0) {
    const { archive, id, retrieval } = await downloadFeed(
      pidGtfsAdapter.identity,
      directory,
    );
    const result = await importGtfsSnapshot(
      archive,
      join(directory, "snapshots", id),
      pidGtfsAdapter,
      retrieval,
    );
    console.log(JSON.stringify({ snapshot: id, ...result }, null, 2));
  } else {
    throw new Error("Usage: pnpm gtfs:pid [--activate SNAPSHOT_ID]");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
