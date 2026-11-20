import { DisabledTransportProvider } from "../disabled";

export const PID_PROVIDER_ID = "pid";

export class PidProvider extends DisabledTransportProvider {
  constructor() {
    super({
      providerId: PID_PROVIDER_ID,
      regionName: "Prague Integrated Transport",
      kind: "real",
      documentation: "docs/provider-architecture.md#disabled-integrations",
    });
  }
}
