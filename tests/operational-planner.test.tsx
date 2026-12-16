import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../src/components/app-shell";
import { ConnectionDetails } from "../src/components/connection-details";
import { JourneyPlanner } from "../src/components/journey-planner";
import { JourneySheet } from "../src/components/journey-sheet";
import { messages } from "../src/i18n";
import type {
  JourneySearchSuccess,
  StopCatalog,
} from "../src/journeys/contract";
import { featureCollection, type MapNetwork } from "../src/maps/contract";
import {
  detailPath,
  journeyHref,
  journeyMapPath,
  readJourneyRoute,
} from "../src/journeys/route-state";
import type { JourneySearchRequest } from "../src/journeys/contract";
import { pragueDeparture } from "../src/journeys/time";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(location.search),
}));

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

const query = {
  fromStopId: "stop:HRA",
  toStopId: "stop:SID",
  serviceDate: "2026-11-20",
  departureFromMinutes: 480,
  maxTransfers: 14,
  maxResults: 5,
  allowedModes: ["rail", "bus", "tram"],
} as const satisfies JourneySearchRequest;
const detail = success.connections[0];

function journeyScreen(map = false, connection = detail) {
  return (
    <AppShell>
      <ConnectionDetails
        connection={connection}
        stops={stops.stops}
        query={query}
        map={map}
      />
    </AppShell>
  );
}

