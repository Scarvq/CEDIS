import { messages } from "../../i18n";

const { stops } = messages.showcase;

export type TransportMode = keyof typeof messages.transport;
export type PreviewStop = { name: string; time: Date; platform?: number };
export type PreviewLeg = {
  mode: TransportMode;
  line: string;
  operator: keyof typeof messages.showcase.operators;
  delay: number;
  occupancy: 1 | 2 | 3;
  from: PreviewStop;
  via: readonly PreviewStop[];
  to: PreviewStop;
  amenities: readonly (keyof typeof messages.showcase.amenities)[];
};
export type PreviewJourney = {
  id: string;
  distance: number;
  fare: number;
  legs: readonly [PreviewLeg, ...PreviewLeg[]];
};

function sampleTime(time: string): Date {
  return new Date("2026-11-07T" + time + ":00+01:00");
}

function stop(
  name: keyof typeof stops,
  time: string,
  platform?: number,
): PreviewStop {
  return { name: stops[name], time: sampleTime(time), platform };
}

export const previewDeparture = sampleTime("08:15");
export const previewEndpoints = {
  origin: stops.origin,
  destination: stops.destination,
};

// Fixed, fictional presentation examples for Phase 1.5.
export const previewJourneys = [
  {
    id: "prime-spojeni",
    distance: 291,
    fare: 489,
    legs: [
      {
        mode: "train",
        line: "DV 12",
        operator: "rail",
        delay: 0,
        occupancy: 1,
        from: stop("origin", "08:42", 4),
        via: [stop("meadow", "09:49"), stop("lakes", "11:51")],
        to: stop("destination", "13:05", 6),
        amenities: ["wifi", "bikes", "accessible"],
      },
    ],
  },
  {
    id: "s-prestupem",
    distance: 304,
    fare: 539,
    legs: [
      {
        mode: "train",
        line: "DV 28",
        operator: "rail",
        delay: 3,
        occupancy: 1,
        from: stop("origin", "09:10", 4),
        via: [
          stop("meadow", "09:49"),
          stop("dam", "10:19"),
          stop("lakes", "11:58"),
        ],
        to: stop("exchange", "12:20", 2),
        amenities: ["wifi", "bikes", "accessible", "bistro"],
      },
      {
        mode: "train",
        line: "DV 73",
        operator: "rail",
        delay: 0,
        occupancy: 2,
        from: stop("exchange", "12:34", 1),
        via: [stop("depot", "12:46"), stop("estate", "13:21")],
        to: stop("destination", "13:48", 6),
        amenities: ["wifi", "ac", "reservation", "bistro"],
      },
    ],
  },
  {
    id: "kombinovane-spojeni",
    distance: 312,
    fare: 579,
    legs: [
      {
        mode: "tram",
        line: "DT 12",
        operator: "city",
        delay: 0,
        occupancy: 2,
        from: stop("origin", "09:30"),
        via: [],
        to: stop("meadow", "09:44"),
        amenities: ["accessible"],
      },
      {
        mode: "train",
        line: "DV 27",
        operator: "rail",
        delay: 0,
        occupancy: 2,
        from: stop("meadow", "09:56", 1),
        via: [stop("dam", "10:41")],
        to: stop("exchange", "11:51", 2),
        amenities: ["wifi", "bikes"],
      },
      {
        mode: "trolley",
        line: "DTr 14",
        operator: "regional",
        delay: 0,
        occupancy: 1,
        from: stop("exchange", "12:05"),
        via: [],
        to: stop("depot", "12:39"),
        amenities: ["accessible"],
      },
      {
        mode: "train",
        line: "DV 75",
        operator: "rail",
        delay: 0,
        occupancy: 2,
        from: stop("depot", "12:55", 2),
        via: [stop("estate", "13:38")],
        to: stop("destination", "14:12", 6),
        amenities: ["wifi", "ac"],
      },
    ],
  },
] as const satisfies readonly PreviewJourney[];

export const savedJourney: PreviewJourney = {
  id: "do-prace",
  distance: 26,
  fare: 49,
  legs: [
    {
      mode: "bus",
      line: "DA 34",
      operator: "regional",
      delay: 0,
      occupancy: 1,
      from: stop("dam", "08:26"),
      via: [stop("meadow", "08:44")],
      to: stop("exchange", "09:12"),
      amenities: ["accessible"],
    },
  ],
};

export const detailJourneys: readonly PreviewJourney[] = [
  ...previewJourneys,
  savedJourney,
];
