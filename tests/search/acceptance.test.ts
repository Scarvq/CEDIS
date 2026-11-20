// @vitest-environment node

import { describe, expect, it } from "vitest";
import { JourneySearchEngine, type SearchQuery } from "../../src/search";
import { createDemoCalendar } from "../../src/transport/demo/materialize";

const serviceDate = "2027-02-08";
const engine = new JourneySearchEngine({
  calendar: createDemoCalendar({
    startDate: serviceDate,
    endDate: serviceDate,
  }),
});

function minute(hours: number, minutes: number): number {
  return hours * 60 + minutes;
}

describe("canonical journey acceptance", () => {
  it("calculates Journey A with the 11-minute rail-to-rail transfer", async () => {
    const journeys = await engine.search({
      fromStopId: "stop:HRA",
      toStopId: "stop:LHO",
      serviceDate,
      departureFromMinutes: minute(8, 0),
      allowedModes: ["rail"],
    });
    expect(journeys).toContainEqual(
      expect.objectContaining({
        departure: minute(8, 4),
        arrival: minute(8, 51),
        durationMinutes: 47,
        transferCount: 1,
        legs: [
          expect.objectContaining({
            mode: "rail",
            routeId: "route:R-101",
            tripId: "trip:R-101:2027-02-08:03",
            boarding: { stopId: "stop:HRA", departure: minute(8, 4) },
            alighting: { stopId: "stop:NBN", arrival: minute(8, 19) },
          }),
          expect.objectContaining({
            mode: "rail",
            routeId: "route:R-301",
            tripId: "trip:R-301:2027-02-08:03",
            boarding: { stopId: "stop:NBN", departure: minute(8, 30) },
            alighting: { stopId: "stop:LHO", arrival: minute(8, 51) },
          }),
        ],
        transfers: [
          {
            stopId: "stop:NBN",
            arrival: minute(8, 19),
            departure: minute(8, 30),
            waitMinutes: 11,
            minimumMinutes: 6,
            fromTripId: "trip:R-101:2027-02-08:03",
            toTripId: "trip:R-301:2027-02-08:03",
          },
        ],
      }),
    );
  });

  it("calculates Journey B with the eight-minute rail-to-tram transfer", async () => {
    const journeys = await engine.search({
      fromStopId: "stop:STU",
      toStopId: "stop:NEM",
      serviceDate,
      departureFromMinutes: minute(8, 0),
    });
    expect(journeys).toContainEqual(
      expect.objectContaining({
        departure: minute(8, 2),
        arrival: minute(8, 42),
        durationMinutes: 40,
        transferCount: 1,
        legs: [
          expect.objectContaining({
            mode: "rail",
            routeId: "route:R-502",
            boarding: { stopId: "stop:STU", departure: minute(8, 2) },
            alighting: { stopId: "stop:NBN", arrival: minute(8, 27) },
          }),
          expect.objectContaining({
            mode: "tram",
            routeId: "route:T-1-f",
            boarding: { stopId: "stop:NBN", departure: minute(8, 35) },
            alighting: { stopId: "stop:NEM", arrival: minute(8, 42) },
            intermediateStops: [
              expect.objectContaining({
                stopId: "stop:NAM",
                arrival: minute(8, 38),
                departure: minute(8, 39),
              }),
            ],
          }),
        ],
        transfers: [
          expect.objectContaining({
            stopId: "stop:NBN",
            arrival: minute(8, 27),
            departure: minute(8, 35),
            waitMinutes: 8,
            minimumMinutes: 6,
          }),
        ],
      }),
    );
  });

  it("calculates Journey C as one continuous bus ride with the hub dwell intact", async () => {
    const journeys = await engine.search({
      fromStopId: "stop:JAV",
      toStopId: "stop:VEH",
      serviceDate,
      departureFromMinutes: minute(8, 0),
      allowedModes: ["bus"],
      maxTransfers: 0,
    });
    expect(journeys).toContainEqual(
      expect.objectContaining({
        departure: minute(8, 6),
        arrival: minute(8, 57),
        durationMinutes: 51,
        transferCount: 0,
        transfers: [],
        fictional: true,
        serviceDate,
        provenance: { kind: "fictional", sourceId: "source:cedis-demo" },
        source: expect.objectContaining({
          providerId: "cedis-demo",
          sourceId: "source:cedis-demo",
          sourceVersion: 1,
          kind: "fictional",
        }),
        legs: [
          expect.objectContaining({
            mode: "bus",
            routeId: "route:B-24-f",
            tripId: "trip:B-24-f:2027-02-08:03",
            intermediateStops: [
              expect.objectContaining({
                stopId: "stop:NBN",
                arrival: minute(8, 34),
                departure: minute(8, 36),
                provenance: {
                  kind: "fictional",
                  sourceId: "source:cedis-demo",
                },
              }),
            ],
          }),
        ],
      }),
    );
    expect(JSON.parse(JSON.stringify(journeys))).toEqual(journeys);
  });
});

