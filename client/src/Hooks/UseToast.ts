import { toast, type ToastOptions } from "react-toastify";
import { useMemo } from "react";

type ShowToastOptions = ToastOptions & { dismissOthers?: boolean };

export const useToast = () => {
	return useMemo(() => {
		const showToast = (message: string, options?: ShowToastOptions) => {
			const { dismissOthers = true, ...toastOptions } = options ?? {};
			if (dismissOthers) {
				toast.dismiss();
			}
			const baseStyle: React.CSSProperties = {
				whiteSpace: "nowrap",
				overflow: "hidden",
				textOverflow: "ellipsis",
			};
			toast(message, {
				...toastOptions,
				style: { ...baseStyle, ...(toastOptions.style || {}) },
			});
		};

		const toastSuccess = (msg: string, opts?: ShowToastOptions) =>
			showToast(msg, { ...opts, type: "success" });
		const toastError = (msg: string, opts?: ShowToastOptions) =>
			showToast(msg, { ...opts, type: "error" });
		const toastInfo = (msg: string, opts?: ShowToastOptions) =>
			showToast(msg, { ...opts, type: "info" });
		const toastWarning = (msg: string, opts?: ShowToastOptions) =>
			showToast(msg, { ...opts, type: "warning" });

		return { showToast, toastSuccess, toastError, toastInfo, toastWarning };
	}, []);
};