function openDeparture() {
  const panel =
    document.querySelector<HTMLDetailsElement>(".search-disclosure");
  if (!panel) throw new Error("Missing departure disclosure");
  panel.open = true;
}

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
  history.replaceState(null, "", "/");
  localStorage.clear();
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
  it("skips PID requests with only Vlak or no modes and resumes with Metro", async () => {
    const catalog = {
      ok: true,
      fictional: false,
      health: "ready",
      calendar: stops.calendar,
      stops: ["Můstek", "Muzeum"].map((name, index) => ({
        id: "stop-group:pid:place:" + String(index).repeat(24),
        name,
        locality: "",
      })),
    };
    fetchMock.mockImplementation(async (url) =>
      Response.json(
        String(url).startsWith("/api/pid/stops")
          ? catalog
          : { ok: true, certain: true, excluded: [] },
      ),
    );
    render(
      <AppShell>
        <JourneyPlanner preference="pid" />
      </AppShell>,
    );
    await waitFor(() => expect(origin()).toBeEnabled());
    select(origin(), "mustek", "Můstek");
    const modes = within(screen.getByRole("group", { name: copy.modes }));
    const train = modes.getByRole("checkbox", { name: "Vlak" });
    const metro = modes.getByRole("checkbox", { name: "Metro" });
    fireEvent.click(train);
    for (const mode of modes.getAllByRole("checkbox", { checked: true })) {
      if (mode !== train && mode !== metro) fireEvent.click(mode);
    }
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/pid/reachability",
      expect.objectContaining({
        body: expect.stringContaining('"allowedModes":["metro"]'),
      }),
    );
    fetchMock.mockClear();
    fireEvent.click(metro);
    fireEvent.change(destination(), { target: { value: "muzeum" } });
    expect(screen.queryByText("Načítám dostupné cíle…")).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Muzeum" }));
    fireEvent.click(submit());
    expect(
      screen.getByText("Vyhledávání vlaků zatím není připojeno."),
    ).toBeVisible();
    fireEvent.click(train);
    fireEvent.click(submit());
    expect(screen.getByText(copy.errors.INVALID_MODE)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(metro);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/pid/reachability");

    fireEvent.click(metro);
    fetchMock.mockClear();
    openDeparture();
    fireEvent.change(date(), { target: { value: "2026-11-21" } });
    fireEvent.blur(date());
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(metro);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/pid/stops?date=2026-11-21",
        expect.anything(),
      ),
    );
  });

  it("keeps secondary controls closed and searches with all visible modes by default", async () => {
    await renderPlanner();
    expect(
      document.querySelectorAll(".search-disclosures details[open]"),
    ).toHaveLength(0);
    const modeGroup = screen.getByRole("group", { name: copy.modes });
    expect(
      within(modeGroup).queryByRole("button", { name: copy.allModes }),
    ).toBeNull();
    expect(
      within(modeGroup).getByRole("button", { name: /Metro Nedostupné/i }),
    ).toBeDisabled();
    for (const mode of [copy.rail, copy.bus, copy.tram]) {
      const modeControl = within(modeGroup).getByRole("checkbox", {
        name: mode,
      });
      expect(modeControl).toBeVisible();
      expect(modeControl).toBeChecked();
    }
    expect(document.querySelector(".live-options")).not.toHaveAttribute("open");
    select(origin(), "hrad", "Hrádek");
    select(destination(), "sidliste", "Nový Brod, sídliště");
    fireEvent.click(submit());
    await screen.findByRole("link", { name: /Detail spojení/ });
    expect(JSON.parse(searchCalls()[0][1]?.body as string)).toMatchObject({
      departureFromMinutes: 520,
      allowedModes: ["rail", "bus", "tram"],
      serviceDate: "2026-11-20",
    });
  });

  it("renders the Results workspace on the server for a valid search URL", () => {
    history.replaceState(null, "", journeyHref("/", query));
    const markup = renderToString(<JourneyPlanner />);

    expect(markup).toContain('data-view="results"');
    expect(markup).not.toContain('data-view="form"');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reuses completed Results after a planner remount without waiting for stops", async () => {
    const { rerender } = render(
      <AppShell>
        <JourneyPlanner key="initial" />
      </AppShell>,
    );
    await waitFor(() => expect(origin()).toBeEnabled());
    fillValidQuery();
    fireEvent.click(submit());
    const result = await screen.findByRole("link", { name: /Detail spojení/ });
    const href = result.getAttribute("href");
    expect(searchCalls()).toHaveLength(1);

    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    rerender(
      <AppShell>
        <JourneyPlanner key="restored" />
      </AppShell>,
    );

    expect(workspace()).toHaveAttribute("data-view", "results");
    expect(
      screen.getByRole("link", { name: /Detail spojení/ }),
    ).toHaveAttribute("href", href);
    expect(searchCalls()).toHaveLength(1);
  });

  it("restores results and filter inputs from the URL without logging a new search", async () => {
    history.replaceState(null, "", journeyHref("/", query));
    await renderPlanner();
    await screen.findByRole("link", { name: /Detail spojení/ });
    expect(origin()).toHaveValue("Hrádek");
    expect(time()).toHaveValue("08:00");
    expect(screen.getByRole("heading", { name: copy.summary })).toHaveFocus();
    expect(localStorage.getItem("cedis-recent-searches-v1")).toBeNull();
  });

  it("defaults to the next valid service time after operating hours", async () => {
    vi.setSystemTime(new Date("2026-11-20T22:40:00Z"));
    await renderPlanner();
    expect(date()).toHaveValue("21. 11. 2026");
    expect(time()).toHaveValue("05:00");
  });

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

  it("resets the suggestion scroll position for new text and reopens at the last match with ArrowUp", async () => {
    await renderPlanner();
    const input = origin();
    fireEvent.change(input, { target: { value: "h" } });
    const list = screen.getByRole("listbox", { name: copy.origin });
    list.scrollTop = 90;
    fireEvent.change(input, { target: { value: "hradek" } });
    expect(list.scrollTop).toBe(0);
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { name: "Hrádek zastávka" }).id,
    );
  });

  it("keeps non-default limits visible when the search options close", async () => {
    await renderPlanner();
    const summary = screen.getByText(copy.options).closest("summary")!;
    fireEvent.click(summary);
    fireEvent.change(screen.getByLabelText(copy.limit), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("switch", { name: copy.direct }));
    fireEvent.click(summary);
    expect(summary).toHaveTextContent(copy.direct + " · 10 spojení");
    fireEvent.click(summary);
    fireEvent.change(screen.getByLabelText(copy.transfers), {
      target: { value: "1" },
    });
    expect(summary).toHaveTextContent("Nejvýše 1 přestup");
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
    fireEvent.click(screen.getByRole("switch", { name: copy.direct }));
    expect(screen.getByLabelText(copy.transfers)).toHaveValue("0");
    expect(screen.getByRole("switch", { name: copy.direct })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.change(screen.getByLabelText(copy.limit), {
      target: { value: "10" },
    });
    fireEvent.click(submit());
    await screen.findByRole("link", { name: /08:00.*Detail spojení/ });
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

  it("submits a single visible mode and keeps the advanced controls collapsed", async () => {
    await renderPlanner();
    fillValidQuery();
    fireEvent.click(screen.getByRole("checkbox", { name: copy.rail }));
    fireEvent.click(screen.getByRole("checkbox", { name: copy.bus }));
    expect(screen.getByRole("checkbox", { name: copy.tram })).toBeChecked();
    expect(document.querySelector(".live-options")).not.toHaveAttribute("open");
    fireEvent.click(submit());
    await screen.findByRole("link", { name: /Detail spojení/ });
    expect(JSON.parse(searchCalls()[0][1]?.body as string)).toMatchObject({
      allowedModes: ["tram"],
    });
  });

  it("allows reselecting supported modes and restores the previous transfer limit", async () => {
    await renderPlanner();
    fillValidQuery();
    const rail = screen.getByRole("checkbox", { name: copy.rail });
    const bus = screen.getByRole("checkbox", { name: copy.bus });
    const tram = screen.getByRole("checkbox", { name: copy.tram });
    fireEvent.click(rail);
    fireEvent.click(tram);
    expect(bus).toBeChecked();
    expect(rail).not.toBeChecked();
    expect(tram).not.toBeChecked();
    fireEvent.click(rail);
    fireEvent.click(tram);
    expect(rail).toBeChecked();
    expect(tram).toBeChecked();

    fireEvent.click(screen.getByText(copy.options));
    const limit = screen.getByLabelText(copy.transfers);
    const direct = screen.getByRole("switch", { name: copy.direct });
    fireEvent.change(limit, { target: { value: "1" } });
    expect(direct).not.toBeChecked();
    fireEvent.click(within(direct).getByText(copy.direct));
    expect(direct).toBeChecked();
    expect(limit).toHaveValue("0");
    fireEvent.click(direct);
    expect(limit).toHaveValue("1");
    expect(direct).not.toBeChecked();
    fireEvent.change(limit, { target: { value: "0" } });
    expect(direct).toBeChecked();
    fireEvent.click(direct);
    expect(limit).toHaveValue("1");
  });

  it("sends Czech date and time text as normalized service values", async () => {
    await renderPlanner();
    fillValidQuery();
    fireEvent.change(date(), { target: { value: "21. 11. 2026" } });
    fireEvent.change(time(), { target: { value: "09:15" } });
    fireEvent.click(screen.getByText(copy.options));
    fireEvent.click(submit());
    expect(searchCalls()[0][1]?.body).toEqual(
      expect.stringContaining('"serviceDate":"2026-11-21"'),
    );
    expect(searchCalls()[0][1]?.body).toEqual(
      expect.stringContaining('"departureFromMinutes":555'),
    );
  });

  it("updates Czech text from native date and time pickers", async () => {
    await renderPlanner();
    fireEvent.change(
      screen.getByLabelText("Vybrat datum v kalendáři", { selector: "input" }),
      {
        target: { value: "2026-11-22" },
      },
    );
    fireEvent.change(
      screen.getByLabelText("Vybrat čas", { selector: "input" }),
      {
        target: { value: "09:30" },
      },
    );
    expect(date()).toHaveValue("22. 11. 2026");
    expect(time()).toHaveValue("09:30");
  });

  it("rejects impossible Czech dates and keeps the entered text for correction", async () => {
    await renderPlanner();
    fillValidQuery();
    fireEvent.change(date(), { target: { value: "31. 2. 2026" } });
    fireEvent.click(submit());
    expect(date()).toHaveAttribute("aria-invalid", "true");
    expect(date()).toHaveValue("31. 2. 2026");
    expect(searchCalls()).toHaveLength(0);
  });

  it("uses 24-hour Prague time for quick actions and keeps the requested time outside the window", async () => {
    await renderPlanner();
    openDeparture();
    expect(time()).toHaveValue("08:40");
    fireEvent.click(screen.getByRole("button", { name: copy.now }));
    expect(time()).toHaveValue("08:40");
    fireEvent.click(screen.getByRole("button", { name: copy.plus15 }));
    expect(time()).toHaveValue("08:55");
    vi.setSystemTime(new Date("2026-11-20T22:40:00Z"));
    fireEvent.click(screen.getByRole("button", { name: copy.plus60 }));
    expect(date()).toHaveValue("21. 11. 2026");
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

  it("announces loading and prevents duplicates, then links to results with a reconstruction URL", async () => {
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
    const card = screen.getByRole("link", { name: /08:00.*Detail spojení/ });
    expect(card).toHaveTextContent("47 min");
    expect(card).toHaveTextContent("R-101");
    expect(card).toHaveTextContent("1 přestup");
    expect(card).toHaveAttribute(
      "href",
      journeyHref(detailPath, query, detail.id),
    );
    expect(location.search).toContain("from=stop%3AHRA");
    expect(workspace()).toHaveAttribute("data-view", "results");
    fireEvent.click(screen.getByRole("button", { name: copy.edit }));
    expect(workspace()).toHaveAttribute("data-view", "form");
    expect(workspace()).toHaveAttribute("data-state", "idle");
    expect(document.querySelector(".home-overview")).toBeInTheDocument();
    expect(origin()).toHaveValue("Hrádek");
    expect(origin()).toHaveFocus();
    expect(screen.getByText(messages.warning)).toBeVisible();
  });

  it("keeps completed results and their original query while editing the next search", async () => {
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockResolvedValueOnce(Response.json(success));
    fireEvent.click(submit());
    const card = await screen.findByRole("link", {
      name: /08:00.*Detail spojení/,
    });
    fireEvent.change(time(), { target: { value: "09:00" } });
    expect(workspace()).toHaveAttribute("data-state", "idle");
    expect(document.querySelector(".home-overview")).toBeInTheDocument();
    expect(card).toBeInTheDocument();
    expect(
      screen.getByText(/08:00/, { selector: ".live-results__query p" }),
    ).toBeInTheDocument();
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
    await screen.findByRole("link", { name: /08:00.*Detail spojení/ });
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
      screen.queryByRole("link", { name: /08:00.*Detail spojení/ }),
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

const sdk = vi.hoisted(() => ({
  create: vi.fn(),
  remove: vi.fn(),
  draw: vi.fn(),
  paint: vi.fn(),
  zoom: vi.fn(),
  fit: vi.fn(),
}));

vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
  addProtocol: vi.fn(),
  Map: class {
    element: HTMLDivElement;
    canvas = document.createElement("canvas");

    constructor(options: { container: HTMLDivElement }) {
      this.element = options.container;
      this.element.append(this.canvas);
      sdk.create();
    }

    on() {}
    off() {}
    once(_event: string, listener: () => void) {
      queueMicrotask(listener);
    }
    remove() {
      sdk.remove();
      this.canvas.remove();
    }
    resize() {}
    getCanvas() {
      return this.canvas;
    }
    getContainer() {
      return this.element;
    }
    getSource() {
      return { setData: sdk.draw };
    }
    setPaintProperty = sdk.paint;
    zoomTo = sdk.zoom;
    getZoom() {
      return 9;
    }
    fitBounds = sdk.fit;
    touchZoomRotate = { disableRotation() {} };
  },
  Marker: class {
    element: HTMLButtonElement;
    constructor(options: { element: HTMLButtonElement }) {
      this.element = options.element;
    }
    setLngLat() {
      return this;
    }
    addTo(renderer: { getContainer(): HTMLElement }) {
      renderer.getContainer().append(this.element);
      return this;
    }
    remove() {
      this.element.remove();
    }
  },
  LngLatBounds: class {
    extend() {}
  },
}));

const mapCopy = messages.maps;
const mappedStops: [number, number][] = [
  [15.08, 49.562],
  [15.14, 49.556],
  [15.2, 49.55],
  [15.195, 49.554],
  [15.185, 49.565],
];
const networkFixture: MapNetwork = {
  ok: true,
  fictional: true,
  schematic: true,
  source,
  stops: featureCollection(
    stops.stops.map(({ id, name }, index) => ({
      type: "Feature",
      id,
      geometry: { type: "Point", coordinates: mappedStops[index] },
      properties: {
        name,
        modes: id === "stop:NBN" ? ["rail", "tram"] : ["rail"],
        fictional: true,
        sourceId: source.sourceId,
      },
    })),
  ),
  routes: featureCollection([]),
  omittedStops: 0,
  omittedRoutes: 0,
};

function openMappedJourney() {
  return render(journeyScreen(true));
}

function stubMapCatalog(response?: MapNetwork) {
  fetchMock.mockImplementation(async (url) => {
    if (url === "/api/maps/network") {
      if (!response) throw new TypeError("Offline");
      return Response.json(response);
    }
    return Response.json(url === "/api/journeys/stops" ? stops : success);
  });
}

describe("journey map interaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });

  it("loads the selected journey preview and keeps the map page and warning", async () => {
    stubMapCatalog(networkFixture);
    const view = render(journeyScreen());
    expect(
      await screen.findByRole("region", { name: "Náhled mapy spojení" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => url === "/api/maps/network"),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(sdk.draw.mock.lastCall?.[0].features).toHaveLength(2),
    );
    const mapLink = screen.getByRole("link", { name: mapCopy.open });
    expect(mapLink).toHaveAttribute(
      "href",
      journeyHref(journeyMapPath, query, detail.id),
    );
    view.rerender(journeyScreen(true));
    expect(
      screen.getByRole("heading", { name: mapCopy.journey }),
    ).toBeVisible();
    expect(screen.getByText(mapCopy.schematic, { exact: true })).toBeVisible();
    expect(screen.getByText(messages.warning)).toBeVisible();
    const transfer = await screen.findByRole("button", {
      name: "Nový Brod, nádraží · Přestup",
    });
    expect(transfer).toHaveAttribute("data-role", "transfer");
    fireEvent.click(transfer);
    expect(transfer).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("heading", { name: "Nový Brod, nádraží" }),
    ).toBeVisible();
    expect(screen.getByText(/Čekání na přestup/)).toHaveTextContent("8 min");
    expect(sdk.create).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: mapCopy.zoomIn }));
    expect(sdk.zoom).toHaveBeenCalledWith(10, { duration: 0 });

    expect(
      screen.getByRole("link", { name: mapCopy.backDetail }),
    ).toHaveAttribute("href", journeyHref(detailPath, query, detail.id));
    view.rerender(journeyScreen());
    expect(screen.getByRole("heading", { name: copy.detail })).toBeVisible();
    expect(
      screen.getByRole("region", { name: "Náhled mapy spojení" }),
    ).toBeVisible();
    expect(sdk.remove).toHaveBeenCalled();
  });

  it("updates the selected journey geometry and theme within the same desktop renderer", async () => {
    const other = {
      ...success.connections[0],
      id: "journey:second" as const,
      departure: 490,
      arrival: 537,
      legs: success.connections[0].legs.slice(0, 1),
      transfers: [],
      transferCount: 0,
    };
    fetchMock.mockImplementation(async (url) =>
      Response.json(
        url === "/api/maps/network"
          ? networkFixture
          : url === "/api/journeys/stops"
            ? stops
            : { ...success, connections: [...success.connections, other] },
      ),
    );
    const view = openMappedJourney();
    await screen.findByRole("button", { name: mapCopy.fit });
    expect(sdk.draw.mock.lastCall?.[0].features).toHaveLength(2);
    view.rerender(journeyScreen(true, other));
    await waitFor(() =>
      expect(sdk.draw.mock.lastCall?.[0].features).toHaveLength(1),
    );
    expect(sdk.create).toHaveBeenCalledTimes(1);
    document.documentElement.dataset.theme = "light";
    await waitFor(() =>
      expect(sdk.paint).toHaveBeenCalledWith(
        "paper",
        "background-color",
        "#eaf1fa",
      ),
    );
    expect(sdk.create).toHaveBeenCalledTimes(1);
  });

  it("provides the timed stop list and the full itinerary with the map-data request offline", async () => {
    stubMapCatalog();
    await openMappedJourney();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      mapCopy.dataUnavailable,
    );
    fireEvent.click(screen.getByText(mapCopy.journeyStops, { exact: true }));
    expect(
      screen.getByRole("button", { name: "Hrádek zastávka" }),
    ).toBeVisible();
    expect(screen.getByText("Příjezd 08:09")).toBeVisible();
    expect(screen.getAllByText(mapCopy.transfer).length).toBeGreaterThan(1);
    expect(screen.getByRole("button", { name: copy.retry })).toBeVisible();
    expect(
      screen.getByRole("link", { name: mapCopy.backDetail }),
    ).toHaveAttribute("href", journeyHref(detailPath, query, detail.id));
  });

  it("keeps the text alternative when the map renderer cannot start", async () => {
    stubMapCatalog(networkFixture);
    sdk.create.mockImplementationOnce(() => {
      throw new Error("WebGL unavailable");
    });
    await openMappedJourney();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      mapCopy.unavailable,
    );
    fireEvent.click(screen.getByText(mapCopy.journeyStops, { exact: true }));
    expect(screen.getByText("Odjezd 08:10")).toBeVisible();
    expect(
      screen.getByRole("link", { name: mapCopy.backDetail }),
    ).toBeEnabled();
  });

  it("explains partial geometry while preserving timed calls for unmapped points", async () => {
    stubMapCatalog({
      ...networkFixture,
      omittedStops: 1,
      omittedRoutes: 1,
      stops: featureCollection(
        networkFixture.stops.features.filter(({ id }) => id !== "stop:HRZ"),
      ),
    });
    await openMappedJourney();
    expect(await screen.findByText(mapCopy.missing)).toBeVisible();
    fireEvent.click(screen.getByText(mapCopy.journeyStops, { exact: true }));
    expect(
      screen.getByRole("button", { name: "Hrádek zastávka" }),
    ).toBeVisible();
    expect(screen.getByText("Odjezd 08:10")).toBeVisible();
  });
});

