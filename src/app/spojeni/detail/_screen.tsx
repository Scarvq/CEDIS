import Link from "next/link";
import { ConnectionDetails } from "../../../components/connection-details";
import { messages } from "../../../i18n";
import {
  type JourneyPageParams,
  resolveJourney,
} from "../../../journeys/detail-server";
import { journeyHref } from "../../../journeys/route-state";

export async function ConnectionScreen({
  params,
  map = false,
}: {
  readonly params: JourneyPageParams;
  readonly map?: boolean;
}) {
  const result = await resolveJourney(params);
  if (result.status === "ready") {
    return (
      <ConnectionDetails
        connection={result.connection}
        stops={result.stops}
        query={result.query}
        map={map}
        network={"network" in result ? result.network : undefined}
      />
    );
  }

  const query = "query" in result ? result.query : undefined;
  return (
    <article className="connection-page">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        {map ? messages.maps.journey : messages.operational.detail}
      </h1>
      <p className="connection-page__notice">
        {result.status === "invalid"
          ? "Odkaz na spojení je neúplný nebo neplatný."
          : result.status === "expired"
            ? "Toto spojení už není v dostupných jízdních řádech."
            : "Spojení se teď nepodařilo načíst. Zkuste to znovu za chvíli."}
      </p>
      <Link
        className="live-link"
        href={
          query && result.status !== "expired" ? journeyHref("/", query) : "/"
        }
      >
        {query && result.status !== "expired"
          ? messages.operational.backResults
          : messages.operational.edit}
      </Link>
    </article>
  );
}
