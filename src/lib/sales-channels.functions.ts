import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {admin,requireActor} from "./actor.server";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
export const getSalesChannels=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const a=await requireActor(context.userId);
 if(a.role!=="admin"&&a.role!=="financeiro")throw Error("Acesso restrito.");
 const db=await admin();const {data,error}=await db.rpc("tv_sales_channels_snapshot" as never,{_org:a.orgId} as never);
 if(error)throw Error("Demonstrativo indisponível.");
 return z.object({retail_paid_cents:z.number(),retail_completed_cents:z.number(),retail_review_count:z.number(),supplier_cost_cents:z.number(),supplier_review_count:z.number(),supplier_settlement_enabled:z.literal(false),by_channel:z.array(z.object({channel:z.string(),entries:z.number(),cents:z.number()}))}).parse(data);
});
