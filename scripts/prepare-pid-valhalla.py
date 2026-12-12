"""Build pedestrian-capable Valhalla tiles in a new local directory."""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import valhalla

sys.dont_write_bytecode = True
from pid_osm_access import write_access


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("boundary", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--source", required=True, help="Dated published OSM extract URL")
    parser.add_argument("--extract-date", required=True)
    args = parser.parse_args()
    extract, boundary = args.extract.resolve(strict=True), args.boundary.resolve(strict=True)
    target = args.output.resolve()
    target.mkdir()
    tiles = target / "tiles"
    tiles.mkdir()
    config = valhalla.get_config(tile_extract="", tile_dir=tiles)
    config["logging"]["type"] = "std_err"
    config["mjolnir"].update(concurrency=4, include_platforms=True,
        include_driveways=False, include_construction=False)
    config["mjolnir"]["data_processing"]["use_admin_db"] = False
    config_file = target / "valhalla.json"
    config_file.write_text(json.dumps(config, indent=2), encoding="utf-8")
    package = Path(valhalla.__file__).parent
    binary = package / "bin" / ("valhalla_build_tiles.exe" if os.name == "nt" else "valhalla_build_tiles")
    env = os.environ.copy()
    if os.name == "nt":
        env["PATH"] = str(package.parent / "pyvalhalla.libs") + os.pathsep + env["PATH"]
    subprocess.run([binary, "-c", config_file, extract], cwd=target, env=env, check=True)
    access = target / "walk-access.json"
    write_access(extract, access)
    metadata = {
        "source": args.source, "extractDate": args.extract_date, "osmSha256": digest(extract),
        "engineVersion": valhalla.VALHALLA_PRINT_VERSION, "configSha256": digest(config_file),
        "boundarySha256": digest(boundary), "accessSha256": digest(access),
    }
    (target / "dataset.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
