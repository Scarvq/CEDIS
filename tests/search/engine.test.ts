// @vitest-environment node

import { describe, expect, it } from "vitest";
import { searchWithProvider } from "../../src/search/engine";
import {
  baseQuery,
  direct,
  fixtureProvider,
  modeTransferRule,
  service,
  transferRule,
} from "./fixtures";

describe("trip traversal and transfer rules", () => {
  it("supports three transfers across mixed modes and honors smaller limits", async () => {
    const provider = fixtureProvider([
      direct("one", "rail", "stop:A", 480, "stop:B", 485),
      direct("two", "bus", "stop:B", 491, "stop:C", 496),
      direct("three", "rail", "stop:C", 502, "stop:D", 507),
      direct("four", "tram", "stop:D", 513, "stop:Z", 518),
    ]);

    expect(await searchWithProvider(provider, baseQuery)).toEqual([]);
    for (const maxTransfers of [0, 1, 2]) {
      expect(
        await searchWithProvider(provider, { ...baseQuery, maxTransfers }),
      ).toEqual([]);
    }
    const journeys = await searchWithProvider(provider, {
      ...baseQuery,
      maxTransfers: 3,
    });
    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({
      departure: 480,
      arrival: 518,
      durationMinutes: 38,
      transferCount: 3,
    });
    expect(journeys[0].legs.map((leg) => leg.mode)).toEqual([
      "rail",
      "bus",
      "rail",
      "tram",
    ]);
    expect(
      journeys[0].transfers.map((transfer) => transfer.waitMinutes),
    ).toEqual([6, 6, 6]);
  });

  it("uses a stop-and-mode rule ahead of the same-stop default", async () => {
    const provider = fixtureProvider(
      [
        direct("in", "rail", "stop:A", 480, "stop:B", 485),
        direct("too-soon-rail", "rail", "stop:B", 490, "stop:Z", 499),
        direct("exact-bus", "bus", "stop:B", 490, "stop:Z", 500),
        direct("exact-tram", "tram", "stop:B", 493, "stop:Z", 503),
      ],
      {
        rules: [transferRule(8), modeTransferRule("stop:B", "rail", "bus", 5)],
      },
    );

    expect((await searchWithProvider(provider, baseQuery))[0]).toMatchObject({
      arrival: 500,
      transfers: [{ stopId: "stop:B", waitMinutes: 5, minimumMinutes: 5 }],
    });
    const tram = await searchWithProvider(provider, {
      ...baseQuery,
      allowedModes: ["rail", "tram"],
    });
    expect(tram[0]).toMatchObject({
      arrival: 503,
      transfers: [{ stopId: "stop:B", waitMinutes: 8, minimumMinutes: 8 }],
    });
    expect(
      await searchWithProvider(provider, {
        ...baseQuery,
        allowedModes: ["rail"],
      }),
    ).toEqual([]);
  });

  it("keeps a later label whose stop history permits a trip the earlier label cannot take", async () => {
    const provider = fixtureProvider(
      [
        service("early", "rail", [
          ["stop:A", null, 480],
          ["stop:B", 483, 484],
          ["stop:H", 489, null],
        ]),
        service("late", "rail", [
          ["stop:A", null, 485],
          ["stop:C", 490, 491],
          ["stop:H", 495, null],
        ]),
        service("out", "bus", [
          ["stop:H", null, 501],
          ["stop:B", 510, 511],
          ["stop:Z", 530, null],
        ]),
      ],
      { rules: [modeTransferRule("stop:H", "rail", "bus", 6)] },
    );

    const journeys = await searchWithProvider(provider, baseQuery);
    expect(journeys).toHaveLength(1);
    expect(journeys[0].departure).toBe(485);
    expect(journeys[0].legs.map((leg) => leg.tripId)).toEqual([
      "trip:late",
      "trip:out",
    ]);
    expect(
      journeys[0].legs.flatMap((leg) =>
        leg.intermediateStops.map((call) => call.stopId),
      ),
    ).toEqual(["stop:C", "stop:B"]);
  });

  it("keeps through dwell on one trip and uses only scheduled intermediate events", async () => {
    const provider = fixtureProvider(
      [
        service("through", "rail", [
          ["stop:A", null, 480],
          ["stop:B", 485, 488],
          ["stop:C", null, null],
          ["stop:Z", 500, null],
        ]),
      ],
      { rules: [transferRule(0)] },
    );
    const journeys = await searchWithProvider(provider, baseQuery);
    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({
      transferCount: 0,
      legs: [
        {
          tripId: "trip:through",
          intermediateStops: [
            { stopId: "stop:B", arrival: 485, departure: 488 },
            { stopId: "stop:C", arrival: null, departure: null },
          ],
        },
      ],
    });
  });

  it("excludes rides with repeated stops but allows boarding at a later call", async () => {
    const provider = fixtureProvider(
      [
        service("loop", "rail", [
          ["stop:A", null, 480],
          ["stop:B", 485, 486],
          ["stop:A", 490, 491],
          ["stop:Z", 500, null],
        ]),
      ],
      { rules: [] },
    );
    const journeys = await searchWithProvider(provider, baseQuery);

    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({
      departure: 491,
      arrival: 500,
      transferCount: 0,
    });
    expect(journeys[0].legs[0].intermediateStops).toEqual([]);
  });

  it("does not reboard a trip after leaving it to bypass a repeated stop", async () => {
    const provider = fixtureProvider([
      service("outer", "rail", [
        ["stop:A", null, 480],
        ["stop:B", 485, 486],
        ["stop:C", 490, 491],
        ["stop:B", 495, 496],
        ["stop:D", 510, 515],
        ["stop:Z", 530, null],
      ]),
      direct("shuttle", "bus", "stop:B", 491, "stop:D", 509),
    ]);
    expect(
      await searchWithProvider(provider, { ...baseQuery, maxTransfers: 2 }),
    ).toEqual([]);
  });
  it("requires an actual same-stop rule and never invents a walking link", async () => {
    const first = direct("first", "rail", "stop:A", 480, "stop:B", 485);
    const differentStop = direct("other", "bus", "stop:C", 500, "stop:Z", 510);
    const sameStop = direct("same", "bus", "stop:B", 500, "stop:Z", 510);
    expect(
      await searchWithProvider(
        fixtureProvider([first, differentStop]),
        baseQuery,
      ),
    ).toEqual([]);
    expect(
      await searchWithProvider(
        fixtureProvider([first, sameStop], { rules: [] }),
        baseQuery,
      ),
    ).toEqual([]);
  });
});

