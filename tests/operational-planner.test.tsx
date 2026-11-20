import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../src/components/app-shell";
import { JourneyPlanner } from "../src/components/journey-planner";
import { messages } from "../src/i18n";
import type {
  JourneySearchSuccess,
  StopCatalog,
} from "../src/journeys/contract";
import { pragueDeparture } from "../src/journeys/time";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const copy = messages.operational;
const stops: StopCatalog = {
  ok: true,
  fictional: true,
  stops: [
    { id: "stop:HRA", name: "Hrádek" },
    { id: "stop:HRZ", name: "Hrádek zastávka" },
    { id: "stop:NBN", name: "Nový Brod, nádraží" },
    { id: "stop:NAM", name: "Nový Brod, náměstí" },
    { id: "stop:SID", name: "Nový Brod, sídliště" },
  ],
  calendar: { startDate: "2026-01-01", endDate: "2026-12-31" },
};
const source = {
  providerId: "cedis-demo",
  regionName: "CEDIS Demo Region",
  kind: "fictional",
  documentation: "docs/demo-region.md",
  sourceId: "source:cedis-demo",
} as const;
const provenance = {
  kind: "fictional",
  sourceId: "source:cedis-demo",
} as const;
const success: JourneySearchSuccess = {
  ok: true,
  source,
  fictional: true,
  connections: [
    {
      id: "journey:test",
      fromStopId: "stop:HRA",
      toStopId: "stop:SID",
      serviceDate: "2026-11-20",
      departure: 480,
      arrival: 527,
      durationMinutes: 47,
      transferCount: 1,
      fictional: true,
      source,
      provenance,
      legs: [
        {
          mode: "rail",
          lineCode: "R-101",
          routeId: "route:R-101",
          tripId: "trip:rail",
          boarding: { stopId: "stop:HRA", departure: 480 },
          alighting: { stopId: "stop:NBN", arrival: 503 },
          intermediateStops: [
            {
              id: "call:rail:1",
              tripId: "trip:rail",
              stopId: "stop:HRZ",
              sequence: 1,
              arrival: 489,
              departure: 490,
              provenance,
            },
          ],
        },
        {
          mode: "tram",
          lineCode: "T-1",
          routeId: "route:T-1-f",
          tripId: "trip:tram",
          boarding: { stopId: "stop:NBN", departure: 511 },
          alighting: { stopId: "stop:SID", arrival: 527 },
          intermediateStops: [
            {
              id: "call:tram:1",
              tripId: "trip:tram",
              stopId: "stop:NAM",
              sequence: 1,
              arrival: 517,
              departure: 518,
              provenance,
            },
          ],
        },
      ],
      transfers: [
        {
          stopId: "stop:NBN",
          arrival: 503,
          departure: 511,
          waitMinutes: 8,
          minimumMinutes: 6,
          fromTripId: "trip:rail",
          toTripId: "trip:tram",
        },
      ],
    },
  ],
};

const fetchMock = vi.fn<typeof fetch>();
const searchCalls = () =>
  fetchMock.mock.calls.filter(([url]) => url === "/api/journeys/search");
const origin = () => screen.getByRole("combobox", { name: copy.origin });
const destination = () =>
  screen.getByRole("combobox", { name: copy.destination });
const submit = () => screen.getByRole("button", { name: copy.submit });
const time = () => screen.getByLabelText(messages.planner.departureTime);
const date = () => screen.getByLabelText(messages.planner.departureDate);
const workspace = () => document.querySelector(".live-workspace");

function select(input: HTMLElement, text: string, option: string) {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(
    within(
      screen.getByRole("listbox", {
        name: input.id === "planner-origin" ? copy.origin : copy.destination,
      }),
    ).getByRole("option", { name: option }),
  );
}

async function renderPlanner() {
  render(
    <AppShell>
      <JourneyPlanner />
    </AppShell>,
  );
  await waitFor(() => expect(origin()).toBeEnabled());
}

function fillValidQuery() {
  select(origin(), "hrad", "Hrádek");
  select(destination(), "sidliste", "Nový Brod, sídliště");
  fireEvent.change(date(), { target: { value: "2026-11-20" } });
  fireEvent.change(time(), { target: { value: "08:00" } });
}

