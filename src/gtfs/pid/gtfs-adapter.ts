import type { GtfsAdapter } from "../importer.ts";

export const pidFeed = {
  providerId: "pid",
  regionName: "Pražská integrovaná doprava",
  url: "https://data.pid.cz/PID_GTFS.zip",
  documentation: "https://pid.cz/o-systemu/opendata/",
  license: "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
  attribution:
    "ROPID / Pražská integrovaná doprava (PID). Timetables transformed by CEDIS.",
} as const;

export const pidGtfsAdapter: GtfsAdapter = {
  identity: pidFeed,
  timeZone: "Europe/Prague",

  extensions(table, row) {
    switch (table) {
      case "stops":
        return {
          nodeId: row.text("asw_node_id"),
          poleId: row.text("asw_stop_id"),
          zoneRegionType: row.integer("zone_region_type", 5),
        };
      case "routes":
        return {
          night: row.integer("is_night", 1),
          regional: row.integer("is_regional", 1),
          substituteTransport: row.integer("is_substitute_transport", 1),
        };
      case "trips":
        return {
          exceptional: row.integer("exceptional", 1),
          operatorId: row.text("sub_agency_id"),
          operationType: row.integer("trip_operation_type"),
        };
      case "calls": {
        const operationType = row.integer("trip_operation_type");
        return operationType === null ? null : { operationType };
      }
    }
  },

  transferMaxWait: (row) => row.integer("max_waiting_time"),

  async readExtraTables(archive, db) {
    db.exec(`
      CREATE TABLE pid_route_operators (
        route TEXT NOT NULL REFERENCES routes(id),
        operator TEXT NOT NULL,
        name TEXT NOT NULL,
        licence_number TEXT,
        PRIMARY KEY (route, operator)
      ) STRICT, WITHOUT ROWID;
    `);
    const insert = db.prepare(
      "INSERT INTO pid_route_operators VALUES (?, ?, ?, ?)",
    );
    if (archive.has("route_sub_agencies.txt")) {
      await archive.table(
        "route_sub_agencies.txt",
        ["route_id", "sub_agency_id", "sub_agency_name"],
        (row) => {
          insert.run(
            row.required("route_id"),
            row.required("sub_agency_id"),
            row.required("sub_agency_name"),
            row.text("route_licence_number"),
          );
        },
        true,
      );
    }
  },

  stopGroup({ name, modes, extensions }) {
    const { nodeId, zoneRegionType } = JSON.parse(extensions ?? "{}") as {
      nodeId?: string | null;
      zoneRegionType?: number | null;
    };
    if (!zoneRegionType) return null;
    if (!nodeId) return undefined;
    // A node can have multiple named stops. Do not merge unrelated names or rail stops with surface transit.
    const normalizedName = name
      .normalize("NFC")
      .trim()
      .replace(/\s+/g, " ")
      .toLocaleLowerCase("cs");
    return (
      "node:" +
      JSON.stringify([
        nodeId,
        normalizedName,
        modes.every((mode) => mode === "rail"),
      ])
    );
  },
};
