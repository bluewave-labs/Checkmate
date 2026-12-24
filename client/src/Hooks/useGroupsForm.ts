import { useMemo } from "react";
import { groupSchema, type GroupFormData } from "@/Validation/group";
import type { Group } from "@/Types/Group";

interface UseGroupsFormOptions {
	data?: Group | null;
}

export const useGroupsForm = ({ data }: UseGroupsFormOptions) => {
	return useMemo(() => {
		const defaults: GroupFormData = {
			name: data?.name ?? "",
		};

		return { schema: groupSchema, defaults };
	}, [data]);
};
