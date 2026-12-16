import type { ServiceDate, StopId } from "../../transport/model";
import type { NetworkMode } from "../../transport/network";
import type { SearchTable } from "./search-index.ts";
import type { ServiceWindow } from "./service-time.ts";
import type { createTransferIndex } from "./transfers.ts";

type Links = ReturnType<typeof createTransferIndex>;
const adjacency = new WeakMap<
  Links,
  WeakMap<SearchTable, ReturnType<typeof connect>>
>();
const poleIds = new WeakMap<SearchTable, Map<StopId, number>>();
function connect(table: SearchTable, links?: Links) {
  let ids = poleIds.get(table);
  if (!ids) {
    ids = new Map(table.stops.map((id, i) => [id, i]));
    poleIds.set(table, ids);
  }
  const targets: number[] = [],
    costs: number[] = [],
    offsets = [0];
  if (links)
    for (const stop of table.stops) {
      for (const to of links.possibleTargets(stop)) {
        const id = ids.get(to);
        if (id !== undefined) {
          targets.push(id);
          costs.push(links.lowerBound(stop, to));
        }
      }
      offsets.push(targets.length);
    }
  return {
    ids,
    costs: Float64Array.from(costs),
    targets: Uint32Array.from(targets),
    offsets: Uint32Array.from(offsets),
  };
}

