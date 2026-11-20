import { TransportProviderError } from "../errors";

export const otpIntegrationBoundary = Object.freeze({
  isAvailable(): boolean {
    return false;
  },

  connect(): Promise<never> {
    return Promise.reject(new TransportProviderError("INTEGRATION_BLOCKED"));
  },
});
