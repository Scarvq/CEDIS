"use client";

import type { PlannerStop } from "../journeys/contract";
import type { PlannerConnection } from "../journeys/passenger-contract";
import type { PassengerMapNetwork } from "../maps/contract";
import type { StopId } from "../transport/model";
import { JourneySheet } from "./journey-sheet";
import { TransportMap } from "./transport-map";

export function JourneyMapContent({
  connection,
  stops,
  preview = false,
  network,
}: {
  readonly connection: PlannerConnection;
  readonly network?: PassengerMapNetwork;
  readonly stops: readonly PlannerStop[];
  readonly preview?: boolean;
}) {
  const names = new Map(stops.map(({ id, name }) => [id, name]));
  const name = (id: StopId) => names.get(id) ?? id;
  return (
    <TransportMap
      connection={connection}
      suppliedNetwork={network}
      name={name}
      journeySheet={
        preview ? undefined : (
          <JourneySheet connection={connection} name={name} />
        )
      }
    />
  );
}
