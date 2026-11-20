import { ProviderRegistry } from "../providers/registry";
import type { ITransportDataProvider } from "../providers/types";
import type { ServiceCalendar } from "../transport/model";
import { searchWithProvider } from "./engine";
import type { JourneyConnection, SearchQuery } from "./types";

export { JourneySearchError, type JourneySearchErrorCode } from "./errors";
export type {
  JourneyConnection,
  JourneyLeg,
  JourneyTransfer,
  SearchQuery,
} from "./types";

export interface JourneySearchOptions {
  readonly providerId?: string;
  readonly calendar?: ServiceCalendar;
}

export class JourneySearchEngine {
  readonly #provider: ITransportDataProvider;

  constructor(options: JourneySearchOptions = {}) {
    this.#provider = new ProviderRegistry(options.calendar).getProvider(
      options.providerId,
    );
  }

  search(query: SearchQuery): Promise<readonly JourneyConnection[]> {
    return searchWithProvider(this.#provider, query);
  }
}
