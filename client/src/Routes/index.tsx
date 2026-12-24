import { lazy, Suspense } from "react";
import { Route, Routes as LibRoutes } from "react-router";
import { isCustomDomainHost } from "@/Utils/statusPageUrl";

const AuthLogin = lazy(() => import("@/Pages/Auth/Login"));
const AuthRegister = lazy(() => import("@/Pages/Auth/Register"));
const AuthForgotPassword = lazy(() => import("@/Pages/Auth/Recovery"));
const AuthSetNewPassword = lazy(() => import("@/Pages/Auth/SetNewPassword"));
const Status = lazy(() => import("@/Pages/StatusPage/Status"));
const AppRoutes = lazy(() => import("@/Routes/AppRoutes"));

const Routes = () => {
	if (isCustomDomainHost()) {
		return (
			<Suspense fallback={null}>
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
			</Suspense>
		);
	}

	return (
		<Suspense fallback={null}>
			<LibRoutes>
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
					path="/*"
					element={<AppRoutes />}
				/>
			</LibRoutes>
		</Suspense>
	);
};

export { Routes };
