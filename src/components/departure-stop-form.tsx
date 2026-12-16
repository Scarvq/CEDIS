"use client";

import { useState } from "react";
import type { PlannerStop } from "../journeys/contract";
import { StopCombobox, type StopSelection } from "./stop-combobox";

export function DepartureStopForm({
  stops,
  selected,
}: {
  stops: readonly PlannerStop[];
  selected?: PlannerStop;
}) {
  const [value, setValue] = useState<StopSelection>({
    text: selected?.name ?? "",
    stop: selected,
  });
  return (
    <form className="departures-form" action="/odjezdy">
      <input type="hidden" name="network" value="pid" />
      <StopCombobox
        id="departure-stop"
        label="Zastávka"
        value={value}
        disabled={false}
        stops={stops}
        onChange={setValue}
      />
      <span className="sr-only" id="planner-stop-hint">
        Vyberte zastávku ze seznamu.
      </span>
      <input type="hidden" name="stop" value={value.stop?.id ?? ""} />
      <button className="departure-submit" type="submit" disabled={!value.stop}>
        Zobrazit odjezdy
      </button>
    </form>
  );
}
