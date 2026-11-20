import { readOnlyApi } from "../../../../http/api-methods";
import { getTransportMap } from "../../../../maps/server";

export const GET = getTransportMap;
export const OPTIONS = readOnlyApi.options;
export const POST = readOnlyApi.reject;
export const PUT = readOnlyApi.reject;
export const PATCH = readOnlyApi.reject;
export const DELETE = readOnlyApi.reject;
