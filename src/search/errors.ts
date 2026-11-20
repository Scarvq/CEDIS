const messages = {
  INVALID_QUERY: "The journey search request is invalid.",
  INVALID_STOP_ID: "An origin or destination stop ID is malformed.",
  SAME_STOP: "Origin and destination must be different stops.",
  UNKNOWN_ORIGIN: "The origin stop does not exist.",
  UNKNOWN_DESTINATION: "The destination stop does not exist.",
  INVALID_SERVICE_DATE:
    "The service date is invalid or outside the provider calendar.",
  INVALID_DEPARTURE_TIME:
    "Departure time must be an integer minute from 0 through 1439.",
  INVALID_TRANSFER_LIMIT:
    "Maximum transfers must be a nonnegative safe integer.",
  INVALID_RESULT_LIMIT: "Maximum results must be an integer from 1 through 20.",
  INVALID_MODE:
    "The search includes an unsupported transport-mode restriction.",
  PROVIDER_DISABLED: "The transport provider is disabled.",
  REAL_PROVIDER_REJECTED: "V1 journey search requires a fictional provider.",
  PROVIDER_UNAVAILABLE: "The transport provider could not serve the request.",
  INVALID_PROVIDER_DATA:
    "The provider returned inconsistent or unverified timetable data.",
  SEARCH_LIMIT_EXCEEDED: "The timetable search exceeded its work limit.",
} as const;

export type JourneySearchErrorCode = keyof typeof messages;

export class JourneySearchError extends Error {
  constructor(
    readonly code: JourneySearchErrorCode,
    options?: ErrorOptions,
  ) {
    super(messages[code], options);
    this.name = "JourneySearchError";
  }
}
