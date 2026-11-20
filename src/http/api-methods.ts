import { apiFailure } from "../journeys/http";

function methods(allow: string) {
  return {
    reject: () => apiFailure("METHOD_NOT_ALLOWED", 405, undefined, allow),
    options: () =>
      new Response(null, {
        status: 204,
        headers: { Allow: allow, "Cache-Control": "no-store" },
      }),
  };
}

export const readOnlyApi = methods("GET, HEAD, OPTIONS");
export const searchApi = methods("POST, OPTIONS");
