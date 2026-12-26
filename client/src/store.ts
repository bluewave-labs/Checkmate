import { configureStore, combineReducers } from "@reduxjs/toolkit";
import authReducer, { setAuthState, type AuthState } from "@/Features/Auth/authSlice";
import uiReducer from "@/Features/UI/uiSlice";
import storage from "redux-persist/lib/storage";
import autoMergeLevel2 from "redux-persist/lib/stateReconciler/autoMergeLevel2";
import {
	persistReducer,
	persistStore,
	createTransform,
	PERSIST,
	REHYDRATE,
} from "redux-persist";

const authTransform = createTransform(
	(inboundState: Record<string, unknown>) => {
		const { profileImage, ...rest } = inboundState;
		return rest;
	},
	undefined,
	{ whitelist: ["auth"] }
);

const persistConfig = {
	key: "root",
	storage,
	whitelist: ["auth", "ui"],
	transforms: [authTransform],
	// Merge two levels deep on rehydrate so a slice key added in a new release keeps initial value
	stateReconciler: autoMergeLevel2,
};

const rootReducer = combineReducers({
	auth: authReducer,
	ui: uiReducer,
});

// @ts-expect-error - redux-persist types don't align perfectly with redux-toolkit
const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
	reducer: persistedReducer,
	middleware: (getDefaultMiddleware) =>
		getDefaultMiddleware({
			serializableCheck: {
				ignoredActions: [PERSIST, REHYDRATE, "persist/REGISTER"],
			},
		}),
});

export type RootState = ReturnType<typeof rootReducer>;
export type AppDispatch = typeof store.dispatch;

export const persistor = persistStore(store);

const parsePersistedAuth = (persisted: string): AuthState | null => {
	try {
		return JSON.parse(JSON.parse(persisted).auth);
	} catch {
		return null;
	}
};

window.addEventListener("storage", ({ key, newValue }) => {
	if (key !== `persist:${persistConfig.key}` || !newValue) return;
	const persistedAuth = parsePersistedAuth(newValue);
	if (!persistedAuth?.authToken || !persistedAuth.user) return;
	const { authToken, user, msg } = persistedAuth;
	const current = store.getState().auth;
	if (!current?.authToken || current.authToken === authToken) return;
	if (current.user?.id !== user.id) return;
	store.dispatch(
		setAuthState({ success: true, msg: msg ?? "", data: { token: authToken, user } })
	);
});
export default store;
