import jwt from "jsonwebtoken";
import type { AuthenticatedUser } from "../../src/domain/users/user.type.ts";

type TokenPayload = { id: string; teamId: string; role: string[]; email?: string };

export const createTokenUsers = (jwtSecret: string) => {
	const users = new Map<string, AuthenticatedUser>();
	return {
		repository: { findAuthenticatedUser: async (id: string) => users.get(id) ?? null } as never,
		sign: (payload: TokenPayload) => {
			users.set(payload.id, { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", ...payload } as AuthenticatedUser);
			return jwt.sign(payload, jwtSecret);
		},
	};
};
