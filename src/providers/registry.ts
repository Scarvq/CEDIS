import type { ServiceCalendar } from "../transport/model";
import {
  CEDIS_DEMO_PROVIDER_ID,
  CedisDemoProvider,
} from "./demo/CedisDemoProvider";
import { TransportProviderError } from "./errors";
import { IDSOK_PROVIDER_ID, IdsokProvider } from "./idsok/IdsokProvider";
import { PID_PROVIDER_ID, PidProvider } from "./pid/PidProvider";
import type { ITransportDataProvider } from "./types";

export class ProviderRegistry {
  readonly #demo: ITransportDataProvider;
  readonly #providers: ReadonlyMap<string, ITransportDataProvider>;

  constructor(calendar?: ServiceCalendar) {
    this.#demo = Object.freeze(new CedisDemoProvider(calendar));
    this.#providers = new Map<string, ITransportDataProvider>([
      [CEDIS_DEMO_PROVIDER_ID, this.#demo],
      [PID_PROVIDER_ID, Object.freeze(new PidProvider())],
      [IDSOK_PROVIDER_ID, Object.freeze(new IdsokProvider())],
    ]);
  }

  getProvider(
    providerId: string = CEDIS_DEMO_PROVIDER_ID,
  ): ITransportDataProvider {
    const provider = this.#providers.get(providerId);
    if (!provider) throw new TransportProviderError("UNKNOWN_PROVIDER");
    if (!provider.isEnabled())
      throw new TransportProviderError("PROVIDER_DISABLED");
    if (!provider.isFictional())
      throw new TransportProviderError("REAL_PROVIDER_REJECTED");
    if (provider !== this.#demo)
      throw new TransportProviderError("UNKNOWN_PROVIDER");

    return provider;
  }
}
