import { TransportProviderError } from "./errors";
import type { ITransportDataProvider, TransportSourceInfo } from "./types";

function rejectQuery(): Promise<never> {
  return Promise.reject(new TransportProviderError("PROVIDER_DISABLED"));
}

export abstract class DisabledTransportProvider implements ITransportDataProvider {
  readonly #sourceInfo: TransportSourceInfo;

  protected constructor(sourceInfo: TransportSourceInfo) {
    this.#sourceInfo = { ...sourceInfo };
  }

  readonly getRegionInfo = rejectQuery;
  readonly getStops = rejectQuery;
  readonly getStopById: ITransportDataProvider["getStopById"] = rejectQuery;
  readonly getRoutes = rejectQuery;
  readonly getRouteById: ITransportDataProvider["getRouteById"] = rejectQuery;
  readonly getTrips: ITransportDataProvider["getTrips"] = rejectQuery;
  readonly getTripsByRouteId: ITransportDataProvider["getTripsByRouteId"] =
    rejectQuery;
  readonly getDeparturesFromStop: ITransportDataProvider["getDeparturesFromStop"] =
    rejectQuery;
  readonly getTransferRules = rejectQuery;

  getSourceInfo(): TransportSourceInfo {
    return { ...this.#sourceInfo };
  }

  isFictional(): boolean {
    return false;
  }

  isEnabled(): boolean {
    return false;
  }
}
