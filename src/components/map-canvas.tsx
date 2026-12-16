"use client";

import type {
  ErrorEvent as MapErrorEvent,
  GeoJSONSource,
  Map as LibreMap,
  Marker,
} from "maplibre-gl";
import { basemapAttribution, basemapId } from "../maps/basemap-config";
import { useEffect, useRef, useState } from "react";
import { messages } from "../i18n";
import type {
  FeatureCollection,
  DisplayMapNetwork,
  DisplayRouteFeature,
} from "../maps/contract";
import { settlements } from "../maps/demo-region/basemap";
import { cartographyStyle } from "../maps/demo-region/style";
import type { StopRole } from "../maps/journey";
import {
  type MapTheme,
  mapModes,
  mapPalettes,
  schematicStyle,
} from "../maps/style";
import { availableMapTargets } from "../maps/targets";
import type { StopId } from "../transport/model";
import { Icon } from "./icon";

const copy = messages.maps;

export interface MapDrawing {
  readonly id?: string;
  readonly lines: FeatureCollection<DisplayRouteFeature>;
  readonly roles: ReadonlyMap<StopId, StopRole>;
}

interface MapCanvasProps {
  readonly network: DisplayMapNetwork;
  readonly drawing: MapDrawing;
  readonly selected: StopId | undefined;
  readonly onSelect?: (id: StopId, trigger: HTMLButtonElement) => void;
  readonly preview?: boolean;
  readonly onReady?: (ready: true) => void;
}

interface MapControls {
  show: (drawing: MapDrawing) => void;
  select: (selected: StopId | undefined) => void;
  zoom: (increment: number) => void;
  fit: () => void;
  layout: () => void;
}

const lightTheme = (): MapTheme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

