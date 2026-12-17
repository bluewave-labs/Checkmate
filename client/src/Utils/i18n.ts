import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import primaryTranslation from "../locales/en.json";

const primaryLanguage = "en";
const NAMESPACE = "translation";

interface TranslationModule {
	default: Record<string, unknown>;
}

const translationModules = import.meta.glob<TranslationModule>([
	"../locales/*.json",
	"!../locales/en.json",
]);

const translationLoaders: Record<string, () => Promise<TranslationModule>> = {};
Object.entries(translationModules).forEach(([path, loader]) => {
	const match = path.match(/\/([^/]+)\.json$/);
	if (!match) return;
	const langCode = match[1];
	translationLoaders[langCode] = loader;
});

export const languages = [primaryLanguage, ...Object.keys(translationLoaders)].sort();

export const loadLanguage = async (language: string) => {
	if (i18n.hasResourceBundle(language, NAMESPACE)) return;
	const loader = translationLoaders[language];
	if (!loader) return;
	const translation = await loader();
	i18n.addResourceBundle(language, NAMESPACE, translation.default);
};

i18n.use(initReactI18next).init({
	resources: { [primaryLanguage]: { [NAMESPACE]: primaryTranslation } },
	lng: primaryLanguage,
	fallbackLng: primaryLanguage,
	debug: import.meta.env.MODE === "development",
	ns: [NAMESPACE],
	defaultNS: NAMESPACE,
	interpolation: {
		escapeValue: false,
	},
	returnEmptyString: false,
});

export default i18n;
