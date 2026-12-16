import type { PidPassengerProvider } from "../gtfs/pid/PidPassengerProvider";
import type { ServiceDate } from "../transport/model";
import {
  featureCollection,
  type MapPosition,
  type PassengerStopFeature,
  type PassengerMapNetwork,
} from "../maps/contract";
import { isPidMode, pidSource } from "./networks";
import { clipPidShape } from "./pid-shape";
import type { ScheduledCall, ScheduledTrip } from "./scheduled-trip";
import { pragueCivilTime } from "../gtfs/pid/service-time";

type Boarding = Pick<
  Awaited<ReturnType<PidPassengerProvider["getCivilDepartures"]>>[number],
  | "tripId"
  | "routeId"
  | "serviceDate"
  | "stopId"
  | "sequence"
  | "departureSeconds"
  | "departureEpochSecond"
>;

export function civilMinute(epoch: number, base: string) {
  const civil = pragueCivilTime(epoch);
  const days =
    (Date.parse(civil.date + "T00:00:00Z") - Date.parse(base + "T00:00:00Z")) /
    86_400_000;
  const [hours, minutes] = civil.time.split(":").map(Number);
  return days * 1440 + hours * 60 + minutes;
}

export async function pidTripDetail(
  provider: PidPassengerProvider,
  boarding: Boarding,
  date: ServiceDate,
  reference: string,
): Promise<ScheduledTrip | undefined> {
  const route = await provider.getRouteById(boarding.routeId);
  if (!route || !isPidMode(route.mode)) return;
  const mode = route.mode;
  // This is the service day's GTFS clock, which can run past 24:00.
  const second = boarding.departureSeconds;
  const trips = await provider.getTripsInServiceWindow(
    boarding.serviceDate,
    second,
    second,
    [mode],
    { boardAt: [boarding.stopId], includeDriverCoordination: true },
  );
  const trip = trips.find(
    (item) => item.id === boarding.tripId && item.routeId === boarding.routeId,
  );
  if (!trip) return;
  const index = trip.stopTimes.findIndex(
    (item) =>
      item.sequence === boarding.sequence &&
      item.stopId === boarding.stopId &&
      item.departureSeconds === second,
  );
  if (index < 0) return;
  const anchor = boarding.departureEpochSecond - second;
  const minute = (seconds: number | null) =>
    seconds === null ? null : civilMinute(anchor + seconds, date);
  const calls: ScheduledCall[] = [];
  const markers: PassengerStopFeature[] = [];
  const places: { position: MapPosition; shapeDistance?: number }[] = [];
  for (const call of trip.stopTimes.slice(index)) {
    if (call.pickup === "none" && call.dropOff === "none") continue;
    const stop = await provider.getStopById(call.stopId);
    if (!stop) return;
    calls.push({
      name: stop.name,
      arrival: minute(call.arrivalSeconds),
      departure: minute(call.departureSeconds),
      platform: stop.platform,
      requestStop:
        call.pickup === "coordinate" || call.dropOff === "coordinate",
      boardingOnly: call.dropOff === "none",
      alightingOnly: call.pickup === "none",
      phoneBooking: call.pickup === "phone" || call.dropOff === "phone",
    });
    if (stop.longitude === null || stop.latitude === null) continue;
    const position: MapPosition = [stop.longitude, stop.latitude];
    places.push({ position, shapeDistance: call.shapeDistance });
    markers.push({
      type: "Feature",
      id: `stop:call-${calls.length}`,
      geometry: { type: "Point", coordinates: position },
      properties: {
        name: stop.name,
        modes: [mode],
        fictional: false,
        sourceId: "source:pid",
      },
    });
  }
  if (calls.length < 2 || calls[0].departure === null) return;
  const detail: ScheduledTrip = {
    line: route.lineCode,
    mode,
    regional: route.busService === "regional",
    destination: trip.headsign || calls.at(-1)!.name,
    calls,
  };
  if (markers.length !== calls.length || !trip.shapeId) return detail;
  const shape = await provider.getTripGeometry(trip.id).catch(() => undefined);
  const coordinates = shape && clipPidShape(shape, places);
  if (!coordinates) return detail;
  const stopIds = markers.map((item) => item.id);
  const network: PassengerMapNetwork = {
    ok: true,
    fictional: false,
    schematic: false,
    source: pidSource,
    stops: featureCollection(markers),
    omittedRoutes: 0,
    omittedStops: 0,
    routes: featureCollection([
      {
        type: "Feature",
        id: reference,
        geometry: { type: "LineString", coordinates },
        properties: {
          routeId: `route:${reference}`,
          mode,
          lineCode: route.lineCode,
          stopIds,
          fictional: false,
          schematic: false,
          sourceId: "source:pid",
        },
      },
    ]),
  };
  return { ...detail, map: { network, stopIds } };
}
