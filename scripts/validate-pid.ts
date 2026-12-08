import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { readPidStopCatalog } from "../src/gtfs/pid/catalog.ts";
import {
  reconcileStops,
  resolvePassengerStops,
} from "../src/gtfs/pid/normalize.ts";
import { PidPassengerProvider } from "../src/gtfs/pid/PidPassengerProvider.ts";
import { PidStaticProvider } from "../src/gtfs/pid/PidStaticProvider.ts";
import {
  preparePidProbe,
  routePidProbe,
  type PidProbeQuery,
} from "../src/gtfs/pid/routing-probe.ts";
import { pragueCivilTime } from "../src/gtfs/pid/service-time.ts";
import { createTransferIndex } from "../src/gtfs/pid/transfers.ts";

const directory = resolve("data/gtfs/pid");
const [snapshot, catalogArgument, compareOnlyFlag, ...extra] =
  process.argv.slice(2);
if (
  !snapshot ||
  extra.length ||
  (compareOnlyFlag && compareOnlyFlag !== "--compare-only") ||
  !/^\d{8}T\d{9}Z-[a-f0-9]{12}$/.test(snapshot)
) {
  throw new Error(
    "Usage: pnpm pid:validate SNAPSHOT_ID [CATALOG_DIR [--compare-only]]",
  );
}
const catalogDirectory = catalogArgument
  ? resolve(catalogArgument)
  : join(directory, "catalog");
const compareOnly = compareOnlyFlag === "--compare-only";

const reportDirectory = join(directory, "readiness");
await mkdir(reportDirectory, { recursive: true });
const out = (name: string) =>
  join(reportDirectory, snapshot + "-" + name + ".json");
const stamp = () => performance.now();
const duration = (started: number) => Math.round(stamp() - started);