describe("release response and focus recovery", () => {
  it("rejects malformed stop metadata and can reload the catalog", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...stops, stops: [null] }));
    render(<JourneyPlanner />);
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.stopsError);
    expect(submit()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    await waitFor(() => expect(submit()).toBeEnabled());
  });

  it.each([
    { ...success, connections: null },
    {
      ...success,
      connections: [{ ...success.connections[0], legs: [{ mode: "rail" }] }],
    },
    {
      ...success,
      connections: [{ ...success.connections[0], transfers: [null] }],
    },
  ])(
    "shows a recoverable search error for malformed itineraries",
    async (payload) => {
      await renderPlanner();
      fillValidQuery();
      fetchMock.mockResolvedValueOnce(Response.json(payload));
      fireEvent.click(submit());
      expect(await screen.findByRole("alert")).toHaveTextContent(
        copy.errors.INTERNAL_ERROR,
      );
      fireEvent.click(screen.getByRole("button", { name: copy.retry }));
      expect(
        await screen.findByRole("list", { name: copy.summary }),
      ).toBeVisible();
    },
  );

  it("shows a local message even if the API response contains a private diagnostic", async () => {
    await renderPlanner();
    fillValidQuery();
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          ok: false,
          error: { code: "INTERNAL_ERROR", message: "internal diagnostics" },
        },
        { status: 500 },
      ),
    );
    expect(submit()).toBeEnabled();
    fireEvent.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      copy.errors.INTERNAL_ERROR,
    );
    expect(screen.queryByText("internal diagnostics")).not.toBeInTheDocument();
  });

  it("keeps the itinerary and fallback list for a malformed geographic feature", async () => {
    fetchMock.mockImplementation(async (url) =>
      Response.json(
        url === "/api/maps/network"
          ? { ...networkFixture, stops: featureCollection([null]) }
          : url === "/api/journeys/stops"
            ? stops
            : success,
      ),
    );
    await openMappedJourney();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      mapCopy.dataUnavailable,
    );
    fireEvent.click(screen.getByText(mapCopy.journeyStops, { exact: true }));
    expect(screen.getByText("Odjezd 08:10")).toBeVisible();
    expect(
      screen.getByRole("link", { name: mapCopy.backDetail }),
    ).toHaveAttribute("href", journeyHref(detailPath, query, detail.id));
  });

  it("encodes the user-selected journey and rejects ambiguous or invalid route state", () => {
    const link = new URL(
      journeyHref(detailPath, query, detail.id),
      "http://localhost",
    );
    expect(readJourneyRoute(link.searchParams)).toEqual({
      query,
      id: detail.id,
    });
    link.searchParams.append("at", "480");
    expect(readJourneyRoute(link.searchParams)).toBeUndefined();
    link.searchParams.set("at", "2000");
    expect(readJourneyRoute(link.searchParams)).toBeUndefined();
  });

  it("renders a compact timetable with visible canonical calls and clear transfer times", () => {
    render(journeyScreen());
    expect(screen.getByRole("heading", { name: copy.detail })).toBeVisible();
    expect(screen.getByText("Hrádek → Nový Brod, sídliště")).toBeVisible();
    const timeline = screen.getByRole("list", {
      name: messages.showcase.timeline,
    });
    const [first, transfer, second] = [...timeline.children] as HTMLElement[];
    expect(first).toHaveClass("journey-story__leg");
    expect(first.children[0]).toHaveTextContent(/08:00.*Hrádek.*R-101/);
    expect(first.lastElementChild).toHaveTextContent(
      /08:23.*Nový Brod, nádraží/,
    );
    expect(
      within(transfer).getByRole("heading", {
        name: "Přestup Nový Brod, nádraží",
      }),
    ).toBeVisible();
    expect(transfer).toHaveTextContent("8 min čekání");
    expect(transfer).toHaveTextContent("Další odjezd 08:31");
    expect(transfer).toHaveTextContent("Minimální doba na přestup 6 min");
    expect(second).toHaveClass("journey-story__leg");
    expect(second.children[0]).toHaveTextContent(
      /08:31.*Nový Brod, nádraží.*T-1/,
    );
    expect(second.lastElementChild).toHaveTextContent(
      /08:47.*Nový Brod, sídliště/,
    );
    const intermediateStops = within(timeline).getAllByRole("list", {
      name: "Mezizastávky",
    });
    expect(
      within(intermediateStops[0]).getByText("Hrádek zastávka"),
    ).toBeVisible();
    expect(
      within(intermediateStops[1]).getByText("Nový Brod, náměstí"),
    ).toBeVisible();
    expect(timeline).toHaveTextContent("Příjezd 08:09");
    expect(timeline).toHaveTextContent("Odjezd 08:10");
    expect(timeline).toHaveTextContent("Pobyt 1 min");
    expect(screen.getByText("Zpoždění není k dispozici")).toBeVisible();
    expect(
      screen.getByRole("link", { name: copy.backResults }),
    ).toHaveAttribute("href", journeyHref("/", query));
  });

  it("shows a direct journey without interchange content", () => {
    const leg = detail.legs[0];
    render(
      journeyScreen(false, {
        ...detail,
        toStopId: leg.alighting.stopId,
        legs: [leg],
        transfers: [],
        transferCount: 0,
      }),
    );
    expect(screen.getByText(/47 min · Bez přestupu/)).toBeVisible();
    expect(screen.queryByText(/Další odjezd/)).not.toBeInTheDocument();
    const timeline = screen.getByRole("list", {
      name: messages.showcase.timeline,
    });
    expect(timeline.children).toHaveLength(1);
    expect(timeline.firstElementChild).toHaveTextContent(
      /08:00.*Hrádek.*R-101.*08:23.*Nový Brod, nádraží/,
    );
  });
});

describe("mobile journey sheet", () => {
  it("shows full stop names and navigates three states by keyboard", () => {
    render(
      <JourneySheet
        connection={success.connections[0]}
        name={(id) => stops.stops.find((stop) => stop.id === id)?.name ?? id}
      />,
    );
    const sheet = screen.getByRole("region", { name: "Přehled spojení" });
    const handle = within(sheet).getByRole("button", {
      name: "Rozbalit přehled spojení",
    });
    expect(within(sheet).getByText("Nový Brod, sídliště")).toBeVisible();
    expect(handle).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(handle).toHaveAttribute("aria-expanded", "true");
    expect(within(sheet).getByText("1 přestup")).toBeVisible();
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(within(sheet).getByText("Hrádek zastávka")).toBeVisible();
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(
      within(sheet).queryByText("Hrádek zastávka"),
    ).not.toBeInTheDocument();
  });
});
