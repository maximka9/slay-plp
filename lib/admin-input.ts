import { z } from "zod";
import { snowflake } from "@/lib/env";
export const idSchema=z.string().regex(/^[a-zA-Z0-9-]{1,64}$/);
export const nominationInput=z.object({title:z.string().trim().min(1).max(100),description:z.string().trim().max(1000).optional(),icon:z.string().trim().min(1).max(40).optional(),sortOrder:z.number().int().min(-100000).max(100000).optional(),active:z.boolean().optional()});
export const participantInput=z.object({name:z.string().trim().min(1).max(80),discordId:z.string().regex(snowflake).nullable().optional(),canVote:z.boolean().optional(),active:z.boolean().optional()});
export const formBool=(value:FormDataEntryValue|null)=>value===null?undefined:value==="true"||value==="1"||value==="on";
export const uuid=z.string().uuid();
