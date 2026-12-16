import type {
  LocalMinute,
  RouteId,
  ServiceDate,
  StopId,
} from "../../transport/model";
import type {
  NetworkMode,
  NetworkRoute,
  NetworkTransfer,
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
import { prepareSearchTable, type SearchTable } from "./search-index.ts";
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

  static restore(
    directory: string,
    catalog: PidStopCatalog,
    normalized: PidNormalization,
    rules: NetworkTransfer[],
    maximum?: number,
  ) {
    const provider = new PidPassengerProvider(
      directory,
      catalog,
      normalized,
      maximum,
    );
    provider.transferRulesCache = Promise.resolve(rules);
    return provider;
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

  searchTable?: SearchTable;
  private searchStops = new Map<StopId, number>();
  override getFirstBoardingSecond(
    date: string,
    start: number,
    end: number,
    stops: readonly StopId[],
    modes?: readonly NetworkMode[],
  ) {
    const t = this.searchTable;
    if (
      !t ||
      !validServiceDate(date) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start
    )
      return super.getFirstBoardingSecond(date, start, end, stops, modes);
    const active = this.activeTrips(date);
    let earliest = Infinity;
    for (const stop of stops) {
      const s = this.searchStops.get(stop);
      if (s === undefined) continue;
      for (let j = t.boardOffset[s]; j < t.boardOffset[s + 1]; j++) {
        const d = t.boardTime[j];
        if (d < start || d > end || d >= earliest) continue;
        const trip = t.boardTrip[j];
        if (
          active[trip] &&
          (!modes?.length || modes.includes(t.modes[t.route[trip]]))
        )
          earliest = d;
      }
    }
    return earliest === Infinity ? undefined : earliest;
  }
  private readonly activeDays = new Map<string, Uint8Array>();
  async prepareSearch(root: string, id: string) {
    this.searchTable = await prepareSearchTable(
      root,
      id,
      this.db,
      this.manifest,
      pidPassengerModes,
    );
    this.maximumServiceSecond = this.searchTable.maximum;
    this.searchStops = new Map(this.searchTable.stops.map((s, i) => [s, i]));
  }
  activeTrips(date: string) {
    const table = this.searchTable!;
    let active = this.activeDays.get(date);
    if (!active) {
      const services = new Set(this.servicesOn(date));
      const enabled = table.services.map((id) => services.has(id));
      active = new Uint8Array(table.trips.length);
      for (let i = 0; i < active.length; i++)
        active[i] = Number(enabled[table.service[i]]);
      this.activeDays.set(date, active);
      if (this.activeDays.size > 12)
        this.activeDays.delete(this.activeDays.keys().next().value!);
    }
    return active;
  }
  private readonly decoded = new Map<
    string,
    Map<string, ReturnType<PidPassengerProvider["tripsOn"]>[number]>
  >();
  private retainedCalls = 0;

  indexedTrips(date: string, tripIds: readonly string[]) {
    if (!tripIds.length) return [];
    let day = this.decoded.get(date);
    if (!day) this.decoded.set(date, (day = new Map()));
    const missing = tripIds.filter((id) => !day.has(id));
    if (missing.length) {
      const rows = this.tripsOn(date, undefined, {
        start: 0,
        end: this.getMaximumServiceSecond(),
        tripIds: missing,
        includeDriverCoordination: true,
      });
      for (const trip of rows) {
        day.set(trip.externalId, trip);
        this.retainedCalls += trip.stopTimes.length;
      }
    }
    const trips = tripIds
      .map((id) => day.get(id)!)
      .sort((a, b) =>
        a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0,
      );
    // Limit retention by actual call count rather than the number of queries.
    while (this.retainedCalls > 40000 || this.decoded.size > 4) {
      const [key, oldest] = this.decoded.entries().next().value!;
      const row = oldest.values().next().value;
      if (!row) {
        this.decoded.delete(key);
        continue;
      }
      oldest.delete(row.externalId);
      this.retainedCalls -= row.stopTimes.length;
    }
    return trips;
  }
  override getMaximumTripSpan(modes?: readonly NetworkMode[]) {
    const t = this.searchTable;
    if (!t) return super.getMaximumTripSpan(modes);
    return Math.max(
      0,
      ...t.spans.filter((_, i) => !modes || modes.includes(t.modes[i])),
    );
  }
  override getReachabilityRouteStops() {
    const t = this.searchTable;
    if (!t) return super.getReachabilityRouteStops();
    return t.members.flatMap((stops, i) =>
      stops.map((s) => [t.routes[i], t.stops[s]] as const),
    );
  }
  override getReachabilityRoutesOn(date: string) {
    const t = this.searchTable;
    if (!t) return super.getReachabilityRoutesOn(date);
    const active = this.activeTrips(date),
      seen = new Uint8Array(t.routes.length);
    for (let i = 0; i < active.length; i++) if (active[i]) seen[t.route[i]] = 1;
    return new Set(t.routes.filter((_, i) => seen[i]));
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

  // Membership and mode sets change only at a dated pole replacement.
  stopEpoch(date: ServiceDate) {
    return this.coversServiceDate(date) ? this.stopIsValid.epoch(date) : -2;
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

  private routeFlags(
    route: NetworkRoute,
    metadata = this.getRouteMetadataSync(route.id),
  ): NetworkRoute {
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

  private routesCache?: Promise<NetworkRoute[]>;
  private transferRulesCache?: Promise<NetworkTransfer[]>;
  override getRoutes() {
    return (this.routesCache ??= super.getRoutes().then((routes) => {
      const flags = new Map(
        this.rows<{ id: string; extensions: string | null }>(
          "SELECT id,extensions FROM routes",
        ).map((row) => [row.id, row.extensions]),
      );
      return routes.map((route) =>
        this.routeFlags(route, JSON.parse(flags.get(route.externalId) ?? "{}")),
      );
    }));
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

  override getTransferRules() {
    return (this.transferRulesCache ??= this.loadTransferRules());
  }
  private async loadTransferRules() {
    const activeRoutes = new Set((await this.getRoutes()).map(({ id }) => id));
    const included = (stop?: StopId) =>
      !stop ||
      this.activeStops.has(stop) ||
      this.normalization.parents.has(stop);
    const permitted = this.searchTable
      ? new Set(this.searchTable.trips)
      : undefined;
    const trips = new Map<string, boolean>();
    const includedTrip = (id?: string) => {
      if (!id) return true;
      if (!trips.has(id)) {
        const external = this.external("trip", id);
        trips.set(
          id,
          external !== undefined &&
            (permitted?.has(external) ?? this.includeTrip(external)),
        );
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
    includeDriverCoordination = false,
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
          includeDriverCoordination,
          // PID can publish a departure time even at the last stop.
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