let at = stamp();
const catalog = await readPidStopCatalog(
  join(catalogDirectory, "stops.json"),
  join(catalogDirectory, "source.json"),
);
const catalogMs = duration(at);
const snapshotDirectory = join(directory, "snapshots", snapshot);
const provider = new PidStaticProvider(snapshotDirectory);
let passenger: PidPassengerProvider | undefined;
try {
  at = stamp();
  const evidence = await provider.getStopEvidence();
  const inferred = await provider.getStopGroups();
  const normalization = reconcileStops(catalog, evidence, inferred);
  const normalizationMs = duration(at);
  at = stamp();
  const active = await PidPassengerProvider.open(snapshotDirectory, catalog);
  passenger = active;
  const passengerProviderMs = duration(at);
  at = stamp();
  const routes = await active.getRoutes();
  const routeFilteringMs = duration(at);
  const activeGroups = await active.getStopGroups();
  const activeStops = await active.getStops();
  const activeNormalization = active.getPassengerNormalization();
  const latest = provider.getMaximumServiceSecond();
  const transferRules = await active.getTransferRules();
  const transfers = createTransferIndex(activeNormalization, transferRules);
  const rawRoutes = await provider.getRoutes();
  const modeInventory = Object.fromEntries(
    [...new Set(rawRoutes.map(({ mode }) => mode))].map((mode) => [
      mode,
      rawRoutes.filter((route) => route.mode === mode).length,
    ]),
  );
  if (
    routes.some(({ mode }) => mode === "rail") ||
    activeGroups.some(({ modes }) => modes.includes("rail"))
  ) {
    throw new Error("Rail leaked into PID passenger scope");
  }
  const representativePoles = [
    "Jiřího z Poděbrad",
    "Můstek",
    "Muzeum",
    "Nádraží Veleslavín",
  ].map((name) => {
    const place = catalog.places.find(
      (place) =>
        place.name === name && place.municipality === "Praha" && !place.isTrain,
    )!;
    return {
      name,
      node: place.node,
      municipality: place.municipality,
      district: place.district,
      poles: place.poles.map(({ id, platform, gtfsIds, lat, lon, lines }) => ({
        id,
        platform,
        gtfsIds,
        lat,
        lon,
        lines,
        matchedActiveStops: gtfsIds.flatMap((id) => {
          const key = `stop:pid:${encodeURIComponent(id)}` as const;
          const row = activeNormalization.evidence.get(key);
          return row && activeNormalization.byPlace.get(place.id)?.includes(key)
            ? [{ id, parentId: row.stop.parentId, modes: row.stop.modes }]
            : [];
        }),
      })),
    };
  });
  const byId = new Map(catalog.places.map((place) => [place.id, place]));
  const oldGroups = new Map(inferred.map((group) => [group.id, group]));
  const anomalies = normalization.comparisons
    .filter(({ state }) => state === "ambiguous" || state === "unmatched")
    .map((row) => ({
      ...row,
      name: oldGroups.get(row.inferred)?.name,
      candidates: row.published.map((id) => {
        const match = byId.get(id)!;
        return {
          id,
          name: match.name,
          district: match.district,
          municipality: match.municipality,
          isTrain: match.isTrain,
          node: match.node,
        };
      }),
    }));
  const mapped = [...normalization.matches].map(([id, match]) => {
    if (match.state === "exact" || match.state === "confident") {
      return {
        id,
        state: match.state,
        place: match.candidate.place.id,
        pole: match.candidate.pole.id,
        metres: Math.round(match.metres),
      };
    }
    return { id, ...match };
  });

  await writeFile(
    out("normalization"),
    JSON.stringify({
      catalog: catalog.source,
      gtfs: provider.manifest.source,
      places: catalog.places.map(({ poles, ...place }) => ({
        ...place,
        poles: poles.map(({ id, platform, lat, lon, gtfsIds }) => ({
          id,
          platform,
          lat,
          lon,
          gtfsIds,
        })),
      })),
      mapped,
      quarantined: [...normalization.quarantined],
      anomalies,
    }),
  );
  const sidecarBytes = (await stat(out("normalization"))).size;

  function place(name: string) {
    const matches = catalog.places.filter(
      (place) =>
        place.name === name &&
        !place.isTrain &&
        activeNormalization.byPlace.has(place.id),
    );
    if (matches.length !== 1)
      throw new Error("Need an unambiguous active place: " + name);
    return matches[0];
  }

  const coordinateExamples = [
    catalog.places.find(({ name }) => name === "Jiřího z Poděbrad"),
    catalog.places.find(({ name }) => name === "Můstek"),
    catalog.places.find(({ name }) => name === "Muzeum"),
    catalog.places.find(
      ({ name, isTrain }) => name === "Praha hlavní nádraží" && isTrain,
    ),
  ]
    .filter((place) => place !== undefined)
    .map(({ id, name, node, poles }) => ({
      name,
      node,
      parents: [
        ...new Set(
          resolvePassengerStops(normalization, id)
            .map((id) => normalization.evidence.get(id)?.stop.parentId)
            .filter(Boolean),
        ),
      ],
      poles: poles.map(({ id, platform, gtfsIds, lines }) => ({
        id,
        platform,
        gtfsIds,
        lines: [
          ...new Set(lines.map(({ name, type }) => name + " (" + type + ")")),
        ],
      })),
    }));

  const profiles = [
    {
      name: "metro",
      from: "Depo Hostivař",
      to: "Nemocnice Motol",
      modes: ["metro"],
      maxTransfers: 0,
    },
    {
      name: "tram",
      from: "I. P. Pavlova",
      to: "Náměstí Míru",
      modes: ["tram"],
      maxTransfers: 0,
    },
    {
      name: "city bus",
      from: "Jana Masaryka",
      to: "Krymská",
      modes: ["bus"],
      busService: "city",
      maxTransfers: 0,
    },
    {
      name: "regional bus",
      from: "Sobotka,nám.",
      to: "Sobotka,Na Syrovandě",
      modes: ["bus"],
      busService: "regional",
      maxTransfers: 0,
    },
    {
      name: "tram transfer",
      from: "Anděl",
      to: "Národní třída",
      modes: ["tram"],
      maxTransfers: 1,
      requireTransfer: true,
    },
    {
      name: "multimodal",
      from: "I. P. Pavlova",
      to: "Krymská",
      modes: ["metro", "tram", "bus"],
      maxTransfers: 1,
      requireModeChange: true,
    },
    {
      name: "midnight crossing",
      from: "Arbesovo náměstí",
      to: "Klamovka",
      modes: ["tram"],
      maxTransfers: 0,
      time: "23:55",
    },
    {
      name: "previous-service-day ride",
      from: "Sídliště Barrandov",
      to: "K Barrandovu",
      modes: ["tram"],
      maxTransfers: 0,
      civilDate: "2026-12-07",
      time: "01:30",
    },
  ] as const;

  const probes = [];
  for (const profile of compareOnly ? [] : profiles) {
    const query: PidProbeQuery = {
      ...profile,
      from: place(profile.from).id,
      to: place(profile.to).id,
      civilDate: "civilDate" in profile ? profile.civilDate : "2026-12-06",
      time: "time" in profile ? profile.time : "09:00",
      horizonMinutes: 45,
    };
    at = stamp();
    const prepared = await preparePidProbe(active, query, latest);
    const preparationMs = duration(at);
    at = stamp();
    const route = routePidProbe(
      prepared,
      activeNormalization,
      transfers,
      query,
    );
    const queryMs = duration(at);
    const legs = route?.legs.map(
      ({ trip, route, board, alight, departure, arrival }) => ({
        line: route.lineCode,
        mode: route.mode,
        busService: route.busService,
        headsign: trip.headsign,
        trip: trip.externalId,
        serviceDate: trip.serviceDate,
        departure: pragueCivilTime(departure),
        arrival: pragueCivilTime(arrival),
        calls: trip.stopTimes.slice(board, alight + 1).map((call) => ({
          stop: normalization.evidence.get(call.stopId)?.stop.name,
          stopId: call.stopId,
          pole: (() => {
            const match = activeNormalization.matches.get(call.stopId);
            return match?.state === "exact" || match?.state === "confident"
              ? {
                  id: match.candidate.pole.id,
                  platform: match.candidate.pole.platform,
                }
              : undefined;
          })(),
          sequence: call.sequence,
          arrivalSeconds: call.arrivalSeconds,
          departureSeconds: call.departureSeconds,
          pickup: call.pickup,
          dropOff: call.dropOff,
        })),
      }),
    );
    for (const leg of legs ?? []) {
      if (
        leg.mode === "rail" ||
        !leg.calls[0].pole ||
        !leg.calls.at(-1)?.pole ||
        leg.calls[0].pickup !== "regular" ||
        leg.calls.at(-1)?.dropOff !== "regular" ||
        leg.calls.some(
          ({ sequence }, index) =>
            index > 0 && sequence <= leg.calls[index - 1].sequence,
        )
      ) {
        throw new Error("Probe does not follow canonical calls");
      }
    }
    probes.push({
      name: profile.name,
      from: profile.from,
      to: profile.to,
      preparationMs,
      queryMs,
      trips: prepared.timetable.length,
      legs,
      transfer: route?.transfer,
    });
    console.log(
      JSON.stringify({
        probe: profile.name,
        preparationMs,
        queryMs,
        lines: legs?.map(({ line }) => line) ?? [],
      }),
    );
  }

  const overnight = [];
  const overnightTimes = [
    ["2026-12-06", "23:50"],
    ["2026-12-07", "00:05"],
    ["2026-12-07", "00:30"],
    ["2026-12-07", "01:30"],
  ] as const;
  for (const [civilDate, time] of compareOnly ? [] : overnightTimes) {
    at = stamp();
    const { start, end, windows } = await preparePidProbe(
      active,
      {
        from: "stop:pid:qa",
        to: "stop:pid:qa",
        civilDate,
        time,
        horizonMinutes: 120,
        maxTransfers: 0,
      },
      latest,
    );
    const lookupMs = duration(at);
    const previousWindow = windows.find(
      ({ serviceDate }) => serviceDate === "2026-12-06",
    );
    const trips = previousWindow
      ? await active.getTripsInServiceWindow(
          previousWindow.serviceDate,
          previousWindow.start,
          previousWindow.end,
        )
      : [];
    const sample = trips
      .flatMap((trip) => {
        const call = trip.stopTimes.find(
          ({ departureSeconds, pickup }) =>
            pickup === "regular" &&
            departureSeconds !== null &&
            departureSeconds >= 90_000 &&
            departureSeconds < 93_600 &&
            previousWindow!.anchor + departureSeconds >= start &&
            previousWindow!.anchor + departureSeconds <= end,
        );
        return call?.departureSeconds
          ? [
              {
                tripId: trip.externalId,
                serviceDate: trip.serviceDate,
                stop: call.stopId,
                seconds: call.departureSeconds,
                civil: pragueCivilTime(
                  previousWindow!.anchor + call.departureSeconds,
                ),
              },
            ]
          : [];
      })
      .at(0);
    overnight.push({
      civilDate,
      time,
      lookupMs,
      windows: windows.map(({ serviceDate }) => serviceDate),
      sample,
    });
  }

  const region = place("Můstek");
  at = stamp();
  for (let i = 0; i < 10_000; i++)
    resolvePassengerStops(normalization, region.id);
  const groupLookupNs = Math.round((stamp() - at) * 100);
  const result = {
    snapshot,
    gtfs: provider.manifest.source,
    coverage: provider.manifest.advertisedRange,
    catalog: catalog.source,
    counts: normalization.counts,
    anomalies,
    coordinateExamples,
    representativePoles,
    modeInventory,
    active: {
      stops: activeStops.length,
      groups: activeGroups.length,
      routes: routes.length,
      cityBus: routes.filter(({ busService }) => busService === "city").length,
      regionalBus: routes.filter(({ busService }) => busService === "regional")
        .length,
      replacement: routes.filter(
        ({ replacementTransport }) => replacementTransport,
      ).length,
      transferRules: transferRules.length,
      timedTransfers: transferRules.filter(({ policy }) => policy === "timed")
        .length,
    },
    performance: {
      catalogMs,
      normalizationMs,
      passengerProviderMs,
      routeFilteringMs,
      normalizationSidecarBytes: sidecarBytes,
      peakRssBytes: process.resourceUsage().maxRSS * 1024,
      groupLookupNs,
    },
    probes,
    overnight,
  };
  await writeFile(out("report"), JSON.stringify(result, null, 2));
  if (
    probes.some(({ legs }) => !legs?.length) ||
    overnight.some(({ sample }) => !sample)
  ) {
    throw new Error(
      "One or more December 6 readiness probes failed. See " + out("report"),
    );
  }
  console.log(
    JSON.stringify({
      counts: result.counts,
      active: result.active,
      modeInventory: result.modeInventory,
      performance: result.performance,
      gaps: probes.filter(({ legs }) => !legs).map(({ name }) => name),
    }),
  );
} finally {
  passenger?.close();
  provider.close();
}
