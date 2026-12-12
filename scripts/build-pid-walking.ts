import { spawn } from "node:child_process";
import { mkdir, open, readFile, rm } from "node:fs/promises";
import { once } from "node:events";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { createInterface } from "node:readline";
import type { StopId } from "../src/transport/model.ts";
import { openPidVersionSet } from "../src/gtfs/pid/passenger-snapshots.ts";
import {
  getPidWalkingCandidates,
  type Coordinate,
} from "../src/gtfs/pid/walking-candidates.ts";
import {
  auditPidWalkingCoverage,
  auditPassengerWalking,
} from "../src/gtfs/pid/walking-coverage.ts";
import {
  evaluatePedestrianRoute,
  indexPrecomputedWalkingGraph,
  type PedestrianDataset,
  type PedestrianResult,
  type SerializedWalkingGraph,
} from "../src/gtfs/pid/walking-graph.ts";
import {
  collectPedestrianPaths,
  pedestrianCoverage,
  readWalkingCache,
  sha256,
  writeWalkingArtifact,
} from "../src/gtfs/pid/walking-generation.ts";
import { buildWalkingLinks } from "../src/gtfs/pid/walking.ts";

const [configFile, datasetFile, boundaryFile, , snapshotId] =
  process.argv.slice(2);
if (
  !configFile ||
  !datasetFile ||
  !boundaryFile ||
  (process.argv[5] && process.argv[5] !== "--snapshot") ||
  (process.argv[5] && !snapshotId)
)
  throw new Error(
    "Usage: node scripts/build-pid-walking.ts CONFIG DATASET BOUNDARY [--snapshot ID]",
  );

const root = resolve(process.env.CEDIS_PID_DATA_DIR ?? "data/gtfs/pid");
const target = join(root, "walking");
await mkdir(target, { recursive: true });
const dataset = JSON.parse(
  await readFile(datasetFile, "utf8"),
) as PedestrianDataset;
if (
  ![dataset.osmSha256, dataset.configSha256, dataset.boundarySha256].every(
    (hash) => /^[\da-f]{64}$/.test(hash),
  ) ||
  !/^\d{4}-\d{2}-\d{2}$/.test(dataset.extractDate) ||
  !dataset.source.startsWith("https://")
)
  throw new Error("Invalid OSM build metadata");
const boundary = await readFile(boundaryFile, "utf8");
if (sha256(boundary) !== dataset.boundarySha256)
  throw new Error("OSM boundary digest mismatch");
const accessJson = await readFile(
  join(dirname(datasetFile), "walk-access.json"),
  "utf8",
);
if (sha256(accessJson) !== dataset.accessSha256)
  throw new Error("OSM walking restriction digest mismatch");
const accessData = JSON.parse(accessJson) as {
  schema: number;
  osmSha256: string;
  restricted: number[];
  steps: number[];
};
if (accessData.schema !== 1 || accessData.osmSha256 !== dataset.osmSha256)
  throw new Error("OSM walking restrictions belong to a different extract");
const access = {
  restricted: new Set(accessData.restricted),
  steps: new Set(accessData.steps),
};
const covered = pedestrianCoverage(boundary);
const lockPath = join(target, ".build.lock");
const lock = await open(lockPath, "wx");
const started = performance.now();

