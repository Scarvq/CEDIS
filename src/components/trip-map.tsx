"use client";

import { useMemo, useState } from "react";
import type { ScheduledTrip } from "../journeys/scheduled-trip";
import type { StopId } from "../transport/model";
import type { StopRole } from "../maps/journey";
import { MapCanvas } from "./map-canvas";

export function TripMap({ map }: { map: NonNullable<ScheduledTrip["map"]> }) {
  const { network, stopIds } = map;
  const [selected, setSelected] = useState<StopId>();
  const drawing = useMemo(() => {
    const roles = new Map<StopId, StopRole>(
      stopIds.map((id) => [id, "intermediate"]),
    );
    roles.set(stopIds[stopIds.length - 1], "destination");
    roles.set(stopIds[0], "origin");
    return { id: network.routes.features[0].id, lines: network.routes, roles };
  }, [network, stopIds]);
  const stop = network.stops.features.find((item) => item.id === selected);
  return (
    <div className="transport-map">
      <div className="cedis-map-stage">
        <MapCanvas
          network={network}
          drawing={drawing}
          selected={selected}
          onSelect={(id) =>
            setSelected((current) => (current === id ? undefined : id))
          }
        />
      </div>
      <div className="transport-map__context">
        <div>
          <p role="status">{stop?.properties.name}</p>
          <p className="transport-map__notice">
            {network.fictional
              ? "Schematická trasa fiktivního spoje."
              : "Plánovaná trasa od nástupní zastávky."}
          </p>
        </div>
      </div>
    </div>
  );
}
