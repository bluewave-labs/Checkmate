import i18n, { loadLanguage } from "@/Utils/i18n.js";
import { logger } from "@/Utils/logger";
import { useSelector } from "react-redux";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { RootState } from "@/store";

const I18nLoader = ({ children }: { children: ReactNode }) => {
	const language = useSelector((state: RootState) => state.ui.language ?? "en");
	const [isReady, setIsReady] = useState(false);

	useEffect(() => {
		let isCurrent = true;
		const applyLanguage = async () => {
			try {
				await loadLanguage(language);
			} catch (error) {
				logger.error(
					"Could not load language",
					error instanceof Error ? error : undefined,
					{
						language,
					}
				);
			}
			if (!isCurrent) return;
			await i18n.changeLanguage(language);
			setIsReady(true);
		};
		void applyLanguage();
		return () => {
			isCurrent = false;
		};
	}, [language]);

	if (!isReady) return null;
	return children;
};

export default I18nLoader;
