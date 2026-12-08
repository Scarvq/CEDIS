import type { NetworkMode } from "../../transport/network";
import type { RouteId, StopId, TripId } from "../../transport/model";
import { StaticNetworkProvider } from "../static-provider.ts";
import type { PidStopEvidence } from "./normalize.ts";
import { pidFeed } from "./gtfs-adapter.ts";

export class PidStaticProvider extends StaticNetworkProvider {
  constructor(
    snapshotDirectory: string,
    allowedModes?: readonly NetworkMode[],
  ) {
    super(snapshotDirectory, pidFeed.providerId, allowedModes);
  }

  async getStopEvidence(): Promise<readonly PidStopEvidence[]> {
    return this.allStopsWithExtensions().map((row) => {
      const ext = JSON.parse(row.extensions ?? "{}") as {
        nodeId?: string;
        poleId?: string;
        zoneRegionType?: number;
      };
      return { stop: this.stop(row), ...ext, passenger: row.group_id !== null };
    });
  }

  getMaximumServiceSecond() {
    return Number(
      this.db
        .prepare(
          "SELECT max(t) AS second FROM (SELECT max(arrival) AS t FROM calls UNION ALL SELECT max(departure) AS t FROM calls)",
        )
        .get()?.second ?? 0,
    );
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
    return this.getRouteMetadataSync(routeId);
  }

  protected getRouteMetadataSync(routeId: RouteId) {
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