describe("destination ranking", () => {
  it("keeps the faster later departure at the same arrival time", async () => {
    const provider = fixtureProvider([
      direct("first", "rail", "stop:A", 480, "stop:B", 485),
      direct("later", "rail", "stop:A", 484, "stop:B", 489),
      direct("out", "tram", "stop:B", 495, "stop:Z", 510),
    ]);
    const journeys = await searchWithProvider(provider, baseQuery);
    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({
      departure: 484,
      arrival: 510,
      durationMinutes: 26,
    });
    expect(journeys[0].legs[0].tripId).toBe("trip:later");
  });

  it("prunes late boardings while retaining a faster journey with a later starting trip", async () => {
    const provider = fixtureProvider([
      direct("early-ride", "rail", "stop:A", 480, "stop:Z", 520),
      direct("early-feeder", "rail", "stop:A", 482, "stop:B", 485),
      direct("late-feeder", "rail", "stop:A", 590, "stop:B", 594),
      direct("connection", "tram", "stop:B", 600, "stop:Z", 607),
    ]);
    const journeys = await searchWithProvider(provider, baseQuery);
    expect(
      journeys.map((journey) => [
        journey.departure,
        journey.arrival,
        journey.durationMinutes,
      ]),
    ).toEqual([
      [480, 520, 40],
      [590, 607, 17],
    ]);
  });
  it("keeps useful tradeoffs and sorts before applying the result limit", async () => {
    const provider = fixtureProvider([
      direct("later-fast", "bus", "stop:A", 512, "stop:Z", 530),
      service("detour", "rail", [
        ["stop:A", null, 480],
        ["stop:K", 500, 501],
        ["stop:Z", 535, null],
      ]),
      direct("direct", "bus", "stop:A", 481, "stop:Z", 520),
      direct("in", "rail", "stop:A", 480, "stop:B", 490),
      direct("out", "tram", "stop:B", 496, "stop:Z", 510),
    ]);

    const all = await searchWithProvider(provider, baseQuery);
    expect(
      all.map((item) => [
        item.arrival,
        item.transferCount,
        item.durationMinutes,
      ]),
    ).toEqual([
      [510, 1, 30],
      [520, 0, 39],
      [530, 0, 18],
    ]);
    expect(
      await searchWithProvider(provider, { ...baseQuery, maxResults: 2 }),
    ).toEqual(all.slice(0, 2));
  });

  it("ranks fewer transfers first for the same arrival while keeping a shorter-duration option", async () => {
    const provider = fixtureProvider([
      direct("through", "bus", "stop:A", 480, "stop:Z", 510),
      direct("rail", "rail", "stop:A", 485, "stop:B", 490),
      direct("tram", "tram", "stop:B", 496, "stop:Z", 510),
    ]);
    expect(
      (await searchWithProvider(provider, baseQuery)).map((x) => [
        x.transferCount,
        x.durationMinutes,
      ]),
    ).toEqual([
      [0, 30],
      [1, 25],
    ]);
  });

  it("uses five results by default and honors the maximum of twenty", async () => {
    const provider = fixtureProvider(
      Array.from({ length: 25 }, (_, index) =>
        direct(
          "option-" + index,
          "rail",
          "stop:A",
          480 + 2 * index,
          "stop:Z",
          520 + index,
        ),
      ),
    );
    expect(await searchWithProvider(provider, baseQuery)).toHaveLength(5);
    const top = await searchWithProvider(provider, {
      ...baseQuery,
      maxResults: 20,
    });
    expect(top).toHaveLength(20);
    expect(top.map((journey) => journey.arrival)).toEqual(
      Array.from({ length: 20 }, (_, index) => 520 + index),
    );
  });
  it("collapses equivalent journeys by stable ID even when the provider reverses its rows", async () => {
    const services = [
      direct("zeta", "rail", "stop:A", 480, "stop:Z", 500),
      direct("alpha", "rail", "stop:A", 480, "stop:Z", 500),
    ];
    const expected = await searchWithProvider(
      fixtureProvider(services),
      baseQuery,
    );
    expect(expected).toHaveLength(1);
    expect(expected[0].legs[0].tripId).toBe("trip:alpha");
    expect(
      await searchWithProvider(
        fixtureProvider([...services].reverse()),
        baseQuery,
      ),
    ).toEqual(expected);
  });
});

