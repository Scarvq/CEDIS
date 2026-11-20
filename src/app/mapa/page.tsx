import type { Metadata } from "next";
import { ScreenHeader } from "../../components/screen-header";
import { TransportMap } from "../../components/transport-map";
import { messages } from "../../i18n";

export const metadata: Metadata = { title: messages.maps.title };

export default function RegionMapPage() {
  return (
    <div className="region-map-page">
      <ScreenHeader title={messages.maps.title} backTo="/" />
      <TransportMap />
    </div>
  );
}
