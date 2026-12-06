"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { requestSignal } from "../http/json";
import { isMapNetwork } from "../maps/client-response";
import { featureCollection, type MapNetwork } from "../maps/contract";
import { MapCanvas, type MapDrawing } from "./map-canvas";

const drawing: MapDrawing = { lines: featureCollection([]), roles: new Map() };

export function HomeMapPreview({ children }: { readonly children: ReactNode }) {
  const preview = useRef<HTMLDivElement>(null);
  const [network, setNetwork] = useState<MapNetwork>();

  useEffect(() => {
    const element = preview.current;
    if (!element || !("IntersectionObserver" in window)) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void fetch("/api/maps/network", {
        signal: requestSignal(controller.signal),
      })
        .then(async (response) => {
          if (!response.ok) return;
          const body: unknown = await response.json();
          if (
            !controller.signal.aborted &&
            isMapNetwork(body) &&
            body.stops.features.length
          ) {
            setNetwork(body);
          }
        })
        .catch(() => {
          // The server-rendered schematic remains visible if loading fails.
        });
    });
    observer.observe(element);
    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, []);

  return (
    <div className="home-map-preview" ref={preview}>
      {children}
      {network && (
        <MapCanvas
          network={network}
          drawing={drawing}
          selected={undefined}
          preview
        />
      )}
    </div>
  );
}
