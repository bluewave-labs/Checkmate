import { Navigate, Route, Routes as LibRoutes } from "react-router";
import RootLayout from "@/Components/layout/RootLayout";
import NotFound from "@/Pages/NotFound";

// Auth
import AuthLogin from "@/Pages/Auth/Login";
import AuthRegister from "@/Pages/Auth/Register";
import AuthForgotPassword from "@/Pages/Auth/Recovery";
import AuthSetNewPassword from "@/Pages/Auth/SetNewPassword";

// Dashboard
import Dashboard from "@/Pages/Dashboard";

// Uptime
import Uptime from "@/Pages/Uptime/Monitors";
import UptimeDetails from "@/Pages/Uptime/Details";

// PageSpeed
import PageSpeed from "@/Pages/PageSpeed/Monitors/";
import PageSpeedDetails from "@/Pages/PageSpeed/Details/";

// Infrastructure
import Infrastructure from "@/Pages/Infrastructure/Monitors";
import InfrastructureMetrics from "@/Pages/Infrastructure/Details";

// Docker
import Docker from "@/Pages/Docker/Monitors";
import DockerHostDetails from "@/Pages/Docker/HostDetails";
import DockerDetails from "@/Pages/Docker/ContainerDetails";

// Checks
import Checks from "@/Pages/Checks";

// Incidents
import Incidents from "@/Pages/Incidents";

// Status pages
import CreateStatus from "@/Pages/StatusPage/Create/";
import StatusPages from "@/Pages/StatusPage/StatusPages";
import Status from "@/Pages/StatusPage/Status";

// Notifications
import Notifications from "@/Pages/Notifications";
import CreateNotifications from "@/Pages/Notifications/create";

// Tags
import CreateTags from "@/Pages/Tags/create";
import CreateGroups from "@/Pages/Groups/create";
import CreateApiKey from "@/Pages/ApiKeys/create";

// Proxies
import CreateProxies from "@/Pages/Proxies/create";

// Settings
import Account from "@/Pages/Account";
import EditUser from "@/Pages/Account/EditUser";
import Settings from "@/Pages/Settings";
import Maintenance from "@/Pages/Maintenance";
import CreateNewMaintenanceWindow from "@/Pages/Maintenance/create";

// Logs & Diagnostics
import Logs from "@/Pages/Logs";

// Routing
import { ProtectedRoute, RoleProtectedRoute } from "@/Components/routing/RouteProtected";
import CreateMonitor from "@/Pages/CreateMonitor";
import { isCustomDomainHost } from "@/Utils/statusPageUrl";
const Routes = () => {
	if (isCustomDomainHost()) {
		return (
			<LibRoutes>
				<Route
					path="/"
					element={<Status />}
				/>
				<Route
					path="*"
					element={<Status />}
				/>
			</LibRoutes>
		);
	}

	return (
		<LibRoutes>
			<Route
				path="/"
				element={
					<ProtectedRoute>
						<RootLayout />
					</ProtectedRoute>
				}
			>
				<Route
					path="/"
					element={<Navigate to="/dashboard" />}
				/>
				<Route
					path="dashboard"
					element={<Dashboard />}
				/>
				<Route
					path="/uptime"
					element={<Uptime />}
				/>

				<Route path="/uptime/bulk-import" />

				<Route
					path="/uptime/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="/uptime/:monitorId/"
					element={<UptimeDetails />}
				/>
				<Route
					path="/uptime/configure/:monitorId/"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="pagespeed"
					element={<PageSpeed />}
				/>
				<Route
					path="pagespeed/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="pagespeed/:monitorId"
					element={<PageSpeedDetails />}
				/>
				<Route
					path="pagespeed/configure/:monitorId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="infrastructure"
					element={<Infrastructure />}
				/>
				<Route
					path="infrastructure/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="/infrastructure/configure/:monitorId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="infrastructure/:monitorId"
					element={<InfrastructureMetrics />}
				/>

				<Route
					path="docker"
					element={<Docker />}
				/>
				<Route
					path="docker/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="/docker/configure/:monitorId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateMonitor />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="docker/host/:monitorId/container/:containerName"
					element={<DockerDetails />}
				/>
				<Route
					path="docker/host/:monitorId"
					element={<DockerHostDetails />}
				/>
				<Route
					path="checks/:monitorId?"
					element={<Checks />}
				/>
				<Route
					path="incidents/:monitorId?"
					element={<Incidents />}
				/>

				<Route
					path="status"
					element={<StatusPages />}
				/>

				<Route
					path="status/:url"
					element={<Status />}
				/>

				<Route
					path="status/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateStatus />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="status/configure/:url"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateStatus />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="notifications"
					element={<Notifications />}
				/>
				<Route
					path="notifications/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateNotifications />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="notifications/configure/:notificationId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateNotifications />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="tags"
					element={
						<Navigate
							to="/settings?tab=tags"
							replace
						/>
					}
				/>
				<Route
					path="tags/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateTags />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="tags/configure/:tagId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateTags />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="groups"
					element={
						<Navigate
							to="/settings?tab=groups"
							replace
						/>
					}
				/>
				<Route
					path="groups/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateGroups />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="groups/configure/:groupId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateGroups />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="api-keys"
					element={
						<Navigate
							to="/settings?tab=apiKeys"
							replace
						/>
					}
				/>
				<Route
					path="api-keys/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateApiKey />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="proxies"
					element={
						<Navigate
							to="/settings?tab=proxies"
							replace
						/>
					}
				/>

				<Route
					path="proxies/create"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateProxies />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="proxies/configure/:proxyId"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateProxies />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="maintenance"
					element={<Maintenance />}
				/>
				<Route
					path="/maintenance/create/:maintenanceWindowId?"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<CreateNewMaintenanceWindow />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="settings"
					element={<Settings />}
				/>

				<Route
					path="account/profile"
					element={<Account open={"profile"} />}
				/>
				<Route
					path="account/password"
					element={
						<RoleProtectedRoute roles={["user", "admin", "superadmin"]}>
							<Account open={"password"} />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="account/team"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<Account open={"team"} />
						</RoleProtectedRoute>
					}
				/>
				<Route
					path="account/team/:userId"
					element={
						<RoleProtectedRoute roles={["superadmin"]}>
							<EditUser />
						</RoleProtectedRoute>
					}
				/>

				<Route
					path="logs"
					element={
						<RoleProtectedRoute roles={["admin", "superadmin"]}>
							<Logs />
						</RoleProtectedRoute>
					}
				/>
			</Route>

			<Route
				path="/login"
				element={
					<>
						<AuthLogin />
					</>
				}
			/>

			<Route
				path="/register"
				element={<AuthRegister />}
			/>

			<Route
				path="/register/:token"
				element={<AuthRegister />}
			/>

			<Route
				path="/forgot-password"
				element={<AuthForgotPassword />}
			/>
			<Route
				path="/set-new-password/:token"
				element={<AuthSetNewPassword />}
			/>
			<Route
				path="/status/public/:url"
				element={<Status />}
			/>

			<Route
				path="*"
				element={<NotFound />}
			/>
		</LibRoutes>
	);
};

export { Routes };