async function build() {
  const versions = await openPidVersionSet(root);
  try {
    const active = snapshotId
      ? versions.versions.find(({ id }) => id === snapshotId)
      : versions.versions.at(-1);
    if (!active) throw new Error("No matching qualified PID snapshot");
    const { provider, pathways, catalog, coverage, id } = active;
    const date =
      coverage.start < dataset.extractDate
        ? dataset.extractDate
        : coverage.start;
    if (date > coverage.end)
      throw new Error("The PID pair expires before the OSM extract date");
    const network = provider.getPassengerNormalization();
    const available = (stop: StopId) =>
      provider.isPassengerCallAvailable(stop, date);
    const rules = await provider.getTransferRules();
    const authoritative = buildWalkingLinks(network, pathways, [], date);
    const ground = getPidWalkingCandidates(network, pathways, available, date);

    const strictRules = new Map(
      rules
        .filter(
          (row) =>
            row.fromStopId &&
            row.toStopId &&
            !row.fromRouteId &&
            !row.toRouteId &&
            !row.fromTripId &&
            !row.toTripId,
        )
        .map((row) => [row.fromStopId + "|" + row.toStopId, row]),
    );
    const rejectedBeforeRouting = [];
    const candidates = [];
    for (const pair of ground.candidates) {
      const { from, to } = pair;
      const rule = strictRules.get(from.stop + "|" + to.stop);
      const reason = authoritative.get(from.stop)?.has(to.stop)
        ? "published-pathway"
        : rule &&
            (rule.policy === "prohibited" ||
              rule.policy === "stay-onboard" ||
              rule.policy === "reboard")
          ? "published-restriction"
          : rule?.minimumSeconds !== undefined
            ? "published-transfer"
            : !covered(from.point) || !covered(to.point)
              ? "outside-extract"
              : undefined;
      if (reason) rejectedBeforeRouting.push({ pair, reason });
      else candidates.push(pair);
    }

    const child = spawn(
      process.env.CEDIS_VALHALLA_PYTHON ?? "python",
      ["-X", "utf8", "scripts/pid-valhalla.py", configFile, datasetFile],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    const output = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-1800);
    });
    const stopped = new Promise<Error>((settle) => {
      child.once("error", settle);
      child.stdin.once("error", settle);
      child.once("close", (code) =>
        settle(new Error("Valhalla exited with code " + code + ": " + stderr)),
      );
    });

    async function readReply() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const reply = await Promise.race([
          output.next(),
          stopped,
          new Promise<Error>((settle) => {
            timer = setTimeout(() => {
              settle(
                new Error("Local Valhalla did not respond within 20 seconds"),
              );
              child.kill();
            }, 20_000);
          }),
        ]);
        if (reply instanceof Error) throw reply;
        if (reply.done) throw await stopped;
        return JSON.parse(reply.value);
      } finally {
        clearTimeout(timer);
      }
    }

    try {
      const first = await readReply();
      if (JSON.stringify(first.ready) !== JSON.stringify(dataset))
        throw new Error("Valhalla dataset acknowledgement mismatch");
      const route = async (
        from: Coordinate,
        to: Coordinate,
      ): Promise<PedestrianResult> => {
        if (!child.stdin.write(JSON.stringify({ from, to }) + "\n")) {
          const flushed = await Promise.race([
            once(child.stdin, "drain"),
            stopped,
          ]);
          if (flushed instanceof Error) throw flushed;
        }
        const response = (await readReply()) as PedestrianResult;
        if (
          ![
            "routed",
            "no-path",
            "major-road",
            "restricted",
            "unverified-trace",
          ].includes(response.result)
        )
          throw new Error("Unrecognized Valhalla response");
        return response;
      };
      const cachePath = join(target, "pedestrian-cache.json");
      const paths = await collectPedestrianPaths(
        candidates,
        dataset,
        await readWalkingCache(cachePath),
        route,
      );
      await writeWalkingArtifact(cachePath, [...paths.cache]);
      const rows = paths.output.map(({ pair, key, path }) => ({
        pair,
        path,
        key,
        ...evaluatePedestrianRoute(pair, path, "valhalla:" + key, access),
      }));
      const accepted = rows.flatMap((row) =>
        row.segment ? [row.segment] : [],
      );
      if (candidates.length && !accepted.length)
        throw new Error(
          "No walking segments survived validation. Previous graph retained.",
        );
      const walking = buildWalkingLinks(network, pathways, [], date, accepted);
      // The exact published pathway takes precedence over any alternate street detour.
      for (const [stop, links] of authoritative) {
        const output = walking.get(stop) ?? new Map();
        for (const [end, link] of links) output.set(end, link);
        walking.set(stop, output);
      }
      const links = [...walking.values()].flatMap((edges) => [
        ...edges.values(),
      ]);
      const graph: SerializedWalkingGraph = {
        schema: 1,
        snapshotId: id,
        validFrom: date,
        validThrough: coverage.end,
        dataset,
        links,
      };
      const readStarted = performance.now();
      const indexed = indexPrecomputedWalkingGraph(
        JSON.parse(JSON.stringify(graph)),
        id,
      );
      const graphLoadMs = performance.now() - readStarted;
      const samples = links
        .slice(0, 1000)
        .map((edge) => {
          const start = performance.now();
          indexed.index.get(edge.from)?.get(edge.to);
          return performance.now() - start;
        })
        .sort((a, b) => a - b);
      const report = {
        snapshotId: id,
        dataset,
        date,
        candidatePairs: ground.candidates.length,
        endpoints: ground.endpoints.length,
        acceptedSegments: accepted.length,
        qualifiedTransferRules: rules.length,
        publishedPathwayRows: pathways.length,
        routesComputed: paths.computed,
        cacheHits: paths.cacheHits,
        pathsRejected: rows.filter((row) => !row.segment).length,
        reasons: Object.fromEntries(
          [...rejectedBeforeRouting, ...rows].reduce((acc, row) => {
            const reason = row.reason ?? "accepted";
            return acc.set(reason, (acc.get(reason) ?? 0) + 1);
          }, new Map<string, number>()),
        ),
        coverage: auditPidWalkingCoverage(network, walking, rules, available),
        passengerCoverage: auditPassengerWalking(
          network,
          walking,
          available,
          covered,
        ),
        pathwayCoverage: auditPidWalkingCoverage(
          network,
          authoritative,
          rules,
          available,
        ),
        pathwayPassengerCoverage: auditPassengerWalking(
          network,
          authoritative,
          available,
          covered,
        ),
        graphBytes: Buffer.byteLength(JSON.stringify(graph)),
        graphLoadMs,
        lookupP95Ms: samples[Math.max(0, Math.ceil(samples.length * 0.95) - 1)],
        peakNodeRssBytes: process.resourceUsage().maxRSS * 1024,
        preprocessingMs: performance.now() - started,
      };
      await writeWalkingArtifact(join(target, id + ".review.json"), {
        report,
        rows,
        excluded: rejectedBeforeRouting,
        endpoints: ground.endpoints,
        places: catalog.places
          .filter((place) => !place.isTrain)
          .map(({ id, name, uniqueName, node, municipality }) => ({
            id,
            name,
            uniqueName,
            node,
            municipality,
          })),
        pathways,
      });
      // Publish last, by replacing just this snapshot's complete graph.
      await writeWalkingArtifact(join(target, id + ".json"), graph);
      console.log(JSON.stringify(report, null, 2));
    } finally {
      child.stdin.end();
      child.kill();
    }
  } finally {
    versions.close();
  }
}

try {
  await build();
} catch (error) {
  console.error(
    "PID walking generation failed. Existing walking graphs were retained.",
  );
  throw error;
} finally {
  await lock.close();
  await rm(lockPath, { force: true });
}
