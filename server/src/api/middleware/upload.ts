import multer, { type Multer } from "multer";
import { AppError } from "@/utils/AppError.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import { ImageMimeTypes, MAX_IMAGE_SIZE_BYTES, type UploadField } from "@/types/upload.js";

const SERVICE_NAME = "uploadMiddleware";

type FormLimits = {
	fields: number;
	fieldSize: number;
	fieldNestingDepth: number;
	fieldArrayIndexLimit: number;
};

const FIELD_NAME_SIZE_BYTES = 100;

const FORM_LIMITS: Record<UploadField, FormLimits> = {
	profileImage: { fields: 20, fieldSize: 4 * 1024, fieldNestingDepth: 2, fieldArrayIndexLimit: 10 },
	logo: { fields: 5000, fieldSize: 512 * 1024, fieldNestingDepth: 1, fieldArrayIndexLimit: 5000 },
};

const buildLimits = (formLimits: FormLimits) => ({
	...formLimits,
	fieldNameSize: FIELD_NAME_SIZE_BYTES,
	fileSize: MAX_IMAGE_SIZE_BYTES,
	files: 1,
	parts: formLimits.fields + 1,
});

const createImageUpload = (formLimits: FormLimits) =>
	multer({
		limits: buildLimits(formLimits),
		fileFilter: (_req, file, cb) => {
			if (!(ImageMimeTypes as readonly string[]).includes(file.mimetype)) {
				cb(
					new AppError(middlewareErrors.unsupportedFileType, {
						message: "File must be a valid image (jpeg, jpg, or png)",
						service: SERVICE_NAME,
					})
				);
				return;
			}
			cb(null, true);
		},
	});

const imageUploads: Record<UploadField, Multer> = {
	profileImage: createImageUpload(FORM_LIMITS.profileImage),
	logo: createImageUpload(FORM_LIMITS.logo),
};

export const imageUpload = (field: UploadField) => imageUploads[field].single(field);
