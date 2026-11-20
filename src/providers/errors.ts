const errorMessages = {
  UNKNOWN_PROVIDER:
    "The transport provider is unknown or outside the V1 allowlist.",
  PROVIDER_DISABLED: "The transport provider is disabled.",
  REAL_PROVIDER_REJECTED: "V1 requires a fictional transport provider.",
  INVALID_SERVICE_DATE:
    "The service date is invalid or outside the configured calendar.",
  INVALID_QUERY_PARAMETERS:
    "One or more transport query parameters are invalid.",
  PROVIDER_UNAVAILABLE: "The transport provider could not serve the request.",
  INTEGRATION_BLOCKED: "The integration is unavailable in V1.",
} as const;

export type TransportProviderErrorCode = keyof typeof errorMessages;

export class TransportProviderError extends Error {
  constructor(
    readonly code: TransportProviderErrorCode,
    options?: ErrorOptions,
  ) {
    super(errorMessages[code], options);
    this.name = "TransportProviderError";
  }
}
