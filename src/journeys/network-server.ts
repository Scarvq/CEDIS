import { cookies } from "next/headers";
import { networkCookie, type PlannerNetwork } from "./networks";

export async function selectedNetwork(): Promise<PlannerNetwork> {
  return (await cookies()).get(networkCookie)?.value === "demo"
    ? "demo"
    : "pid";
}
