import helmet from "helmet";

export const createSecurityHeaders = () =>
	helmet({
		hsts: false,
		contentSecurityPolicy: {
			useDefaults: true,
			directives: {
				upgradeInsecureRequests: null,
				"script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
				"worker-src": ["'self'", "blob:"],
				"connect-src": ["'self'", "https://basemaps.cartocdn.com", "https://*.basemaps.cartocdn.com"],
				"img-src": ["'self'", "data:", "blob:", "https://img.shields.io"],
				"object-src": ["'none'"],
				"base-uri": ["'self'"],
			},
		},
	});