export function MapCanvas({
  network,
  drawing,
  selected,
  onSelect,
  onReady,
  preview = false,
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
  const [basemap, setBasemap] = useState<
    "protomaps" | "schematic" | "unavailable"
  >("protomaps");

  useEffect(() => {
    if (phase === "ready") controls.current?.layout();
  }, [phase]);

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
    let restoreSchematic: (() => void) | undefined;
    let renderedBasemap: typeof basemap = network.fictional
      ? "schematic"
      : "unavailable";
    let revision = 0;
    const markers: {
      id: StopId;
      position: [number, number];
      element: HTMLButtonElement;
      marker: Marker;
    }[] = [];
    const places: {
      name: string;
      position: [number, number];
      minZoom: number;
      element: HTMLSpanElement;
      marker: Marker;
    }[] = [];
    const timer = window.setTimeout(() => {
      if (restoreSchematic) {
        restoreSchematic();
        fallbackTimer = window.setTimeout(fail, 4_000);
      } else {
        fail();
      }
    }, 8_000);
    let fallbackTimer: number | undefined;

    function release() {
      if (disposed) return;
      disposed = true;
      window.clearTimeout(timer);
      window.clearTimeout(fallbackTimer);
      resize?.disconnect();
      theme?.disconnect();
      for (const { marker } of [...markers, ...places]) marker.remove();
      if (map) {
        map.off("webglcontextlost", fail);
        map.remove();
      }
      // A constructor can append a canvas before WebGL initialization fails.
      element?.replaceChildren();
      controls.current = null;
    }

    function fail() {
      if (disposed) return;
      setPhase("failure");
      queueMicrotask(release);
    }

    void Promise.all([import("maplibre-gl"), import("../maps/basemap")])
      .then(([mapLibre, cartography]) => {
        const {
          Map: MapRenderer,
          Marker,
          LngLatBounds,
          setWorkerUrl,
          addProtocol,
        } = mapLibre;
        if (disposed) return;
        // The bundler emits the module worker as a same-origin static asset.
        setWorkerUrl(
          new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url)
            .href,
        );
        const initialTheme = lightTheme();
        const schematic = schematicStyle(network, initialTheme);
        let style = schematic;
        const origin = window.location.origin;
        const protocol = cartography.registerBasemapProtocol(addProtocol);
        try {
          style = cartography.withBasemap(
            schematic,
            initialTheme,
            origin,
            !network.fictional,
          );
        } catch {
          // An invalid source configuration still allows the Demo Region map to render.
        }
        const fitOptions = {
          padding: preview ? 24 : { top: 46, bottom: 58, left: 37, right: 37 },
          maxZoom: 12.6,
          duration: 0,
        };

        function drawingBounds() {
          const view = currentDrawing.current;
          const stops = network.stops.features;
          const focused = stops.filter(({ id }) => view.roles.has(id));
          const bounds = new LngLatBounds();
          if (!network.fictional && network.bounds) {
            for (const point of network.bounds) bounds.extend(point);
            return bounds;
          }
          if (!network.fictional) {
            for (const feature of view.lines.features)
              for (const point of feature.geometry.coordinates)
                bounds.extend(point);
          }
          if (focused.length || !view.lines.features.length) {
            for (const stop of focused.length ? focused : stops) {
              bounds.extend(stop.geometry.coordinates);
            }
          } else {
            for (const route of view.lines.features) {
              for (const position of route.geometry.coordinates) {
                bounds.extend(position);
              }
            }
          }
          return bounds;
        }

        const renderer = new MapRenderer({
          container: element,
          style,
          bounds: drawingBounds(),
          fitBoundsOptions: fitOptions,
          minZoom: 4,
          maxZoom: 18,
          interactive: !preview,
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
        if (!preview) renderer.touchZoomRotate.disableRotation();
        renderer.getCanvas().setAttribute("aria-label", copy.canvas);
        if (style !== schematic) {
          renderedBasemap = "protomaps";
          const baseLayerIds = style.layers
            .filter(({ id }) => id.startsWith("basemap-"))
            .map(({ id }) => id);
          restoreSchematic = () => {
            restoreSchematic = undefined;
            renderedBasemap = network.fictional ? "schematic" : "unavailable";
            cartography.resetBasemapArchive(
              protocol,
              origin,
              !network.fictional,
            );
            for (const id of baseLayerIds) {
              if (renderer.getLayer(id)) renderer.removeLayer(id);
            }
            if (renderer.getSource(basemapId)) renderer.removeSource(basemapId);
            setBasemap(renderedBasemap);
          };
        }
        renderer.on("error", (event: MapErrorEvent & { sourceId?: string }) => {
          if (
            restoreSchematic &&
            (!event.sourceId || event.sourceId === basemapId)
          ) {
            // Let the source finish dispatching before removing its layers.
            queueMicrotask(() => {
              if (!disposed) restoreSchematic?.();
            });
          } else if (event.sourceId !== basemapId) {
            fail();
          }
        });
        renderer.on("webglcontextlost", fail);
        renderer.on("moveend", layout);

        resize = new ResizeObserver(() => {
          if (!element.clientWidth || !element.clientHeight) return;
          renderer.resize();
          layout();
        });
        resize.observe(element);
        theme = new MutationObserver(() => {
          if (!initialized || disposed) return;
          const activeTheme = lightTheme();
          const palette = mapPalettes[activeTheme];
          if (restoreSchematic) {
            for (const layer of cartography.basemapLayers(activeTheme)) {
              for (const [property, value] of Object.entries(
                layer.paint ?? {},
              )) {
                renderer.setPaintProperty(
                  layer.id,
                  property as Parameters<LibreMap["setPaintProperty"]>[1],
                  value,
                );
              }
            }
          }
          for (const layer of network.fictional
            ? cartographyStyle(activeTheme)
            : []) {
            if (layer.type === "background")
              renderer.setPaintProperty(
                layer.id,
                "background-color",
                layer.paint?.["background-color"],
              );
            if (layer.type === "fill")
              renderer.setPaintProperty(
                layer.id,
                "fill-color",
                layer.paint?.["fill-color"],
              );
            if (layer.type === "line")
              renderer.setPaintProperty(
                layer.id,
                "line-color",
                layer.paint?.["line-color"],
              );
          }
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
          for (const mode of mapModes(network.fictional)) {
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

        for (const place of network.fictional ? settlements : []) {
          const element = document.createElement("span");
          element.className = "cedis-map-place";
          element.textContent = place.name;
          element.setAttribute("aria-hidden", "true");
          const marker = new Marker({ element, anchor: "center" })
            .setLngLat(place.position)
            .addTo(renderer);
          places.push({ ...place, element, marker });
        }
        for (const stop of network.stops.features) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "cedis-map-marker";
          button.dataset.stopId = stop.id;
          if (stop.properties.modes.length > 1)
            button.dataset.interchange = "true";
          if (stop.properties.modes.includes("rail"))
            button.dataset.rail = "true";
          if (network.fictional && stop.properties.modes.length === 3)
            button.dataset.hub = "true";
          button.onfocus = () => reveal(stop.geometry.coordinates);
          const label = document.createElement("span");
          label.className = "cedis-map-marker__label";
          label.textContent = stop.properties.name;
          label.setAttribute("aria-hidden", "true");
          button.append(label);
          button.onclick = () => selectStop.current?.(stop.id, button);
          const position = stop.geometry.coordinates;
          const marker = new Marker({ element: button, anchor: "center" })
            .setLngLat(position)
            .addTo(renderer);
          markers.push({ id: stop.id, position, element: button, marker });
        }

        function fit() {
          renderer.fitBounds(drawingBounds(), fitOptions);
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

        function layout() {
          const host = renderer.getContainer();
          if (!host.clientWidth || !host.clientHeight) return;

          const viewport = host.getBoundingClientRect();
          const zoom = renderer.getZoom();
          host.dataset.mapZoom = zoom.toFixed(2);
          const overlays = Array.from(
            host
              .closest(".cedis-map-stage")
              ?.querySelectorAll(
                ".cedis-map-controls, .cedis-map-source, .cedis-stop-info",
              ) ?? [],
            (element) => element.getBoundingClientRect(),
          );
          const selected = currentSelection.current;
          const roles = currentDrawing.current.roles;
          const priority = (id: StopId, element: HTMLButtonElement) => {
            if (element === document.activeElement) return 0;
            if (id === selected) return 1;
            const role = roles.get(id);
            if (role === "transfer") return 2;
            if (role === "origin" || role === "destination") return 3;
            if (role) return 4;
            return element.dataset.interchange ? 5 : 6;
          };

          const targets = markers
            .filter(
              ({ id, element }) =>
                zoom >= 9.8 ||
                roles.has(id) ||
                id === selected ||
                element === document.activeElement ||
                element.dataset.interchange ||
                element.dataset.rail,
            )
            .map(({ id, position, element }) => {
              const point = renderer.project(position);
              const x = viewport.left + point.x;
              const y = viewport.top + point.y;
              const halfWidth = element.offsetWidth / 2;
              const halfHeight = element.offsetHeight / 2;
              return {
                id,
                rank: priority(id, element),
                bounds: {
                  left: x - halfWidth,
                  right: x + halfWidth,
                  top: y - halfHeight,
                  bottom: y + halfHeight,
                },
              };
            })
            .sort((a, b) => a.rank - b.rank);
          const eligible = new Set(targets.map(({ id }) => id));
          const available = availableMapTargets(targets, viewport, overlays);
          for (const marker of markers) {
            const covered = !available.has(marker.id);
            marker.element.disabled = covered;
            marker.element.dataset.zoomHidden = String(
              !eligible.has(marker.id),
            );
          }
          const stopLabels: DOMRect[] = [];
          const closeLabels: { id: StopId; bounds: DOMRect }[] = [];
          for (const { id, element } of markers) {
            delete element.dataset.closeLabel;
            const label = element.firstElementChild;
            if (element.disabled || !label) continue;
            if (getComputedStyle(label).display !== "none") {
              stopLabels.push(label.getBoundingClientRect());
            } else if (zoom >= 12.2) {
              element.dataset.closeLabel = "candidate";
              closeLabels.push({ id, bounds: label.getBoundingClientRect() });
            }
          }
          const symbols = targets
            .filter(({ id }) => available.has(id))
            .map(({ bounds }) => ({
              left: (bounds.left + bounds.right) / 2 - 7,
              right: (bounds.left + bounds.right) / 2 + 7,
              top: (bounds.top + bounds.bottom) / 2 - 7,
              bottom: (bounds.top + bounds.bottom) / 2 + 7,
            }));
          const visibleCloseLabels = availableMapTargets(
            closeLabels,
            viewport,
            [...overlays, ...symbols, ...stopLabels],
          );
          for (const { id, element } of markers) {
            if (visibleCloseLabels.has(id)) element.dataset.closeLabel = "true";
            else delete element.dataset.closeLabel;
          }
          const placeTargets = places
            .filter(({ minZoom }) => zoom >= minZoom)
            .map(({ name, position, element }) => {
              const point = renderer.project(position);
              const x = viewport.left + point.x;
              const y = viewport.top + point.y;
              const halfWidth = element.offsetWidth / 2 + 5;
              const halfHeight = element.offsetHeight / 2 + 3;
              return {
                id: name,
                bounds: {
                  left: x - halfWidth,
                  right: x + halfWidth,
                  top: y - halfHeight,
                  bottom: y + halfHeight,
                },
              };
            });
          const visiblePlaces = availableMapTargets(placeTargets, viewport, [
            ...overlays,
            ...symbols,
            ...closeLabels
              .filter(({ id }) => visibleCloseLabels.has(id))
              .map(({ bounds }) => bounds),
            ...stopLabels,
          ]);
          for (const { name, element } of places)
            element.dataset.visible = String(visiblePlaces.has(name));
        }

        function select(value: StopId | undefined) {
          for (const marker of markers) {
            marker.element.setAttribute(
              "aria-pressed",
              String(marker.id === value),
            );
          }
          layout();
        }

        function show(view: MapDrawing) {
          const update = ++revision;
          renderer.getSource<GeoJSONSource>("journey")?.setData(view.lines);
          for (const mode of mapModes(network.fictional)) {
            renderer.setPaintProperty(
              "network-" + mode,
              "line-opacity-transition",
              {
                duration: window.matchMedia?.(
                  "(prefers-reduced-motion: reduce)",
                ).matches
                  ? 0
                  : 180,
                delay: 0,
              },
            );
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
            window.clearTimeout(fallbackTimer);
            setBasemap(renderedBasemap);
            setPhase("ready");
            onReady?.(true);
          });
        }

        renderer.once("load", () => {
          if (disposed) return;
          initialized = true;
          controls.current = {
            show,
            layout,
            select,
            fit,
            zoom: (increment) =>
              renderer.zoomTo(renderer.getZoom() + increment, {
                duration: 0,
              }),
          };
          show(currentDrawing.current);
        });
      })
      .catch(fail);
    return release;
  }, [network, attempt, onReady, preview]);

  function retry() {
    setBasemap("protomaps");
    setPhase("loading");
    setAttempt((value) => value + 1);
  }

  return (
    <div
      className="cedis-map-frame"
      data-map-status={phase}
      data-basemap={basemap}
    >
      <div
        className="cedis-map-canvas"
        aria-hidden={phase !== "ready"}
        inert={preview || phase !== "ready"}
        ref={host}
      />
      {phase === "ready" ? (
        <>
          <p className="sr-only" role="status">
            {copy.ready}
          </p>
          {!preview && (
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
          )}
          <p className="cedis-map-source">
            {basemap === "protomaps" ? (
              <>
                {network.fictional ? (
                  <span>Fiktivní síť CEDIS</span>
                ) : (
                  <a
                    href={network.source.documentation}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Data PID / ROPID
                  </a>
                )}
                {basemapAttribution.map(({ href, label }) => (
                  <span key={href}>
                    {" "}
                    ·{" "}
                    <a href={href} target="_blank" rel="noreferrer">
                      {label}
                    </a>
                  </span>
                ))}
              </>
            ) : (
              <>
                {network.fictional ? (
                  <span>Fiktivní síť CEDIS · Schematický podklad</span>
                ) : (
                  <span>
                    Data PID / ROPID · Podklad OSM se nepodařilo načíst
                  </span>
                )}
                {!preview && (
                  <button
                    type="button"
                    className="cedis-basemap-retry"
                    onClick={retry}
                  >
                    Načíst podklad OSM znovu
                  </button>
                )}
              </>
            )}
            {!preview && (
              <span>
                {" "}
                ·{" "}
                <a
                  href="/licenses/maplibre-gl.txt"
                  target="_blank"
                  rel="noreferrer"
                >
                  {copy.license}
                </a>
              </span>
            )}
          </p>
        </>
      ) : (
        <div className="cedis-map-state">
          {phase === "failure" ? (
            <>
              <p role="alert">{copy.unavailable}</p>
              <button className="map-action" type="button" onClick={retry}>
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
