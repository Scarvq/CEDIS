import type {
  LocalMinute,
  RouteId,
  ServiceDate,
  StopId,
} from "../../transport/model";
import type {
  NetworkMode,
  NetworkRoute,
  NetworkStop,
  StopGroup,
  StopGroupId,
} from "../../transport/network";
import type { PidStopCatalog } from "./catalog.ts";
import {
  reconcileStops,
  resolvePassengerStops,
  type PidNormalization,
} from "./normalize.ts";
import { PidStaticProvider } from "./PidStaticProvider.ts";
import { buildStopValidity } from "./stop-validity.ts";
import { validServiceDate } from "../schema.ts";
import { pragueInstant, serviceWindows } from "./service-time.ts";

export const pidPassengerModes = [
  "metro",
  "tram",
  "trolleybus",
  "bus",
  "ferry",
  "funicular",
] as const satisfies readonly NetworkMode[];
const modes = new Set<NetworkMode>(pidPassengerModes);

export function isPidPassengerMode(mode: NetworkMode) {
  return modes.has(mode);
}

export class PidPassengerProvider extends PidStaticProvider {
  private readonly normalization: PidNormalization;
  private readonly activeStops: ReadonlyMap<StopId, NetworkStop>;
  private readonly stopIsValid: ReturnType<typeof buildStopValidity>;
  private maximumServiceSecond?: number;
  private readonly groups: readonly StopGroup[];

  private constructor(
    directory: string,
    catalog: PidStopCatalog,
    normalized: PidNormalization,
    maximumServiceSecond?: number,
  ) {
    super(directory, pidPassengerModes);
    this.normalization = normalized;
    this.maximumServiceSecond = maximumServiceSecond;
    this.stopIsValid = buildStopValidity(normalized);
    this.activeStops = new Map(
      [...normalized.byPlace].flatMap(([groupId, stopIds]) =>
        stopIds.map((id) => {
          const evidence = normalized.evidence.get(id)!;
          const match = normalized.matches.get(id);
          const platform =
            match?.state === "exact" || match?.state === "confident"
              ? match.candidate.pole.platform
              : undefined;
          return [
            id,
            {
              ...evidence.stop,
              platform: platform ?? evidence.stop.platform,
              groupId,
            },
          ] as const;
        }),
      ),
    );
    this.groups = catalog.places.flatMap((place) => {
      const stopIds = normalized.byPlace.get(place.id);
      if (!stopIds?.length) return [];
      return [
        {
          id: place.id,
          name: place.uniqueName,
          stopIds,
          latitude: place.lat,
          longitude: place.lon,
          modes: [
            ...new Set(
              stopIds.flatMap((id) => this.activeStops.get(id)!.modes),
            ),
          ],
        },
      ];
    });
  }

  static async open(
    directory: string,
    catalog: PidStopCatalog,
    maximumServiceSecond?: number,
  ) {
    const source = new PidStaticProvider(directory);
    try {
      const evidence = (await source.getStopEvidence()).map((row) => {
        const activeModes = row.stop.modes.filter(isPidPassengerMode);
        return {
          ...row,
          stop: { ...row.stop, modes: activeModes },
          passenger: row.passenger && activeModes.length > 0,
        };
      });
      return new PidPassengerProvider(
        directory,
        catalog,
        reconcileStops(catalog, evidence, []),
        maximumServiceSecond,
      );
    } finally {
      source.close();
    }
  }

  override getMaximumServiceSecond() {
    return (this.maximumServiceSecond ??= super.getMaximumServiceSecond());
  }

  isPassengerCallAvailable(id: StopId, date: ServiceDate) {
    return (
      this.activeStops.has(id) &&
      this.coversServiceDate(date) &&
      this.stopIsValid(id, date)
    );
  }

  coversServiceDate(date: ServiceDate) {
    const { start, end } = this.manifest.advertisedRange;
    return !!start && !!end && date >= start && date <= end;
  }

  getPassengerNormalization() {
    return this.normalization;
  }

  resolveStop(id: StopId | StopGroupId) {
    return resolvePassengerStops(this.normalization, id);
  }

  override async getStops() {
    return [...this.activeStops.values()];
  }

  override async getStopById(stopId: StopId) {
    const stop = this.activeStops.get(stopId);
    if (stop) return stop;
    if (!this.normalization.parents.has(stopId)) return;
    const parent = this.normalization.evidence.get(stopId)?.stop;
    return (
      parent && {
        ...parent,
        modes: [
          ...new Set(
            this.resolveStop(stopId).flatMap(
              (id) => this.activeStops.get(id)?.modes ?? [],
            ),
          ),
        ],
      }
    );
  }