// Relaxed, bidirectional timetable scan. A feasible itinerary is a witness
// in both scans: we ignore maximum waits, transfer restrictions, pole validity
// and loops. Recheck all of these in the exact passenger router. No transfer
// is created here. Use only inside a single publication.
export function narrowWindow(
  table: SearchTable,
  links: Links,
  windows: readonly ServiceWindow[],
  activeTrips: (date: ServiceDate) => Uint8Array,
  from: readonly StopId[],
  to: readonly StopId[],
  modes: readonly NetworkMode[] | undefined,
  rides: number,
  boardUntil: number,
  end: number,
) {
  let cache = adjacency.get(links);
  if (!cache) adjacency.set(links, (cache = new WeakMap()));
  let graph = rides === 1 ? connect(table) : cache.get(table);
  if (!graph) {
    graph = connect(table, links);
    cache.set(table, graph);
  }
  const { ids, costs, targets, offsets } = graph;
  const n = ids.size;
  const { offsets: at, stop, arrival, departure } = table;
  const allowed = table.modes.map((m) => !modes || modes.includes(m));
  const days = windows.map(({ serviceDate, anchor, start, end }) => {
    const active = activeTrips(serviceDate);
    const trips: number[] = [];
    if (rides === 1) {
      const candidates = new Set<number>();
      for (const pole of from) {
        const s = ids.get(pole);
        if (s === undefined) continue;
        for (let j = table.boardOffset[s]; j < table.boardOffset[s + 1]; j++) {
          if (table.boardTime[j] < start || table.boardTime[j] > end) continue;
          const trip = table.boardTrip[j];
          if (active[trip] && allowed[table.route[trip]]) candidates.add(trip);
        }
      }
      trips.push(...candidates);
    } else
      for (let i = 0; i < active.length; i++) {
        if (
          active[i] &&
          table.first[i] <= end &&
          table.last[i] >= start &&
          allowed[table.route[i]]
        )
          trips.push(i);
      }
    return { anchor, trips, selected: new Map<number, Int32Array>() };
  });
  const start = Math.min(...windows.map((w) => w.anchor + w.start));
  const initial = new Float64Array(n).fill(Infinity);
  for (const id of from) {
    const i = ids.get(id);
    if (i !== undefined) initial[i] = start;
  }
  const earliest = [initial];
  for (let r = 1; r < rides; r++) {
    const ready = earliest[r - 1],
      arrivals = new Float64Array(n).fill(Infinity);
    for (const { trips, anchor } of days) {
      const cutoff = (r === 1 ? boardUntil : end) - anchor;
      for (const trip of trips) {
        const limit = at[trip + 1];
        let i = at[trip];
        for (; i < limit; i++) {
          const d = departure[i];
          if (d >= 0 && d <= cutoff && d + anchor >= ready[stop[i]]) break;
        }
        for (i++; i < limit; i++) {
          const a = arrival[i];
          if (a >= 0 && a + anchor < arrivals[stop[i]])
            arrivals[stop[i]] = a + anchor;
        }
      }
    }
    const next = new Float64Array(n).fill(Infinity);
    for (let s = 0; s < n; s++) {
      if (arrivals[s] > end) continue;
      for (let k = offsets[s]; k < offsets[s + 1]; k++) {
        const target = targets[k];
        if (arrivals[s] + costs[k] < next[target])
          next[target] = arrivals[s] + costs[k];
      }
    }
    earliest.push(next);
  }

  const terminal = new Uint8Array(n);
  for (const id of to) {
    const i = ids.get(id);
    if (i !== undefined) terminal[i] = 1;
  }
  // For each boarding pole, keep an optimistic suffix minimum of the final
  // arrival score. Waiting is unrestricted, and exact transfer rules, validity
  // and visited places can only remove options or add cost.
  type Event = { time: number; score: number };
  const profiles: (Event[] | undefined)[][] = [];
  function after(rows: Event[] | undefined, time: number) {
    if (!rows) return Infinity;
    let lo = 0,
      hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid].time < time) lo = mid + 1;
      else hi = mid;
    }
    return rows[lo]?.score ?? Infinity;
  }
  function finish(round: number, s: number, time: number) {
    if (terminal[s]) return time;
    if (round + 1 === rides) return Infinity;
    const outgoing = profiles[round + 1];
    let best = Infinity;
    for (let j = offsets[s]; j < offsets[s + 1]; j++) {
      const cost = after(outgoing[targets[j]], time + costs[j]);
      if (cost < best) best = cost;
    }
    return best + 120;
  }
  for (let r = rides - 1; r >= 0; r--) {
    const board: (Event[] | undefined)[] = new Array(n);
    profiles[r] = board;
    const ready = earliest[r];
    for (const { trips, anchor, selected } of days) {
      const cutoff = (r === 0 ? boardUntil : end) - anchor;
      for (const trip of trips) {
        const first = at[trip];
        let best = Infinity,
          until = 0;
        for (let i = at[trip + 1] - 1; i >= first; i--) {
          const d = departure[i],
            s = stop[i];
          if (
            best < Infinity &&
            d >= 0 &&
            d <= cutoff &&
            d + anchor >= ready[s]
          ) {
            let limits = selected.get(trip);
            if (!limits) selected.set(trip, (limits = new Int32Array(rides)));
            limits[r] = until;
            (board[s] ??= []).push({ time: d + anchor, score: best });
          }
          const a = arrival[i];
          if (i === first || a < 0 || a + anchor > end || a + anchor < start)
            continue;
          const cost = finish(r, s, a + anchor);
          if (cost < best) {
            best = cost;
            if (!until) until = i - first;
          }
        }
      }
    }
    for (const rows of board) {
      if (!rows) continue;
      rows.sort((a, b) => a.time - b.time);
      for (let i = rows.length - 2; i >= 0; i--)
        rows[i].score = Math.min(rows[i].score, rows[i + 1].score);
    }
  }
  return {
    trips: days.map(
      (day) =>
        new Map(
          Array.from(day.selected, ([i, limits]) => [table.trips[i], limits]),
        ),
    ),
    bound(time: number) {
      let best = Infinity;
      for (const id of from) {
        const s = ids.get(id);
        if (s !== undefined) best = Math.min(best, after(profiles[0][s], time));
      }
      return best;
    },
    finish(round: number, stop: StopId, arrival: number) {
      const s = ids.get(stop);
      return s === undefined ? arrival : finish(round, s, arrival);
    },
  };
}
