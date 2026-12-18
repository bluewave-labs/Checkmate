import ReactDOM from "react-dom/client";
import App from "./App.jsx";
// Self-hosted so the app keeps its typeface on air-gapped installs
import "@fontsource-variable/geist";
import "./index.css";
import { BrowserRouter as Router } from "react-router-dom";
import { Provider } from "react-redux";
import { persistor, store } from "@/store.js";
import { PersistGate } from "redux-persist/integration/react";
import I18nLoader from "./Components/i18nLoader/index.js";
import { initApiClient } from "./Utils/ApiClient.js";

const PRELOAD_RELOAD_KEY = "checkmate:preload-reload";
const PRELOAD_RELOAD_COOLDOWN_MS = 10_000;

initApiClient(store);

window.addEventListener("vite:preloadError", () => {
	const lastReloadAt = Number(sessionStorage.getItem(PRELOAD_RELOAD_KEY));
	if (Date.now() - lastReloadAt < PRELOAD_RELOAD_COOLDOWN_MS) return;
	sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
	window.location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
	<Provider store={store}>
		<PersistGate
			loading={null}
			persistor={persistor}
		>
			<I18nLoader>
				<Router>
					<App />
				</Router>
			</I18nLoader>
		</PersistGate>
	</Provider>
);
