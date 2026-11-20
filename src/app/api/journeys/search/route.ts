import { searchApi } from "../../../../http/api-methods";
import { searchJourneys } from "../../../../journeys/server";

export const POST = searchJourneys;
export const OPTIONS = searchApi.options;
export const GET = searchApi.reject;
export const HEAD = searchApi.reject;
export const PUT = searchApi.reject;
export const PATCH = searchApi.reject;
export const DELETE = searchApi.reject;
