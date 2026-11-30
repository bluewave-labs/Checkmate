import { MS_PER_DAY, MS_PER_WEEK } from "@/utils/time.js";

export const HeartbeatActions = ["success", "fail"] as const;
export type HeartbeatAction = (typeof HeartbeatActions)[number];

export const HEARTBEAT_UP_CODE = 200;
export const HEARTBEAT_FAIL_CODE = 500;
export const HEARTBEAT_MISSED_CODE = 408;
export const HEARTBEAT_MAX_EXIT_CODE = 255;
export const HEARTBEAT_MAX_MESSAGE_LENGTH = 500;
export const HEARTBEAT_MAX_DURATION_MS = MS_PER_WEEK;
export const HEARTBEAT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/; // lowercase, digits, single inner hyphens
export const HEARTBEAT_SLUG_MAX_LENGTH = 64;

export const HEARTBEAT_DEFAULT_INTERVAL_MS = MS_PER_DAY;
export const HEARTBEAT_MIN_INTERVAL_MS = 10_000; // matches client MIN_MONITOR_INTERVAL_MS
export const HEARTBEAT_MAX_INTERVAL_MS = 31 * MS_PER_DAY;
export const HEARTBEAT_CREATE_LIMIT_PER_HOUR = 20;
