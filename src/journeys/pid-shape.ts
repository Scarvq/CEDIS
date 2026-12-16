import type { RouteGeometry } from "../transport/network";
import type { MapPosition } from "../maps/contract";

interface ShapeCall {
  readonly shapeDistance?: number;
  readonly position: MapPosition;
}

function separation(a: MapPosition, b: MapPosition) {
  const x = (a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(x, a[1] - b[1]) * 111_195;
}

export function clipPidShape(
  shape: RouteGeometry,
  calls: readonly ShapeCall[],
) {
  const { coordinates, distances } = shape;
  const first = calls[0];
  const last = calls.at(-1);
  if (!first || !last || coordinates.length < 2) return;
  const from = first.shapeDistance;
  const to = last.shapeDistance;

  if (
    from != null &&
    to != null &&
    to > from &&
    distances.every(
      (distance, index) =>
        distance != null && (index === 0 || distance >= distances[index - 1]!),
    )
  ) {
    function at(distance: number): MapPosition | undefined {
      const index = distances.findIndex((value) => value! >= distance);
      if (index < 0 || distance < distances[0]!) return;
      if (index === 0 || distances[index] === distance)
        return coordinates[index];
      const ratio =
        (distance - distances[index - 1]!) /
        (distances[index]! - distances[index - 1]!);
      const a = coordinates[index - 1],
        b = coordinates[index];
      return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
    }
    const start = at(from);
    const end = at(to);
    if (
      start &&
      end &&
      separation(start, first.position) <= 80 &&
      separation(end, last.position) <= 80
    )
      return [
        start,
        ...coordinates.filter(
          (_, i) => distances[i]! > from && distances[i]! < to,
        ),
        end,
      ];
  }

  // Without a distance measure, only accept an unambiguous ordered sequence of nearby shape vertices.
  // Never synthesize a straight line between platforms.
  const indexes: number[] = [];
  for (const call of calls) {
    const near = coordinates.flatMap((position, index) =>
      index >= (indexes.at(-1) ?? 0) &&
      separation(position, call.position) <= 25
        ? [{ index, metres: separation(position, call.position) }]
        : [],
    );
    if (!near.length || near.at(-1)!.index - near[0].index > 12) return;
    near.sort((a, b) => a.metres - b.metres);
    indexes.push(near[0].index);
  }
  if (indexes[0] === indexes.at(-1)) return;
  return coordinates.slice(indexes[0], indexes.at(-1)! + 1);
}
