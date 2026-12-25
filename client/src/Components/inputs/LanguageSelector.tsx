import { Select, MenuItem } from "@/Components/inputs";

import { languages } from "@/Utils/i18n";
import { useSelector } from "react-redux";
import { useDispatch } from "react-redux";
import { setLanguage } from "@/Features/UI/uiSlice";
import type { RootState } from "@/Types/state";

export const languageNames: Record<string, string> = {
	en: "English",
	de: "Deutsch",
	ca: "Català",
	es: "Español",
	fr: "Français",
	it: "Italiano",
	"pt-BR": "Português (BR)",
	pl: "Polski",
	cs: "Čeština",
	fi: "Suomi",
	sv: "Svenska",
	tr: "Türkçe",
	ru: "Русский",
	uk: "Українська",
	ar: "العربية",
	th: "ไทย",
	vi: "Tiếng Việt",
	ja: "日本語",
	"zh-CN": "简体中文",
	"zh-TW": "繁體中文",
};

export const LanguageSelector = () => {
	const { language = "en" } = useSelector((state: RootState) => state.ui);
	const dispatch = useDispatch();
	const handleChange = (event: any) => {
		const newLang = event.target.value;
		dispatch(setLanguage(newLang));
	};

	return (
		<Select
			value={language}
			onChange={handleChange}
			size="small"
		>
			{languages.map((lang) => (
				<MenuItem
					key={lang}
					value={lang}
				>
					{languageNames[lang] ?? lang}
				</MenuItem>
			))}
		</Select>
	);
};

export default LanguageSelector;