beforeEach(() => {
  vi.setSystemTime(new Date("2026-11-20T07:40:00Z"));
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) =>
    Response.json(url === "/api/journeys/stops" ? stops : success),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("operational planner", () => {
  it("completes Czech case- and accent-insensitive stop selection with arrow keys, Enter, Escape and clear", async () => {
    await renderPlanner();
    const input = origin();
    fireEvent.change(input, { target: { value: "HRADEK" } });
    expect(
      within(screen.getByRole("listbox", { name: copy.origin })).getAllByRole(
        "option",
      ),
    ).toHaveLength(2);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { name: "Hrádek" }).id,
    );
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(
      screen.getByRole("option", { name: "Hrádek zastávka" }),
    ).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("Hrádek zastávka");
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: copy.clearStop + " · " + copy.origin,
      }),
    );
    expect(input).toHaveValue("");
    fireEvent.change(input, { target: { value: "Boroluh" } });
    expect(screen.getByText(copy.noStops)).toBeVisible();
  });

  it("validates exact-looking unresolved text and identical selected stops", async () => {
    await renderPlanner();
    fireEvent.change(origin(), { target: { value: "Hrádek" } });
    select(destination(), "hrad", "Hrádek");
    fireEvent.click(submit());
    expect(origin()).toHaveAttribute("aria-invalid", "true");
    expect(origin()).toHaveFocus();
    expect(searchCalls()).toHaveLength(0);

    fireEvent.keyDown(origin(), { key: "ArrowDown" });
    fireEvent.keyDown(origin(), { key: "Enter" });
    fireEvent.click(submit());
    expect(destination()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(copy.errors.SAME_STOP)).toBeVisible();
    expect(searchCalls()).toHaveLength(0);
  });

  it("swaps selected stop IDs and sends actual filters", async () => {
    await renderPlanner();
    fillValidQuery();
    fireEvent.click(screen.getByRole("button", { name: copy.swap }));
    expect(origin()).toHaveValue("Nový Brod, sídliště");
    expect(destination()).toHaveValue("Hrádek");
    fireEvent.click(screen.getByText(copy.options));
    fireEvent.click(screen.getByRole("checkbox", { name: copy.bus }));
    fireEvent.change(screen.getByLabelText(copy.transfers), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByLabelText(copy.limit), {
      target: { value: "10" },
    });
    fireEvent.click(submit());
    await screen.findByRole("button", { name: /08:00.*Detail spojení/ });
    expect(searchCalls()).toHaveLength(1);
    expect(JSON.parse(searchCalls()[0][1]?.body as string)).toEqual({
      fromStopId: "stop:SID",
      toStopId: "stop:HRA",
      serviceDate: "2026-11-20",
      departureFromMinutes: 480,
      maxTransfers: 0,
      maxResults: 10,
      allowedModes: ["rail", "tram"],
    });
  });

  it("uses 24-hour Prague time for quick actions and keeps the requested time outside the window", async () => {
    await renderPlanner();
    expect(time()).toHaveValue("08:40");
    fireEvent.click(screen.getByRole("button", { name: copy.now }));
    expect(time()).toHaveValue("08:40");
    fireEvent.click(screen.getByRole("button", { name: copy.plus15 }));
    expect(time()).toHaveValue("08:55");
    vi.setSystemTime(new Date("2026-11-20T22:40:00Z"));
    fireEvent.click(screen.getByRole("button", { name: copy.plus60 }));
    expect(date()).toHaveValue("2026-11-21");
    expect(time()).toHaveValue("00:40");
    expect(time()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(copy.errors.INVALID_DEPARTURE_TIME)).toBeVisible();
  });

  it("handles a DST transition by adding elapsed minutes before converting to Prague", () => {
    expect(pragueDeparture(new Date("2026-03-29T00:55:00Z"), 15)).toEqual({
      date: "2026-03-29",
      time: "03:10",
    });
    expect(pragueDeparture(new Date("2026-10-25T00:45:00Z"), 60)).toEqual({
      date: "2026-10-25",
      time: "02:45",
    });
  });

  it("blocks an unavailable date and all modes switched off", async () => {
    await renderPlanner();
    fillValidQuery();
    fireEvent.change(date(), { target: { value: "2027-01-01" } });
    fireEvent.click(screen.getByText(copy.options));
    for (const mode of [copy.rail, copy.bus, copy.tram])
      fireEvent.click(screen.getByRole("checkbox", { name: mode }));
    fireEvent.click(submit());
    expect(date()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(copy.errors.INVALID_SERVICE_DATE)).toBeVisible();
    expect(screen.getByText(copy.errors.INVALID_MODE)).toBeVisible();
    expect(searchCalls()).toHaveLength(0);
  });

  it("announces loading and prevents duplicates, then shows results, timed calls and mobile back actions", async () => {
    let finish!: (response: Response) => void;
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(submit());
    fireEvent.click(submit());
    expect(searchCalls()).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent(copy.loading);
    expect(workspace()).toHaveAttribute("data-view", "results");
    expect(screen.getByText(messages.warning)).toBeVisible();

    await act(() => finish(Response.json(success)));
    expect(screen.getByRole("status")).toHaveTextContent(copy.displayed + " 1");
    const card = screen.getByRole("button", { name: /08:00.*Detail spojení/ });
    expect(card).toHaveTextContent("47 min");
    expect(card).toHaveTextContent("R-101");
    expect(card).toHaveTextContent("1 přestup");
    fireEvent.click(card);
    const detail = screen.getByRole("region", { name: copy.detail });
    expect(workspace()).toHaveAttribute("data-view", "detail");
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(within(detail).getByRole("heading")).toHaveFocus();
    expect(detail).toHaveTextContent("Hrádek zastávka");
    expect(detail).toHaveTextContent("Příjezd 08:09");
    expect(detail).toHaveTextContent("Odjezd 08:10");
    expect(detail).toHaveTextContent("Čekání na přestup 8 min");
    expect(detail).toHaveTextContent("Minimální doba na přestup 6 min");
    expect(screen.getByText(messages.warning)).toBeVisible();
    fireEvent.click(
      within(detail).getByRole("button", { name: copy.backResults }),
    );
    expect(workspace()).toHaveAttribute("data-view", "results");
    fireEvent.click(screen.getByRole("button", { name: copy.edit }));
    expect(workspace()).toHaveAttribute("data-view", "form");
    expect(origin()).toHaveFocus();
    expect(screen.getByText(messages.warning)).toBeVisible();
  });

  it("shows an empty state with a way to refine the search", async () => {
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...success, connections: [] }),
    );
    fireEvent.click(submit());
    await screen.findByText(copy.emptyHint);
    expect(screen.getByRole("status")).toHaveTextContent(copy.empty);
    expect(
      screen.queryByRole("list", { name: copy.summary }),
    ).not.toBeInTheDocument();
  });

  it("retries a failed API call with the same search", async () => {
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockRejectedValueOnce(new Error("private"));
    fireEvent.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      copy.errors.INTERNAL_ERROR,
    );
    fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    await screen.findByRole("button", { name: /08:00.*Detail spojení/ });
    expect(searchCalls()).toHaveLength(2);
    expect(searchCalls()[0][1]?.body).toBe(searchCalls()[1][1]?.body);
  });

  it("returns calendar failures to the date field", async () => {
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          ok: false,
          error: {
            code: "INVALID_SERVICE_DATE",
            field: "serviceDate",
            message: copy.errors.INVALID_SERVICE_DATE,
          },
        },
        { status: 422 },
      ),
    );
    fireEvent.click(submit());
    expect(
      await screen.findByText(copy.errors.INVALID_SERVICE_DATE),
    ).toBeVisible();
    expect(workspace()).toHaveAttribute("data-view", "form");
    await waitFor(() => expect(date()).toHaveFocus());
  });

  it("discards a late response after search criteria change", async () => {
    let finish!: (response: Response) => void;
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(submit());
    fireEvent.change(time(), { target: { value: "09:00" } });
    expect(searchCalls()[0][1]?.signal?.aborted).toBe(true);
    await act(() => finish(Response.json(success)));
    expect(
      screen.queryByRole("button", { name: /08:00.*Detail spojení/ }),
    ).not.toBeInTheDocument();
    expect(workspace()).toHaveAttribute("data-view", "form");
    expect(time()).toHaveValue("09:00");
  });

  it("offers a retry if the canonical stop catalog cannot load", async () => {
    fetchMock.mockRejectedValueOnce(new Error("unavailable"));
    render(<JourneyPlanner />);
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.stopsError);
    expect(submit()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    await waitFor(() => expect(submit()).toBeEnabled());
  });
});
