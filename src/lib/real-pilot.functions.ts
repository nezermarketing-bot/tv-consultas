import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {admin,requireActor} from "./actor.server";
async function owner(userId:string){
 const a=await requireActor(userId);
 if(a.role!=="admin")throw Error("Homologação comercial restrita ao administrador.");
 const db=await admin(),{data,error}=await db.from("orgs").select("slug").eq("id",a.orgId).single();
 if(error||data?.slug!=="tvbancario")throw Error("Acesso restrito.");
 return a;
}
const id=z.object({id:z.string().uuid()}).strict();
export const startRealPilot=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({slug:z.enum(["diagnostico-seis-bases","rating"]),document:z.string().max(20),authorizationRef:z.string().trim().min(10).max(200),attempt:z.string().uuid(),expectedCost:z.number().int().min(1).max(100000),confirmRealCharge:z.literal(true),confirmAuthorization:z.literal(true)}).strict().parse(d)).handler(async({data,context})=>{
 const a=await owner(context.userId);
 return (await import("./real-pilot.server")).beginRealPilot(a,data);
});
export const getRealPilot=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>id.parse(d)).handler(async({data,context})=>{
 const a=await owner(context.userId);return (await import("./real-pilot.server")).realPilotStatus(a,data.id);
});
export const progressRealPilot=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>id.parse(d)).handler(async({data,context})=>{
 const a=await owner(context.userId);return (await import("./real-pilot.server")).advanceRealPilot(a,data.id);
});
export const listRealPilots=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const a=await owner(context.userId);return (await import("./real-pilot.server")).listRealPilotOrders(a);
});

export const inspectRealPilotOrder=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>id.parse(d)).handler(async({data,context})=>{
 const a=await owner(context.userId);
 return (await import("./real-pilot.server")).inspectRealPilot(a,data.id);
});
