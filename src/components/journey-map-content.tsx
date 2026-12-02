"use client";

import type { PlannerStop } from "../journeys/contract";
import type { JourneyConnection } from "../search/types";
import type { StopId } from "../transport/model";
import { JourneySheet } from "./journey-sheet";
import { TransportMap } from "./transport-map";

export function JourneyMapContent({
  connection,
  stops,
  preview = false,
}: {
  readonly connection: JourneyConnection;
  readonly stops: readonly PlannerStop[];
  readonly preview?: boolean;
}) {
  const names = new Map(stops.map(({ id, name }) => [id, name]));
  const name = (id: StopId) => names.get(id) ?? id;
  return (
    <TransportMap
      connection={connection}
      name={name}
      journeySheet={
        preview ? undefined : (
          <JourneySheet connection={connection} name={name} />
        )
      }
    />
  );
}