describe("canonical transfer and service boundaries", () => {
  it("finds direct rail and regional bus on the same stop pair with zero transfers", async () => {
    const query: SearchQuery = {
      fromStopId: "stop:NBN",
      toStopId: "stop:STU",
      serviceDate,
      departureFromMinutes: minute(8, 10),
      maxTransfers: 0,
    };
    const rail = await engine.search({ ...query, allowedModes: ["rail"] });
    expect(rail[0]).toMatchObject({
      departure: minute(8, 12),
      arrival: minute(8, 38),
      durationMinutes: 26,
      transferCount: 0,
      legs: [
        {
          routeId: "route:R-501",
          intermediateStops: [
            {
              stopId: "stop:UDM",
              arrival: minute(8, 25),
              departure: minute(8, 26),
            },
          ],
        },
      ],
    });
    const bus = await engine.search({ ...query, allowedModes: ["bus"] });
    expect(bus[0]).toMatchObject({
      departure: minute(8, 30),
      arrival: minute(8, 58),
      durationMinutes: 28,
      transferCount: 0,
      legs: [{ routeId: "route:B-31-f", intermediateStops: [] }],
    });
  });

  it("allows the exact six-minute bus connection and filters out a five-minute rail transfer", async () => {
    const bus = await engine.search({
      fromStopId: "stop:HRA",
      toStopId: "stop:VEH",
      serviceDate,
      departureFromMinutes: minute(8, 0),
      allowedModes: ["bus"],
      maxTransfers: 1,
    });
    expect(bus[0]).toMatchObject({
      legs: [{ routeId: "route:B-12-f" }, { routeId: "route:B-24-f" }],
      transfers: [{ stopId: "stop:NBN", waitMinutes: 6, minimumMinutes: 6 }],
    });

    const journeys = await engine.search({
      fromStopId: "stop:STU",
      toStopId: "stop:HRA",
      serviceDate,
      departureFromMinutes: minute(8, 14),
      allowedModes: ["bus", "rail"],
      maxTransfers: 1,
    });
    expect(journeys.length).toBeGreaterThan(0);
    expect(
      journeys.every((journey) =>
        journey.transfers.every((transfer) => transfer.waitMinutes >= 6),
      ),
    ).toBe(true);
    expect(journeys).not.toContainEqual(
      expect.objectContaining({
        legs: [
          expect.objectContaining({ tripId: "trip:B-31-r:2027-02-08:03" }),
          expect.objectContaining({ tripId: "trip:S-202:2027-02-08:03" }),
        ],
      }),
    );
  });

  it("misses the 08:50 tram and boards the eligible T-1 at 09:05", async () => {
    const journeys = await engine.search({
      fromStopId: "stop:STU",
      toStopId: "stop:NEM",
      serviceDate,
      departureFromMinutes: minute(8, 30),
      maxTransfers: 1,
      allowedModes: ["rail", "tram"],
    });
    expect(journeys[0]).toMatchObject({
      departure: minute(8, 32),
      arrival: minute(9, 12),
      durationMinutes: 40,
      legs: [{ routeId: "route:S-602" }, { routeId: "route:T-1-f" }],
      transfers: [
        {
          arrival: minute(8, 49),
          departure: minute(9, 5),
          waitMinutes: 16,
          minimumMinutes: 6,
        },
      ],
    });
  });

  it("allows a terminal arrival at exactly 22:00 and returns no journey after the last departure", async () => {
    const query: SearchQuery = {
      fromStopId: "stop:NEM",
      toStopId: "stop:SID",
      serviceDate,
      departureFromMinutes: minute(21, 58),
    };
    const journeys = await engine.search(query);
    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({
      departure: minute(21, 58),
      arrival: minute(22, 0),
      durationMinutes: 2,
      transferCount: 0,
      legs: [{ tripId: "trip:T-1-f:2027-02-08:67" }],
    });
    expect(
      await engine.search({ ...query, departureFromMinutes: minute(21, 59) }),
    ).toEqual([]);
  });
});
