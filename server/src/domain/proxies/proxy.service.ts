import { Proxy, ProxyResponse, ProxySummary } from "@/domain/proxies/proxy.type.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import { IProxiesRepository } from "@/domain/proxies/proxy.repository.interface.js";
import { AppError } from "@/utils/AppError.js";
import { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { proxyErrors } from "@/domain/proxies/proxy.errors.js";
import { toSecretAction } from "@/utils/secretField.js";

export interface IProxiesService {
	createProxy(proxy: Partial<Proxy>, teamId: string): Promise<ProxyResponse>;
	getProxy(proxyId: string, teamId: string): Promise<ProxyResponse>;
	getProxies(): Promise<ProxyResponse[]>;
	getProxySummary(proxyId: string): Promise<ProxySummary | null>;
	getProxiesByTeamId(teamId: string): Promise<ProxyResponse[]>;
	updateProxy(proxyId: string, teamId: string, patch: Partial<Proxy> & { clearPassword?: boolean; clearUsername?: boolean }): Promise<ProxyResponse>;
	deleteProxy(proxyId: string, teamId: string): Promise<ProxyResponse>;
}

const SERVICE_NAME = "ProxiesService";
export class ProxiesService implements IProxiesService {
	constructor(
		private proxiesRepository: IProxiesRepository,
		private monitorsRepository: IMonitorsRepository,
		private settingsService: ISettingsService
	) {}

	createProxy = async (proxyData: Partial<Proxy>, teamId: string): Promise<ProxyResponse> => {
		proxyData.teamId = teamId;
		const hasPassword = toSecretAction(proxyData.password, undefined) === "replace";
		if (!hasPassword) {
			delete proxyData.password;
		}
		if (!proxyData.username) {
			delete proxyData.username;
		}
		proxyData.passwordSet = hasPassword;
		return await this.proxiesRepository.create(proxyData);
	};

	getProxy = async (proxyId: string, teamId: string): Promise<ProxyResponse> => {
		return await this.proxiesRepository.findById(proxyId, teamId);
	};

	getProxies = async (): Promise<ProxyResponse[]> => {
		return await this.proxiesRepository.findAll();
	};

	getProxySummary = async (proxyId: string): Promise<ProxySummary | null> => {
		const proxy = await this.proxiesRepository.findByIdOrNull(proxyId);
		if (!proxy) {
			return null;
		}
		const { id, name, host, port } = proxy;
		return { id, name, host, port };
	};

	getProxiesByTeamId = async (teamId: string): Promise<ProxyResponse[]> => {
		return await this.proxiesRepository.findByTeamId(teamId);
	};

	updateProxy = async (
		proxyId: string,
		teamId: string,
		patch: Partial<Proxy> & { clearPassword?: boolean; clearUsername?: boolean }
	): Promise<ProxyResponse> => {
		// Empty/absent password and username don't delete, clearPassword / clearUsername does
		const { clearPassword, clearUsername, ...proxyPatch } = patch;
		const passwordAction = toSecretAction(proxyPatch.password, clearPassword);
		if (passwordAction === "replace") {
			proxyPatch.passwordSet = true;
		}
		if (passwordAction === "clear") {
			proxyPatch.passwordSet = false;
		}
		if (passwordAction !== "replace") {
			delete proxyPatch.password;
		}
		if (!proxyPatch.username) {
			delete proxyPatch.username;
		}
		return await this.proxiesRepository.updateById(proxyId, teamId, proxyPatch, {
			unsetPassword: passwordAction === "clear",
			unsetUsername: clearUsername === true,
		});
	};
	deleteProxy = async (proxyId: string, teamId: string): Promise<ProxyResponse> => {
		// Make sure proxy is not in use
		const monitorsUsingProxy = await this.monitorsRepository.findMonitorCountByProxyId(proxyId);
		if (monitorsUsingProxy > 0) {
			throw new AppError(proxyErrors.inUseByMonitors, {
				message: `Proxy still in use by ${monitorsUsingProxy} monitor${monitorsUsingProxy > 1 ? "s" : ""}`,
				service: SERVICE_NAME,
			});
		}

		// Make sure this is not set as a global proxy
		const settings = await this.settingsService.getDBSettings();
		if (settings.globalProxyId === proxyId) {
			throw new AppError(proxyErrors.isGlobalProxy, {
				service: SERVICE_NAME,
			});
		}
		return await this.proxiesRepository.deleteById(proxyId, teamId);
	};
}
