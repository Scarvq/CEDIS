interface Rectangle {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function overlaps(a: Rectangle, b: Rectangle) {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

// Candidates are ordered by interaction priority, independent of their
// geographic coordinates. A covered stop is still reachable from the list.
export function availableMapTargets<T>(
  targets: readonly { id: T; bounds: Rectangle }[],
  viewport: Rectangle,
  overlays: readonly Rectangle[],
) {
  const occupied = [...overlays];
  const available = new Set<T>();
  for (const { id, bounds } of targets) {
    if (
      bounds.left < viewport.left ||
      bounds.right > viewport.right ||
      bounds.top < viewport.top ||
      bounds.bottom > viewport.bottom ||
      occupied.some((item) => overlaps(bounds, item))
    )
      continue;

    available.add(id);
    occupied.push(bounds);
  }
  return available;
}
