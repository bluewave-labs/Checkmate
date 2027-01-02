import type { ApiKey } from "@/domain/api-keys/api-key.type.js";
import type { AuthenticatedUser } from "@/domain/users/user.type.js";
import type { AuthInfo as McpAuthInfo } from "@modelcontextprotocol/server";

declare global {
	namespace Express {
		interface Request {
			file?: Multer.File;
			user?: AuthenticatedUser | undefined;
			apiKey?: ApiKey;
			auth?: McpAuthInfo;
			resource?: unknown;
		}
	}
}
