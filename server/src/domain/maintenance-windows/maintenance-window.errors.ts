import type { ErrorDefinition } from "@/utils/AppError.js";

export const maintenanceWindowErrors = {
	notFound: { status: 404, description: "Maintenance window not found" },
	monitorNotOnTeam: { status: 403, description: "A monitor is not on the caller's team" },
	invalidStartNotification: { status: 400, description: "Choose a notification channel on your team that supports maintenance alerts" },
} satisfies Record<string, ErrorDefinition>;
