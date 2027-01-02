export const DOCKER_TLS_URL = /^(tcp|https):\/\/([^/\s:]+)(?::(\d+))?\/?$/;
export const DOCKER_SOCKET_URL = /^(?:unix:\/\/\/\S+|\/\S+)$/;

export const isDockerTlsUrl = (url: string | undefined): boolean => DOCKER_TLS_URL.test(url?.trim() ?? "");
export const isDockerSocketUrl = (url: string | undefined): boolean => DOCKER_SOCKET_URL.test(url?.trim() ?? "");

// TLS stays on unless it is explicitly turned off, and only a tcp:// host can turn it off.
export const isDockerPlainTcpUrl = (url: string | undefined, dockerTlsEnabled: boolean | undefined): boolean =>
	dockerTlsEnabled === false && DOCKER_TLS_URL.exec(url?.trim() ?? "")?.[1] === "tcp";

export const usesDockerTls = (url: string | undefined, dockerTlsEnabled: boolean | undefined): boolean =>
	isDockerTlsUrl(url) && !isDockerPlainTcpUrl(url, dockerTlsEnabled);

export const isCaptureDockerUrl = (url: string | undefined): boolean => {
	try {
		const parsed = new URL(url?.trim() ?? "");
		const pathname = parsed.pathname.replace(/\/+$/, "");
		return (parsed.protocol === "http:" || parsed.protocol === "https:") && pathname.endsWith("/metrics/docker");
	} catch {
		return false;
	}
};
