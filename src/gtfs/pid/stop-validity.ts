import type { ServiceDate, StopId } from "../../transport/model";
import { validServiceDate } from "../schema.ts";
import type { PidNormalization } from "./normalize.ts";

export function datedStopStart(id: string): ServiceDate | undefined {
  const suffix = /_(\d{2})(\d{2})(\d{2})$/.exec(id);
  if (!suffix) return;
  const date = "20" + suffix[1] + "-" + suffix[2] + "-" + suffix[3];
  if (!validServiceDate(date))
    throw new Error("Invalid effective date in PID stop ID " + id);
  return date;
}

export function buildStopValidity(network: PidNormalization) {
  const changes = new Set<ServiceDate>();
  const byVersion = new Map<string, { id: StopId; from?: ServiceDate }[]>();
  for (const [id, evidence] of network.evidence) {
    if (!evidence.passenger) continue;
    const external = evidence.stop.externalId;
    const from = datedStopStart(external);
    if (from) changes.add(from);
    const key = from ? external.slice(0, -7) : external;
    const versions = byVersion.get(key) ?? [];
    versions.push({ id, from });
    byVersion.set(key, versions);
  }
  const validity = new Map<
    StopId,
    { from?: ServiceDate; until?: ServiceDate }
  >();
  for (const versions of byVersion.values()) {
    versions.sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
    for (const [i, version] of versions.entries()) {
      validity.set(version.id, {
        from: version.from,
        until: versions[i + 1]?.from,
      });
    }
  }
  const boundaries = [...changes].sort();
  const valid = (id: StopId, date: ServiceDate) => {
    const interval = validity.get(id);
    return (
      !!interval &&
      !network.quarantined.has(id) &&
      (!interval.from || interval.from <= date) &&
      (!interval.until || date < interval.until)
    );
  };
  return Object.assign(valid, {
    epoch(date: ServiceDate) {
      return boundaries.findIndex((change) => change > date);
    },
  });
}
