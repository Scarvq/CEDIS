import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import type { ServiceDate } from "../src/transport/model.ts";
import {
  findPassengerJourney,
  preparePassengerJourney,
  type PassengerQuery,
} from "../src/gtfs/pid/passenger-routing.ts";
import { openPidPassengerPair } from "../src/gtfs/pid/passenger-snapshots.ts";
import { pragueCivilTime } from "../src/gtfs/pid/service-time.ts";
import { createTransferIndex } from "../src/gtfs/pid/transfers.ts";
import {
  buildWalkingLinks,
  type StreetEvidence,
} from "../src/gtfs/pid/walking.ts";

const root = resolve(process.env.CEDIS_PID_DATA_DIR ?? "data/gtfs/pid");
const evidenceFile = process.argv[2];
const repetitions = Number(process.argv[3] ?? 3);
if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 30)
  throw new Error("Expected 1–30 runs per journey");
const street = evidenceFile
  ? (JSON.parse(await readFile(evidenceFile, "utf8")) as StreetEvidence[])
  : [];
const date: ServiceDate = "2026-12-08";
const { id, provider, catalog, pathways } = await openPidPassengerPair(
  root,
  date,
);
const out = join(root, "readiness", "passenger-probes.json");
const measure = () => performance.now();
function percentiles(times: number[]) {
  const values = [...times].sort((a, b) => a - b);
  return {
    p50: Number(values[Math.ceil(values.length * 0.5) - 1].toFixed(3)),
    p95: Number(values[Math.ceil(values.length * 0.95) - 1].toFixed(3)),
  };
}
try {
  const normalization = provider.getPassengerNormalization();
  let started = measure();
  const walking = buildWalkingLinks(normalization, pathways, street, date);
  const walkingBuildMs = measure() - started;
  const rules = await provider.getTransferRules();
  const transfers = createTransferIndex(normalization, rules, walking);
  const groups = await provider.getStopGroups();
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
  ].map((name) => {
    const found = catalog.places.find((place) => place.uniqueName === name)!;
    const stops = provider.resolveStop(found.id);
    const links = stops.flatMap((id) => [...(walking.get(id)?.values() ?? [])]);
    return {
      name,
      poles: found.poles.length,
      from: stops.length,
      links: links.length,
      metroToMetro: links.filter(
        (link) =>
          normalization.evidence.get(link.from)?.stop.modes.includes("metro") &&
          normalization.evidence.get(link.to)?.stop.modes.includes("metro"),
      ).length,
      streetLinks: links
        .filter((link) => link.kinds.includes("verified-pedestrian-route"))
        .map(({ from, to, seconds }) => ({ from, to, seconds })),
      examples: links.slice(0, 3),
    };
  });
  const profiles: readonly ({ name: string; from: string; to: string } & Omit<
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
      from: "Staroměstská",
      to: "Krymská",
      time: "09:00",
      horizonMinutes: 75,
      maxTransfers: 3,
      legModes: ["metro", "metro", "tram", "bus"],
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
  const probes = [];
  for (const profile of profiles) {
    try {
      const query: PassengerQuery = {
        ...profile,
        from: place(profile.from),
        to: place(profile.to),
        civilDate: profile.civilDate ?? date,
      };
      const preps: number[] = [];
      const queries: number[] = [];
      let selected;
      for (let run = 0; run < repetitions; run++) {
        started = measure();
        const prepared = await preparePassengerJourney(provider, query);
        preps.push(measure() - started);
        started = measure();
        selected = findPassengerJourney(provider, prepared, transfers, query);
        queries.push(measure() - started);
      }
      const result = selected?.legs.map(
        ({ trip, route, board, alight, departure, arrival }) => {
          const calls = trip.stopTimes.slice(board, alight + 1);
          if (
            route.mode === "rail" ||
            calls[0].pickup !== "regular" ||
            calls.at(-1)?.dropOff !== "regular"
          )
            throw new Error("Invalid passenger segment");
          return {
            trip: trip.externalId,
            line: route.lineCode,
            mode: route.mode,
            headsign: trip.headsign,
            serviceDate: trip.serviceDate,
            departure: pragueCivilTime(departure),
            arrival: pragueCivilTime(arrival),
            calls: calls.map((call) => {
              const match = normalization.matches.get(call.stopId);
              return {
                ...call,
                name: normalization.evidence.get(call.stopId)?.stop.name,
                pole:
                  match?.state === "exact" || match?.state === "confident"
                    ? {
                        id: match.candidate.pole.id,
                        platform: match.candidate.pole.platform,
                      }
                    : undefined,
              };
            }),
          };
        },
      );
      const row = {
        name: profile.name,
        from: profile.from,
        to: profile.to,
        preparationMs: percentiles(preps),
        queryMs: percentiles(queries),
        result,
        transfers: selected?.transfers,
      };
      probes.push(row);
      console.log(
        JSON.stringify({
          ...row,
          result: row.result?.map(({ line, departure, arrival }) => ({
            line,
            departure,
            arrival,
          })),
          transfers: row.transfers?.map(({ kind, minimumSeconds }) => ({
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
    service = [];
  const mustek = place("Můstek");
  const sample = walkReport[0].examples[0];
  for (let i = 0; i < 30; i++) {
    started = measure();
    provider.resolveStop(mustek);
    lookup.push(measure() - started);
    started = measure();
    if (sample) walking.get(sample.from)?.get(sample.to);
    walkLookup.push(measure() - started);
    started = measure();
    await provider.getCivilDepartures(
      place("Sídliště Barrandov"),
      "2026-12-09",
      "01:30",
      5,
    );
    service.push(measure() - started);
  }
  const metrics = {
    walkingBuildMs,
    stopLookupMs: percentiles(lookup),
    walkLookupMs: percentiles(walkLookup),
    serviceLookupMs: percentiles(service),
    peakRssBytes: process.resourceUsage().maxRSS * 1024,
  };
  await writeFile(
    out,
    JSON.stringify({ id, metrics, walkReport, probes }, null, 2),
  );
  console.log(
    JSON.stringify({
      metrics,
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
} finally {
  provider.close();
}
