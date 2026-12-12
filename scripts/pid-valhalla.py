"""Local Valhalla pedestrian adapter. Read one JSON request per line on stdin."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

from valhalla import Actor, ValhallaError


def decode_polyline(shape):
    coordinates, values = [], [0, 0]
    offset = 0
    while offset < len(shape):
        for index in range(2):
            shift = value = 0
            while True:
                byte = ord(shape[offset]) - 63
                offset += 1
                value |= (byte & 31) << shift
                shift += 5
                if byte < 32:
                    break
            values[index] += ~(value >> 1) if value & 1 else value >> 1
        coordinates.append([values[1] / 1e6, values[0] / 1e6])
    return coordinates


def route(actor, start, end):
    locations = [
        {"lon": lon, "lat": lat, "search_cutoff": 25, "radius": 15,
         "preferred_side": "same", "street_side_cutoff": "tertiary",
         "search_filter": {"exclude_ferry": True, "exclude_restricted": True,
                           "max_road_class": "trunk"}}
        for lon, lat in (start, end)
    ]
    try:
        trip = actor.route({
            "locations": locations, "costing": "pedestrian", "units": "kilometers",
            "costing_options": {"pedestrian": {"walking_speed": 2.88, "use_ferry": 0}},
        })["trip"]
    except ValhallaError as error:
        if error.code not in (170, 171, 442, 443):
            raise
        return {"result": "no-path", "code": error.code}

    leg, = trip["legs"]
    summary = leg["summary"]
    if summary["has_ferry"] or summary.get("has_time_restrictions"):
        return {"result": "restricted", "geometry": decode_polyline(leg["shape"])}
    geometry = decode_polyline(leg["shape"])
    try:
        trace = actor.trace_attributes({
            "encoded_polyline": leg["shape"], "shape_match": "edge_walk",
            "costing": "pedestrian", "filters": {
                "action": "include", "attributes": ["edge.use", "edge.road_class", "edge.way_id"],
            },
        })
    except ValhallaError as error:
        if error.code not in (442, 443, 444):
            raise
        return {"result": "unverified-trace", "geometry": geometry}
    edges = trace["edges"]
    if not edges:
        return {"result": "unverified-trace", "geometry": geometry}
    if any(edge.get("road_class") in ("motorway", "trunk")
           and edge.get("use") in ("road", "ramp", "turn_channel")
           for edge in edges):
        return {"result": "major-road", "geometry": geometry}
    return {
        "result": "routed", "geometry": geometry, "distanceMetres": summary["length"] * 1000,
        "durationSeconds": summary["time"], "steps": any(e.get("use") == "steps" for e in edges),
        "osmWays": sorted({e["way_id"] for e in edges if e.get("way_id")}),
    }


def send(row):
    print(json.dumps(row, ensure_ascii=False, allow_nan=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("metadata", type=Path)
    args = parser.parse_args()
    actor = Actor(str(args.config.resolve()))
    status = json.loads(actor.status())
    metadata = json.loads(args.metadata.read_text(encoding="utf-8-sig"))
    if status["version"] != metadata["engineVersion"] or not status.get("tileset_last_modified"):
        raise ValueError("Valhalla version mismatch or missing tiles")
    config_hash = hashlib.sha256(args.config.read_bytes()).hexdigest()
    if metadata["configSha256"] != config_hash:
        raise ValueError("Valhalla config differs from the declared build")
    send({"ready": metadata})
    for line in sys.stdin:
        request = json.loads(line)
        send(route(actor, request["from"], request["to"]))


if __name__ == "__main__":
    main()
