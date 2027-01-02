import { IDiagnosticController } from "@/api/controllers/diagnosticController.js";
import { RouteTable } from "@/api/routes/defineRoutes.js";
import { diagnosticsSchema } from "@/domain/diagnostics/diagnostic.schema.js";

export const diagnosticRoutes: RouteTable<IDiagnosticController> = {
	prefix: "/diagnostic",
	tag: "diagnostic",
	auth: "jwt",
	apiKey: true,
	routes: [
		{
			method: "get",
			path: "/system",
			handler: "getSystemStats",
			summary: "Get system diagnostics (admin/superadmin)",
			roles: ["admin", "superadmin"],
			response: diagnosticsSchema,
			mcp: {
				name: "get_system_diagnostics",
				description:
					"Get the health of the Checkmate server itself, not of the monitors: process CPU, memory and event loop delay, uptime, and the database's size, activity and collections. For the monitors' health use get_monitor_statuses.",
			},
		},
	],
};
