import type { Metadata } from "next";
import { TripDetail } from "../../../components/trip-detail";
import { resolveDemoTrip } from "../../../journeys/demo-trip";
import { resolvePidTrip } from "../../../journeys/pid-server";
import {
  boardClock,
  departureHref,
  type BoardContext,
  type TripResolver,
} from "../../../journeys/scheduled-trip";
import type { PlannerNetwork } from "../../../journeys/networks";

export const metadata: Metadata = { title: "Detail spoje" };
export const dynamic = "force-dynamic";

const resolvers: Record<PlannerNetwork, TripResolver> = {
  pid: resolvePidTrip,
  demo: resolveDemoTrip,
};

export default async function DepartureDetail({
  searchParams,
}: {
  searchParams: Promise<{
    network?: string;
    stop?: string;
    date?: string;
    time?: string;
    trip?: string;
  }>;
}) {
  const { network, stop, date, time, trip } = await searchParams;
  const clock = boardClock(date, time);
  if (
    !clock ||
    (network !== "pid" && network !== "demo") ||
    typeof stop !== "string" ||
    !stop ||
    stop.length > 160 ||
    typeof trip !== "string" ||
    !/^[a-f0-9]{32}$/.test(trip)
  )
    return <TripDetail back="/odjezdy" />;
  const context: BoardContext = { network, stop, ...clock };
  const detail = await resolvers[network](context, trip).catch(() => undefined);
  return (
    <TripDetail
      back={detail ? departureHref(context) : "/odjezdy?network=" + network}
      date={clock.date}
      trip={detail}
    />
  );
}
