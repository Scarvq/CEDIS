import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import type { ServiceDate } from "../src/transport/model.ts";
import type { PassengerQuery } from "../src/gtfs/pid/passenger-routing.ts";
import { openPidVersionSet } from "../src/gtfs/pid/passenger-snapshots.ts";
import { getPidBetaCapability } from "../src/gtfs/pid/preview-capability.ts";
import {
  createPidPreviewRouter,
  createPidVersionTimeline,
} from "../src/gtfs/pid/preview-routing.ts";
import {
  pragueCivilTime,
  pragueInstant,
} from "../src/gtfs/pid/service-time.ts";
import {
  buildWalkingLinks,
  type StreetEvidence,
} from "../src/gtfs/pid/walking.ts";
import { auditPidWalkingCoverage } from "../src/gtfs/pid/walking-coverage.ts";
import { readPrecomputedPidWalkingGraphs } from "../src/gtfs/pid/walking-graph.ts";

const root = resolve(process.env.CEDIS_PID_DATA_DIR ?? "data/gtfs/pid");
const evidenceFile = process.argv[2] === "-" ? undefined : process.argv[2];
const graphDir = process.argv[4];
const extraProfiles = process.argv[5];
const repetitions = Number(process.argv[3] ?? 3);
if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 30)
  throw new Error("Expected 1–30 runs per journey");
const street = evidenceFile
  ? (JSON.parse(await readFile(evidenceFile, "utf8")) as StreetEvidence[])
  : [];
const date: ServiceDate = "2026-12-08";
const pinned = await openPidVersionSet(root);
const active = pinned.versions.at(-1)!;
const out = join(
  root,
  "readiness",
  graphDir ? "walking-probes.json" : "preview-probes.json",
);
const measure = () => performance.now();

