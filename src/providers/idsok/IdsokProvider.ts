import { DisabledTransportProvider } from "../disabled";

export const IDSOK_PROVIDER_ID = "idsok";

export class IdsokProvider extends DisabledTransportProvider {
  constructor() {
    super({
      providerId: IDSOK_PROVIDER_ID,
      regionName: "Olomouc Regional Integrated Transport",
      kind: "real",
      documentation: "docs/provider-architecture.md#disabled-integrations",
    });
  }
}