  override async getStopGroups() {
    return this.groups;
  }

  getStopGroupsOn(date: ServiceDate) {
    return this.groups.flatMap((group) => {
      const stopIds = group.stopIds.filter((id) =>
        this.isPassengerCallAvailable(id, date),
      );
      if (!stopIds.length) return [];
      const modes = [
        ...new Set(stopIds.flatMap((id) => this.activeStops.get(id)!.modes)),
      ];
      return [{ ...group, stopIds, modes }];
    });
  }

  private routeFlags(route: NetworkRoute): NetworkRoute {
    const metadata = this.getRouteMetadataSync(route.id);
    return {
      ...route,
      busService:
        route.mode === "bus"
          ? metadata?.regional === 1
            ? "regional"
            : "city"
          : undefined,
      replacementTransport: metadata?.substituteTransport === 1,
    };
  }

  override async getRoutes() {
    return (await super.getRoutes()).map((route) => this.routeFlags(route));
  }

  override async getRouteById(id: RouteId) {
    const route = await super.getRouteById(id);
    return route && this.routeFlags(route);
  }

  override async getDeparturesFromStop(
    stopId: StopId,
    date: string,
    from: LocalMinute,
    limit: number,
  ) {
    if (
      !validServiceDate(date) ||
      !Number.isSafeInteger(limit) ||
      limit < 0 ||
      !Number.isFinite(from) ||
      from < 0
    ) {
      throw new Error("Invalid PID departure query");
    }
    const platforms = this.resolveStop(stopId).filter((id) =>
      this.isPassengerCallAvailable(id, date),
    );
    const rows = await Promise.all(
      platforms.map((id) =>
        super.getDeparturesFromStop(id, date, from, limit, true),
      ),
    );
    return rows
      .flat()
      .sort((a, b) => a.departureSeconds - b.departureSeconds)
      .slice(0, limit);
  }

  override async getTransferRules() {
    const activeRoutes = new Set((await super.getRoutes()).map(({ id }) => id));
    const included = (stop?: StopId) =>
      !stop ||
      this.activeStops.has(stop) ||
      this.normalization.parents.has(stop);
    const trips = new Map<string, boolean>();
    const includedTrip = (id?: string) => {
      if (!id) return true;
      if (!trips.has(id)) {
        const external = this.external("trip", id);
        trips.set(id, external !== undefined && this.includeTrip(external));
      }
      return trips.get(id);
    };
    return (await super.getTransferRules()).filter(
      (rule) =>
        included(rule.fromStopId) &&
        included(rule.toStopId) &&
        (!rule.fromRouteId || activeRoutes.has(rule.fromRouteId)) &&
        (!rule.toRouteId || activeRoutes.has(rule.toRouteId)) &&
        includedTrip(rule.fromTripId) &&
        includedTrip(rule.toTripId),
    );
  }

  async getCivilDepartures(
    id: StopId | StopGroupId,
    civilDate: ServiceDate,
    time: string,
    limit: number,
    occurrence: "earlier" | "later" = "earlier",
  ) {
    if (!Number.isSafeInteger(limit) || limit < 0)
      throw new Error("Invalid departure limit");
    const start = pragueInstant(civilDate, time, occurrence);
    const windows = serviceWindows(
      start,
      start + 12 * 3600,
      this.getMaximumServiceSecond(),
    );
    if (
      !this.coversServiceDate(civilDate) ||
      windows.some(
        ({ serviceDate }) =>
          serviceDate < (this.manifest.advertisedRange.start ?? civilDate),
      )
    ) {
      throw new Error(
        "PID passenger timetable has incomplete coverage for this civil departure query",
      );
    }
    const results = [];
    for (const window of windows) {
      for (const stopId of this.resolveStop(id)) {
        if (!this.isPassengerCallAvailable(stopId, window.serviceDate))
          continue;
        const departures = this.departuresFromSeconds(
          stopId,
          window.serviceDate,
          window.start,
          limit,
          true,
        );
        for (const row of departures) {
          if (
            row.departureSeconds >= window.start &&
            row.departureSeconds <= window.end
          )
            results.push({
              ...row,
              departureEpochSecond: window.anchor + row.departureSeconds,
            });
        }
      }
    }
    return results
      .sort((a, b) => a.departureEpochSecond - b.departureEpochSecond)
      .slice(0, limit);
  }
}
