"""Render eight QA maps from the same OSM extract and PID graph inputs."""
import argparse
import csv
import hashlib
import io
import json
import math
import zipfile
from collections import Counter
from pathlib import Path

import matplotlib
import osmium

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.lines import Line2D

STATIONS = ("Háje", "Letňany", "Dejvická", "Můstek", "Muzeum",
            "Nádraží Veleslavín", "Anděl", "Černý Most")


def raw(stop):
    return stop.removeprefix("stop:pid:")


def label(endpoint):
    return endpoint["pole"] if endpoint["kind"] == "platform" else raw(endpoint["stop"])


def snapped(row):
    return row.get("segment") is not None


def sample(rows):
    by_pair = {}
    for row in rows:
        a, b = [label(row["pair"][role]) for role in ("from", "to")]
        key = tuple(sorted((a, b))) + (row.get("reason", "accepted"),)
        by_pair.setdefault(key, row)
    accepted = sorted((r for r in by_pair.values() if snapped(r)),
                      key=lambda row: row["distance"])
    rejected = [row for row in by_pair.values() if not snapped(row)]
    shortlist = []
    if accepted:
        shortlist.append(accepted[len(accepted) // 2])
        shortlist.append(accepted[-1])
    entrance = next((r for r in accepted if all(
        r["pair"][side]["kind"] == kind for side, kind in
        (("from", "entrance"), ("to", "platform")))), None)
    if entrance and entrance not in shortlist:
        shortlist.append(entrance)
    for reason in ("restricted-osm-way", "unsafe-snap", "no-path", "major-road", "detour", "distance",
                   "unverified-trace", "collapsed-shortcut"):
        examples = [row for row in rejected if row.get("reason") == reason]
        if examples:
            shortlist.append(examples[len(examples) // 2])
        if sum(not snapped(r) for r in shortlist) == 2:
            break
    return shortlist


def station_data(review, stops, name):
    nodes = {str(place["node"]) for place in review["places"]
             if place.get("municipality") == "Praha" and
             name in (place["name"], place["uniqueName"])}
    def related(row):
        return any(row["pair"][side]["node"] in nodes for side in ("from", "to"))
    rows = [r for r in review["rows"] if related(r)]
    skipped = [r for r in review["excluded"] if related(r)]
    selected = sample(rows)
    poles = {}
    for stop in stops.values():
        if stop["asw_node_id"] not in nodes or stop["location_type"] not in ("0", "2", ""):
            continue
        if not stop["stop_lat"] or not stop["stop_lon"]:
            continue
        pole = stop["asw_node_id"] + "/" + stop["asw_stop_id"]
        id_ = stop["stop_id"]
        kind = "entrance" if stop["location_type"] == "2" else "platform"
        if kind == "platform" and stop["asw_stop_id"].isdigit() and int(stop["asw_stop_id"]) >= 101:
            kind = "metro"
        key = id_ if kind == "entrance" else pole
        point = (float(stop["stop_lon"]), float(stop["stop_lat"]))
        poles.setdefault(key, (point, kind))
    for endpoint in review["endpoints"]:
        if endpoint["node"] in nodes:
            poles[label(endpoint)] = (endpoint["point"], endpoint["kind"])
    for row in selected:
        for side in ("from", "to"):
            endpoint = row["pair"][side]
            poles.setdefault(label(endpoint), (endpoint["point"], endpoint["kind"]))
    if not poles:
        raise ValueError(f"No stop poles for {name}")
    xs, ys = zip(*(point for point, _ in poles.values()))
    extent = (min(xs) - 0.0007, max(xs) + 0.0007, min(ys) - 0.0005, max(ys) + 0.0005)
    return dict(name=name, rows=rows, skipped=skipped, poles=poles, selected=selected, extent=extent)


class Ways(osmium.SimpleHandler):
    def __init__(self, stations):
        super().__init__()
        self.stations = stations
        self.ids = {id_ for s in stations for r in s["selected"] for id_ in r["path"].get("osmWays", [])}
        self.tags = {}
        self.background = {station["name"]: {} for station in stations}

    def way(self, way):
        tags = way.tags
        highway, railway, water = tags.get("highway"), tags.get("railway"), tags.get("waterway")
        if way.id in self.ids:
            self.tags[way.id] = dict(tags)
        if not (highway or railway or water):
            return
        points = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
        if len(points) < 2:
            return
        x, y = zip(*points)
        bounds = min(x), max(x), min(y), max(y)
        if railway and tags.get("tunnel") != "yes":
            kind = "rail"
        elif highway in ("motorway", "trunk", "primary", "secondary", "tertiary",
                         "motorway_link", "trunk_link"):
            kind = "major"
        elif highway in ("footway", "path", "pedestrian", "steps", "platform"):
            kind = "foot"
        elif water:
            kind = "water"
        else:
            kind = "road"
        for station in self.stations:
            a, b, c, d = station["extent"]
            if bounds[1] >= a and bounds[0] <= b and bounds[3] >= c and bounds[2] <= d:
                self.background[station["name"]].setdefault(kind, []).append(points)


def render(out, order, station, source, paths):
    fig, axis = plt.subplots(figsize=(11, 8.5))
    fig.patch.set_facecolor("#fafaf9")
    axis.set_facecolor("#fafaf9")
    fig.subplots_adjust(left=0.07, right=0.96, top=0.89, bottom=0.32)
    palette = {"major": ("#c5c6cb", 2.3), "road": ("#dadddf", 0.9),
               "rail": ("#9297a1", 1.4), "foot": ("#d5e0dc", 0.8), "water": ("#b1d5e2", 1.4)}
    for kind, lines in paths.items():
        color, thickness = palette[kind]
        axis.add_collection(LineCollection(lines, colors=color, linewidths=thickness, zorder=1))
    markers = {"platform": "o", "metro": "s", "entrance": "^"}
    for kind, marker in markers.items():
        points = [p for p, k in station["poles"].values() if k == kind]
        if points:
            x, y = zip(*points)
            axis.scatter(x, y, marker=marker, s=22, color="#313c4b", alpha=0.6, zorder=4)
    colors = ["#0b7656", "#168677", "#2756a8", "#bd462b", "#9d3a6e"]
    descriptions = []
    for index, row in enumerate(station["selected"]):
        color = colors[index] if snapped(row) else colors[3 + index % 2]
        pair, path = row["pair"], row["path"]
        start, stop = pair["from"]["point"], pair["to"]["point"]
        geometry = path.get("geometry")
        if geometry:
            x, y = zip(*geometry)
            axis.plot(x, y, lw=2.3, color=color, linestyle="-" if snapped(row) else "--", zorder=3)
            for original, correlated in ((start, geometry[0]), (stop, geometry[-1])):
                xx, yy = zip(original, correlated)
                axis.plot(xx, yy, lw=1.1, color=color, linestyle=":", zorder=3)
        else:
            xx, yy = zip(start, stop)
            axis.plot(xx, yy, color=color, lw=0.9, linestyle=":", zorder=2)
        for end, point in enumerate((start, stop)):
            axis.scatter(*point, s=52, facecolors="#fafaf9", edgecolors=color, linewidth=1.5, zorder=5)
            axis.annotate(f"{index+1}{'a' if not end else 'b'}", xy=point,
                          xytext=(5, 6 + 7 * (index % 2)), textcoords="offset points",
                          fontsize=8, weight="bold", color=color, zorder=6)
        pair_names = " → ".join(label(pair[side]) for side in ("from", "to"))
        if snapped(row):
            seconds = row["segment"]["seconds"] + 60
            length = row["path"]["distanceMetres"]
            details = f"{length:.0f} m · {seconds // 60}:{seconds % 60:02} minimum before any indoor pathway"
            if row["segment"]["accessibility"] == "inaccessible":
                details += " · steps"
        else:
            details = row["reason"].replace("-", " ")
            if path.get("distanceMetres") is not None:
                details += f" · {path['distanceMetres']:.0f} m routed / {pair['directMetres']:.0f} m direct"
            if not geometry:
                details += " · no usable geometry"
        descriptions.append((color, f"{index+1}   {pair_names}    {details}"))
    a, b, c, d = station["extent"]
    axis.set_xlim(a, b)
    axis.set_ylim(c, d)
    axis.set_aspect(1 / math.cos(math.radians((c + d) / 2)))
    axis.set_xticks([])
    axis.set_yticks([])
    for spine in axis.spines.values():
        spine.set_edgecolor("#d4d7da")
    axis.legend(handles=[
        Line2D([], [], marker="o", linestyle="", color="#313c4b", label="Surface pole"),
        Line2D([], [], marker="s", linestyle="", color="#313c4b", label="Metro pole"),
        Line2D([], [], marker="^", linestyle="", color="#313c4b", label="GTFS entrance"),
        Line2D([], [], lw=2, color="#0b7656", label="Accepted OSM walk"),
        Line2D([], [], lw=2, linestyle="--", color="#bd462b", label="Rejected route"),
    ], loc="upper center", bbox_to_anchor=(0.5, -0.02), ncol=5, frameon=False, fontsize=8)
    counts = Counter(row.get("reason", "accepted") for row in station["rows"])
    accepted = counts.pop("accepted", 0)
    fig.text(0.08, 0.94, station["name"], fontsize=21, weight="bold", color="#222b37")
    fig.text(0.08, 0.91, f"{accepted} accepted · {sum(counts.values())} rejected street candidates · selected directions annotated",
             fontsize=10, color="#45515a")
    for idx, (color, line) in enumerate(descriptions):
        fig.text(0.08, 0.24 - idx * 0.032, line, fontsize=9.5, color=color)
    fig.text(0.08, 0.052,
             f"© OpenStreetMap contributors · Geofabrik OSM extract {source['extractDate']} · Valhalla {source['engineVersion']} · PID / ROPID",
             fontsize=8, color="#63717d")
    fig.text(0.08, 0.032, "No-geometry candidates use dotted endpoint guides. Only selected route geometries are displayed.",
             fontsize=8, color="#63717d")
    fig.savefig(out / f"{order:02}.png", dpi=150)
    plt.close(fig)
    return {"name": station["name"], "accepted": accepted, "rejected": dict(counts),
            "excluded": dict(Counter(r["reason"] for r in station["skipped"])),
            "selected": station["selected"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("review", type=Path)
    parser.add_argument("pid_zip", type=Path)
    parser.add_argument("osm_pbf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    review = json.loads(args.review.read_bytes())
    dataset = review["report"]["dataset"]
    with args.osm_pbf.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != dataset["osmSha256"]:
            raise ValueError("OSM extract hash does not match the walking graph")
    reader = osmium.io.Reader(str(args.osm_pbf))
    timestamp = reader.header().get("osmosis_replication_timestamp")
    reader.close()
    with zipfile.ZipFile(args.pid_zip) as source:
        stops = {row["stop_id"]: row for row in
                 csv.DictReader(io.TextIOWrapper(source.open("stops.txt"), encoding="utf-8-sig"))}
    stations = [station_data(review, stops, name) for name in STATIONS]
    ways = Ways(stations)
    ways.apply_file(str(args.osm_pbf), locations=True, idx="flex_mem")
    audit = [render(args.output, i, s, dataset, ways.background[s["name"]])
             for i, s in enumerate(stations, 1)]
    (args.output / "interchange-audit.json").write_text(json.dumps({
        "extractReplicationTimestamp": timestamp, "stations": audit,
        "sampledOsmTags": ways.tags,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Rendered {len(audit)} interchanges. OSM replication {timestamp}.")


if __name__ == "__main__":
    main()
