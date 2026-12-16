import { startupArtifact } from "../gtfs/pid/startup-artifact";
import type { openPidVersionSet } from "../gtfs/pid/passenger-snapshots";
import { createPidVersionTimeline } from "../gtfs/pid/preview-routing";
import { serviceWindows } from "../gtfs/pid/service-time";
import type { PrecomputedPidWalkingGraph } from "../gtfs/pid/walking-graph";
import type { RouteId, ServiceDate } from "../transport/model";
import { pidModes, type PidMode } from "./networks";
type Adjacency = Map<string, Set<string>>;
type Versions = Awaited<ReturnType<typeof openPidVersionSet>>["versions"];
export function traversePlaces(
  graph: ReadonlyMap<string, ReadonlySet<string>>,
  origin: string,
  maximumBoardings = Infinity,
  allowBoarding?: (node: string) => boolean,
) {
  const costs = new Map<string, number>([[origin, 0]]);
  const queue = new Map<number, string>([[0, origin]]);
  let head = 0,
    tail = 1;
  while (head < tail) {
    const node = queue.get(head)!;
    queue.delete(head++);
    for (const next of graph.get(node) ?? []) {
      const boarding = next.startsWith("route:") ? 1 : 0;
      if (boarding && allowBoarding && !allowBoarding(next)) continue;
      const cost = costs.get(node)! + boarding;
      if (cost > maximumBoardings || cost >= (costs.get(next) ?? Infinity))
        continue;
      costs.set(next, cost);
      if (boarding) queue.set(tail++, next);
      else queue.set(--head, next);
    }
  }
  return new Set(costs.keys());
}
// Zero-cost links (aliases, transfers, walking and canonical membership)
// are closed within each breadth-first layer. Only boarding consumes a layer.
function compileGraph(graph: Adjacency) {
  const ids = new Map<string, number>();
  const intern = (id: string) => {
    let i = ids.get(id);
    if (i === undefined) {
      i = ids.size;
      ids.set(id, i);
    }
    return i;
  };
  const edges: number[] = [],
    offsets = [0];
  for (const node of graph.keys()) intern(node);
  for (const neighbors of graph.values()) {
    for (const node of neighbors) edges.push(intern(node));
    offsets.push(edges.length);
  }
  while (offsets.length <= ids.size) offsets.push(edges.length);
  const target = Uint32Array.from(edges),
    starts = Uint32Array.from(offsets);
  const names = Array.from(ids.keys());
  const route = Uint8Array.from(names, (n) => Number(n.startsWith("route:")));
  const place = Uint8Array.from(names, (n) =>
    Number(n.startsWith("stop-group:pid:place:")),
  );
  return { names, starts, target, route, place };
}
type CompactGraph = ReturnType<typeof compileGraph>;

