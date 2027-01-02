import { useGet } from "@/Hooks/UseApi";
import type { SetupState } from "@/Types/User";

const SETUP_STATE_TIMEOUT_MS = 10_000;
const SETUP_STATE_RETRY_MS = 5_000;

export const useSetupState = () => {
	const { data, isLoading, error, refetch } = useGet<SetupState>(
		"/auth/users/superadmin",
		{ timeout: SETUP_STATE_TIMEOUT_MS },
		{
			shouldRetryOnError: true,
			onErrorRetry: (_error, _key, _config, revalidate, { retryCount }) => {
				setTimeout(() => revalidate({ retryCount }), SETUP_STATE_RETRY_MS);
			},
		}
	);

	return { setupState: data, isLoading, error, refetch };
};
