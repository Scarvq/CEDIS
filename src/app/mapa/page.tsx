import type { Metadata } from "next";
import { ScreenHeader } from "../../components/screen-header";
import { TransportMap } from "../../components/transport-map";
import { selectedNetwork } from "../../journeys/network-server";
import { pidRegion } from "../../maps/pid-region";
import { messages } from "../../i18n";

export const metadata: Metadata = { title: messages.maps.title };

export default async function RegionMapPage({
  searchParams,
}: {
  searchParams: Promise<{ network?: string }>;
}) {
  const requested = (await searchParams).network;
  const network =
    requested === "pid" || requested === "demo"
      ? requested
      : await selectedNetwork();
  return (
    <div className="region-map-page">
      <ScreenHeader title={messages.maps.title} backTo="/" />
      <TransportMap
        suppliedNetwork={network === "pid" ? pidRegion : undefined}
      />
    </div>
  );
}
