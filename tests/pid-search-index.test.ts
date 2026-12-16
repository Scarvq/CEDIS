/** @vitest-environment node */
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it, expect, afterEach } from "vitest";
import type { GtfsManifest } from "../src/gtfs/importer";
import { prepareSearchTable } from "../src/gtfs/pid/search-index";
import { narrowWindow } from "../src/gtfs/pid/indexed-window";
import { createTransferIndex } from "../src/gtfs/pid/transfers";
import type { PidNormalization } from "../src/gtfs/pid/normalize";
import type { StopId } from "../src/transport/model";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "pid-index-"));
  roots.push(root);
  const db = new DatabaseSync(":memory:");
  db.exec(`
 CREATE TABLE routes(id,mode);
 CREATE TABLE trips(id,route,service);
 CREATE TABLE calls(trip,sequence,stop,arrival,departure,pickup,dropoff);
 INSERT INTO routes VALUES ('x','bus'),('y','tram'),('z','rail');
 INSERT INTO trips VALUES ('first','x','night'),('next','y','morning'),('closed','y','morning'),('train','z','night'),('wrong','x','night');
 INSERT INTO calls VALUES
 ('first',2,'b',86600,86600,1,3),('first',1,'a',86500,86500,3,1),
 ('next',1,'c',400,400,0,1),('next',2,'d',700,700,1,0),
 ('closed',1,'c',390,390,2,1),('closed',2,'d',420,420,1,0),
 ('train',1,'a',86500,86500,0,0),('train',2,'d',86550,86550,0,0),
 ('wrong',1,'a',86500,86500,0,0),('wrong',2,'u',86650,86650,1,0);
 `);
  const manifest = {
    source: { sha256: "test" },
    counts: { trips: 5, calls: 10 },
    databaseBytes: 0,
  } as GtfsManifest;
  const load = (id: string) =>
    prepareSearchTable(root, id, db, manifest, ["bus", "tram", "rail"]);
  const table = await load("one");
  return { root, db, table, load };
}
it("persists only non-rail candidates, recovers a damaged index and isolates versions", async () => {
  const { root, db, table, load } = await fixture();
  try {
    expect(table.trips).not.toContain("train");
    expect(table.routes).not.toContain("route:pid:z");
    expect(table.offsets[table.trips.length]).toBe(8);
    const dir = join(root, "search-index");
    const file = join(dir, (await readdir(dir))[0]);
    await writeFile(file, "damaged");
    expect(await load("one")).toEqual(table);
    expect((await load("two")).key).not.toBe(table.key);
    db.exec("DROP TABLE calls");
    expect(await load("one")).toEqual(table);
  } finally {
    db.close();
  }
});
it("keeps a 24:xx request stop and verified walk across service days, pruning unrelated and restricted trips", async () => {
  const { db, table } = await fixture();
  db.close();
  const sid = (name: string): StopId => `stop:pid:${name}`;
  const network = {
    evidence: new Map(),
    aliases: new Map(),
  } as unknown as PidNormalization;
  const links = createTransferIndex(
    network,
    [],
    new Map([
      [sid("b"), new Map([[sid("c"), { seconds: 200 }]])],
    ]) as unknown as Parameters<typeof createTransferIndex>[2],
  );
  const search = (start: number, rides = 2, enabled = true) =>
    narrowWindow(
      table,
      links,
      [
        { serviceDate: "2026-12-11", anchor: 0, start, end: 87200 },
        {
          serviceDate: "2026-12-12",
          anchor: 86400,
          start: start - 86400,
          end: 800,
        },
      ],
      (day) =>
        Uint8Array.from(table.service, (i) =>
          Number(
            table.services[i] ===
              (day === "2026-12-11" ? "night" : enabled ? "morning" : "none"),
          ),
        ),
      [sid("a")],
      [sid("d")],
      undefined,
      rides,
      86600,
      87200,
    );
  const result = search(86400);
  expect(result.bound(86400)).toBe(87100 + 120);
  expect(result.trips.map((day) => [...day.keys()])).toEqual([
    ["first"],
    ["next"],
  ]);
  expect(result.finish(0, sid("b"), 86601)).toBe(Infinity);
  expect(search(86501).bound(86501)).toBe(Infinity);
  expect(search(86400, 1).bound(86400)).toBe(Infinity);
  expect(search(86400, 2, false).bound(86400)).toBe(Infinity);
});