function percentiles(times: number[]) {
  const values = [...times].sort((a, b) => a - b);
  return {
    p50: Number(values[Math.ceil(values.length * 0.5) - 1].toFixed(3)),
    p95: Number(values[Math.ceil(values.length * 0.95) - 1].toFixed(3)),
  };
}
try {
  const normalization = active.provider.getPassengerNormalization();
  globalThis.gc?.();
  let started = measure();
  const heapBeforeGraphs = process.memoryUsage().heapUsed;
  const graphs = graphDir
    ? await readPrecomputedPidWalkingGraphs(
        graphDir,
        pinned.versions.map(({ id }) => id),
      )
    : undefined;
  const graphLoadMs = measure() - started;
  globalThis.gc?.();
  const graphHeapDeltaBytes = process.memoryUsage().heapUsed - heapBeforeGraphs;
  if (graphDir && !graphs?.has(active.id))
    throw new Error("No generated walking graph for the active snapshot");
  started = measure();
  const walking =
    graphs?.get(active.id)?.index ??
    buildWalkingLinks(normalization, active.pathways, street, date);
  const walkingBuildMs = measure() - started;
  const rules = await active.provider.getTransferRules();
  const available = (
    id: Parameters<typeof active.provider.isPassengerCallAvailable>[0],
  ) => active.provider.isPassengerCallAvailable(id, date);
  const coverage = auditPidWalkingCoverage(
    normalization,
    walking,
    rules,
    available,
  );
  const pathwaysOnly = auditPidWalkingCoverage(
    normalization,
    buildWalkingLinks(normalization, active.pathways, [], date),
    rules,
    available,
  );
  const capability = await getPidBetaCapability(root, date, coverage);
  const groups = await active.provider.getStopGroups();
  const place = (name: string) => {
    const matches = groups.filter((group) => group.name === name);
    if (matches.length !== 1)
      throw new Error("Choose an exact published place: " + name);
    return matches[0].id;
  };
  const walkReport = [
    "Můstek",
    "Muzeum",
    "Nádraží Veleslavín",
    "Anděl",
    "Černý Most",
    "Florenc",
    "Palmovka",
    "Náměstí Míru",
    "Želivského",
    "Háje",
    "Háje (AB)",
    "Dejvická",
    "Letňany",
  ].map((name) => {
    const found = active.catalog.places.find(
      (place) => place.uniqueName === name,
    );
    const stops = found ? active.provider.resolveStop(found.id) : [];
    const links = stops.flatMap((id) => [...(walking.get(id)?.values() ?? [])]);
    return {
      name,
      poles: found?.poles.length,
      from: stops.length,
      links: links.length,
      metroToMetro: links.filter(
        (link) =>
          normalization.evidence.get(link.from)?.stop.modes.includes("metro") &&
          normalization.evidence.get(link.to)?.stop.modes.includes("metro"),
      ).length,
      streetLinks: links
        .filter(
          (link) =>
            link.kinds.includes("verified-pedestrian-route") ||
            link.kinds.includes("valhalla-pedestrian-route"),
        )
        .map(({ from, to, seconds, distanceMetres, accessibility }) => ({
          from,
          to,
          seconds,
          distanceMetres,
          accessibility,
        })),
      examples: links.slice(0, 3),
    };
  });
  const router = await createPidPreviewRouter(pinned.versions, street, graphs);
  const oldRouter = extraProfiles
    ? await createPidPreviewRouter(pinned.versions, street)
    : undefined;
  const baseline: readonly ({ name: string; from: string; to: string } & Omit<
    PassengerQuery,
    "from" | "to" | "civilDate"
  > & { civilDate?: ServiceDate })[] = [
    {
      name: "metro",
      from: "Depo Hostivař",
      to: "Nemocnice Motol",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["metro"],
    },
    {
      name: "tram",
      from: "I. P. Pavlova",
      to: "Náměstí Míru",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["tram"],
    },
    {
      name: "city bus",
      from: "Jana Masaryka",
      to: "Krymská",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["bus"],
      busService: "city",
    },
    {
      name: "regional bus",
      from: "Sobotka,nám.",
      to: "Sobotka,Na Syrovandě",
      time: "08:50",
      horizonMinutes: 90,
      maxTransfers: 0,
      legModes: ["bus"],
      busService: "regional",
    },
    {
      name: "trolleybus",
      from: "Palmovka",
      to: "Libeňský zámek",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["trolleybus"],
    },
    {
      name: "funicular",
      from: "Újezd  LD",
      to: "Petřín LD",
      time: "09:00",
      horizonMinutes: 90,
      maxTransfers: 0,
      legModes: ["funicular"],
    },
    {
      name: "metro to metro",
      from: "Staroměstská",
      to: "Národní třída",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 1,
      legModes: ["metro", "metro"],
    },
    {
      name: "metro to tram",
      from: "Radlická",
      to: "Arbesovo náměstí",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 1,
      legModes: ["metro", "tram"],
    },
    {
      name: "metro to bus",
      from: "Radlická",
      to: "Zborovská",
      time: "23:35",
      horizonMinutes: 75,
      maxTransfers: 1,
      legModes: ["metro", "bus"],
    },
    {
      name: "tram to bus",
      from: "I. P. Pavlova",
      to: "Krymská",
      time: "09:00",
      horizonMinutes: 45,
      maxTransfers: 1,
      legModes: ["tram", "bus"],
    },
    {
      name: "two changes",
      from: "Staroměstská",
      to: "Arbesovo náměstí",
      time: "09:00",
      horizonMinutes: 60,
      maxTransfers: 2,
      legModes: ["metro", "metro", "tram"],
    },
    {
      name: "three changes",
      from: "Jiřího z Poděbrad",
      to: "Libeňský zámek",
      time: "09:00",
      horizonMinutes: 100,
      maxTransfers: 3,
      legModes: ["metro", "metro", "tram", "trolleybus"],
    },
    {
      name: "late night",
      from: "Sídliště Barrandov",
      to: "K Barrandovu",
      civilDate: "2026-12-09",
      time: "01:30",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["tram"],
    },
    {
      name: "crosses midnight",
      from: "Arbesovo náměstí",
      to: "Klamovka",
      time: "23:55",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["tram"],
    },
  ];

  type Profile = (typeof baseline)[number] & {
    expectBlocked?: boolean;
    requireWalkingTransfers?: boolean;
    expectedNew?: boolean;
  };
  const profiles: Profile[] = [
    ...baseline,
    {
      name: "different tram and bus poles",
      from: "Orionka",
      to: "Chodov",
      time: "09:00",
      horizonMinutes: 80,
      maxTransfers: 1,
      legModes: ["tram", "bus"],
      requireWalkingTransfers: true,
    },
    {
      name: "bus to metro",
      from: "Římská",
      to: "Jiřího z Poděbrad",
      time: "09:00",
      horizonMinutes: 60,
      maxTransfers: 1,
      legModes: ["bus", "metro"],
      requireWalkingTransfers: true,
    },
    {
      name: "regional terminal platform walk",
      from: "Rajská zahrada",
      to: "Horoušany,u rybníka",
      time: "09:00",
      horizonMinutes: 75,
      maxTransfers: 1,
      legModes: ["metro", "bus"],
      requireWalkingTransfers: true,
    },
    {
      name: "late-night walking transfer",
      from: "Sídliště Barrandov",
      to: "Zborovská",
      time: "23:40",
      horizonMinutes: 90,
      maxTransfers: 1,
      legModes: ["tram", "bus"],
      requireWalkingTransfers: true,
    },
    {
      name: "impossible Můstek walk",
      from: "Staroměstská",
      to: "Národní třída",
      time: "09:02",
      horizonMinutes: 7,
      maxTransfers: 1,
      legModes: ["metro", "metro"],
      requireWalkingTransfers: true,
      expectBlocked: true,
    },
    {
      name: "catalog boundary on board",
      from: "Arbesovo náměstí",
      to: "Klamovka",
      civilDate: "2026-12-07",
      time: "23:55",
      horizonMinutes: 45,
      maxTransfers: 0,
      legModes: ["tram"],
    },
  ];
  if (extraProfiles)
    profiles.push(
      ...(JSON.parse(await readFile(extraProfiles, "utf8")) as Profile[]),
    );
  const probes = [];
  for (const profile of profiles) {
    try {
      const query: PassengerQuery = {
        ...profile,
        from: place(profile.from),
        to: place(profile.to),
        civilDate: profile.civilDate ?? date,
      };
      const times: number[] = [];
      let selected;
      for (let run = 0; run < repetitions; run++) {
        started = measure();
        selected = await router.search(query);
        times.push(measure() - started);
      }
      if (profile.expectedNew && (await oldRouter?.search(query)))
        throw new Error("The baseline also routed this journey");
      if (
        profile.expectedNew &&
        !selected?.transfers.some(({ walk }) =>
          walk?.kinds.includes("valhalla-pedestrian-route"),
        )
      )
        throw new Error("Expected a newly generated walking link");
      if (!!selected === !!profile.expectBlocked)
        throw new Error("Unexpected itinerary availability");
      if (profile.name === "catalog boundary on board") {
        const leg = selected?.legs[0];
        if (!leg || leg.boarding.snapshotId === leg.alighting.snapshotId)
          throw new Error("The itinerary did not cross a catalog boundary");
      }
      const result = selected?.legs.map(
        ({
          trip,
          route,
          departure,
          arrival,
          timetableSnapshotId,
          boarding,
          alighting,
          calls,
          requestStop,
        }) => {
          if (
            route.mode === "rail" ||
            !["regular", "coordinate"].includes(calls[0].call.pickup) ||
            !["regular", "coordinate"].includes(calls.at(-1)!.call.dropOff)
          )
            throw new Error("Invalid passenger segment");
          return {
            trip: trip.externalId,
            line: route.lineCode,
            mode: route.mode,
            headsign: trip.headsign,
            serviceDate: trip.serviceDate,
            timetableSnapshotId,
            departure: pragueCivilTime(departure),
            arrival: pragueCivilTime(arrival),
            boarding,
            alighting,
            requestStop,
            calls,
          };
        },
      );
      const row = {
        name: profile.name,
        from: profile.from,
        to: profile.to,
        elapsedMs: percentiles(times),
        result,
        expectedBlocked: profile.expectBlocked ?? false,
        transfers: selected?.transfers,
      };
      probes.push(row);
      console.log(
        JSON.stringify({
          name: row.name,
          elapsedMs: row.elapsedMs,
          expectedBlocked: row.expectedBlocked,
          lines: row.result?.map(({ line, boarding, alighting }) => [
            line,
            boarding.snapshotId,
            alighting.snapshotId,
          ]),
          walking: row.transfers?.map(({ kind, minimumSeconds }) => ({
            kind,
            minimumSeconds,
          })),
        }),
      );
    } catch (error) {
      probes.push({ name: profile.name, error: String(error) });
      console.log(profile.name, String(error));
    }
  }
  const lookup = [],
    walkLookup = [],
    boundaryLookup = [];
  const mustek = place("Můstek");
  const sample = walkReport[0].examples[0];
  const timeline = createPidVersionTimeline(pinned.versions);
  const boundary = pragueInstant(date, "00:00");
  for (let i = 0; i < 30; i++) {
    started = measure();
    active.provider.resolveStop(mustek);
    lookup.push(measure() - started);
    started = measure();
    if (sample) walking.get(sample.from)?.get(sample.to);
    walkLookup.push(measure() - started);
    started = measure();
    timeline.at(boundary - 1);
    timeline.at(boundary);
    boundaryLookup.push(measure() - started);
  }
  const metrics = {
    walkingBuildMs,
    graphLoadMs,
    graphHeapDeltaBytes,
    stopLookupMs: percentiles(lookup),
    walkLookupMs: percentiles(walkLookup),
    boundaryResolutionMs: percentiles(boundaryLookup),
    peakRssBytes: process.resourceUsage().maxRSS * 1024,
  };
  await writeFile(
    out,
    JSON.stringify(
      {
        ids: pinned.versions.map(({ id }) => id),
        capability,
        coverage,
        pathwaysOnly,
        metrics,
        walkReport,
        probes,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      metrics,
      coverage,
      stations: walkReport.map(
        ({ name, links, metroToMetro, streetLinks }) => ({
          name,
          links,
          metroToMetro,
          street: streetLinks.length,
        }),
      ),
    }),
  );
  if (probes.some((probe) => "error" in probe)) process.exitCode = 1;
} finally {
  pinned.close();
}
