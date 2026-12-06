import type { RouteId, StopId, TripId } from "../../transport/model";
import { StaticNetworkProvider } from "../static-provider.ts";
import { pidFeed } from "./gtfs-adapter.ts";

export class PidStaticProvider extends StaticNetworkProvider {
  constructor(snapshotDirectory: string) {
    super(snapshotDirectory, pidFeed.providerId);
  }

  async getRouteOperators(routeId: RouteId) {
    const id = this.external("route", routeId);
    if (id === undefined) return [];
    return this.rows<{
      operator: string;
      name: string;
      licence_number: string | null;
    }>(
      "SELECT operator, name, licence_number FROM pid_route_operators WHERE route = ? ORDER BY operator",
      id,
    ).map(({ operator, name, licence_number }) => ({
      ...this.record("operator", operator),
      name,
      licenceNumber: licence_number ?? undefined,
    }));
  }

  async getStopMetadata(stopId: StopId) {
    return this.extensions<{
      nodeId: string | null;
      poleId: string | null;
      zoneRegionType: number | null;
    }>("stops", "stop", stopId);
  }

  async getRouteMetadata(routeId: RouteId) {
    return this.extensions<{
      night: number | null;
      regional: number | null;
      substituteTransport: number | null;
    }>("routes", "route", routeId);
  }

  async getTripMetadata(tripId: TripId) {
    return this.extensions<{
      exceptional: number | null;
      operatorId: string | null;
      operationType: number | null;
    }>("trips", "trip", tripId);
  }

  async getCallOperationType(tripId: TripId, sequence: number) {
    const trip = this.external("trip", tripId);
    if (trip === undefined) return;
    const [record] = this.rows<{ extensions: string | null }>(
      "SELECT extensions FROM calls WHERE trip = ? AND sequence = ?",
      trip,
      sequence,
    );
    if (record?.extensions)
      return (JSON.parse(record.extensions) as { operationType: number })
        .operationType;
  }

  private extensions<Value>(
    table: "stops" | "routes" | "trips",
    prefix: string,
    id: string,
  ): Value | undefined {
    const external = this.external(prefix, id);
    if (external === undefined) return;
    const [record] = this.rows<{ extensions: string | null }>(
      "SELECT extensions FROM " + table + " WHERE id = ?",
      external,
    );
    if (record?.extensions) return JSON.parse(record.extensions) as Value;
  }
}
