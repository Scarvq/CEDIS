import type {
  LocalMinute,
  Route,
  RouteId,
  ServiceCalendar,
  ServiceDate,
  Stop,
  StopId,
  StopTime,
  TransferRule,
  Trip,
} from "../transport/model";

export interface TransportRegionInfo {
  readonly id: string;
  readonly name: string;
  readonly timeZone: ServiceCalendar["timeZone"];
  readonly provenance: Stop["provenance"];
}

export interface TransportSourceInfo {
  readonly providerId: string;
  readonly regionName: string;
  readonly kind: "fictional" | "real";
  readonly documentation: string;
  readonly sourceId?: string;
  readonly sourceVersion?: number;
  readonly licensing?: string;
  readonly attribution?: string;
}

export interface TripWithStopTimes extends Trip {
  readonly stopTimes: readonly StopTime[];
}

export interface StopDeparture extends StopTime {
  readonly routeId: RouteId;
  readonly serviceDate: ServiceDate;
  readonly departure: LocalMinute;
}

export interface TransportProviderRecords {
  readonly region: { readonly timeZone: string };
  readonly stop: { readonly id: StopId };
  readonly route: { readonly id: RouteId };
  readonly trip: { readonly id: Trip["id"] };
  readonly call: { readonly id: StopTime["id"] };
  readonly departure: {
    readonly routeId: RouteId;
    readonly departure: LocalMinute;
  };
  readonly transfer: { readonly id: TransferRule["id"] };
}

interface DemoProviderRecords extends TransportProviderRecords {
  readonly region: TransportRegionInfo;
  readonly stop: Stop;
  readonly route: Route;
  readonly trip: Trip;
  readonly call: StopTime;
  readonly departure: StopDeparture;
  readonly transfer: TransferRule;
}

type ProviderTrip<Records extends TransportProviderRecords> =
  Records["trip"] & {
    readonly stopTimes: readonly Records["call"][];
  };

export interface ITransportDataProvider<
  Records extends TransportProviderRecords = DemoProviderRecords,
> {
  getRegionInfo(): Promise<Records["region"]>;
  getStops(): Promise<readonly Records["stop"][]>;
  getStopById(stopId: StopId): Promise<Records["stop"] | undefined>;
  getRoutes(): Promise<readonly Records["route"][]>;
  getRouteById(routeId: RouteId): Promise<Records["route"] | undefined>;
  getTrips(serviceDate: string): Promise<readonly ProviderTrip<Records>[]>;
  getTripsByRouteId(
    routeId: RouteId,
    serviceDate: string,
  ): Promise<readonly ProviderTrip<Records>[]>;
  getDeparturesFromStop(
    stopId: StopId,
    serviceDate: string,
    fromMinutes: LocalMinute,
    limit: number,
  ): Promise<readonly Records["departure"][]>;
  getTransferRules(): Promise<readonly Records["transfer"][]>;
  getSourceInfo(): TransportSourceInfo;
  isFictional(): boolean;
  isEnabled(): boolean;
}
