/** @vitest-environment node */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { startupArtifact } from "../src/gtfs/pid/startup-artifact";
import { buildStopValidity } from "../src/gtfs/pid/stop-validity";
import type { PidNormalization } from "../src/gtfs/pid/normalize";
import type { StopId } from "../src/transport/model";

it("rejects damaged and cross-version projections and allows verified regeneration", async () => {
  const root = await mkdtemp(join(tmpdir(), "pid-startup-"));
  try {
    const open = (schema = 1, publication = "A", walking = "first") =>
      startupArtifact<Map<string, Uint32Array>>(root, [
        schema,
        publication,
        walking,
      ]);
    const first = open();
    expect(await first.read()).toBeUndefined();
    const data = new Map([["pole", Uint32Array.of(12, 34)]]);
    await first.write(data);
    expect(Array.from((await first.read())!.get("pole")!)).toEqual([12, 34]);
    const file = join(root, first.key + ".bin");
    const bytes = await readFile(file);
    for (const other of [open(2), open(1, "B"), open(1, "A", "replacement")]) {
      await writeFile(join(root, other.key + ".bin"), bytes);
      expect(await other.read()).toBeUndefined();
    }
    bytes[bytes.length - 1] ^= 1;
    await writeFile(file, bytes);
    expect(await first.read()).toBeUndefined();
    await first.write(data);
    expect((await first.read())!.has("pole")).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("shares stop membership only between effective-date boundaries", () => {
  const old = "stop:pid:A" as StopId,
    next = "stop:pid:A_260324" as StopId;
  const valid = buildStopValidity({
    quarantined: new Set(),
    evidence: new Map([
      [old, { passenger: true, stop: { externalId: "A" } }],
      [next, { passenger: true, stop: { externalId: "A_260324" } }],
    ]),
  } as unknown as PidNormalization);
  expect(valid.epoch("2026-03-22")).toBe(valid.epoch("2026-03-23"));
  expect(valid.epoch("2026-03-23")).not.toBe(valid.epoch("2026-03-24"));
  expect(valid(old, "2026-03-23")).toBe(true);
  expect(valid(old, "2026-03-24")).toBe(false);
  expect(valid(next, "2026-03-24")).toBe(true);
});
