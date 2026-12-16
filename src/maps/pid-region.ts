import { pidSource } from "../journeys/networks";
import { featureCollection, type PassengerMapNetwork } from "./contract";

// The overview is centered on Prague. Journey views fit their actual route geometry.
export const pidRegion: PassengerMapNetwork = {
  ok: true,
  fictional: false,
  schematic: false,
  source: pidSource,
  bounds: [
    [14.21, 49.98],
    [14.68, 50.19],
  ],
  stops: featureCollection([]),
  routes: featureCollection([]),
  omittedRoutes: 0,
  omittedStops: 0,
};
