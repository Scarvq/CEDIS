"use client";

import { useSearchParams } from "next/navigation";
import {
  type FormEvent,
  type MouseEvent,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { requestSignal } from "../http/json";
import { messages } from "../i18n";
import {
  isPidCatalog,
  isPidSearchSuccess,
  isSearchSuccess,
  isStopCatalog,
  readPlannerFailure,
} from "../journeys/client-response";
import {
  type ApiFailure,
  type SearchField,
  maxPlannerTransfers,
  operatingEnd,
  operatingStart,
  validServiceDate,
} from "../journeys/contract";
import {
  formatServiceDate,
  formatServiceMinute,
  parseDepartureTime,
  pragueDeparture,
} from "../journeys/time";
import type {
  PlannerCatalog,
  PlannerConnection,
  PlannerQuery,
} from "../journeys/passenger-contract";
import { queryNetwork } from "../journeys/passenger-contract";
import {
  isPidMode,
  networkModes,
  modeLabels,
  pidUnavailable,
  type PlannerMode,
  type PlannerNetwork,
} from "../journeys/networks";
import type { ServiceDate, StopId, TransportMode } from "../transport/model";
import {
  addRecentSearch,
  readRecentSearches,
  writeRecentSearches,
  type RecentSearch,
} from "../journeys/recent";
import { HomeOverview } from "./home-overview";
import { Icon } from "./icon";
import { useNetworkPreference } from "./network-preference";
import { NetworkSelector } from "./network-selector";
import { usePlannerHistory } from "./planner-history";
import { ConnectionCard, ModeIcon, modeColor } from "./operational-journey";
import { type StopSelection, StopCombobox } from "./stop-combobox";
import {
  detailPath,
  journeyHref,
  readJourneyRoute,
} from "../journeys/route-state";

const pidModesForUi = (network: PlannerNetwork): readonly PlannerMode[] =>
  network === "pid" ? ["rail", ...networkModes.pid] : networkModes.demo;
const copy = messages.operational;
class PidCatalogFailure extends Error {}
type FieldErrors = Partial<Record<SearchField, string>>;
type View = "form" | "results";
type Outcome =
  | { kind: "idle" }
  | { kind: "loading"; query: PlannerQuery }
  | { kind: "error"; query: PlannerQuery; message: string }
  | {
      kind: "success";
      query: PlannerQuery;
      connections: readonly PlannerConnection[];
    };

const fieldIds: Record<SearchField, string> = {
  fromStopId: "planner-origin",
  toStopId: "planner-destination",
  serviceDate: "planner-date",
  departureFromMinutes: "planner-time",
  maxTransfers: "planner-transfers",
  maxResults: "planner-limit",
  allowedModes: "planner-mode-rail",
};

function displayDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match
    ? Number(match[3]) + ". " + Number(match[2]) + ". " + match[1]
    : value;
}

function parseDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(value.trim());
  return match
    ? match[3] +
        "-" +
        match[2].padStart(2, "0") +
        "-" +
        match[1].padStart(2, "0")
    : "";
}

interface JourneyPlannerProps {
  mapPreview?: React.ReactNode;
  pidMapPreview?: React.ReactNode;
  preference?: PlannerNetwork;
  showSelector?: boolean;
}

export function JourneyPlanner({ preference, ...props }: JourneyPlannerProps) {
  const savedNetwork = useNetworkPreference();
  const params = useSearchParams()?.toString() ?? "";
  const resultsQuery = useMemo(() => {
    const route = readJourneyRoute(new URLSearchParams(params));
    return route && !route.id ? route.query : undefined;
  }, [params]);
  const network = resultsQuery
    ? queryNetwork(resultsQuery)
    : (preference ?? savedNetwork);
  return (
    <PlannerWorkspace
      key={network}
      {...props}
      network={network}
      params={params}
      resultsQuery={resultsQuery}
    />
  );
}

