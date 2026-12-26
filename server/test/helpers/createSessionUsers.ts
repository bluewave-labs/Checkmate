import jwt from "jsonwebtoken";
import type { SessionUser } from "../../src/domain/users/user.type.ts";

type SessionPayload = { id: string; teamId: string; role: string[]; email?: string };

export const createSessionUsers = (jwtSecret: string) => {
	const users = new Map<string, SessionUser>();
	return {
		repository: { findSessionUser: async (id: string) => users.get(id) ?? null } as never,
		sign: (payload: SessionPayload) => {
			users.set(payload.id, { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", ...payload } as SessionUser);
			return jwt.sign(payload, jwtSecret);
		},
	};
};
