import type { z } from "zod";
import type { groupSchema } from "@/domain/groups/group.schema.js";

export type Group = z.infer<typeof groupSchema>;
