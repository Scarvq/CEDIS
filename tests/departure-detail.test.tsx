import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { demoBoard, resolveDemoTrip } from "../src/journeys/demo-trip";
import {
  boardClock,
  departureHref,
  departureReference,
} from "../src/journeys/scheduled-trip";
import { pidTripDetail } from "../src/journeys/pid-trip";
import { pragueInstant } from "../src/gtfs/pid/service-time";
import { TripDetail } from "../src/components/trip-detail";
import type { PidPassengerProvider } from "../src/gtfs/pid/PidPassengerProvider";

vi.mock("../src/components/trip-map", () => ({ TripMap: () => null }));
const date = "2026-12-14";
const context = {
  network: "demo",
  stop: "stop:HRA",
  date,
  time: "08:00",
} as const;
const selected = {
  tripId: "trip:selected",
  routeId: "route:variant",
  stopId: "stop:board",
  serviceDate: date,
  sequence: 3,
  departureSeconds: 86100,
  departureEpochSecond: pragueInstant(date, "23:55"),
} as const;

function fixture(mode = "bus", short = false) {
  function call(stop: string, sequence: number, departureSeconds: number) {
    return {
      stopId: "stop:" + stop,
      sequence,
      arrivalSeconds: departureSeconds - 60,
      departureSeconds,
      pickup: "regular",
      dropOff: "regular",
      shapeDistance: sequence * 100,
    };
  }
  const trip = {
    id: selected.tripId,
    routeId: selected.routeId,
    shapeId: "shape:test",
    stopTimes: [
      call("board", 1, 85000),
      call("earlier", 2, 85800),
      call("board", 3, 86100),
      { ...call("request", 4, 86460), pickup: "coordinate", dropOff: "none" },
      { ...call("technical", 5, 86490), pickup: "none", dropOff: "none" },
      { ...call("end", 6, 86820), pickup: "none", departureSeconds: null },
    ],
  };
  const getTripsInServiceWindow = vi.fn(async () => [
    {
      ...trip,
      id: "trip:other",
      headsign: "Other",
      stopTimes: [call("board", 3, 86100), call("wrong", 4, 86520)],
    },
    short
      ? {
          ...trip,
          stopTimes: [...trip.stopTimes.slice(0, 3), call("short", 4, 86520)],
        }
      : trip,
  ]);
  const getTripGeometry = vi.fn(async () => ({
    coordinates: [
      [14, 50],
      [14.001, 50],
      [14.002, 50],
      [14.003, 50],
      [14.004, 50],
    ],
    distances: [200, 300, 400, 500, 600],
  }));
  const provider = {
    getTripGeometry,
    getTripsInServiceWindow,
    getRouteById: async () => ({
      mode,
      lineCode: "135",
      busService: "regional",
      id: selected.routeId,
    }),
    getStopById: async (id: string) => ({
      name: id.slice(5),
      platform: "B",
      latitude: 50,
      longitude:
        id === "stop:board" ? 14.001 : id === "stop:end" ? 14.004 : 14.002,
    }),
  } as unknown as PidPassengerProvider;
  return { provider, getTripsInServiceWindow, getTripGeometry };
}
const boarding = selected;

describe("scheduled departure details", () => {
  it("binds links to provider, snapshot, trip, service day, call sequence and pole", () => {
    const args = ["pid", "version", "selected", date, 3, "board"] as const;
    const token = departureReference(...args);
    expect(token).toMatch(/^[a-f0-9]{32}$/);
    for (let i = 0; i < args.length; i++) {
      const changed: Parameters<typeof departureReference> = [...args];
      changed[i] = i === 0 ? "demo" : i === 4 ? 4 : "changed";
      expect(departureReference(...changed)).not.toEqual(token);
    }
    expect(boardClock("2026-02-31", "08:00")).toBeUndefined();
    expect(boardClock(date, "24:15")).toBeUndefined();
  });

  it.each(["bus", "tram", "metro", "trolleybus", "ferry", "funicular"])(
    "matches exact %s trip, repeated boarding pole, passenger stops and shape",
    async (mode) => {
      const { provider, getTripsInServiceWindow, getTripGeometry } =
        fixture(mode);
      const trip = await pidTripDetail(provider, boarding, date, "reference");
      expect(getTripsInServiceWindow).toHaveBeenCalledWith(
        date,
        86100,
        86100,
        [mode],
        { boardAt: ["stop:board"], includeDriverCoordination: true },
      );
      expect(trip?.calls.map((c) => c.name)).toEqual([
        "board",
        "request",
        "end",
      ]);
      expect(trip?.calls[1]).toMatchObject({
        platform: "B",
        requestStop: true,
        boardingOnly: true,
        arrival: 1440,
        departure: 1441,
      });
      expect(trip?.calls.at(-1)?.arrival).toBe(1446);
      expect(getTripGeometry).toHaveBeenCalledWith("trip:selected");
      expect(
        trip?.map?.network.routes.features[0].geometry.coordinates,
      ).toEqual([
        [14.001, 50],
        [14.002, 50],
        [14.003, 50],
        [14.004, 50],
      ]);
      expect(trip?.map?.stopIds).toHaveLength(3);
    },
  );
  it("shows a short turn and withholds an unrelated shape", async () => {
    const { provider, getTripGeometry } = fixture("bus", true);
    getTripGeometry.mockResolvedValue({
      coordinates: [
        [15, 50],
        [15.01, 50],
      ],
      distances: [300, 400],
    });
    const trip = await pidTripDetail(provider, boarding, date, "reference");
    expect(trip?.destination).toBe("short");
    expect(trip?.map).toBeUndefined();
    expect(trip?.calls.map((c) => c.name)).toEqual(["board", "short"]);
  });
  it("fails closed for PID rail and unknown references", async () => {
    const { provider, getTripsInServiceWindow } = fixture("rail");
    expect(await pidTripDetail(provider, boarding, date, "x")).toBeUndefined();
    expect(getTripsInServiceWindow).not.toHaveBeenCalled();
    expect(
      await pidTripDetail(
        fixture().provider,
        { ...boarding, sequence: 99 },
        date,
        "x",
      ),
    ).toBeUndefined();
    expect(await resolveDemoTrip(context, "expired")).toBeUndefined();
    render(<TripDetail back="/odjezdy" />);
    expect(screen.getByRole("status")).toHaveTextContent("není k dispozici");
  });
  it("labels scheduled boarding, next-day times and final destination without indicating a live location", async () => {
    const trip = await pidTripDetail(fixture().provider, boarding, date, "x");
    render(<TripDetail trip={trip} date={date} back="/odjezdy" />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(/23:55.*Nástupní zastávka/);
    expect(rows[1]).toHaveTextContent(
      /00:00 \(\+1\).*Na znamení.*Pouze nástup.*00:01/,
    );
    expect(rows[2]).toHaveTextContent(/00:06.*Konečná/);
    expect(screen.getByText(/Plánovaný jízdní řád/)).toBeVisible();
  });
  it("links Demo departures to their own remaining sequence and schematic route", async () => {
    const { rows } = await demoBoard(context.stop, context);
    expect(rows.length).toBeGreaterThan(0);
    const row = rows[0];
    const detail = await resolveDemoTrip(context, row.id);
    expect(detail?.calls[0].name).toBe("Hrádek");
    expect(detail?.calls.at(-1)?.name).toBe(row.destination);
    expect(detail?.map?.stopIds).toEqual(
      row.trip.stopTimes.slice(row.index).map((s) => s.stopId),
    );
    expect(detail?.map?.network.fictional).toBe(true);
    expect(departureHref(context, row.id)).not.toContain(row.trip.id);
  });
});