function PlannerWorkspace({
  mapPreview,
  pidMapPreview,
  showSelector,
  network,
  params,
  resultsQuery,
}: Omit<JourneyPlannerProps, "preference"> & {
  network: PlannerNetwork;
  params: string;
  resultsQuery?: PlannerQuery;
}) {
  const pid = network === "pid";
  const offeredModes: readonly PlannerMode[] = pidModesForUi(network);
  const transferLimit = pid ? 3 : maxPlannerTransfers;
  const plannerHistory = usePlannerHistory();
  const [applied, setApplied] = useState<{
    params: string;
    previous?: string;
  }>();
  const [catalog, setCatalog] = useState<PlannerCatalog>();
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  const [catalogError, setCatalogError] = useState<string>();
  const [catalogDate, setCatalogDate] = useState(
    () => resultsQuery?.serviceDate as ServiceDate | undefined,
  );
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [origin, setOrigin] = useState<StopSelection>({ text: "" });
  const [destination, setDestination] = useState<StopSelection>({ text: "" });
  const [departure, setDeparture] = useState({ date: "", time: "" });
  const pointerInput = useRef(false);
  const [swapCount, setSwapCount] = useState(0);
  const [modes, setModes] = useState<readonly PlannerMode[]>(
    networkModes[network],
  );
  const pidModes = useMemo(() => modes.filter(isPidMode), [modes]);
  const canSearchPid = pid && pidModes.length > 0;
  const [maxTransfers, setMaxTransfers] = useState(transferLimit);
  const reachKey = JSON.stringify([
    network,
    origin.stop?.id,
    maxTransfers,
    parseDate(departure.date),
    departure.time,
    modes,
    maxTransfers,
  ]);
  const [reachState, setReachState] = useState<{
    key: string;
    places?: ReadonlySet<string>;
  }>();
  useEffect(() => {
    const date = parseDate(departure.date),
      minute = parseDepartureTime(departure.time);
    if (
      !canSearchPid ||
      !origin.stop ||
      !validServiceDate(date) ||
      !Number.isInteger(minute)
    )
      return;
    const target = catalog?.stops.find((stop) => stop.id !== origin.stop?.id);
    if (!target || !catalog) return;
    const controller = new AbortController();
    void fetch("/api/pid/reachability", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Cedis-Reachability": "compact",
      },
      signal: controller.signal,
      body: JSON.stringify({
        network: "pid",
        fromStopId: origin.stop.id,
        toStopId: target.id,
        serviceDate: date,
        departureFromMinutes: minute,
        allowedModes: pidModes,
        maxTransfers,
      }),
    })
      .then(async (response) => {
        if (!response.ok) {
          if (!controller.signal.aborted) setReachState({ key: reachKey });
          return;
        }
        const body = await response.json();
        if (controller.signal.aborted) return;
        const ids = body.excluded ?? body.places;
        if (
          !body.ok ||
          !body.certain ||
          !Array.isArray(ids) ||
          !ids.every((id: unknown) => typeof id === "string")
        ) {
          setReachState({ key: reachKey });
          return;
        }
        const places = new Set<string>(ids);
        setReachState({
          key: reachKey,
          places: body.excluded
            ? new Set(
                catalog.stops
                  .map((stop) => stop.id)
                  .filter((id) => !places.has(id)),
              )
            : places,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setReachState({ key: reachKey });
      });
    return () => controller.abort();
  }, [
    reachKey,
    canSearchPid,
    origin.stop,
    catalog,
    departure.date,
    departure.time,
    pidModes,
    maxTransfers,
  ]);
  const [continuation, setContinuation] = useState<string>();
  const [laterLoading, setLaterLoading] = useState(false);
  const [laterError, setLaterError] = useState<string>();
  async function later(keyboardTrigger?: HTMLButtonElement) {
    if (laterLoading || !continuation || outcome.kind !== "success") return;
    setLaterLoading(true);
    setLaterError(undefined);
    try {
      const response = await fetch("/api/pid/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...outcome.query, continuation }),
      });
      const body = await response.json();
      if (!response.ok || !isPidSearchSuccess(body)) throw new Error();
      const connections = [
        ...outcome.connections,
        ...body.connections.filter(
          (c) => !outcome.connections.some((old) => old.id === c.id),
        ),
      ];
      setContinuation(body.continuation);
      setOutcome({ ...outcome, connections });
      if (
        keyboardTrigger &&
        document.activeElement === keyboardTrigger &&
        connections.length > outcome.connections.length
      ) {
        setFocusTarget({
          id: "planner-connection-" + outcome.connections.length,
        });
      }
      if (catalog)
        plannerHistory?.remember(journeyHref("/", outcome.query), {
          catalog,
          connections,
          continuation: body.continuation,
        });
    } catch {
      setLaterError("Pozdější spojení se nepodařilo načíst. Zkuste to znovu.");
    } finally {
      setLaterLoading(false);
    }
  }
  const previousTransferLimit = useRef(transferLimit);
  const [maxResults, setMaxResults] = useState(5);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [activeView, setView] = useState<View>("form");
  const [activeOutcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const [focusTarget, setFocusTarget] = useState<{ id: string }>();
  const searchRequest = useRef<AbortController | null>(null);
  const optionsMotion = useRef<{ animation: Animation; opening: boolean }>(
    null,
  );

  const loadedPidCatalog = useRef<string | null>(null);
  useEffect(() => {
    // Defer date-specific stop lookups while no PID mode is selected.
    // Re-enabling a mode can reuse the catalog if the date hasn't changed.
    const key = JSON.stringify([catalogDate, catalogRetry]);
    if (pid && (!canSearchPid || loadedPidCatalog.current === key)) return;
    const controller = new AbortController();
    const path = pid
      ? "/api/pid/stops" + (catalogDate ? "?date=" + catalogDate : "")
      : "/api/journeys/stops";
    // A cold PID snapshot can take longer than the ordinary request timeout.
    // Keep the existing loading state until the server reports health or the user switches networks.
    fetch(path, {
      signal: pid ? controller.signal : requestSignal(controller.signal),
    })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok || !(pid ? isPidCatalog(body) : isStopCatalog(body)))
          throw new PidCatalogFailure(
            readPlannerFailure(body, network)?.error.message ?? pidUnavailable,
          );
        if (!controller.signal.aborted) {
          if (pid) loadedPidCatalog.current = key;
          setCatalog(body as PlannerCatalog);
          setCatalogError(undefined);
          setRecent(readRecentSearches(network));
          if (pid) {
            const ids = new Set(
              (body as PlannerCatalog).stops.map(({ id }) => id),
            );
            setOrigin((current) =>
              current.stop && !ids.has(current.stop.id)
                ? { text: current.text }
                : current,
            );
            setDestination((current) =>
              current.stop && !ids.has(current.stop.id)
                ? { text: current.text }
                : current,
            );
          }
          const calendar = (body as PlannerCatalog).calendar;
          const instant = new Date();
          const now = pragueDeparture(instant);
          const minute = parseDepartureTime(now.time);
          const fallback = pid
            ? now
            : minute < operatingStart
              ? { ...now, time: formatServiceMinute(operatingStart) }
              : minute > operatingEnd
                ? {
                    ...pragueDeparture(instant, 1440 - minute + operatingStart),
                    time: formatServiceMinute(operatingStart),
                  }
                : now;
          const departureDate =
            fallback.date > calendar.endDate
              ? calendar.endDate
              : fallback.date < calendar.startDate
                ? calendar.startDate
                : fallback.date;
          setDeparture((current) => ({
            date: current.date || displayDate(departureDate),
            time: current.time || fallback.time,
          }));
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          loadedPidCatalog.current = null;
          setCatalog(undefined);
          setCatalogError(
            pid && error instanceof PidCatalogFailure
              ? error.message
              : pid
                ? pidUnavailable
                : copy.stopsError,
          );
        }
      });
    return () => controller.abort();
  }, [catalogRetry, catalogDate, network, pid, canSearchPid]);

  useEffect(() => {
    return () => {
      searchRequest.current?.abort();
      searchRequest.current = null;
    };
  }, [catalogRetry, catalogDate, network, pid]);

  useEffect(() => {
    if (!focusTarget) return;
    const target = document.getElementById(focusTarget.id);
    if (target) {
      for (
        let disclosure = target.closest("details");
        disclosure;
        disclosure = disclosure.parentElement?.closest("details") ?? null
      )
        disclosure.open = true;
      if (target.matches("h2")) {
        target.dataset.pointerFocus = String(pointerInput.current);
      }
      target.focus();
    }
  }, [focusTarget]);

  const restoring = params !== applied?.params && params !== applied?.previous;
  const view = restoring ? (resultsQuery ? "results" : "form") : activeView;
  const outcome: Outcome = restoring
    ? resultsQuery
      ? catalogError && !catalog
        ? { kind: "error", query: resultsQuery, message: catalogError }
        : { kind: "loading", query: resultsQuery }
      : { kind: "idle" }
    : activeOutcome;

  function updateLocation(href: string, method: "pushState" | "replaceState") {
    const next = href.split("?")[1] ?? "";
    // The Next.js search-params hook catches up after our local form update.
    setApplied({
      params: next,
      previous: next === params ? undefined : params,
    });
    history[method](null, "", href);
  }

  function cancelSearch() {
    searchRequest.current?.abort();
    searchRequest.current = null;
  }

  function change(field: SearchField, secondField?: SearchField) {
    if (searchRequest.current) {
      cancelSearch();
      setOutcome({ kind: "idle" });
    }
    setView("form");
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(secondField && { [secondField]: undefined }),
    }));
  }

  function showForm() {
    if (location.search) updateLocation("/", "replaceState");
    if (searchRequest.current) {
      cancelSearch();
      setOutcome({ kind: "idle" });
    }
    setView("form");
    setFocusTarget({ id: fieldIds.fromStopId });
  }

  function showFieldErrors(next: FieldErrors) {
    if (next.serviceDate || next.departureFromMinutes) {
      const disclosure =
        document.querySelector<HTMLDetailsElement>(".search-disclosure");
      if (disclosure) disclosure.open = true;
    }
    setErrors(next);
    setView("form");
    const first = Object.keys(next)[0] as SearchField | undefined;
    if (first) setFocusTarget({ id: fieldIds[first] });
  }

  function toggleSearchOptions(event: MouseEvent<HTMLElement>) {
    const summary = event.currentTarget;
    const details = summary.closest("details");
    const form = details?.closest("form");
    const content = details?.querySelector<HTMLElement>(
      ".search-options-motion",
    );
    if (!details || !form || !content) return;

    const current = optionsMotion.current;
    const opening = current ? !current.opening : !details.open;
    const animate =
      typeof form.animate === "function" &&
      window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches;
    if (!current && !animate) return;

    event.preventDefault();
    const from = form.getBoundingClientRect().height;
    current?.animation.cancel();

    const settle = () => {
      if (!opening && content.contains(document.activeElement)) summary.focus();
      details.open = opening;
      delete form.dataset.animatingOptions;
      delete details.dataset.closing;
      optionsMotion.current = null;
    };

    if (!animate) {
      settle();
      return;
    }

    // Animate the outer card and clip the options as its bottom edge moves.
    // The native disclosure hides the controls when the card finishes closing.
    details.open = true;
    form.dataset.animatingOptions = "";
    if (opening) delete details.dataset.closing;
    else details.dataset.closing = "";
    const expanded = form.getBoundingClientRect().height;
    const target = opening
      ? expanded
      : expanded - content.getBoundingClientRect().height;
    const animation = form.animate(
      [{ height: from + "px" }, { height: target + "px" }],
      {
        duration: 240,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
        fill: "both",
      },
    );
    optionsMotion.current = { animation, opening };
    animation.onfinish = () => {
      if (optionsMotion.current?.animation !== animation) return;
      settle();
      animation.cancel();
    };
  }

  function changeTransferLimit(limit: number) {
    change("maxTransfers");
    if (limit > 0) previousTransferLimit.current = limit;
    setMaxTransfers(limit);
  }

  function chooseQuickTime(offset: number) {
    const time = pragueDeparture(new Date(), offset);
    if (
      pid &&
      validServiceDate(time.date) &&
      catalog &&
      time.date <= catalog.calendar.endDate &&
      time.date >= catalog.calendar.startDate &&
      time.date !== parseDate(departure.date)
    )
      setCatalogDate(time.date);
    change("serviceDate", "departureFromMinutes");
    setDeparture({ ...time, date: displayDate(time.date) });
    const minute = parseDepartureTime(time.time);
    if (!pid && (minute < operatingStart || minute > operatingEnd))
      setErrors((current) => ({
        ...current,
        departureFromMinutes: copy.errors.INVALID_DEPARTURE_TIME,
      }));
  }

  async function run(query: PlannerQuery, userInitiated = true) {
    if (searchRequest.current) return;
    const request = new AbortController();
    searchRequest.current = request;
    setErrors({});
    setLaterError(undefined);
    setOutcome({ kind: "loading", query });
    setView("results");
    setFocusTarget({ id: "planner-results-heading" });
    function reject(failure?: ApiFailure) {
      if (userInitiated && failure?.error.field) {
        setOutcome({
          kind: "error",
          query,
          message: copy.errors.INVALID_REQUEST,
        });
        showFieldErrors({ [failure.error.field]: failure.error.message });
        return;
      }
      setOutcome({
        kind: "error",
        query,
        message: failure?.error.message ?? copy.errors.INTERNAL_ERROR,
      });
    }

    try {
      const response = await fetch(
        pid ? "/api/pid/search" : "/api/journeys/search",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(query),
          signal: requestSignal(request.signal),
        },
      );
      const body: unknown = await response.json();
      if (searchRequest.current !== request) return;
      if (
        response.ok &&
        (pid ? isPidSearchSuccess(body) : isSearchSuccess(body))
      ) {
        const { connections } = body as {
          connections: readonly PlannerConnection[];
        };
        setContinuation(
          pid &&
            typeof body === "object" &&
            body !== null &&
            "continuation" in body &&
            typeof body.continuation === "string"
            ? body.continuation
            : undefined,
        );
        const href = journeyHref("/", query);
        if (catalog) {
          plannerHistory?.remember(href, {
            catalog,
            connections,
            continuation:
              pid &&
              typeof body === "object" &&
              body !== null &&
              "continuation" in body &&
              typeof body.continuation === "string"
                ? body.continuation
                : undefined,
          });
        }
        if (userInitiated) {
          const stored = readRecentSearches(network);
          const next = addRecentSearch(stored.length ? stored : recent, query);
          writeRecentSearches(next, network);
          setRecent(next);
          updateLocation(href, "pushState");
        }
        if (
          !connections.length &&
          pid &&
          typeof body === "object" &&
          body &&
          "reason" in body
        ) {
          setOutcome({
            kind: "error",
            query,
            message:
              body.reason === "unreachable-network"
                ? "Z této zastávky se do zvoleného cíle podle dostupné sítě nelze dostat. Změňte čas odjezdu nebo cíl."
                : "V následujících 3 dnech jsme mezi těmito zastávkami nenašli spojení.",
          });
        } else setOutcome({ kind: "success", query, connections });
      } else {
        reject(response.ok ? undefined : readPlannerFailure(body, network));
      }
    } catch {
      if (searchRequest.current === request) reject();
    } finally {
      if (searchRequest.current === request) searchRequest.current = null;
    }
  }

  function applyQuery(query: PlannerQuery, available: PlannerCatalog) {
    const from = available.stops.find(({ id }) => id === query.fromStopId);
    const to = available.stops.find(({ id }) => id === query.toStopId);
    if (!from || !to) return;
    setOrigin({ text: from.name, stop: from });
    setDestination({ text: to.name, stop: to });
    setDeparture({
      date: displayDate(query.serviceDate),
      time: formatServiceMinute(query.departureFromMinutes),
    });
    setModes(query.allowedModes ?? offeredModes);
    const transfers = query.maxTransfers ?? transferLimit;
    setMaxTransfers(transfers);
    previousTransferLimit.current = transfers || transferLimit;
    setMaxResults(query.maxResults ?? 5);
    setErrors({});
  }

  function reuse(query: PlannerQuery) {
    if (!catalog) return;
    applyQuery(query, catalog);
    setFocusTarget({ id: fieldIds.fromStopId });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!catalog) return;
    const next: FieldErrors = {};
    if (pid && modes.length && !canSearchPid) {
      showFieldErrors({
        allowedModes: "Vyhledávání vlaků zatím není připojeno.",
      });
      return;
    }
    const from = origin.stop?.id;
    const to = destination.stop?.id;
    const minute = parseDepartureTime(departure.time);
    const serviceDate = parseDate(departure.date);
    if (!from) next.fromStopId = copy.errors.INVALID_STOP_ID;
    if (!to) next.toStopId = copy.errors.INVALID_STOP_ID;
    else if (from === to) next.toStopId = copy.errors.SAME_STOP;
    if (!validServiceDate(serviceDate))
      next.serviceDate = copy.errors.INVALID_DATE;
    else if (
      serviceDate < catalog.calendar.startDate ||
      serviceDate > catalog.calendar.endDate
    )
      next.serviceDate = copy.errors.INVALID_SERVICE_DATE;
    if (
      !Number.isFinite(minute) ||
      (!pid && (minute < operatingStart || minute > operatingEnd))
    )
      next.departureFromMinutes = copy.errors.INVALID_DEPARTURE_TIME;
    if (!modes.length) next.allowedModes = copy.errors.INVALID_MODE;
    if (Object.keys(next).length > 0 || !from || !to) {
      showFieldErrors(next);
      return;
    }

    const base = {
      fromStopId: from,
      toStopId: to,
      serviceDate,
      departureFromMinutes: minute,
      maxTransfers,
    };
    void run(
      pid
        ? { ...base, network: "pid", allowedModes: pidModes }
        : {
            ...base,
            maxResults,
            allowedModes: modes.filter(
              (mode): mode is TransportMode =>
                mode === "rail" || mode === "bus" || mode === "tram",
            ),
          },
    );
  }

  const restoreLocation = useEffectEvent(() => {
    if (!restoring) {
      if (applied?.previous !== undefined && params === applied.params)
        setApplied({ params });
      return;
    }
    if (!resultsQuery) {
      cancelSearch();
      setApplied({ params });
      setView("form");
      setOutcome({ kind: "idle" });
      return;
    }

    const snapshot = plannerHistory?.read(journeyHref("/", resultsQuery));
    const available = catalog ?? snapshot?.catalog;
    if (!available) return;

    cancelSearch();
    setApplied({ params });
    if (!catalog) setCatalog(available);
    applyQuery(resultsQuery, available);
    if (snapshot) {
      setView("results");
      setContinuation(snapshot.continuation);
      setLaterError(undefined);
      setOutcome({
        kind: "success",
        query: resultsQuery,
        connections: snapshot.connections,
      });
      setFocusTarget({ id: "planner-results-heading" });
    } else {
      void run(resultsQuery, false);
    }
  });

  // The URL is external state. Commit its saved Results rows before paint.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- History restoration must settle before paint.
    restoreLocation();
  }, [params, catalog, applied]);

  useEffect(() => {
    function discardPendingLocation() {
      // A quick Back can cancel Next's update from our preceding pushState.
      setApplied((current) =>
        current?.previous === undefined ? current : { params: current.params },
      );
    }
    window.addEventListener("popstate", discardPendingLocation);
    return () => window.removeEventListener("popstate", discardPendingLocation);
  }, []);

  const stops = catalog?.stops ?? [];
  const names = useMemo(
    () => new Map(catalog?.stops.map(({ id, name }) => [id, name])),
    [catalog],
  );
  const stopName = (stop: StopId) => names.get(stop) ?? "Zastávka";
  const fieldError = (field: SearchField) =>
    errors[field] && (
      <p className="planner-field-error" id={fieldIds[field] + "-error"}>
        {errors[field]}
      </p>
    );
  const errorId = (field: SearchField) =>
    errors[field] ? fieldIds[field] + "-error" : undefined;
  const optionSummary = [
    maxTransfers === transferLimit
      ? ""
      : maxTransfers === 0
        ? copy.direct
        : `Nejvýše ${maxTransfers} ${maxTransfers === 1 ? copy.transfersOne : copy.transfersFew}`,
    !pid && maxResults !== 5 ? `${maxResults} spojení` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const searchStatus =
    outcome.kind === "loading"
      ? copy.loading
      : outcome.kind === "success"
        ? outcome.connections.length
          ? copy.displayed + " " + outcome.connections.length
          : copy.empty
        : "";

  return (
    <div
      className="live-workspace"
      data-view={view}
      data-network={network}
      data-state={view === "form" ? "idle" : outcome.kind}
      onPointerDownCapture={() => {
        pointerInput.current = true;
      }}
      onKeyDownCapture={() => {
        pointerInput.current = false;
      }}
    >
      <p className="sr-only" role="status">
        {searchStatus}
      </p>
      <section className="live-form" aria-labelledby="planner-form-heading">
        <h2 id="planner-form-heading" className="sr-only">
          {copy.form}
        </h2>
        <form className="search-panel" noValidate onSubmit={submit}>
          {showSelector && <NetworkSelector network={network} />}
          <div className="stop-fields">
            <div className="stop-fields__track" aria-hidden="true">
              <i />
              <i />
            </div>
            <StopCombobox
              id={fieldIds.fromStopId}
              label={copy.origin}
              value={origin}
              stops={stops}
              disabled={!catalog}
              error={errors.fromStopId}
              onChange={(value) => {
                change("fromStopId", "toStopId");
                setOrigin(value);
              }}
            />
            <StopCombobox
              id={fieldIds.toStopId}
              label={copy.destination}
              value={destination}
              excluded={origin.stop?.id}
              reachable={
                canSearchPid && reachState?.key === reachKey
                  ? reachState.places
                  : undefined
              }
              pending={
                canSearchPid &&
                !!origin.stop &&
                validServiceDate(parseDate(departure.date)) &&
                Number.isInteger(parseDepartureTime(departure.time)) &&
                reachState?.key !== reachKey
              }
              stops={stops}
              disabled={!catalog}
              error={errors.toStopId}
              onChange={(value) => {
                change("fromStopId", "toStopId");
                setDestination(value);
              }}
            />
            <button
              className="swap-button"
              type="button"
              aria-label={copy.swap}
              disabled={!catalog}
              onClick={() => {
                change("fromStopId", "toStopId");
                setOrigin(destination);
                setDestination(origin);
                setSwapCount((count) => count + 1);
              }}
            >
              <span
                className="swap-motion"
                style={{ rotate: `${swapCount * 180}deg` }}
              >
                <Icon name="swap" />
              </span>
            </button>
          </div>
          <p id="planner-stop-hint" className="sr-only">
            {copy.stopHint}
          </p>
          {catalogError ? (
            <div className="live-catalog-error">
              <p role="alert">{catalogError}</p>
              <button
                type="button"
                className="live-link"
                onClick={() => {
                  setCatalogError(undefined);
                  setCatalogRetry((current) => current + 1);
                }}
              >
                {copy.retry}
              </button>
            </div>
          ) : (
            !catalog && (
              <p className="live-hint" role="status">
                {copy.loadingStops}
              </p>
            )
          )}
          <details className="search-disclosure">
            <summary>
              <Icon name="calendar" />
              <span>
                {departure.date && departure.time && (
                  <span className="sr-only">Datum a čas odjezdu </span>
                )}
                {departure.date && departure.time
                  ? departure.date + " · " + departure.time
                  : "Datum a čas odjezdu"}
              </span>
              <Icon name="down" />
            </summary>
            <div className="search-disclosure__body">
              <div className="live-schedule">
                <div className="live-field">
                  <label htmlFor={fieldIds.serviceDate}>
                    {messages.planner.departureDate}
                  </label>
                  <div className="live-date-control">
                    <input
                      id={fieldIds.serviceDate}
                      type="text"
                      inputMode="text"
                      placeholder="DD. MM. RRRR"
                      value={departure.date}
                      aria-invalid={errors.serviceDate ? true : undefined}
                      aria-describedby={errorId("serviceDate")}
                      onChange={({ currentTarget }) => {
                        const date = currentTarget.value;
                        change("serviceDate");
                        setDeparture({
                          ...departure,
                          date: displayDate(date),
                        });
                      }}
                      onBlur={() => {
                        const date = parseDate(departure.date);
                        if (!validServiceDate(date)) return;
                        if (
                          pid &&
                          catalog &&
                          date >= catalog.calendar.startDate &&
                          date <= catalog.calendar.endDate &&
                          (catalogDate ?? pragueDeparture(new Date()).date) !==
                            date
                        )
                          setCatalogDate(date);
                        setDeparture((current) => ({
                          ...current,
                          date: displayDate(date),
                        }));
                      }}
                    />
                    <details className="live-native-picker">
                      <summary aria-label="Vybrat datum v kalendáři">
                        <Icon name="calendar" />
                      </summary>
                      <div className="live-native-picker__panel">
                        <label htmlFor="planner-date-picker">
                          Vybrat datum v kalendáři
                        </label>
                        <input
                          id="planner-date-picker"
                          type="date"
                          value={parseDate(departure.date)}
                          min={catalog?.calendar.startDate}
                          max={catalog?.calendar.endDate}
                          onChange={({ currentTarget }) => {
                            const date = currentTarget.value;
                            change("serviceDate");
                            if (pid && validServiceDate(date))
                              setCatalogDate(date);
                            setDeparture({
                              ...departure,
                              date: displayDate(date),
                            });
                          }}
                        />
                      </div>
                    </details>
                  </div>
                  {fieldError("serviceDate")}
                  {errors.serviceDate === copy.errors.INVALID_SERVICE_DATE &&
                    catalog && (
                      <p className="live-hint">
                        {formatServiceDate(catalog.calendar.startDate)} –{" "}
                        {formatServiceDate(catalog.calendar.endDate)}
                      </p>
                    )}
                </div>
                <div className="live-field">
                  <label htmlFor={fieldIds.departureFromMinutes}>
                    {messages.planner.departureTime}
                  </label>
                  <div className="live-date-control">
                    <input
                      id={fieldIds.departureFromMinutes}
                      type="text"
                      inputMode="text"
                      placeholder="HH:MM"
                      value={departure.time}
                      aria-invalid={
                        errors.departureFromMinutes ? true : undefined
                      }
                      aria-describedby={[
                        "planner-timezone",
                        errorId("departureFromMinutes"),
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onChange={({ currentTarget }) => {
                        const time = currentTarget.value;
                        change("departureFromMinutes");
                        setDeparture({ ...departure, time });
                      }}
                    />
                    <details className="live-native-picker">
                      <summary aria-label="Vybrat čas">
                        <Icon name="clock" />
                      </summary>
                      <div className="live-native-picker__panel">
                        <label htmlFor="planner-time-picker">Vybrat čas</label>
                        <input
                          id="planner-time-picker"
                          type="time"
                          value={
                            Number.isFinite(parseDepartureTime(departure.time))
                              ? departure.time
                              : ""
                          }
                          min={
                            pid
                              ? undefined
                              : formatServiceMinute(operatingStart)
                          }
                          max={
                            pid ? undefined : formatServiceMinute(operatingEnd)
                          }
                          onChange={({ currentTarget }) => {
                            const time = currentTarget.value;
                            change("departureFromMinutes");
                            setDeparture({ ...departure, time });
                          }}
                        />
                      </div>
                    </details>
                  </div>
                  {fieldError("departureFromMinutes")}
                </div>
              </div>
              <p className="live-hint" id="planner-timezone">
                <Icon name="clock" />
                {pid ? "Čas v Praze" : copy.timeZone}
              </p>
              <div className="live-quick">
                {[
                  { offset: 0, label: copy.now },
                  { offset: 15, label: copy.plus15 },
                  { offset: 60, label: copy.plus60 },
                ].map(({ offset, label }) => (
                  <button
                    key={offset}
                    type="button"
                    onClick={() => chooseQuickTime(offset)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </details>
          <fieldset
            className="journey-mode-picker"
            aria-describedby={errorId("allowedModes")}
          >
            <legend>{copy.modes}</legend>
            <div className="journey-mode-picker__choices">
              {offeredModes.map((mode) => (
                <label
                  key={mode}
                  className="journey-filter journey-filter--mode"
                  data-mode={modeColor(mode)}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    id={"planner-mode-" + mode}
                    checked={modes.includes(mode)}
                    aria-invalid={errors.allowedModes ? true : undefined}
                    onChange={({ currentTarget }) => {
                      change("allowedModes");
                      setModes(
                        currentTarget.checked
                          ? [...modes, mode]
                          : modes.filter((item) => item !== mode),
                      );
                    }}
                  />
                  <ModeIcon mode={mode} />
                  <span>{modeLabels[mode]}</span>
                </label>
              ))}
              {!pid && (
                <button
                  type="button"
                  className="journey-filter journey-filter--unavailable"
                  disabled
                  title="Metro není v demonstračním regionu dostupné"
                >
                  <Icon name="metro" />
                  <span>
                    Metro <small>Nedostupné</small>
                  </span>
                </button>
              )}
            </div>
            {fieldError("allowedModes")}
            {pid && modes.includes("rail") && !errors.allowedModes && (
              <p className="live-hint" role="status">
                Vyhledávání vlaků zatím není připojeno.
              </p>
            )}
          </fieldset>
          <button
            className="primary-button primary-button--disabled live-submit"
            type="submit"
            disabled={!catalog || outcome.kind === "loading"}
          >
            <Icon name="search" />
            {copy.submit}
          </button>
          <details className="live-options">
            <summary onClick={toggleSearchOptions}>
              <Icon name="sliders" />
              <span>
                {copy.options}
                {optionSummary && (
                  <small className="live-options__selection">
                    {optionSummary}
                  </small>
                )}
              </span>
              <Icon name="down" />
            </summary>
            <div className="search-options-motion">
              <div className="live-options__body">
                <button
                  type="button"
                  className="planner-switch"
                  role="switch"
                  aria-checked={maxTransfers === 0}
                  onClick={() =>
                    changeTransferLimit(
                      maxTransfers === 0 ? previousTransferLimit.current : 0,
                    )
                  }
                >
                  <span>{copy.direct}</span>
                  <span className="planner-switch__track" aria-hidden="true" />
                </button>
                <div className="live-schedule">
                  <div className="live-field">
                    <label htmlFor={fieldIds.maxTransfers}>
                      {copy.transfers}
                    </label>
                    <select
                      id={fieldIds.maxTransfers}
                      value={maxTransfers}
                      aria-describedby={errorId("maxTransfers")}
                      aria-invalid={errors.maxTransfers ? true : undefined}
                      onChange={({ currentTarget }) =>
                        changeTransferLimit(Number(currentTarget.value))
                      }
                    >
                      {[0, 1, 2].map((limit) => (
                        <option key={limit} value={limit}>
                          {limit === 0 ? copy.direct : limit}
                        </option>
                      ))}
                      <option value={transferLimit}>
                        {pid ? "3" : copy.unlimited}
                      </option>
                    </select>
                    {fieldError("maxTransfers")}
                  </div>
                  {!pid && (
                    <div className="live-field">
                      <label htmlFor={fieldIds.maxResults}>{copy.limit}</label>
                      <select
                        id={fieldIds.maxResults}
                        value={maxResults}
                        aria-describedby={errorId("maxResults")}
                        aria-invalid={errors.maxResults ? true : undefined}
                        onChange={({ currentTarget }) => {
                          change("maxResults");
                          setMaxResults(Number(currentTarget.value));
                        }}
                      >
                        {[5, 10, 20].map((limit) => (
                          <option key={limit} value={limit}>
                            {limit}
                          </option>
                        ))}
                      </select>
                      {fieldError("maxResults")}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </details>
        </form>
      </section>

      {view === "form" && (
        <HomeOverview
          catalog={catalog}
          recent={recent}
          onReuse={reuse}
          network={network}
          mapPreview={pid ? pidMapPreview : mapPreview}
        />
      )}

      <section
        className="live-results"
        aria-labelledby="planner-results-heading"
      >
        <header className="live-results__header">
          <button
            type="button"
            className="live-link live-back"
            onClick={showForm}
          >
            <Icon name="left" />
            {copy.edit}
          </button>
          <div className="journey-heading">
            <h2 id="planner-results-heading" tabIndex={-1}>
              {copy.summary}
            </h2>
            {pid && <span className="network-beta">PID BETA</span>}
          </div>
          {outcome.kind !== "idle" && (
            <div className="live-results__query">
              <strong>
                {stopName(outcome.query.fromStopId)} →{" "}
                {stopName(outcome.query.toStopId)}
              </strong>
              <p>
                {formatServiceDate(outcome.query.serviceDate)} ·{" "}
                {formatServiceMinute(outcome.query.departureFromMinutes)}
              </p>
            </div>
          )}
        </header>

        <div
          className="live-results__body"
          aria-busy={outcome.kind === "loading"}
        >
          {outcome.kind === "idle" && (
            <p className="surface live-state live-state--idle">
              <Icon name="departures" />
              {copy.ready}
            </p>
          )}
          {outcome.kind === "loading" && (
            <p className="surface live-state" aria-hidden="true">
              <Icon name="clock" />
              {copy.loading}
            </p>
          )}
          {outcome.kind === "error" && (
            <div className="surface live-state">
              <p role="alert">{outcome.message}</p>
              <button type="button" className="live-link" onClick={showForm}>
                Změnit čas nebo cíl
              </button>
              <button
                type="button"
                className="live-link"
                onClick={() => {
                  if (restoring && !catalog) {
                    setCatalogError(undefined);
                    setCatalogRetry((current) => current + 1);
                  } else {
                    void run(outcome.query, !resultsQuery);
                  }
                }}
              >
                {copy.retry}
              </button>
            </div>
          )}
          {outcome.kind === "success" &&
            (outcome.connections.length ? (
              <>
                <p className="live-count" aria-hidden="true">
                  {copy.displayed} <b>{outcome.connections.length}</b>
                </p>
                <ol className="live-cards" aria-label={copy.summary}>
                  {outcome.connections.map((connection, index) => {
                    const href = journeyHref(
                      detailPath,
                      outcome.query,
                      connection.id,
                    );
                    const resultsHref = journeyHref("/", outcome.query);
                    return (
                      <li key={connection.id}>
                        <ConnectionCard
                          connection={connection}
                          id={"planner-connection-" + index}
                          name={
                            connection.fictional
                              ? stopName
                              : (id) => connection.stopNames[id] ?? "Zastávka"
                          }
                          href={href}
                          onOpen={() => {
                            if (
                              location.pathname + location.search ===
                              resultsHref
                            ) {
                              plannerHistory?.openDetail(href, resultsHref);
                            }
                          }}
                        />
                      </li>
                    );
                  })}
                </ol>
                {laterError && <p role="alert">{laterError}</p>}
                {pid && continuation && (
                  <button
                    type="button"
                    className="live-link live-later"
                    aria-disabled={laterLoading}
                    aria-busy={laterLoading}
                    onClick={(event) =>
                      void later(
                        event.detail === 0 ? event.currentTarget : undefined,
                      )
                    }
                  >
                    <Icon name="down" />
                    {laterLoading
                      ? "Hledám pozdější spojení…"
                      : "Pozdější spojení"}
                  </button>
                )}
              </>
            ) : (
              <div className="surface live-state">
                <p>{copy.empty}</p>
                <p className="live-hint">{copy.emptyHint}</p>
                <button type="button" className="live-link" onClick={showForm}>
                  {copy.edit}
                </button>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
