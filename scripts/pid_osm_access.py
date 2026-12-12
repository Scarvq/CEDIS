"""Index explicit pedestrian restrictions and steps from the exact tile-build OSM PBF."""
import argparse
import hashlib
import json
from pathlib import Path

import osmium

PUBLIC = {"yes", "designated", "official", "permissive"}
RESTRICTED = {"no", "private", "customers", "delivery", "permit", "destination",
              "restricted", "agricultural", "forestry", "use_sidepath", "discouraged"}


class AccessWays(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.restricted, self.steps = [], []

    def way(self, way):
        tags = way.tags
        highway = tags.get("highway")
        if not highway and tags.get("indoor") not in ("corridor", "stairs"):
            return
        foot = tags.get("foot")
        if (foot in RESTRICTED or
                (tags.get("access") in RESTRICTED and foot not in PUBLIC) or
                tags.get("foot:conditional") or tags.get("access:conditional") or
                tags.get("opening_hours")):
            self.restricted.append(way.id)
        if highway in ("steps", "escalator") or tags.get("indoor") == "stairs":
            self.steps.append(way.id)


def write_access(extract, output):
    access = AccessWays()
    access.apply_file(str(extract))
    with extract.open("rb") as file:
        sha = hashlib.file_digest(file, "sha256").hexdigest()
    data = {"schema": 1, "osmSha256": sha,
            "restricted": sorted(access.restricted), "steps": sorted(access.steps)}
    output.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    write_access(args.extract, args.output)
