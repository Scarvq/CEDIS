import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DatabaseSync,
  type SQLInputValue,
  type StatementSync,
} from "node:sqlite";
import type {
  CalendarId,
  IsoWeekday,
  RouteId,
  ServiceDate,
  StopId,
  TripId,
} from "../transport/model";
import type {
  CallPermission,
  NetworkMode,
  NetworkRoute,
  NetworkServiceCalendar,
  NetworkStop,
  NetworkStopTime,
  NetworkTransfer,
  NetworkTrip,
  RealRecord,
  RouteGeometry,
  ShapeId,
  StopGroup,
  TransportAgency,
} from "../transport/network";
import type {
  ITransportDataProvider,
  TransportSourceInfo,
} from "../providers/types";
import type { GtfsManifest } from "./importer.ts";
import {
  activeOnDate,
  serviceDayParameters,
  snapshotVersion,
  validServiceDate,
} from "./schema.ts";

interface NetworkRegion {
  readonly id: string;
  readonly name: string;
  readonly timeZone: string;
  readonly provenance: RealRecord<string>["provenance"];
}

interface NetworkDeparture extends NetworkStopTime {
  readonly routeId: RouteId;
  readonly serviceDate: ServiceDate;
  readonly departure: number;
  readonly departureSeconds: number;
}

interface NetworkRecords {
  readonly region: NetworkRegion;
  readonly stop: NetworkStop;
  readonly route: NetworkRoute;
  readonly trip: NetworkTrip;
  readonly call: NetworkStopTime;
  readonly departure: NetworkDeparture;
  readonly transfer: NetworkTransfer;
}

const kinds: readonly NetworkStop["kind"][] = [
  "platform",
  "station",
  "entrance",
  "node",
  "boarding-area",
];
const permissions: readonly CallPermission[] = [
  "regular",
  "none",
  "phone",
  "coordinate",
];
const policies: readonly NetworkTransfer["policy"][] = [
  "recommended",
  "timed",
  "minimum",
  "prohibited",
  "stay-onboard",
  "reboard",
];
const weekdays: readonly IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];

type StopRow = {
  id: string;
  name: string;
  kind: number;
  lat: number | null;
  lon: number | null;
  parent: string | null;
  platform: string | null;
  fare_zone: string | null;
  group_id: string | null;
  modes: string | null;
};
type RouteRow = {
  id: string;
  agency: string;
  line: string;
  name: string | null;
  mode: NetworkMode;
};
type CallRow = {
  trip: string;
  stop: string;
  sequence: number;
  arrival: number | null;
  departure: number | null;
  pickup: number;
  dropoff: number;
  distance: number | null;
};
type TripRow = {
  id: string;
  route: string;
  service: string;
  shape: string | null;
  direction: 0 | 1 | null;
  headsign: string | null;
  public_id: string | null;
  block: string | null;
};
type TransferRow = {
  id: string;
  from_stop: string | null;
  to_stop: string | null;
  from_route: string | null;
  to_route: string | null;
  from_trip: string | null;
  to_trip: string | null;
  policy: number;
  min_wait: number | null;
  max_wait: number | null;
};

const stopProjection = `
  SELECT p.*, m.group_id,
    (SELECT group_concat(mode) FROM stop_modes WHERE stop = p.id) AS modes
  FROM stops p LEFT JOIN stop_members m ON m.stop = p.id
`;

function minutes(seconds: number | null) {
  return seconds === null ? null : seconds / 60;
}

export class StaticNetworkProvider implements ITransportDataProvider<NetworkRecords> {
  readonly manifest: GtfsManifest;
  protected readonly db: DatabaseSync;

  private readonly allowedModes?: readonly NetworkMode[];

  constructor(
    directory: string,
    expectedProvider?: string,
    allowedModes?: readonly NetworkMode[],
  ) {
    this.allowedModes = allowedModes;

    this.manifest = JSON.parse(
      readFileSync(
        /* turbopackIgnore: true */ join(directory, "manifest.json"),
        "utf8",
      ),
    ) as GtfsManifest;
    if (
      this.manifest.version !== snapshotVersion ||
      !/^[a-z][a-z0-9-]*$/.test(this.manifest.source.providerId)
    ) {
      throw new Error("Unsupported GTFS snapshot");
    }
    if (
      expectedProvider &&
      this.manifest.source.providerId !== expectedProvider
    ) {
      throw new Error(
        "Snapshot belongs to " +
          this.manifest.source.providerId +
          ", expected " +
          expectedProvider,
      );
    }
    this.db = new DatabaseSync(
      /* turbopackIgnore: true */ join(directory, "network.sqlite"),
      {
        readOnly: true,
      },
    );
  }