describe("service-day and work boundaries", () => {
  it("excludes out-of-window and next-day trips while permitting an exact 22:00 arrival", async () => {
    const provider = fixtureProvider([
      direct("early", "rail", "stop:A", 299, "stop:Z", 320),
      direct("late", "rail", "stop:A", 1318, "stop:Z", 1321),
      direct("boundary", "rail", "stop:A", 1317, "stop:Z", 1320),
      service(
        "tomorrow",
        "rail",
        [
          ["stop:A", null, 300],
          ["stop:Z", 310, null],
        ],
        "2027-02-09",
      ),
    ]);

    const journeys = await searchWithProvider(provider, {
      ...baseQuery,
      departureFromMinutes: 0,
    });
    expect(journeys).toHaveLength(1);
    expect(journeys[0]).toMatchObject({ departure: 1317, arrival: 1320 });
    expect(
      await searchWithProvider(provider, {
        ...baseQuery,
        departureFromMinutes: 1318,
      }),
    ).toEqual([]);
  });

  it("fails explicitly if a dense timetable exceeds the search budget", async () => {
    const first = Array.from({ length: 510 }, (_, i) =>
      direct("start-" + i, "rail", "stop:A", 480, "stop:B", 486),
    );
    const second = Array.from({ length: 510 }, (_, i) =>
      direct("finish-" + i, "rail", "stop:B", 492, "stop:C", 498),
    );
    const provider = fixtureProvider([...first, ...second], {
      extraStops: ["stop:Z"],
    });
    await expect(
      searchWithProvider(provider, { ...baseQuery, maxTransfers: 1 }),
    ).rejects.toMatchObject({ code: "SEARCH_LIMIT_EXCEEDED" });
  });
});
