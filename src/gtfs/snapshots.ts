import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import type { FeedIdentity, GtfsManifest } from "./importer.ts";
import { snapshotVersion } from "./schema.ts";

export async function downloadFeed(source: FeedIdentity, root: string) {
  const feeds = join(root, "feeds");
  await mkdir(feeds, { recursive: true });
  const temporary = join(feeds, ".download-" + randomUUID());
  try {
    const response = await fetch(source.url, {
      signal: AbortSignal.timeout(180_000),
      redirect: "error",
    });
    if (!response.ok || !response.body)
      throw new Error("Feed download returned HTTP " + response.status);
    const hash = createHash("sha256");
    let archiveBytes = 0;
    await pipeline(
      Readable.fromWeb(response.body as unknown as ReadableStream<Uint8Array>),
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          archiveBytes += chunk.byteLength;
          if (archiveBytes > 512 * 1024 ** 2) {
            callback(
              new Error("GTFS archive exceeds the 512 MiB download limit"),
            );
            return;
          }
          hash.update(chunk);
          callback(null, chunk);
        },
      }),
      createWriteStream(temporary, { flags: "wx" }),
    );
    const retrieval = {
      retrievedAt: new Date().toISOString(),
      sha256: hash.digest("hex"),
      archiveBytes,
    };
    const id =
      retrieval.retrievedAt.replace(/[-:.]/g, "") +
      "-" +
      retrieval.sha256.slice(0, 12);
    const archive = join(feeds, id + ".zip");
    await rename(temporary, archive);
    return { archive, id, retrieval };
  } finally {
    await rm(temporary, { force: true });
  }
}

interface ActiveFeed {
  readonly current: string;
  readonly previous?: string;
}

export async function activateSnapshot(root: string, snapshot: string) {
  if (!/^[\d]{8}T[\d]{9}Z-[a-f0-9]{12}$/.test(snapshot))
    throw new Error("Invalid snapshot ID");
  const directory = join(root, "snapshots", snapshot);
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8"),
  ) as GtfsManifest;
  const database = await stat(join(directory, "network.sqlite"));
  if (
    manifest.version !== snapshotVersion ||
    database.size !== manifest.databaseBytes ||
    !manifest.counts.trips
  ) {
    throw new Error("Snapshot is incomplete or incompatible");
  }
  const pointer = join(root, "active.json");
  const lock = join(root, ".activate.lock");
  const next = join(root, ".active-" + randomUUID());
  await writeFile(lock, String(process.pid), { flag: "wx" });
  try {
    const prior = await readFile(pointer, "utf8").then(
      (content) => (JSON.parse(content) as ActiveFeed).current,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    if (prior === snapshot) return;
    await writeFile(
      next,
      JSON.stringify({ current: snapshot, previous: prior }, null, 2) + "\n",
      { flag: "wx", flush: true },
    );
    await rename(next, pointer);
  } finally {
    await rm(next, { force: true });
    await rm(lock, { force: true });
  }
}
