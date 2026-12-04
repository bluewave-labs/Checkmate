import { MS_PER_MINUTE } from "@/utils/time.js";

export const JOB_TYPES = [
	"check",
	"geo-check",
	"evaluate",
	"rollup-checks",
	"cleanup-orphaned",
	"cleanup-retention",
	"telemetry",
	"connect-heartbeat",
	"connect-operation",
	"connect-backup",
	"maintenance-start",
] as const;
export type JobType = (typeof JOB_TYPES)[number];
export const LOCK_MS = MS_PER_MINUTE;
export const BACKOFF_MS = 5_000;
export const PARKED = Number.MAX_SAFE_INTEGER;

export type PendingCheck = {
	checkId: string;
	createdAt: number; // epoch ms, copied from Check.createdAt
};

// Canonical _id scheme: monitor-bound rows are `${type}:${refId}`; global rows (refId null: cleanup, telemetry) are just the type.
export const jobId = (type: JobType, refId: string | null): string => (refId === null ? type : `${type}:${refId}`);

export type Job = {
	id: string;
	type: JobType;
	refId: string | null;
	isActive: boolean;

	// Scheduling fields
	nextScheduledAt: number; // epoch ms; due when nextScheduledAt <= now
	intervalMs: number | null; // repeat period in ms; null = one time job

	// Lock fields
	lockedBy: string | null; // workerId holding the lease
	lockedUntil: number | null; // epoch ms; lease expiry => reclaimable after a crash

	// Evaluate these rows only.  These are checks that are inserted but not yet evaluated
	pendingChecks: PendingCheck[];

	// observability (replaces what getMetrics/getJobs)
	runCount: number;
	failCount: number;
	lastFinishedAt: number | null;
	lastFailReason: string | null;
};

// These are the only values to set when creating a job.  Repo owns the rest
export type JobSeed = Pick<Job, "id" | "type" | "refId" | "isActive" | "intervalMs" | "nextScheduledAt">;
