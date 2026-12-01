"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { requestSignal } from "../http/json";
import { messages } from "../i18n";
import {
  isSearchSuccess,
  isStopCatalog,
  readApiFailure,
} from "../journeys/client-response";
import {
  type ApiFailure,
  type JourneySearchRequest,
  type SearchField,
  type StopCatalog,
  maxPlannerTransfers,
  operatingEnd,
  operatingStart,
  plannerModes,
  validServiceDate,
} from "../journeys/contract";
import {
  formatServiceDate,
  formatServiceMinute,
  parseDepartureTime,
  pragueDeparture,
} from "../journeys/time";
import type { JourneyConnection } from "../search/types";
import type { StopId, TransportMode } from "../transport/model";
import {
  addRecentSearch,
  readRecentSearches,
  writeRecentSearches,
  type RecentSearch,
} from "../journeys/recent";
import { HomeOverview } from "./home-overview";
import { Icon } from "./icon";
import {
  ConnectionCard,
  ModeIcon,
  modeColor,
  OperationalTimeline,
} from "./operational-journey";
import { type StopSelection, StopCombobox } from "./stop-combobox";
import { TransportMap } from "./transport-map";
import { JourneySheet } from "./journey-sheet";

const copy = messages.operational;
type FieldErrors = Partial<Record<SearchField, string>>;
type View = "form" | "results" | "detail" | "map";
type Outcome =
  | { kind: "idle" }
  | { kind: "loading"; query: JourneySearchRequest }
  | { kind: "error"; query: JourneySearchRequest; message: string }
  | {
      kind: "success";
      query: JourneySearchRequest;
      connections: readonly JourneyConnection[];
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

export function JourneyPlanner() {
  const [catalog, setCatalog] = useState<StopCatalog>();
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [origin, setOrigin] = useState<StopSelection>({ text: "" });
  const [destination, setDestination] = useState<StopSelection>({ text: "" });
  const [departure, setDeparture] = useState({ date: "", time: "" });
  const pointerInput = useRef(false);
  const [modes, setModes] = useState<readonly TransportMode[]>(plannerModes);
  const [maxTransfers, setMaxTransfers] = useState(maxPlannerTransfers);
  const previousTransferLimit = useRef(maxPlannerTransfers);
  const [maxResults, setMaxResults] = useState(5);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [view, setView] = useState<View>("form");
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const [selected, setSelected] = useState<JourneyConnection>();
  const [mapReady, setMapReady] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ id: string }>();
  const searchRequest = useRef<AbortController | null>(null);
  const resultOpener = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/journeys/stops", { signal: requestSignal(controller.signal) })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok || !isStopCatalog(body)) throw new Error();
        if (!controller.signal.aborted) {
          setCatalog(body);
          setRecent(readRecentSearches());
          const now = pragueDeparture(new Date());
          setDeparture((current) => ({
            date: current.date || displayDate(now.date),
            time: current.time || now.time,
          }));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogError(true);
      });
    return () => {
      controller.abort();
      searchRequest.current?.abort();
      searchRequest.current = null;
    };
  }, [catalogRetry]);

  useEffect(() => {
    if (!focusTarget) return;
    const target = document.getElementById(focusTarget.id);
    if (target) {
      const disclosure = target.closest("details");
      if (disclosure) disclosure.open = true;
      if (target.matches("h2")) {
        target.dataset.pointerFocus = String(pointerInput.current);
      }
      target.focus();
    }
  }, [focusTarget]);

  function cancelSearch() {
    searchRequest.current?.abort();
    searchRequest.current = null;
  }

  function change(field: SearchField, secondField?: SearchField) {
    if (searchRequest.current) {
      cancelSearch();
      setOutcome({ kind: "idle" });
    }
    setSelected(undefined);
    setView("form");
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(secondField && { [secondField]: undefined }),
    }));
  }

  function showForm() {
    if (searchRequest.current) {
      cancelSearch();
      setOutcome({ kind: "idle" });
    }
    setSelected(undefined);
    setView("form");
    setFocusTarget({ id: fieldIds.fromStopId });
  }

  function showFieldErrors(next: FieldErrors) {
    setErrors(next);
    setView("form");
    const first = Object.keys(next)[0] as SearchField | undefined;
    if (first) setFocusTarget({ id: fieldIds[first] });
  }

  function changeTransferLimit(limit: number) {
    change("maxTransfers");
    if (limit > 0) previousTransferLimit.current = limit;
    setMaxTransfers(limit);
  }

  function chooseQuickTime(offset: number) {
    const time = pragueDeparture(new Date(), offset);
    change("serviceDate", "departureFromMinutes");
    setDeparture({ ...time, date: displayDate(time.date) });
    const minute = parseDepartureTime(time.time);
    if (minute < operatingStart || minute > operatingEnd)
      setErrors((current) => ({
        ...current,
        departureFromMinutes: copy.errors.INVALID_DEPARTURE_TIME,
      }));
  }

  async function run(query: JourneySearchRequest) {
    if (searchRequest.current) return;
    const request = new AbortController();
    searchRequest.current = request;
    setSelected(undefined);
    setErrors({});
    setOutcome({ kind: "loading", query });
    setView("results");
    setFocusTarget({ id: "planner-results-heading" });
    function reject(failure?: ApiFailure) {
      if (failure?.error.field) {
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
      const response = await fetch("/api/journeys/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(query),
        signal: requestSignal(request.signal),
      });
      const body: unknown = await response.json();
      if (searchRequest.current !== request) return;
      if (response.ok && isSearchSuccess(body)) {
        const stored = readRecentSearches();
        const next = addRecentSearch(
          stored.length ? stored : recent,
          query,
          Date.now(),
        );
        writeRecentSearches(next);
        setRecent(next);
        setOutcome({ kind: "success", query, connections: body.connections });
      } else {
        reject(response.ok ? undefined : readApiFailure(body));
      }
    } catch {
      if (searchRequest.current === request) reject();
    } finally {
      if (searchRequest.current === request) searchRequest.current = null;
    }
  }

  function reuse(query: JourneySearchRequest) {
    const from = catalog?.stops.find(({ id }) => id === query.fromStopId);
    const to = catalog?.stops.find(({ id }) => id === query.toStopId);
    if (!from || !to) return;
    setOrigin({ text: from.name, stop: from });
    setDestination({ text: to.name, stop: to });
    setDeparture({
      date: displayDate(query.serviceDate),
      time: formatServiceMinute(query.departureFromMinutes),
    });
    setModes(query.allowedModes ?? plannerModes);
    const transfers = query.maxTransfers ?? maxPlannerTransfers;
    setMaxTransfers(transfers);
    previousTransferLimit.current = transfers || maxPlannerTransfers;
    setMaxResults(query.maxResults ?? 5);
    setErrors({});
    setFocusTarget({ id: fieldIds.fromStopId });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!catalog) return;
    const next: FieldErrors = {};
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
      minute < operatingStart ||
      minute > operatingEnd
    )
      next.departureFromMinutes = copy.errors.INVALID_DEPARTURE_TIME;
    if (!modes.length) next.allowedModes = copy.errors.INVALID_MODE;
    if (Object.keys(next).length > 0 || !from || !to) {
      showFieldErrors(next);
      return;
    }

    void run({
      fromStopId: from,
      toStopId: to,
      serviceDate,
      departureFromMinutes: minute,
      maxTransfers,
      maxResults,
      allowedModes: modes,
    });
  }

  const stops = catalog?.stops ?? [];
  const names = new Map(stops.map(({ id, name }) => [id, name]));
  const stopName = (stop: StopId) => names.get(stop) ?? stop;
  const fieldError = (field: SearchField) =>
    errors[field] && (
      <p className="planner-field-error" id={fieldIds[field] + "-error"}>
        {errors[field]}
      </p>
    );
  const errorId = (field: SearchField) =>
    errors[field] ? fieldIds[field] + "-error" : undefined;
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
      data-state={outcome.kind}
      data-detail={selected ? "open" : undefined}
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
          <p className="desktop-planner-note">{copy.desktopIntro}</p>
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
              }}
            >
              <Icon name="swap" />
            </button>
          </div>
          <p id="planner-stop-hint" className="live-hint">
            {copy.stopHint}
          </p>
          {catalogError ? (
            <div className="live-catalog-error">
              <p role="alert">{copy.stopsError}</p>
              <button
                type="button"
                className="live-link"
                onClick={() => {
                  setCatalogError(false);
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
                    setDeparture({ ...departure, date: displayDate(date) });
                  }}
                  onBlur={() => {
                    const date = parseDate(departure.date);
                    if (validServiceDate(date))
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
                        setDeparture({ ...departure, date: displayDate(date) });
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
                  aria-invalid={errors.departureFromMinutes ? true : undefined}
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
                      min={formatServiceMinute(operatingStart)}
                      max={formatServiceMinute(operatingEnd)}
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
            {copy.timeZone}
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
          <fieldset
            className="journey-mode-picker"
            aria-describedby={errorId("allowedModes")}
          >
            <legend>{copy.modes}</legend>
            <div className="journey-mode-picker__choices">
              <button
                type="button"
                className="journey-filter"
                aria-pressed={modes.length === plannerModes.length}
                onClick={() => {
                  change("allowedModes");
                  setModes(plannerModes);
                }}
              >
                {copy.allModes}
              </button>
              {plannerModes.map((mode) => (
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
                  <span>{copy[mode]}</span>
                </label>
              ))}
            </div>
            {fieldError("allowedModes")}
          </fieldset>
          <details className="live-options">
            <summary>
              <Icon name="sliders" />
              {copy.options}
              <Icon name="down" />
            </summary>
            <button
              type="button"
              className="journey-filter journey-filter--direct"
              aria-pressed={maxTransfers === 0}
              onClick={() =>
                changeTransferLimit(
                  maxTransfers === 0 ? previousTransferLimit.current : 0,
                )
              }
            >
              {copy.direct}
            </button>
            <div className="live-schedule">
              <div className="live-field">
                <label htmlFor={fieldIds.maxTransfers}>{copy.transfers}</label>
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
                  <option value={maxPlannerTransfers}>{copy.unlimited}</option>
                </select>
                {fieldError("maxTransfers")}
              </div>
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
            </div>
          </details>
          <button
            className="primary-button primary-button--disabled live-submit"
            type="submit"
            disabled={!catalog || outcome.kind === "loading"}
          >
            <Icon name="search" />
            {copy.submit}
          </button>
        </form>
      </section>

      {outcome.kind === "idle" && (
        <HomeOverview catalog={catalog} recent={recent} onReuse={reuse} />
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
          <h2 id="planner-results-heading" tabIndex={-1}>
            {copy.summary}
          </h2>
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
              <button
                type="button"
                className="live-link"
                onClick={() => void run(outcome.query)}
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
                  {outcome.connections.map((connection, index) => (
                    <li key={connection.id}>
                      <ConnectionCard
                        connection={connection}
                        id={"planner-connection-" + index}
                        name={stopName}
                        selected={connection.id === selected?.id}
                        onSelect={() => {
                          setSelected(connection);
                          resultOpener.current = "planner-connection-" + index;
                          const next = view === "map" ? "map" : "detail";
                          if (
                            next === "detail" &&
                            selected?.id !== connection.id
                          )
                            setMapReady(false);
                          setView(next);
                          setFocusTarget({
                            id:
                              next === "map"
                                ? "planner-map-heading"
                                : "planner-detail-heading",
                          });
                        }}
                      />
                    </li>
                  ))}
                </ol>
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

      {selected && (
        <section
          className={
            view === "map"
              ? "surface live-detail live-detail--map"
              : "surface live-detail"
          }
          aria-labelledby={
            view === "map" ? "planner-map-heading" : "planner-detail-heading"
          }
        >
          {view === "map" ? (
            <>
              <button
                type="button"
                className="live-link live-detail__back"
                onClick={() => {
                  setView("detail");
                  setFocusTarget({ id: "planner-detail-heading" });
                }}
              >
                <Icon name="left" />
                {messages.maps.backDetail}
              </button>
              <h2 id="planner-map-heading" tabIndex={-1}>
                {messages.maps.journey}
              </h2>
              <p className="live-map-endpoints">
                {stopName(selected.fromStopId)} → {stopName(selected.toStopId)}
              </p>
            </>
          ) : (
            <>
              <button
                type="button"
                className="live-link live-detail__back"
                aria-label={copy.backResults}
                onClick={() => {
                  setSelected(undefined);
                  setView("results");
                  setFocusTarget({
                    id: resultOpener.current ?? "planner-results-heading",
                  });
                }}
              >
                <Icon name="left" />
                <span>{copy.backResults}</span>
              </button>
              <h2 id="planner-detail-heading" tabIndex={-1}>
                {copy.detail}
              </h2>
              <button
                type="button"
                className="map-action live-map-open"
                onClick={() => {
                  setView("map");
                  setFocusTarget({ id: "planner-map-heading" });
                }}
              >
                <Icon name="map" />
                {messages.maps.open}
              </button>
              <OperationalTimeline connection={selected} name={stopName} />
            </>
          )}
          {(view === "map" || mapReady) && (
            <div hidden={view !== "map"}>
              <TransportMap
                connection={selected}
                name={stopName}
                onReady={setMapReady}
                journeySheet={
                  view === "map" ? (
                    <JourneySheet connection={selected} name={stopName} />
                  ) : undefined
                }
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
