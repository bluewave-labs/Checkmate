import { useEffect } from "react";

export const useFavicon = (href: string | undefined, enabled: boolean) => {
	useEffect(() => {
		if (!enabled || !href) return;

		const favicon = document.getElementById("favicon");

		if (!(favicon instanceof HTMLLinkElement)) return;

		const previousHref = favicon.href;
		favicon.href = href;

		return () => {
			favicon.href = previousHref;
		};
	}, [href, enabled]);
};
