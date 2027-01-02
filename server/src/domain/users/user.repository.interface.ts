import type { AuthenticatedUser, User, UserResponse } from "@/domain/users/user.type.js";
export interface IUsersRepository {
	// create
	create(user: Partial<User>, imageFile?: Express.Multer.File | null): Promise<UserResponse>;
	// fetch
	findByEmail(email: string): Promise<User>;
	findByEmailOrNull(email: string): Promise<User | null>;
	findById(id: string): Promise<UserResponse>;
	findAuthenticatedUser(id: string): Promise<AuthenticatedUser | null>;
	findAll(): Promise<UserResponse[]>;
	// Returns the id only if the user exists and belongs to the team
	findIdInTeam(userId: string, teamId: string): Promise<string | null>;
	findSuperAdminIdByTeamId(teamId: string): Promise<string | null>;
	// update
	updateById(id: string, patch: Partial<User>, file?: Express.Multer.File | null): Promise<UserResponse>;
	// delete
	deleteById(id: string): Promise<User>;
	// other
	findSuperAdmin(): Promise<boolean>;
}
