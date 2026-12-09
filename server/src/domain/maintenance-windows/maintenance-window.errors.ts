import type { ErrorDefinition } from "@/utils/AppError.js";

export const maintenanceWindowErrors = {
	notFound: { status: 404, description: "Maintenance window not found" },
	monitorNotOnTeam: { status: 403, description: "A monitor is not on the caller's team" },
	endNotAfterStart: { status: 422, description: "End must be after start" },
	endInPast: { status: 422, description: "End must be in the future for one-time maintenance windows" },
} satisfies Record<string, ErrorDefinition>;
