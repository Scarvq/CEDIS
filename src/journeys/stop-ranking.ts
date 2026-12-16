import type { PlannerStop } from "./contract";
export const normalizeStopName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
function withinOneEdit(a: string, b: string) {
  if (a.length > b.length) return withinOneEdit(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length) return true;
  return a.length === b.length
    ? a.slice(i + 1) === b.slice(i + 1)
    : a.slice(i) === b.slice(i + 1);
}
const collate = new Intl.Collator("cs").compare;
function buildIndex(stops: readonly PlannerStop[]) {
  const localities = new Map<string, string>();
  const items = stops.map((stop) => {
    const name = normalizeStopName(stop.canonicalName ?? stop.name);
    const label =
      !stop.canonicalName || stop.name === stop.canonicalName
        ? name
        : normalizeStopName(stop.name);
    const locality = stop.locality ?? "";
    let area = localities.get(locality);
    if (area === undefined)
      localities.set(locality, (area = normalizeStopName(locality)));
    const context = area && label ? label + " " + area : label || area;
    return {
      stop,
      name,
      literalName: stop.name.toLowerCase(),
      names: name.split(" "),
      context,
      searchable: name + " " + context,
    };
  });
  const initials = new Map<string, typeof items>();
  for (const item of items) {
    for (const word of item.names) {
      const key = word[0];
      let bucket = initials.get(key);
      if (!bucket) initials.set(key, (bucket = []));
      if (bucket[bucket.length - 1] !== item) bucket.push(item);
    }
  }
  return { items, initials };
}

// Both planner fields share one immutable catalog.
const indexes = new WeakMap<
  readonly PlannerStop[],
  ReturnType<typeof buildIndex>
>();
export function indexStops(stops: readonly PlannerStop[]) {
  let index = indexes.get(stops);
  if (!index) indexes.set(stops, (index = buildIndex(stops)));
  return index;
}
export function rankStops(
  index: ReturnType<typeof indexStops>,
  query: string,
  reachable?: ReadonlySet<string>,
  excluded?: string,
) {
  const literal = query.normalize("NFC").toLowerCase().trim();
  const accents = (name: string) => (name.startsWith(literal) ? 1 : 0);
  const text = normalizeStopName(query),
    words = text.split(" ");
  const strong: { item: (typeof index.items)[number]; rank: number }[] = [];
  // A strong match must contain a word starting with the query's first letter.
  for (const item of text ? (index.initials.get(text[0]) ?? []) : index.items) {
    if (
      item.stop.id === excluded ||
      (reachable && !reachable.has(item.stop.id))
    )
      continue;
    const { names } = item;
    let rank = 5;
    if (!text || item.name === text) rank = 0;
    else if (item.name.startsWith(text)) rank = 1;
    else if (words.every((w) => names.some((n) => n.startsWith(w)))) rank = 2;
    if (rank < 3) strong.push({ item, rank });
  }
  if (strong.length < 14) {
    const matched = new Set(strong.map(({ item }) => item));
    for (const item of index.items) {
      if (
        matched.has(item) ||
        item.stop.id === excluded ||
        (reachable && !reachable.has(item.stop.id))
      )
        continue;
      if (
        text.length >= 4 &&
        (withinOneEdit(item.name, text) ||
          (words.length === 1 &&
            item.names.some((n) => withinOneEdit(n, text))))
      )
        strong.push({ item, rank: 3 });
      else if (words.every((w) => item.searchable.includes(w)))
        strong.push({ item, rank: 4 });
    }
  }
  return strong
    .sort(
      ({ item: a, rank: x }, { item: b, rank: y }) =>
        x - y ||
        accents(b.literalName) - accents(a.literalName) ||
        Math.min(10, b.stop.serviceCount ?? 0) -
          Math.min(10, a.stop.serviceCount ?? 0) ||
        a.name.length - b.name.length ||
        collate(a.name, b.name) ||
        collate(a.context, b.context),
    )
    .slice(0, 14)
    .map(({ item }) => item.stop);
}