function lookupGraph({ names, starts, target, route, place }: CompactGraph) {
  const ids = new Map(names.map((name, i) => [name, i]));
  return (origin: string, active: ReadonlySet<string>, limit: number) => {
    const root = ids.get(origin);
    if (root === undefined) return [];
    const seen = new Uint8Array(names.length);
    let layer = [root];
    seen[root] = 1;
    const result: string[] = [];
    for (let depth = 0; layer.length && depth <= limit; depth++) {
      const next: number[] = [];
      for (let i = 0; i < layer.length; i++) {
        const n = layer[i];
        if (place[n]) result.push(names[n]);
        for (let j = starts[n]; j < starts[n + 1]; j++) {
          const t = target[j];
          if (seen[t]) continue;
          seen[t] = 1;
          if (!route[t]) layer.push(t);
          else if (depth < limit && active.has(names[t])) next.push(t);
        }
      }
      layer = next;
    }
    return result;
  };
}
export function createPidReachability(
  versions: Versions,
  walking: ReadonlyMap<string, PrecomputedPidWalkingGraph>,
  disk?: { directory: string; identity: string },
) {
  const timeline = createPidVersionTimeline(versions);
  const routeModes = new Map(
    versions.map((version) => [
      version.id,
      version.provider
        .getRoutes()
        .then(
          (routes) => new Map(routes.map((route) => [route.id, route.mode])),
        ),
    ]),
  );
  const topology = new Map<string, Promise<CompactGraph>>();
  const compiled = new WeakMap<CompactGraph, ReturnType<typeof lookupGraph>>();
  function projection(graph: CompactGraph) {
    let run = compiled.get(graph);
    if (!run) {
      run = lookupGraph(graph);
      compiled.set(graph, run);
    }
    return run;
  }
  const daily = new Map<string, ReadonlySet<RouteId>>();
  const windows = new Map<
    string,
    Promise<{
      graph: CompactGraph;
      active: ReadonlySet<string>;
      certain: boolean;
    }>
  >();
  const results = new Map<
    string,
    Promise<{ certain: boolean; places: string[] }>
  >();
  const maximum = Math.max(
    ...versions.map((v) => v.provider.getMaximumServiceSecond()),
  );
  const add = (graph: Map<string, Set<string>>, a: string, b: string) => {
    const neighbors = graph.get(a) ?? new Set<string>();
    neighbors.add(b);
    graph.set(a, neighbors);
  };
  function snapshot(version: Versions[number]) {
    const key = version.id;
    let pending = topology.get(key);
    if (!pending) {
      pending = (async () => {
        const artifact =
          disk &&
          startupArtifact<CompactGraph>(disk.directory, [
            "reachability-v3",
            disk.identity,
            key,
          ]);
        const saved = await artifact?.read();
        if (saved) return saved;
        const graph = new Map<string, Set<string>>();
        const normalized = version.provider.getPassengerNormalization();
        for (const [place, poles] of normalized.byPlace)
          for (const pole of poles) {
            add(graph, place, pole);
            add(graph, pole, place);
          }
        // Keep all timetable calls, including ones with boarding restrictions.
        // The approximate graph cannot rule out a valid transit path.
        for (const [
          route,
          stop,
        ] of version.provider.getReachabilityRouteStops()) {
          add(graph, route, stop);
          add(graph, stop, route);
        }
        for (const [a, links] of walking.get(version.id)?.index ?? [])
          for (const b of links.keys()) add(graph, a, b);
        for (const path of version.pathways) {
          add(graph, path.from, path.to);
          if (path.bidirectional) add(graph, path.to, path.from);
        }
        for (const [pole, evidence] of normalized.evidence) {
          const parent = evidence.stop.parentId;
          if (parent) {
            add(graph, pole, parent);
            add(graph, parent, pole);
          }
        }
        for (const [pole, aliases] of normalized.aliases)
          for (const alias of aliases) {
            add(graph, pole, alias);
            add(graph, alias, pole);
          }
        for (const rule of await version.provider.getTransferRules()) {
          if (!rule.fromStopId || !rule.toStopId) continue;
          add(graph, rule.fromStopId, rule.toStopId);
        }
        const packed = compileGraph(graph);
        await artifact?.write(packed);
        return packed;
      })();
      topology.set(key, pending);
      void pending.catch(() => topology.delete(key));
    }
    return pending;
  }
  function routesOn(version: Versions[number], date: ServiceDate) {
    const key = version.id + "/" + date;
    let active = daily.get(key);
    if (!active) {
      active = version.provider.getReachabilityRoutesOn(date);
      daily.set(key, active);
      if (daily.size > 24) daily.delete(daily.keys().next().value!);
    }
    return active;
  }

  function graphForWindow(
    low: number,
    high: number,
    modes: readonly PidMode[],
  ) {
    let certain = !!timeline.at(low) && !!timeline.at(high);
    const days = serviceWindows(low, high, maximum).flatMap(
      ({ serviceDate }) => {
        const version = timeline.on(serviceDate);
        if (version) return [{ version, serviceDate }];
        certain = false;
        return [];
      },
    );
    const key = JSON.stringify([
      certain,
      modes,
      days.map(({ version, serviceDate }) => [version.id, serviceDate]),
    ]);
    let pending = windows.get(key);
    if (!pending) {
      pending = (async () => {
        const active = new Set<string>();
        const scopedVersions = new Map<string, Versions[number]>();
        for (const { version, serviceDate } of days) {
          scopedVersions.set(version.id, version);
          const routeMode = await routeModes.get(version.id)!;
          for (const route of routesOn(version, serviceDate)) {
            const mode = routeMode.get(route);
            if (
              mode === undefined ||
              modes.some((selected) => selected === mode)
            )
              active.add(route);
          }
        }
        const graphs = await Promise.all(
          [...scopedVersions.values()].map(snapshot),
        );
        if (graphs.length === 1) return { graph: graphs[0], active, certain };
        const graph: Adjacency = new Map();
        for (const { names, starts, target } of graphs) {
          for (let i = 0; i < names.length; i++)
            for (let j = starts[i]; j < starts[i + 1]; j++)
              add(graph, names[i], names[target[j]]);
        }
        return { graph: compileGraph(graph), active, certain };
      })();
      windows.set(key, pending);
      if (windows.size > 6) windows.delete(windows.keys().next().value!);
      void pending.catch(() => windows.delete(key));
    }
    return pending;
  }

  const lookup = async (
    origin: string,
    start: number,
    modes: readonly PidMode[] = pidModes,
    maximumTransfers = 3,
  ) => {
    const sorted = [...modes].sort();
    // Hour buckets expand both boundaries so every exact 72-hour request is a subset.
    const low = Math.floor(start / 3600) * 3600,
      high = low + 73 * 3600;
    const key = JSON.stringify([origin, low, sorted, maximumTransfers]);
    let pending = results.get(key);
    if (!pending) {
      pending = (async () => {
        const { graph, active, certain } = await graphForWindow(
          low,
          high,
          sorted,
        );
        return {
          certain,
          places: projection(graph)(origin, active, maximumTransfers + 1),
        };
      })();
      results.set(key, pending);
      if (results.size > 64) results.delete(results.keys().next().value!);
      void pending.catch(() => results.delete(key));
    }
    return pending;
  };
  return Object.assign(lookup, {
    async prepare() {
      for (const version of versions) projection(await snapshot(version));
    },
  });
}
