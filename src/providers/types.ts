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

export interface ITransportDataProvider {
  getRegionInfo(): Promise<TransportRegionInfo>;
  getStops(): Promise<readonly Stop[]>;
  getStopById(stopId: StopId): Promise<Stop | undefined>;
  getRoutes(): Promise<readonly Route[]>;
  getRouteById(routeId: RouteId): Promise<Route | undefined>;
  getTrips(serviceDate: string): Promise<readonly TripWithStopTimes[]>;
  getTripsByRouteId(
    routeId: RouteId,
    serviceDate: string,
  ): Promise<readonly TripWithStopTimes[]>;
  getDeparturesFromStop(
    stopId: StopId,
    serviceDate: string,
    fromMinutes: LocalMinute,
    limit: number,
  ): Promise<readonly StopDeparture[]>;
  getTransferRules(): Promise<readonly TransferRule[]>;
  getSourceInfo(): TransportSourceInfo;
  isFictional(): boolean;
  isEnabled(): boolean;
}
