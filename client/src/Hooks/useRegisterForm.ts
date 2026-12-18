import { registerSchema, type RegisterFormData } from "@/Validation/register";

export const useRegisterForm = () => {
	const defaults: RegisterFormData = {
		firstName: "",
		lastName: "",
		email: "",
		password: "",
		confirm: "",
		setupToken: "",
	};

	return {
		schema: registerSchema,
		defaults,
	};
};