  close() {
    this.db.close();
  }

  isEnabled() {
    return this.db.isOpen;
  }
  isFictional() {
    return false;
  }

  getSourceInfo(): TransportSourceInfo {
    const { attribution, documentation, license, providerId, regionName } =
      this.manifest.source;
    return {
      providerId,
      regionName,
      kind: "real",
      sourceId: "source:" + providerId,
      documentation,
      licensing: license,
      attribution,
    };
  }

  async getRegionInfo(): Promise<NetworkRegion> {
    return {
      id: this.manifest.source.providerId,
      name: this.manifest.source.regionName,
      timeZone: this.manifest.timeZone,
      provenance: this.provenance(),
    };
  }

  protected scoped<Prefix extends string>(
    type: Prefix,
    external: string,
  ): `${Prefix}:${string}` {
    return `${type}:${this.manifest.source.providerId}:${encodeURIComponent(external)}`;
  }

  protected external(type: string, id: string): string | undefined {
    const prefix = type + ":" + this.manifest.source.providerId + ":";
    if (!id.startsWith(prefix)) return;
    try {
      const decoded = decodeURIComponent(id.slice(prefix.length));
      return this.scoped(type, decoded) === id ? decoded : undefined;
    } catch {
      return undefined;
    }
  }

  private provenance(): RealRecord<string>["provenance"] {
    return {
      kind: "real",
      sourceId: "source:" + this.manifest.source.providerId,
    };
  }

  protected record<Prefix extends string>(
    type: Prefix,
    externalId: string,
  ): RealRecord<`${Prefix}:${string}`> {
    return {
      id: this.scoped(type, externalId),
      externalId,
      provenance: this.provenance(),
    };
  }

