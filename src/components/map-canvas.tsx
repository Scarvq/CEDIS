"use client";

import type { GeoJSONSource, Map as LibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { messages } from "../i18n";
import { plannerModes } from "../journeys/contract";
import type {
  FeatureCollection,
  MapNetwork,
  RouteFeature,
} from "../maps/contract";
import type { StopRole } from "../maps/journey";
import { type MapTheme, mapPalettes, schematicStyle } from "../maps/style";
import type { StopId } from "../transport/model";
import { Icon } from "./icon";

const copy = messages.maps;

export interface MapDrawing {
  readonly id?: string;
  readonly lines: FeatureCollection<RouteFeature>;
  readonly roles: ReadonlyMap<StopId, StopRole>;
}

interface MapCanvasProps {
  readonly network: MapNetwork;
  readonly drawing: MapDrawing;
  readonly selected: StopId | undefined;
  readonly onSelect: (id: StopId) => void;
  readonly onReady?: (ready: true) => void;
}

interface MapControls {
  show: (drawing: MapDrawing) => void;
  select: (selected: StopId | undefined) => void;
  zoom: (increment: number) => void;
  fit: () => void;
}

const lightTheme = (): MapTheme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

export function MapCanvas({
  network,
  drawing,
  selected,
  onSelect,
  onReady,
}: MapCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const controls = useRef<MapControls | null>(null);
  const currentDrawing = useRef(drawing);
  const currentSelection = useRef(selected);
  const selectStop = useRef(onSelect);
  useEffect(() => {
    selectStop.current = onSelect;
  }, [onSelect]);
  const [phase, setPhase] = useState<"loading" | "ready" | "failure">(
    "loading",
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    currentDrawing.current = drawing;
    controls.current?.show(drawing);
  }, [drawing]);

  useEffect(() => {
    currentSelection.current = selected;
    controls.current?.select(selected);
  }, [selected]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let map: LibreMap | undefined;
    let resize: ResizeObserver | undefined;
    let theme: MutationObserver | undefined;
    let disposed = false;
    let initialized = false;
    let revision = 0;
    const markers: {
      id: StopId;
      position: [number, number];
      element: HTMLButtonElement;
      marker: Marker;
    }[] = [];
    const timer = window.setTimeout(fail, 12_000);

    function release() {
      if (disposed) return;
      disposed = true;
      window.clearTimeout(timer);
      resize?.disconnect();
      theme?.disconnect();
      for (const { marker } of markers) marker.remove();
      if (map) {
        map.off("error", fail);
        map.off("webglcontextlost", fail);
        map.remove();
      }
      controls.current = null;
    }

    function fail() {
      if (disposed) return;
      setPhase("failure");
      queueMicrotask(release);
    }

    void import("maplibre-gl")
      .then(({ Map: MapRenderer, Marker, LngLatBounds }) => {
        if (disposed) return;
        const renderer = new MapRenderer({
          container: element,
          style: schematicStyle(network, lightTheme()),
          center: network.stops.features[0].geometry.coordinates,
          zoom: 9,
          minZoom: 4,
          maxZoom: 18,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          scrollZoom: false,
          renderWorldCopies: false,
          trackResize: false,
          fadeDuration: 0,
          locale: { "Map.Title": copy.canvas },
        });
        map = renderer;
        renderer.touchZoomRotate.disableRotation();
        renderer.getCanvas().setAttribute("aria-label", copy.canvas);
        renderer.on("error", fail);
        renderer.on("webglcontextlost", fail);

        resize = new ResizeObserver(() => {
          if (element.clientWidth && element.clientHeight) renderer.resize();
        });
        resize.observe(element);
        theme = new MutationObserver(() => {
          if (!initialized || disposed) return;
          const palette = mapPalettes[lightTheme()];
          renderer.setPaintProperty(
            "paper",
            "background-color",
            palette.surface,
          );
          renderer.setPaintProperty(
            "journey-outline",
            "line-color",
            palette.surface,
          );
          for (const mode of plannerModes) {
            renderer.setPaintProperty(
              "network-" + mode,
              "line-color",
              palette[mode],
            );
            renderer.setPaintProperty(
              "journey-" + mode,
              "line-color",
              palette[mode],
            );
          }
        });
        theme.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-theme"],
        });

        for (const stop of network.stops.features) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "cedis-map-marker";
          button.dataset.stopId = stop.id;
          if (stop.properties.modes.length === plannerModes.length)
            button.dataset.interchange = "true";
          button.onfocus = () => reveal(stop.geometry.coordinates);
          const label = document.createElement("span");
          label.className = "cedis-map-marker__label";
          label.textContent = stop.properties.name;
          label.setAttribute("aria-hidden", "true");
          button.append(label);
          button.onclick = () => selectStop.current(stop.id);
          const position = stop.geometry.coordinates;
          const marker = new Marker({ element: button, anchor: "center" })
            .setLngLat(position)
            .addTo(renderer);
          markers.push({ id: stop.id, position, element: button, marker });
        }

        function fit() {
          const view = currentDrawing.current;
          const focused = markers.filter(({ id }) => view.roles.has(id));
          const visible = focused.length ? focused : markers;
          const bounds = new LngLatBounds();
          for (const marker of visible) bounds.extend(marker.position);
          renderer.fitBounds(bounds, {
            padding: { top: 46, bottom: 44, left: 34, right: 71 },
            maxZoom: 14.5,
            duration: 0,
          });
        }

        function reveal(position: [number, number]) {
          const point = renderer.project(position);
          const { clientWidth, clientHeight } = renderer.getContainer();
          if (
            point.x < 24 ||
            point.x > clientWidth - 24 ||
            point.y < 24 ||
            point.y > clientHeight - 24
          )
            renderer.jumpTo({ center: position });
        }

        function select(value: StopId | undefined) {
          for (const marker of markers) {
            marker.element.setAttribute(
              "aria-pressed",
              String(marker.id === value),
            );
          }
        }

        function show(view: MapDrawing) {
          const update = ++revision;
          renderer.getSource<GeoJSONSource>("journey")?.setData(view.lines);
          for (const mode of plannerModes) {
            renderer.setPaintProperty(
              "network-" + mode,
              "line-opacity",
              view.id ? 0.34 : 0.68,
            );
          }
          for (const [index, marker] of markers.entries()) {
            const role = view.roles.get(marker.id);
            const name = network.stops.features[index].properties.name;
            marker.element.dataset.role = role ?? "network";
            marker.element.setAttribute(
              "aria-label",
              role ? name + " · " + copy[role] : name,
            );
          }
          select(currentSelection.current);
          fit();
          renderer.once("idle", () => {
            if (disposed || update !== revision) return;
            renderer.getContainer().dataset.renderedJourney =
              view.id ?? "network";
            window.clearTimeout(timer);
            setPhase("ready");
            onReady?.(true);
          });
        }

        renderer.once("load", () => {
          if (disposed) return;
          initialized = true;
          controls.current = {
            show,
            select,
            fit,
            zoom: (increment) =>
              renderer.zoomTo(renderer.getZoom() + increment, { duration: 0 }),
          };
          show(currentDrawing.current);
        });
      })
      .catch(fail);
    return release;
  }, [network, attempt, onReady]);

  return (
    <div className="cedis-map-frame" data-map-status={phase}>
      <div
        className="cedis-map-canvas"
        aria-hidden={phase !== "ready"}
        ref={host}
      />
      {phase === "ready" ? (
        <>
          <p className="sr-only" role="status">
            {copy.ready}
          </p>
          <div
            className="cedis-map-controls"
            role="group"
            aria-label={copy.canvas}
          >
            <button
              type="button"
              aria-label={copy.zoomIn}
              title={copy.zoomIn}
              onClick={() => controls.current?.zoom(1)}
            >
              +
            </button>
            <button
              type="button"
              aria-label={copy.zoomOut}
              title={copy.zoomOut}
              onClick={() => controls.current?.zoom(-1)}
            >
              −
            </button>
            <button
              type="button"
              aria-label={copy.fit}
              title={copy.fit}
              onClick={() => controls.current?.fit()}
            >
              <Icon name="fit" />
            </button>
          </div>
          <p className="cedis-map-source">
            {copy.source} <span aria-hidden="true">·</span>{" "}
            <a
              href="/licenses/maplibre-gl.txt"
              target="_blank"
              rel="noreferrer"
            >
              {copy.license}
            </a>
          </p>
        </>
      ) : (
        <div className="cedis-map-state">
          {phase === "failure" ? (
            <>
              <p role="alert">{copy.unavailable}</p>
              <button
                className="map-action"
                type="button"
                onClick={() => {
                  setPhase("loading");
                  setAttempt((value) => value + 1);
                }}
              >
                {messages.operational.retry}
              </button>
            </>
          ) : (
            <p role="status">{copy.loading}</p>
          )}
        </div>
      )}
    </div>
  );
}
