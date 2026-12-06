import fs from "node:fs";
import path from "node:path";
import handlebars from "handlebars";
import mjml2html from "mjml";
import nodemailer from "nodemailer";
import { EmailService } from "../dist/service/emailService.js";

const contexts = {
	welcomeEmailTemplate: {
		name: "Ada Example",
	},
	employeeActivationTemplate: {
		name: "Ada Example",
		link: "https://checkmate.example/activate?token=sample",
	},
	passwordResetTemplate: {
		name: "Ada Example",
		email: "ada@example.com",
		url: "https://checkmate.example/reset-password?token=sample",
	},
	testEmailTemplate: {},
	unifiedNotificationTemplate: {
		headerColor: "#b42318",
		title: "Monitor down",
		summary: "A monitor used by the template smoke test changed status.",
		monitorName: "Example API",
		monitorUrl: "https://example.com/health",
		monitorType: "HTTP",
		monitorStatus: "down",
		thresholds: [
			{
				metric: "Response time",
				formattedValue: "2,000 ms",
				threshold: "1,000",
				unit: " ms",
			},
		],
		details: ["Status code: 503"],
		incidentUrl: "https://checkmate.example/incidents/sample",
	},
};

const errors = [];
const logger = {
	child() {
		return {
			error(...args) {
				errors.push(args);
			},
			warn() {},
		};
	},
};

const settingsService = {
	getDBSettings: async () => {
		throw new Error("The template smoke test must not send email or load settings");
	},
};

const emailService = new EmailService(
	settingsService,
	fs,
	path,
	handlebars.compile,
	mjml2html,
	nodemailer,
	logger
);

for (const [template, context] of Object.entries(contexts)) {
	const html = await emailService.buildEmail(template, context);
	if (!html || !html.trim()) {
		throw new Error(`${template} rendered an empty response${errors.length ? `: ${JSON.stringify(errors)}` : ""}`);
	}
	if (html.includes("{{")) {
		throw new Error(`${template} still contains an unresolved Handlebars expression`);
	}
	console.log(`Rendered ${template} from dist/templates`);
}

console.log(`Email template smoke test passed for ${Object.keys(contexts).length} templates.`);