  protected rows<Row>(sql: string, ...args: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...args) as unknown as Row[];
  }

  protected stop(row: StopRow): NetworkStop {
    return {
      ...this.record("stop", row.id),
      name: row.name,
      kind: kinds[row.kind],
      latitude: row.lat,
      longitude: row.lon,
      parentId:
        row.parent === null ? undefined : this.scoped("stop", row.parent),
      groupId:
        row.group_id === null
          ? undefined
          : this.scoped("stop-group", row.group_id),
      platform: row.platform ?? undefined,
      fareZone: row.fare_zone ?? undefined,
      modes: (row.modes?.split(",") ?? []) as NetworkMode[],
    };
  }

  protected allStopsWithExtensions() {
    return this.rows<StopRow & { extensions: string | null }>(
      stopProjection + " ORDER BY p.id",
    );
  }

  async getStops(): Promise<readonly NetworkStop[]> {
    return this.rows<StopRow>(
      stopProjection + " WHERE m.stop IS NOT NULL ORDER BY p.id",
    ).map((row) => this.stop(row));
  }

  async getStopById(stopId: StopId): Promise<NetworkStop | undefined> {
    const id = this.external("stop", stopId);
    if (id === undefined) return;
    const [row] = this.rows<StopRow>(stopProjection + " WHERE p.id = ?", id);
    return row && this.stop(row);
  }

  async getStopGroups(): Promise<readonly StopGroup[]> {
    type GroupRow = {
      id: string;
      name: string;
      lat: number;
      lon: number;
      stop: string;
      mode: NetworkMode;
    };
    const groups = new Map<
      string,
      StopGroup & { stopIds: StopId[]; modes: NetworkMode[] }
    >();
    for (const row of this.rows<GroupRow>(`
      SELECT g.*, m.stop, modes.mode FROM stop_groups g JOIN stop_members m ON m.group_id = g.id
      JOIN stop_modes modes ON modes.stop = m.stop ORDER BY g.id, m.stop, modes.mode
    `)) {
      let group = groups.get(row.id);
      if (!group) {
        group = {
          id: this.scoped("stop-group", row.id),
          name: row.name,
          latitude: row.lat,
          longitude: row.lon,
          stopIds: [],
          modes: [],
        };
        groups.set(row.id, group);
      }
      const stopId = this.scoped("stop", row.stop);
      if (group.stopIds.at(-1) !== stopId) group.stopIds.push(stopId);
      if (!group.modes.includes(row.mode)) group.modes.push(row.mode);
    }
    return [...groups.values()];
  }

  async getAgencies(): Promise<readonly TransportAgency[]> {
    return this.rows<{
      id: string;
      name: string;
      website: string;
      timezone: string;
      language: string | null;
    }>("SELECT * FROM agencies ORDER BY id").map((row) => ({
      ...this.record("agency", row.id),
      name: row.name,
      website: row.website,
      timeZone: row.timezone,
      language: row.language ?? undefined,
    }));
  }

  private route(row: RouteRow): NetworkRoute {
    return {
      ...this.record("route", row.id),
      agencyId: this.scoped("agency", row.agency),
      lineCode: row.line,
      name: row.name ?? undefined,
      mode: row.mode,
    };
  }

  // Aliases are chosen by these fixed queries; mode literals are SQL-escaped.
  private routeFilter(alias: string) {
    if (!this.allowedModes) return "1";
    const modes = this.allowedModes.map(
      (mode) => "'" + mode.replaceAll("'", "''") + "'",
    );
    return alias + ".mode IN (" + modes.join(",") + ")";
  }

  private includeTripStatement?: StatementSync;
  protected includeTrip(id: string) {
    this.includeTripStatement ??= this.db.prepare(
      "SELECT 1 FROM trips t JOIN routes r ON r.id=t.route WHERE t.id=? AND " +
        this.routeFilter("r"),
    );
    return !!this.includeTripStatement.get(id);
  }

  async getRoutes() {
    return this.rows<RouteRow>(
      "SELECT r.* FROM routes r WHERE " +
        this.routeFilter("r") +
        " ORDER BY r.id",
    ).map((row) => this.route(row));
  }

  async getRouteById(routeId: RouteId) {
    const id = this.external("route", routeId);
    if (id === undefined) return;
    const [row] = this.rows<RouteRow>(
      "SELECT r.* FROM routes r WHERE r.id = ? AND " + this.routeFilter("r"),
      id,
    );
    return row && this.route(row);
  }

  async getServiceCalendar(
    calendarId: CalendarId,
  ): Promise<NetworkServiceCalendar | undefined> {
    const id = this.external("calendar", calendarId);
    if (id === undefined) return;
    const [row] = this.rows<{
      id: string;
      start: ServiceDate | null;
      end: ServiceDate | null;
      weekday_mask: number;
    }>("SELECT * FROM services WHERE id = ?", id);
    if (!row) return;
    const exceptions = this.rows<{ date: ServiceDate; runs: number }>(
      "SELECT date, runs FROM exceptions WHERE service = ? ORDER BY date",
      id,
    ).map(({ date, runs }) => ({ date, runs: runs === 1 }));
    return {
      ...this.record("calendar", id),
      timeZone: this.manifest.timeZone,
      exceptions,
      weekly:
        row.start && row.end
          ? {
              startDate: row.start,
              endDate: row.end,
              weekdays: weekdays.filter(
                (day) => row.weekday_mask & (1 << (day - 1)),
              ),
            }
          : undefined,
    };
  }

  private call(row: CallRow): NetworkStopTime {
    return {
      ...this.record("call", JSON.stringify([row.trip, row.sequence])),
      tripId: this.scoped("trip", row.trip),
      stopId: this.scoped("stop", row.stop),
      sequence: row.sequence,
      arrival: minutes(row.arrival),
      departure: minutes(row.departure),
      arrivalSeconds: row.arrival,
      departureSeconds: row.departure,
      pickup: permissions[row.pickup],
      dropOff: permissions[row.dropoff],
      shapeDistance: row.distance ?? undefined,
    };
  }

  private readonly serviceDays = new Map<string, readonly string[]>();
  protected servicesOn(date: string) {
    let services = this.serviceDays.get(date);
    if (!services) {
      services = (
        this.db
          .prepare(`SELECT s.id FROM services s WHERE ${activeOnDate}`)
          .all(serviceDayParameters(date)) as unknown as { id: string }[]
      ).map((row) => row.id);
      this.serviceDays.set(date, services);
      if (this.serviceDays.size > 16)
        this.serviceDays.delete(this.serviceDays.keys().next().value!);
    }
    return services;
  }

  protected tripsOn(
    serviceDate: string,
    route?: string,
    window?: {
      start: number;
      end: number;
      modes?: readonly NetworkMode[];
      includeDriverCoordination?: boolean;
      boardAt?: readonly string[];
      tripIds?: readonly string[];
    },
  ) {
    if (!validServiceDate(serviceDate))
      throw new Error("Expected a valid service date in YYYY-MM-DD format");
    const trips: (NetworkTrip & { stopTimes: NetworkStopTime[] })[] = [];
    const tripSource = window
      ? `WITH eligible AS MATERIALIZED (
          SELECT t.* FROM trips t JOIN routes r ON r.id=t.route
          WHERE t.service IN (SELECT value FROM json_each($services)) AND ${this.routeFilter("r")}
            ${window.modes?.length ? "AND r.mode IN (SELECT value FROM json_each($modes))" : ""}
            AND ${window.tripIds ? "t.id IN (SELECT value FROM json_each($tripIds)) AND " : ""}${window.boardAt ? "t.id IN" : "EXISTS"} (
              SELECT ${window.boardAt ? "b.trip" : "1"} FROM calls b WHERE
                ${window.boardAt ? "b.stop IN (SELECT value FROM json_each($boardAt))" : "b.trip=t.id"}
                AND ${window.includeDriverCoordination ? "b.pickup IN (0, 3)" : "b.pickup=0"}
                AND b.departure BETWEEN $start AND $end
            )
        )`
      : "";
    const tripCalls = this.db.prepare(`
      ${tripSource}
      SELECT t.*, c.trip, c.sequence, c.stop, c.arrival, c.departure, c.pickup, c.dropoff, c.distance
      FROM ${window ? "eligible t" : "trips t JOIN routes r ON r.id = t.route"}
      JOIN calls c ON c.trip = t.id
      ${window ? "" : "WHERE " + "t.service IN (SELECT value FROM json_each($services))" + " AND " + this.routeFilter("r") + (route === undefined ? "" : " AND t.route = $route")}
      ORDER BY t.id, c.sequence
    `);
    const parameters = {
      $services: JSON.stringify(this.servicesOn(serviceDate)),
    };
    let current: (typeof trips)[number] | undefined;
    for (const raw of tripCalls.iterate({
      ...parameters,
      ...(route === undefined ? {} : { $route: route }),
      ...(window ? { $start: window.start, $end: window.end } : {}),
      ...(window?.tripIds ? { $tripIds: JSON.stringify(window.tripIds) } : {}),
      ...(window?.boardAt ? { $boardAt: JSON.stringify(window.boardAt) } : {}),
      ...(window?.modes?.length
        ? { $modes: JSON.stringify(window.modes) }
        : {}),
    })) {
      const row = raw as unknown as TripRow & CallRow;
      if (!current || current.externalId !== row.id) {
        current = {
          ...this.record("trip", row.id),
          routeId: this.scoped("route", row.route),
          calendarId: this.scoped("calendar", row.service),
          shapeId:
            row.shape === null ? undefined : this.scoped("shape", row.shape),
          direction:
            row.direction === null
              ? undefined
              : row.direction === 0
                ? "forward"
                : "reverse",
          headsign: row.headsign ?? undefined,
          publicId: row.public_id ?? undefined,
          blockId: row.block ?? undefined,
          serviceDate,
          stopTimes: [],
        };
        trips.push(current);
      }
      current.stopTimes.push(this.call(row));
    }
    return trips;
  }

  private maximumTripSpans?: readonly { mode: NetworkMode; maximum: number }[];
  getMaximumTripSpan(modes?: readonly NetworkMode[]) {
    this.maximumTripSpans ??= this.db
      .prepare(
        `SELECT mode,max(span) AS maximum FROM (
      SELECT r.mode,max(coalesce(c.arrival,c.departure))-min(coalesce(c.departure,c.arrival)) AS span
      FROM calls c CROSS JOIN trips t ON t.id=c.trip CROSS JOIN routes r ON r.id=t.route GROUP BY c.trip
    ) GROUP BY mode`,
      )
      .all() as unknown as { mode: NetworkMode; maximum: number }[];
    return Math.max(
      0,
      ...this.maximumTripSpans
        .filter(
          (row) => (modes ?? this.allowedModes)?.includes(row.mode) ?? true,
        )
        .map((row) => row.maximum),
    );
  }

  getReachabilityRouteStops() {
    const rows = this.db
      .prepare(
        `WITH eligible AS MATERIALIZED (SELECT t.id,t.route FROM trips t JOIN routes r ON r.id=t.route WHERE ${this.routeFilter("r")}) SELECT DISTINCT t.route,c.stop FROM eligible t CROSS JOIN calls c ON c.trip=t.id`,
      )
      .all() as unknown as { route: string; stop: string }[];
    return rows.map(
      ({ stop, route }) =>
        [this.scoped("route", route), this.scoped("stop", stop)] as const,
    );
  }

  private reachabilityServices?: ReadonlyMap<string, readonly RouteId[]>;
  getReachabilityRoutesOn(serviceDate: string) {
    if (!validServiceDate(serviceDate)) throw new Error("Invalid service date");
    if (!this.reachabilityServices) {
      const byService = new Map<string, RouteId[]>();
      const rows = this.db
        .prepare(
          `SELECT DISTINCT t.service,t.route FROM trips t JOIN routes r ON r.id=t.route WHERE ${this.routeFilter("r")}`,
        )
        .iterate() as Iterable<{ service: string; route: string }>;
      for (const { service, route } of rows) {
        const routes = byService.get(service);
        const id = this.scoped("route", route);
        if (routes) routes.push(id);
        else byService.set(service, [id]);
      }
      this.reachabilityServices = byService;
    }
    const active = new Set<RouteId>();
    for (const service of this.servicesOn(serviceDate))
      for (const route of this.reachabilityServices.get(service) ?? [])
        active.add(route);
    return active;
  }

  getFirstBoardingSecond(
    serviceDate: string,
    start: number,
    end: number,
    stops: readonly StopId[],
    modes?: readonly NetworkMode[],
  ) {
    if (
      !validServiceDate(serviceDate) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start
    )
      throw new Error("Invalid boarding window");
    const poles = stops.flatMap((id) => this.external("stop", id) ?? []);
    const row = this.db
      .prepare(
        `SELECT min(c.departure) AS departure
      FROM calls c CROSS JOIN trips t ON t.id=c.trip CROSS JOIN routes r ON r.id=t.route
      WHERE c.stop IN (SELECT value FROM json_each($stops)) AND c.departure BETWEEN $start AND $end
      AND c.pickup IN (0,3) AND t.service IN (SELECT value FROM json_each($services)) AND ${this.routeFilter("r")}
      ${modes?.length ? "AND r.mode IN (SELECT value FROM json_each($modes))" : ""}
    `,
      )
      .get({
        $stops: JSON.stringify(poles),
        $start: start,
        $end: end,
        $services: JSON.stringify(this.servicesOn(serviceDate)),
        ...(modes?.length ? { $modes: JSON.stringify(modes) } : {}),
      }) as { departure: number | null };
    return row.departure ?? undefined;
  }

  async getTrips(serviceDate: string) {
    return this.tripsOn(serviceDate);
  }

  async getTripsInServiceWindow(
    serviceDate: string,
    start: number,
    end: number,
    modes?: readonly NetworkMode[],
    options?: {
      includeDriverCoordination?: boolean;
      boardAt?: readonly StopId[];
    },
  ) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start > end
    ) {
      throw new Error("Invalid service-day time window");
    }
    return this.tripsOn(serviceDate, undefined, {
      start,
      end,
      modes,
      includeDriverCoordination: options?.includeDriverCoordination,
      boardAt: options?.boardAt?.flatMap(
        (id) => this.external("stop", id) ?? [],
      ),
    });
  }

  async getTripsByRouteId(routeId: RouteId, serviceDate: string) {
    const route = this.external("route", routeId);
    return route === undefined ? [] : this.tripsOn(serviceDate, route);
  }

  async getDeparturesFromStop(
    stopId: StopId,
    serviceDate: string,
    fromMinutes: number,
    limit: number,
    regularOnly = false,
  ): Promise<NetworkDeparture[]> {
    return this.departuresFromSeconds(
      stopId,
      serviceDate,
      fromMinutes * 60,
      limit,
      regularOnly,
    );
  }

  protected departuresFromSeconds(
    stopId: StopId,
    serviceDate: string,
    fromSeconds: number,
    limit: number,
    regularOnly: boolean,
    includeDriverCoordination = false,
    requireOnwardStop = false,
  ): (NetworkDeparture & { headsign?: string })[] {
    if (!validServiceDate(serviceDate))
      throw new Error("Expected a valid service date in YYYY-MM-DD format");
    if (
      !Number.isFinite(fromSeconds) ||
      fromSeconds < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 0
    ) {
      throw new Error("Invalid departure time or limit");
    }
    const stop = this.external("stop", stopId);
    if (stop === undefined) return [];
    const pickup = includeDriverCoordination
      ? "c.pickup IN (0, 3)"
      : regularOnly
        ? "c.pickup = 0"
        : "c.pickup != 1";
    const statement = this.db.prepare(`
      SELECT c.*, t.route, t.headsign FROM calls c JOIN trips t ON t.id = c.trip JOIN services s ON s.id = t.service JOIN routes r ON r.id=t.route
      WHERE c.stop = $stop AND c.departure >= $seconds AND ${pickup} AND ${activeOnDate} AND ${this.routeFilter("r")}
      ${requireOnwardStop ? "AND EXISTS (SELECT 1 FROM calls onward WHERE onward.trip = c.trip AND onward.sequence > c.sequence AND onward.dropoff IN (0, 3))" : ""}
      ORDER BY c.departure, c.trip, c.sequence LIMIT $limit
    `);
    return (
      statement.all({
        ...serviceDayParameters(serviceDate),
        $stop: stop,
        $seconds: fromSeconds,
        $limit: limit,
      }) as unknown as (CallRow & {
        route: string;
        departure: number;
        headsign: string | null;
      })[]
    ).map((row) => ({
      ...this.call(row),
      routeId: this.scoped("route", row.route),
      serviceDate,
      departure: row.departure / 60,
      departureSeconds: row.departure,
      ...(includeDriverCoordination && { headsign: row.headsign ?? undefined }),
    }));
  }

  private geometry(id: string): RouteGeometry | undefined {
    const rows = this.rows<{
      lat: number;
      lon: number;
      distance: number | null;
    }>(
      "SELECT lat, lon, distance FROM shape_points WHERE shape = ? ORDER BY sequence",
      id,
    );
    return rows.length
      ? {
          ...this.record("shape", id),
          type: "LineString",
          coordinates: rows.map(({ lon, lat }) => [lon, lat]),
          distances: rows.map(({ distance }) => distance),
        }
      : undefined;
  }

  async getShape(shapeId: ShapeId) {
    const id = this.external("shape", shapeId);
    if (id === undefined) return;
    if (
      this.allowedModes &&
      !this.db
        .prepare(
          "SELECT 1 FROM trips t JOIN routes r ON r.id=t.route WHERE t.shape=? AND " +
            this.routeFilter("r") +
            " LIMIT 1",
        )
        .get(id)
    )
      return;
    return this.geometry(id);
  }

  async getTripGeometry(tripId: TripId) {
    const id = this.external("trip", tripId);
    if (id === undefined) return;
    const [row] = this.rows<{ shape: string | null }>(
      "SELECT t.shape FROM trips t JOIN routes r ON r.id=t.route WHERE t.id = ? AND " +
        this.routeFilter("r"),
      id,
    );
    return row?.shape ? this.geometry(row.shape) : undefined;
  }

  async getRouteGeometry(routeId: RouteId) {
    const id = this.external("route", routeId);
    if (id === undefined) return [];
    return this.rows<{ shape: string }>(
      "SELECT DISTINCT t.shape FROM trips t JOIN routes r ON r.id=t.route WHERE t.route = ? AND t.shape IS NOT NULL AND " +
        this.routeFilter("r") +
        " ORDER BY t.shape",
      id,
    ).flatMap(({ shape }) => this.geometry(shape) ?? []);
  }

  async getTransferRules(): Promise<readonly NetworkTransfer[]> {
    return this.rows<TransferRow>("SELECT * FROM transfers ORDER BY id").map(
      (row) => ({
        ...this.record("transfer", row.id),
        policy: policies[row.policy],
        fromStopId:
          row.from_stop === null
            ? undefined
            : this.scoped("stop", row.from_stop),
        toStopId:
          row.to_stop === null ? undefined : this.scoped("stop", row.to_stop),
        fromRouteId:
          row.from_route === null
            ? undefined
            : this.scoped("route", row.from_route),
        toRouteId:
          row.to_route === null
            ? undefined
            : this.scoped("route", row.to_route),
        fromTripId:
          row.from_trip === null
            ? undefined
            : this.scoped("trip", row.from_trip),
        toTripId:
          row.to_trip === null ? undefined : this.scoped("trip", row.to_trip),
        minimumSeconds: row.min_wait ?? undefined,
        maximumWaitSeconds: row.max_wait ?? undefined,
      }),
    );
  }
}
