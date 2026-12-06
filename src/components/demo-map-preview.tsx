import { demoBasemap, settlements } from "../maps/demo-region/basemap";
import type { MapPosition } from "../maps/contract";
import { HomeMapPreview } from "./home-map-preview";

function project([longitude, latitude]: MapPosition) {
  return [
    Math.round((longitude - 14.91) * 820),
    Math.round((49.7 - latitude) * 1110),
  ];
}

function trace(positions: MapPosition[]) {
  return positions
    .map((point, index) => (index === 0 ? "M" : "L") + project(point).join(","))
    .join("");
}

export function DemoMapPreview() {
  return (
    <HomeMapPreview>
      <svg
        className="home-map-preview__schematic"
        viewBox="0 45 440 174"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        {demoBasemap.features.map(
          ({ geometry, properties: { kind } }, index) => {
            if (geometry.type === "Polygon") {
              return (
                <path
                  key={index}
                  data-geography={kind}
                  d={trace(geometry.coordinates[0]) + "Z"}
                />
              );
            }
            if (kind === "street" || kind === "stream") return null;
            return (
              <path
                key={index}
                data-geography={kind}
                d={trace(geometry.coordinates)}
                fill="none"
              />
            );
          },
        )}
        {settlements
          .filter(({ minZoom }) => minZoom < 11)
          .map(({ name, position }) => {
            const [cx, cy] = project(position);
            return <circle key={name} cx={cx} cy={cy} r="3" />;
          })}
      </svg>
    </HomeMapPreview>
  );
}
