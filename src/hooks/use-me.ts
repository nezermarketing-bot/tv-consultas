import { createContext, useContext } from "react";
import type { Role } from "@/lib/authz";

export interface Me { userId: string; orgId: string; role: Role; partnerAccountId: string | null; email: string | null; orgName: string; partnerName: string | null; fullName: string | null }
export const MeContext = createContext<Me | null>(null);
export function useMe(): Me {
  const m = useContext(MeContext);
  if (!m) throw new Error("useMe fora do contexto autenticado");
  return m;
}
