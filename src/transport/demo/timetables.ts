import type { LocalMinute } from "../model";
import type { DemoRouteId } from "./catalog";

export const demoOperatingWindow = {
  firstMinute: 5 * 60,
  lastMinute: 22 * 60,
} as const;

type DwellOffsets = readonly [arrival: number, departure: number];

export interface TimetableProfile {
  readonly firstDeparture: LocalMinute;
  readonly headwayMinutes: 15 | 60;
  readonly durationMinutes: number;
  readonly intermediateOffsets: readonly DwellOffsets[];
}

function profile(
  minutesAfterOpening: number,
  headwayMinutes: TimetableProfile["headwayMinutes"],
  durationMinutes: number,
  ...intermediateOffsets: DwellOffsets[]
): TimetableProfile {
  return {
    firstDeparture: demoOperatingWindow.firstMinute + minutesAfterOpening,
    headwayMinutes,
    durationMinutes,
    intermediateOffsets,
  };
}

export const demoTimetableProfiles = {
  "route:R-101": profile(4, 60, 34, [7, 8], [15, 17], [25, 26]),
  "route:R-102": profile(11, 60, 35, [8, 9], [16, 18], [26, 27]),
  "route:S-201": profile(30, 60, 25, [10, 12]),
  "route:S-202": profile(35, 60, 24, [12, 14]),
  "route:R-301": profile(3, 60, 48, [10, 11], [22, 27], [37, 38]),
  "route:R-302": profile(7, 60, 46, [11, 12], [22, 25], [36, 37]),
  "route:S-401": profile(25, 60, 34, [16, 18]),
  "route:S-402": profile(23, 60, 35, [16, 18]),
  "route:R-501": profile(12, 60, 26, [13, 14]),
  "route:R-502": profile(2, 60, 25, [12, 13]),
  "route:S-601": profile(36, 60, 18),
  "route:S-602": profile(32, 60, 17),
  "route:B-12-f": profile(12, 60, 46, [18, 20]),
  "route:B-12-r": profile(9, 60, 48, [27, 29]),
  "route:B-24-f": profile(6, 60, 51, [28, 30]),
  "route:B-24-r": profile(5, 60, 53, [22, 24]),
  "route:B-31-f": profile(30, 60, 28),
  "route:B-31-r": profile(15, 60, 29),
  "route:T-1-f": profile(5, 15, 10, [3, 4], [7, 8]),
  "route:T-1-r": profile(0, 15, 12, [3, 4], [7, 8]),
  "route:T-2-f": profile(8, 15, 13, [4, 5]),
  "route:T-2-r": profile(3, 15, 14, [8, 9]),
} as const satisfies Record<DemoRouteId, TimetableProfile>;
