import { join } from "node:path";
import { readFile } from "node:fs/promises";
import type { ServiceDate } from "../../transport/model";
import type { GtfsManifest } from "../importer.ts";
import type { CatalogSource } from "./catalog.ts";
import { pidPassengerModes } from "./PidPassengerProvider.ts";
import { getPidPassengerHealth } from "./passenger-snapshots.ts";
import { pragueCivilTime } from "./service-time.ts";

export interface PidPreviewCoverage {
  readonly likelyTransferGroups: number;
  readonly groupsWithWalking: number;
  readonly traversablePoles: number;
}

const limitations = [
  "scheduled-only",
  "limited-verified-walking",
  "accessibility-unknown-for-most-transfers",
  "ambiguous-version-changes-withheld",
  "rail-excluded",
  "driver-coordination-required-at-request-stops",
] as const;

export async function getPidBetaCapability(
  root: string,
  date: ServiceDate = pragueCivilTime(Math.floor(Date.now() / 1000)).date,
  coverage?: PidPreviewCoverage,
) {
  const identity = {
    providerId: "pid",
    name: "PID",
    designation: "Beta",
    normalSearchEnabled: false,
    modes: pidPassengerModes,
    wheelchairFilterAvailable: false,
    limitations,
  } as const;
  const health = await getPidPassengerHealth(root, date);
  if (!("current" in health) || !health.current) {
    return {
      ...identity,
      status: "unavailable",
      canSearch: false,
      updating: health.updating,
      coverage,
    } as const;
  }
  try {
    const [feed, catalog] = await Promise.all([
      readFile(
        /* turbopackIgnore: true */ join(
          root,
          "snapshots",
          health.current,
          "manifest.json",
        ),
        "utf8",
      ).then((value) => JSON.parse(value) as GtfsManifest),
      readFile(
        /* turbopackIgnore: true */ join(
          root,
          "qualified",
          health.current,
          "source.json",
        ),
        "utf8",
      ).then((value) => JSON.parse(value) as CatalogSource),
    ]);
    const limitedWalking =
      !coverage || coverage.groupsWithWalking < coverage.likelyTransferGroups;
    const status =
      health.status === "stale"
        ? "stale"
        : health.updating || health.status === "rolled-back" || limitedWalking
          ? "degraded"
          : "ready";
    return {
      ...identity,
      status,
      canSearch: health.usable,
      updating: health.updating,
      snapshotId: health.current,
      previousSnapshotId: health.previous,
      coverage,
      timetable: {
        serviceDates: health.coverage,
        gtfsRetrievedAt: feed.source.retrievedAt,
        catalogPublishedAtPrague: catalog.publishedAt,
        catalogRetrievedAt: catalog.retrievedAt,
      },
    } as const;
  } catch {
    return {
      ...identity,
      status: "unavailable",
      canSearch: false,
      updating: health.updating,
      coverage,
    } as const;
  }
}
