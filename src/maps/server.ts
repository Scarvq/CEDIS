import "server-only";

import { ProviderRegistry } from "../providers/registry";
import { handleMapRequest } from "./http";

export function getTransportMap(request: Request) {
  return handleMapRequest(request, () => new ProviderRegistry().getProvider());
}
