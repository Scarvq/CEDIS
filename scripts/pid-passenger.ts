import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { downloadFeed } from "../src/gtfs/snapshots.ts";
import { importGtfsSnapshot } from "../src/gtfs/importer.ts";
import { pidGtfsAdapter } from "../src/gtfs/pid/gtfs-adapter.ts";
import {
  activatePidPassengerPair,
  downloadPidCatalog,
  getPidPassengerHealth,
  qualifyPidPair,
  rollbackPidPassengerPair,
} from "../src/gtfs/pid/passenger-snapshots.ts";

const [action, ...args] = process.argv.slice(2);
const root = resolve(process.env.CEDIS_PID_DATA_DIR ?? "data/gtfs/pid");
let result;
if (action === "download" && !args.length) {
  await mkdir(root, { recursive: true });
  const lock = join(root, ".passenger-download.lock");
  await writeFile(lock, String(process.pid), { flag: "wx" });
  try {
    const feed = await downloadFeed(pidGtfsAdapter.identity, root);
    const catalog = join(root, "catalogs", feed.id);
    await downloadPidCatalog(catalog);
    await importGtfsSnapshot(
      feed.archive,
      join(root, "snapshots", feed.id),
      pidGtfsAdapter,
      feed.retrieval,
    );
    result = await qualifyPidPair(root, feed.id, catalog);
  } finally {
    await rm(lock, { force: true });
  }
} else if (action === "qualify" && args.length === 2) {
  result = await qualifyPidPair(root, args[0], resolve(args[1]));
} else if (action === "activate" && args.length === 1) {
  result = await activatePidPassengerPair(root, args[0]);
} else if (action === "rollback" && !args.length) {
  result = await rollbackPidPassengerPair(root);
} else if (action === "health" && !args.length) {
  result = await getPidPassengerHealth(root);
} else {
  throw new Error(
    "Usage: pnpm pid:passenger download | qualify ID CATALOG_DIR | activate ID | rollback | health",
  );
}
console.log(JSON.stringify(result, null, 2));
