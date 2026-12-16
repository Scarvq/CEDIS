"use client";

import { useEffect, useRef, useState } from "react";
import { MapCanvas, type MapDrawing } from "./map-canvas";
import { featureCollection } from "../maps/contract";
import { pidRegion } from "../maps/pid-region";

const drawing: MapDrawing = { lines: featureCollection([]), roles: new Map() };

export function PidMapPreview() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      setVisible(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="home-map-preview">
      {visible && (
        <MapCanvas
          network={pidRegion}
          drawing={drawing}
          selected={undefined}
          preview
        />
      )}
    </div>
  );
}
