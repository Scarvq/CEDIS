"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { requestSignal } from "../http/json";
import { messages } from "../i18n";
import { isMapNetwork } from "../maps/client-response";
import { demoModes, modeLabels } from "../journeys/networks";
import { formatJourneyMinute } from "../journeys/time";
import {
  featureCollection,
  type DisplayMapNetwork,
  type PassengerMapNetwork,
} from "../maps/contract";
import { journeyLines, journeyRoles, legCalls } from "../maps/journey";
import type { PlannerConnection } from "../journeys/passenger-contract";
import type { StopId } from "../transport/model";
import { MapCanvas } from "./map-canvas";
import { ModeIcon, modeColor } from "./operational-journey";

const copy = messages.maps;
const timetable = messages.operational;

interface TransportMapProps {
  readonly connection?: PlannerConnection;
  readonly suppliedNetwork?: PassengerMapNetwork;
  readonly name?: (stopId: StopId) => string;
  readonly onReady?: (ready: true) => void;
  readonly journeySheet?: ReactNode;
}

export function TransportMap({
  connection,
  name,
  onReady,
  journeySheet,
  suppliedNetwork,
}: TransportMapProps) {
  const [demoNetwork, setNetwork] = useState<DisplayMapNetwork>();
  const network = suppliedNetwork ?? demoNetwork;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [lineCode, setLineCode] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const visibleNetwork = useMemo(() => {
    if (!network || !network.fictional || !modeFilter || connection)
      return network;
    return {
      ...network,
      routes: featureCollection(
        network.routes.features.filter(
          (route) => route.properties.mode === modeFilter,
        ),
      ),
      stops: featureCollection(
        network.stops.features.filter((stop) =>
          stop.properties.modes.includes(
            modeFilter as (typeof demoModes)[number],
          ),
        ),
      ),
    };
  }, [network, modeFilter, connection]);
  const [selection, setSelection] = useState<{
    scope: string;
    stopId: StopId;
  }>();
  const drawing = useMemo(
    () => ({
      id: connection?.id ?? (lineCode ? "line:" + lineCode : undefined),
      lines:
        network && !network.fictional
          ? network.routes
          : !connection && lineCode
            ? featureCollection(
                network?.routes.features.filter(
                  (route) => route.properties.lineCode === lineCode,
                ) ?? [],
              )
            : journeyLines(
                network?.fictional ? network.stops.features : [],
                connection,
              ),
      roles: journeyRoles(connection),
    }),
    [connection, lineCode, network],
  );
  const scope = connection?.id ?? "network";
  const lines = [
    ...new Set(
      visibleNetwork?.routes.features.map(
        ({ properties }) => properties.lineCode,
      ),
    ),
  ].sort((a, b) => a.localeCompare(b, "cs", { numeric: true }));
  const selected = selection?.scope === scope ? selection.stopId : undefined;
  const stop = network?.stops.features.find((item) => item.id === selected);
  const role = selected ? drawing.roles.get(selected) : undefined;
  const nameOf = (id: StopId) =>
    network?.stops.features.find((item) => item.id === id)?.properties.name ??
    name?.(id) ??
    id;

  useEffect(() => {
    if (network || connection?.fictional === false) return;
    const controller = new AbortController();
    fetch("/api/maps/network", { signal: requestSignal(controller.signal) })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok || !isMapNetwork(body)) throw new Error();
        if (!controller.signal.aborted) {
          setNetwork(body);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt, network, connection?.fictional]);

  const selectionTrigger = useRef<HTMLElement | null>(null);
  const inspectorClose = useRef<HTMLButtonElement>(null);
  const focusInspector = useRef(false);

  useEffect(() => {
    if (selected && focusInspector.current) {
      inspectorClose.current?.focus();
      focusInspector.current = false;
    }
  }, [selected]);

  function chooseStop(stopId: StopId, marker?: HTMLButtonElement) {
    selectionTrigger.current =
      marker ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    focusInspector.current = marker !== undefined;
    setSelection({ scope, stopId });
  }

  function stopButton(stopId: StopId) {
    return (
      <button
        type="button"
        className="map-stop-link"
        aria-pressed={selected === stopId}
        onClick={() => chooseStop(stopId)}
      >
        {nameOf(stopId)}
      </button>
    );
  }

  const incomplete =
    network &&
    (network.omittedStops > 0 ||
      network.omittedRoutes > 0 ||
      (connection && drawing.lines.features.length < connection.legs.length));
  const noGeometry =
    network?.stops.features.length === 0 &&
    (network.fictional || !network.bounds);
  const lineStops = new Set(
    drawing.lines.features.flatMap(({ properties }) => properties.stopIds),
  );
  const listedStops = visibleNetwork?.stops.features.filter(
    ({ id }) => connection || !lineCode || lineStops.has(id),
  );

  const networkList =
    network && !noGeometry ? (
      <ul className="cedis-map-network-list">
        {listedStops?.map(({ id, properties }) => (
          <li key={id}>
            {stopButton(id)}
            <p>
              {properties.modes.map((mode) => modeLabels[mode]).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    ) : (
      <p className="transport-map__notice">
        {failed || noGeometry ? copy.noStops : copy.loading}
      </p>
    );

  return (
    <div className="transport-map">
      <div className="transport-map__context">
        <div>
          {suppliedNetwork ? (
            <p className="transport-map__notice">
              {connection
                ? "Trasa podle plánovaných jízdních řádů PID."
                : "Praha a Středočeský kraj · Trasa se zobrazí po výběru spojení."}
            </p>
          ) : (
            <>
              <p className="transport-map__notice">{copy.schematic}</p>
              <p className="transport-map__notice">
                Zastávky a trasy CEDIS jsou fiktivní. Jejich poloha na mapě je
                pouze ilustrační.
              </p>
            </>
          )}
        </div>
        {!connection && !suppliedNetwork && (
          <label className="transport-map__line">
            Druh dopravy
            <select
              value={modeFilter}
              onChange={(event) => {
                setModeFilter(event.currentTarget.value);
                setLineCode("");
                setSelection(undefined);
              }}
            >
              <option value="">Vše</option>
              {demoModes.map((mode) => (
                <option key={mode} value={mode}>
                  {modeLabels[mode]}
                </option>
              ))}
            </select>
          </label>
        )}
        {!connection && lines.length > 0 && (
          <label className="transport-map__line">
            Zvýraznit linku
            <select
              value={lineCode}
              onChange={({ currentTarget }) => setLineCode(currentTarget.value)}
            >
              <option value="">Celá síť</option>
              {lines.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="cedis-map-stage">
        {network && !noGeometry ? (
          <MapCanvas
            network={visibleNetwork ?? network}
            drawing={drawing}
            selected={selected}
            onSelect={chooseStop}
            onReady={onReady}
          />
        ) : (
          <div
            className="cedis-map-frame cedis-map-state"
            data-map-status={failed || noGeometry ? "failure" : "loading"}
          >
            {failed || noGeometry ? (
              <>
                <p role="alert">
                  {failed ? copy.dataUnavailable : copy.noData}
                </p>
                {failed && (
                  <button
                    type="button"
                    className="map-action"
                    onClick={() => {
                      setFailed(false);
                      setAttempt((value) => value + 1);
                    }}
                  >
                    {timetable.retry}
                  </button>
                )}
              </>
            ) : (
              <p role="status">{copy.loading}</p>
            )}
          </div>
        )}
        {journeySheet}
        <div
          className="cedis-map-selection"
          aria-live="polite"
          aria-atomic="true"
        >
          {selected && (
            <div
              className="surface cedis-stop-info"
              role="region"
              aria-label={copy.stopInfo}
            >
              <button
                type="button"
                className="cedis-stop-info__close"
                ref={inspectorClose}
                aria-label={copy.closeStop}
                onClick={() => {
                  setSelection(undefined);
                  const trigger = selectionTrigger.current;
                  requestAnimationFrame(() =>
                    trigger?.focus({ preventScroll: true }),
                  );
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
              <div className="cedis-stop-info__title">
                <h3>{nameOf(selected)}</h3>
                {role && <span data-role={role}>{copy[role]}</span>}
              </div>
              {stop && (
                <ul role="list" aria-label={copy.networkModes}>
                  {stop.properties.modes.map((mode) => (
                    <li key={mode} data-mode={modeColor(mode)}>
                      <ModeIcon mode={mode} />
                      {modeLabels[mode]}
                    </li>
                  ))}
                </ul>
              )}
              {connection?.transfers
                .filter((change) => change.stopId === selected)
                .map((change) => (
                  <p key={change.toTripId}>
                    {timetable.wait}{" "}
                    <strong>
                      {change.waitMinutes} {timetable.minutes}
                    </strong>
                    {" · "}
                    {timetable.minimum}{" "}
                    <strong>
                      {change.minimumMinutes} {timetable.minutes}
                    </strong>
                  </p>
                ))}
            </div>
          )}
        </div>
      </div>
      {incomplete ? (
        <p className="transport-map__notice" role="status">
          {suppliedNetwork
            ? "Pro část spojení není k dispozici ověřený průběh trasy."
            : copy.missing}
        </p>
      ) : null}
      <ul className="cedis-map-legend" role="list" aria-label={copy.legend}>
        {(connection && !connection.fictional
          ? [...new Set(connection.legs.map(({ mode }) => mode))]
          : suppliedNetwork
            ? []
            : demoModes
        ).map((mode) => (
          <li key={mode} data-mode={modeColor(mode)}>
            <span aria-hidden="true" />
            {modeLabels[mode]}
          </li>
        ))}
        {connection && connection.transfers.length > 0 && (
          <li className="cedis-map-legend__transfer">
            <span aria-hidden="true" />
            {copy.transfer}
          </li>
        )}
      </ul>

      {(!suppliedNetwork || connection) && (
        <details className="cedis-map-stop-list">
          <summary>
            {connection
              ? copy.journeyStops
              : lineCode
                ? "Zastávky linky " + lineCode
                : copy.stops}
          </summary>
          <div className="disclosure-slide">
            <div className="disclosure-clip">
              <div className="cedis-map-stop-list__body">
                {connection ? (
                  <ol className="cedis-map-calls">
                    {connection.legs.map((leg) => (
                      <li key={leg.tripId}>
                        <h3
                          className="cedis-map-call-line"
                          data-mode={modeColor(leg.mode)}
                        >
                          <ModeIcon mode={leg.mode} />
                          {modeLabels[leg.mode]} · {leg.lineCode}
                        </h3>
                        <ol>
                          {legCalls(leg).map(
                            ({ stopId, arrival, departure }) => (
                              <li className="cedis-map-call" key={stopId}>
                                <div>
                                  {stopButton(stopId)}
                                  {drawing.roles.get(stopId) === "transfer" && (
                                    <span className="map-call-transfer">
                                      {copy.transfer}
                                    </span>
                                  )}
                                </div>
                                <div className="cedis-map-call-times">
                                  {arrival != null && (
                                    <span>
                                      {timetable.to}{" "}
                                      {formatJourneyMinute(arrival)}
                                    </span>
                                  )}
                                  {departure != null && (
                                    <span>
                                      {timetable.from}{" "}
                                      {formatJourneyMinute(departure)}
                                    </span>
                                  )}
                                </div>
                              </li>
                            ),
                          )}
                        </ol>
                      </li>
                    ))}
                  </ol>
                ) : (
                  networkList
                )}
              </div>
            </div>
          </div>
        </details>
      )}
      {connection && network?.fictional && !noGeometry && (
        <details className="cedis-map-stop-list">
          <summary>{copy.stops}</summary>
          <div className="disclosure-slide">
            <div className="disclosure-clip">
              <div className="cedis-map-stop-list__body">{networkList}</div>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
