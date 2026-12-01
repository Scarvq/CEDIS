import type { Metadata } from "next";
import { messages } from "../../../../i18n";
import type { JourneyPageParams } from "../../../../journeys/detail-server";
import { ConnectionScreen } from "../_screen";

export const metadata: Metadata = { title: messages.maps.journey };

export default async function JourneyMapPage({
  searchParams,
}: {
  searchParams: Promise<JourneyPageParams>;
}) {
  return <ConnectionScreen params={await searchParams} map />;
}
