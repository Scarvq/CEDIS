# Fictional CEDIS Demo Region

`basemap.ts` contains hand-authored GeoJSON shapes in longitude, latitude order. The geography is invented. Coordinates keep the illustration near the demo provider's established stop positions. The polygons and corridors have no role in routing, timetable calculations, or API responses.

The map uses a single inline GeoJSON source for land use, water, the road hierarchy, and railway infrastructure. `style.ts` controls visibility by zoom and colors by theme. The separate network and selected journey sources paint above those layers. Settlement labels use existing fictional place names and yield to map controls and stop labels.

To add or edit a shape, keep coordinate counts small, connect road and water features sensibly, and check both themes and a narrow viewport. No external tiles, glyphs, or imagery are required.
