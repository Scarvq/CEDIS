import {
  demoProvenance,
  demoRoutes,
  demoSource,
  demoStops,
  demoTransferRules,
} from "../../transport/demo/catalog";
import { materializeDemoDay } from "../../transport/demo/materialize";
import type {
  LocalMinute,
  Route,
  RouteId,
  ServiceCalendar,
  Stop,
  StopId,
  StopTime,
  TransferRule,
} from "../../transport/model";
import { TransportProviderError } from "../errors";
import type {
  ITransportDataProvider,
  StopDeparture,
  TransportRegionInfo,
  TransportSourceInfo,
  TripWithStopTimes,
} from "../types";

export const CEDIS_DEMO_PROVIDER_ID = "cedis-demo";

function validateId(id: string, namespace: "route" | "stop") {
  const prefix = namespace + ":";
  if (
    typeof id !== "string" ||
    !id.startsWith(prefix) ||
    id.length === prefix.length ||
    /\s/.test(id)
  ) {
    throw new TransportProviderError("INVALID_QUERY_PARAMETERS");
  }
}

export class CedisDemoProvider implements ITransportDataProvider {
  readonly #calendar: ServiceCalendar | undefined;

  constructor(calendar?: ServiceCalendar) {
    this.#calendar = structuredClone(calendar);
  }

  async getRegionInfo(): Promise<TransportRegionInfo> {
    return {
      id: "region:cedis-demo",
      name: demoSource.name,
      timeZone: "Europe/Prague",
      provenance: { ...demoProvenance },
    };
  }

  async getStops(): Promise<readonly Stop[]> {
    return structuredClone(demoStops);
  }

  async getStopById(stopId: StopId): Promise<Stop | undefined> {
    validateId(stopId, "stop");
    return structuredClone(demoStops.find((stop) => stop.id === stopId));
  }

  async getRoutes(): Promise<readonly Route[]> {
    return structuredClone(demoRoutes);
  }

  async getRouteById(routeId: RouteId): Promise<Route | undefined> {
    validateId(routeId, "route");
    return structuredClone(demoRoutes.find((route) => route.id === routeId));
  }

  async getTrips(serviceDate: string): Promise<readonly TripWithStopTimes[]> {
    return this.#queryTrips(serviceDate);
  }

  async getTripsByRouteId(
    routeId: RouteId,
    serviceDate: string,
  ): Promise<readonly TripWithStopTimes[]> {
    validateId(routeId, "route");
    return this.#queryTrips(serviceDate, routeId);
  }

  async getDeparturesFromStop(
    stopId: StopId,
    serviceDate: string,
    fromMinutes: LocalMinute,
    limit: number,
  ): Promise<readonly StopDeparture[]> {
    validateId(stopId, "stop");
    if (
      !Number.isInteger(fromMinutes) ||
      fromMinutes < 0 ||
      fromMinutes >= 24 * 60 ||
      !Number.isSafeInteger(limit) ||
      limit < 1
    ) {
      throw new TransportProviderError("INVALID_QUERY_PARAMETERS");
    }

    const day = this.#loadDay(serviceDate);
    const trips = new Map(day.trips.map((trip) => [trip.id, trip]));
    const departures: StopDeparture[] = [];
    for (const call of day.stopTimes) {
      if (
        call.stopId !== stopId ||
        call.departure === null ||
        call.departure < fromMinutes
      )
        continue;

      const trip = trips.get(call.tripId);
      if (!trip) throw new TransportProviderError("PROVIDER_UNAVAILABLE");

      departures.push({
        ...call,
        routeId: trip.routeId,
        serviceDate: trip.serviceDate,
        departure: call.departure,
      });
    }

    // Canonical call IDs use ASCII. Code-unit ordering is independent of the host locale.
    departures.sort(
      (a, b) =>
        a.departure - b.departure || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    return structuredClone(departures.slice(0, limit));
  }

  async getTransferRules(): Promise<readonly TransferRule[]> {
    return structuredClone(demoTransferRules);
  }

  getSourceInfo(): TransportSourceInfo {
    return {
      providerId: CEDIS_DEMO_PROVIDER_ID,
      regionName: demoSource.name,
      kind: demoSource.kind,
      sourceId: demoSource.id,
      sourceVersion: demoSource.version,
      documentation: "docs/demo-region.md",
    };
  }

  isFictional(): boolean {
    return true;
  }

  isEnabled(): boolean {
    return true;
  }

  #queryTrips(
    serviceDate: string,
    routeId?: RouteId,
  ): readonly TripWithStopTimes[] {
    const day = this.#loadDay(serviceDate);
    const selected =
      routeId === undefined
        ? day.trips
        : day.trips.filter((trip) => trip.routeId === routeId);
    const trips = new Map(
      selected.map((trip) => [
        trip.id,
        { ...trip, stopTimes: [] as StopTime[] },
      ]),
    );

    for (const call of day.stopTimes) {
      trips.get(call.tripId)?.stopTimes.push(call);
    }

    return structuredClone([...trips.values()]);
  }

  #loadDay(serviceDate: string) {
    if (typeof serviceDate !== "string") {
      throw new TransportProviderError("INVALID_SERVICE_DATE");
    }

    try {
      return materializeDemoDay(serviceDate, this.#calendar);
    } catch (cause) {
      const code =
        cause instanceof RangeError
          ? "INVALID_SERVICE_DATE"
          : "PROVIDER_UNAVAILABLE";
      throw new TransportProviderError(code, { cause });
    }
  }
}
