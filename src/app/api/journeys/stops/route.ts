import { readOnlyApi } from "../../../../http/api-methods";
import { listPlannerStops } from "../../../../journeys/server";

export const GET = listPlannerStops;
export const OPTIONS = readOnlyApi.options;
export const POST = readOnlyApi.reject;
export const PUT = readOnlyApi.reject;
export const PATCH = readOnlyApi.reject;
export const DELETE = readOnlyApi.reject;
