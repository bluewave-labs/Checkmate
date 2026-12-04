import { IJobScheduler } from "@/worker/worker.interface.js";
import { IJobsRepository } from "@/domain/jobs/job.repository.interface.js";
import { IMonitorsRepository } from "@/domain/monitors/monitor.repository.interface.js";
import { Monitor, MonitorScheduleFields, supportsGeoCheck } from "@/domain/monitors/monitor.type.js";
import { type Job, type JobSeed, type JobType, jobId } from "@/domain/jobs/job.type.js";
import { IQueueWorkersRepository } from "@/domain/queue-workers/queue-worker.repository.interface.js";
import { WorkerJobsPagination, WorkerJobSummary, WorkerMetrics } from "@/worker/worker.interface.js";
import { WORKER_STALE_MS } from "@/domain/queue-workers/queue-worker.model.js";
import { QueueMode } from "@/domain/app-settings/app-settings.type.js";
import { ILogger } from "@/utils/logger/logger.js";
import { ROLLUP_JOB_INTERVAL_MS } from "@/domain/check-rollups/check-rollup.type.js";
import { MS_PER_MINUTE, MS_PER_HOUR, MS_PER_DAY } from "@/utils/time.js";

export const POLL_MS = 250; // base poll interval while a loop is actively claiming work
const SERVICE_NAME = "JobScheduler";
const HEARTBEAT_MS = WORKER_STALE_MS / 3; // Worker can miss two beats without being considered stale
const CLEANUP_INTERVAL_MS = MS_PER_DAY;
const TELEMETRY_INTERVAL_MS = MS_PER_DAY;
const TELEMETRY_FIRST_RUN_JITTER_MS = MS_PER_HOUR;
const CONNECT_HEARTBEAT_INTERVAL_MS = MS_PER_MINUTE;
const MAINTENANCE_START_INTERVAL_MS = 1000; // start notifications go out within about a second of the scheduled time

export class JobScheduler implements IJobScheduler {
	static SERVICE_NAME = SERVICE_NAME;
	protected logger: ILogger;
	constructor(
		protected jobsRepository: IJobsRepository,
		protected queueWorkersRepository: IQueueWorkersRepository,
		protected monitorsRepository: IMonitorsRepository,
		protected queueMode: QueueMode,
		logger: ILogger,
		protected readonly workerId: string, // same id MongoJobsRepository stamps into lockedBy
		protected telemetryEnabled: boolean
	) {
		this.logger = logger.child({ service: SERVICE_NAME });
	}

	private heartbeatInFlight: Promise<void> = Promise.resolve();

	protected processesJobs = false; // scheduler-only by default; DBQueueWorker flips this on when it runs job loops
	protected stopped = false;
	protected draining = false;
	protected ticking: Partial<Record<JobType, boolean>> = {}; // Whether a loop is mid tick
	protected tickFns = new Map<JobType, () => void>(); // Store tick fns so we can run them immediately on wake
	protected timers = new Map<JobType | "heartbeat", NodeJS.Timeout>();
	protected afterHeartbeat: (() => Promise<void>) | null = null;

	// Per job type poll intervals.  These back off on idle and reset on work or wake()
	protected pollMs: Record<JobType, number> = {
		check: POLL_MS,
		"geo-check": POLL_MS,
		evaluate: POLL_MS,
		"rollup-checks": POLL_MS,
		"cleanup-orphaned": POLL_MS,
		"cleanup-retention": POLL_MS,
		telemetry: POLL_MS,
		"connect-heartbeat": POLL_MS,
		"connect-operation": POLL_MS,
		"connect-backup": POLL_MS,
		"maintenance-start": POLL_MS,
	};

	// Figures out when a job should first be run
	private initialRunScheduledAt = (monitor: MonitorScheduleFields, now: number, immediate: boolean): number => {
		if (monitor.type === "heartbeat") return now + monitor.interval;
		return immediate ? now : now + Math.floor(Math.random() * monitor.interval);
	};

	// Helpers, builds job seeds. immediate=true runs on the next tick; otherwise jitter spreads the herd.
	protected toCheckJob = (monitor: MonitorScheduleFields, now: number, immediate = false): JobSeed => ({
		id: jobId("check", monitor.id),
		type: "check",
		refId: monitor.id,
		isActive: monitor.isActive,
		nextScheduledAt: this.initialRunScheduledAt(monitor, now, immediate),
		intervalMs: monitor.interval,
	});

	protected toGeoCheckJob = (monitor: MonitorScheduleFields, now: number, immediate = false): JobSeed => ({
		...this.toCheckJob(monitor, now, immediate),
		id: jobId("geo-check", monitor.id),
		type: "geo-check",
		intervalMs: monitor.geoCheckInterval!,
	});

	protected toCleanupJob = (type: "cleanup-orphaned" | "cleanup-retention", now: number): JobSeed => ({
		id: jobId(type, null),
		type,
		refId: null,
		isActive: true,
		nextScheduledAt: now,
		intervalMs: CLEANUP_INTERVAL_MS,
	});

	protected toTelemetryJob = (now: number): JobSeed => ({
		id: jobId("telemetry", null),
		type: "telemetry",
		refId: null,
		isActive: true,
		nextScheduledAt: now + Math.floor(Math.random() * TELEMETRY_FIRST_RUN_JITTER_MS), // Avoid herd after a release
		intervalMs: TELEMETRY_INTERVAL_MS,
	});

	protected toConnectHeartbeatJob = (now: number): JobSeed => ({
		id: jobId("connect-heartbeat", null),
		type: "connect-heartbeat",
		refId: null,
		isActive: true,
		nextScheduledAt: now,
		intervalMs: CONNECT_HEARTBEAT_INTERVAL_MS,
	});

	protected toGlobalOneShotJob = (type: JobType, now: number): JobSeed => ({
		id: jobId(type, null),
		type,
		refId: null,
		isActive: true,
		nextScheduledAt: now,
		intervalMs: null,
	});

	protected toGlobalRecurringJob = (type: JobType, intervalMs: number, nextScheduledAt: number): JobSeed => ({
		id: jobId(type, null),
		type,
		refId: null,
		isActive: true,
		nextScheduledAt,
		intervalMs,
	});

	private toSummary = (job: Job): WorkerJobSummary => ({
		monitorId: job.refId ?? job.id,
		monitorType: job.type,
		monitorInterval: job.intervalMs,
		monitorActive: job.isActive,
		lockedBy: job.lockedBy,
		lockedUntil: job.lockedUntil,
		nextScheduledAt: job.nextScheduledAt,
		runCount: job.runCount,
		failCount: job.failCount,
		failReason: job.lastFailReason,
		lastFinishedAt: job.lastFinishedAt,
	});
	wake = (type: JobType) => {
		this.pollMs[type] = POLL_MS;
		if (this.stopped || this.ticking[type]) return; // If it's not running or mid tick, do nothing
		const tick = this.tickFns.get(type);
		if (!tick) return; // Try to get a handle on the tick fn, if we can't we're done
		const pending = this.timers.get(type);
		if (pending) clearTimeout(pending); // Clear out scheduled tick if any
		this.timers.set(type, setTimeout(tick, 0)); // Set immediate tick
	};

	addJob = async (_monitorId: string, monitor: Monitor) => {
		const now = Date.now();
		await this.jobsRepository.upsertJob(this.toCheckJob(monitor, now, true));
		if (monitor.type !== "heartbeat") this.wake("check");
		if (supportsGeoCheck(monitor.type) && monitor.geoCheckEnabled) {
			await this.jobsRepository.upsertJob(this.toGeoCheckJob(monitor, now, true));
			this.wake("geo-check");
		}
	};

	addGlobalJob = async (type: JobType): Promise<void> => {
		await this.jobsRepository.upsertJobAndSchedule(this.toGlobalOneShotJob(type, Date.now()));
		this.wake(type);
	};

	addRecurringGlobalJob = async (type: JobType, intervalMs: number): Promise<void> => {
		await this.jobsRepository.upsertJob(this.toGlobalRecurringJob(type, intervalMs, Date.now()));
		this.wake(type);
	};

	deleteJob = async (monitor: Monitor) => {
		await this.jobsRepository.deleteById(monitor.id);
	};

	deleteRecurringGlobalJob = async (type: JobType): Promise<void> => {
		await this.jobsRepository.deleteGlobalJob(type);
	};

	pauseJob = async (monitor: Monitor) => {
		await this.jobsRepository.setActiveById(monitor.id, false);
	};

	resumeJob = async (monitor: Monitor) => {
		if (monitor.type === "heartbeat") {
			await this.jobsRepository.rescheduleOverdueChecks([monitor.id], Date.now());
			await this.jobsRepository.setActiveById(monitor.id, true);
			return;
		}
		await this.jobsRepository.setActiveById(monitor.id, true); // a paused job's nextScheduledAt is now in the past, so it's due immediately
		this.wake("check");
		if (supportsGeoCheck(monitor.type) && monitor.geoCheckEnabled) this.wake("geo-check");
	};

	updateJob = async (monitor: Monitor) => {
		if (monitor.type === "heartbeat") {
			await this.jobsRepository.updateHeartbeatScheduleById(monitor.id, monitor.interval);
		} else {
			await this.jobsRepository.updateScheduleById(monitor.id, "check", monitor.interval);
		}
		if (supportsGeoCheck(monitor.type) && monitor.geoCheckEnabled) {
			await this.jobsRepository.upsertJob(this.toGeoCheckJob(monitor, Date.now(), true)); // a newly enabled geo check should run right away
			this.wake("geo-check");
		} else {
			await this.jobsRepository.deleteByIdAndType(monitor.id, "geo-check");
		}
	};

	updateRecurringGlobalJob = async (type: JobType, intervalMs: number, nextScheduledAt: number): Promise<void> => {
		await this.jobsRepository.upsertJobAndSchedule(this.toGlobalRecurringJob(type, intervalMs, nextScheduledAt));
		this.wake(type);
	};

	isGlobalJobRunning = async (type: JobType): Promise<boolean> => {
		const job = await this.jobsRepository.findGlobalJob(type);
		return job !== null && job.lockedUntil !== null && job.lockedUntil > Date.now();
	};

	getMetrics = async (): Promise<WorkerMetrics> => {
		const now = Date.now();
		const [rows, recent, dueBacklog] = await Promise.all([
			this.jobsRepository.findAll(),
			this.queueWorkersRepository.findRecent(WORKER_STALE_MS),
			this.jobsRepository.countDueBacklog(now),
		]);
		const workers = recent.filter((worker) => worker.processesJobs);
		return rows.reduce<WorkerMetrics>(
			(acc, job) => {
				acc.jobs++;
				acc.totalRuns += job.runCount;
				acc.totalFailures += job.failCount;
				if (job.lockedBy !== null && job.lockedUntil !== null && job.lockedUntil > now) acc.activeJobs++;
				if (job.failCount > 0) {
					acc.failingJobs++;
					acc.jobsWithFailures.push({
						monitorId: job.refId ?? job.id,
						monitorUrl: null,
						monitorType: job.type,
						failedAt: job.lastFinishedAt,
						failCount: job.failCount,
						failReason: job.lastFailReason,
					});
				}
				return acc;
			},
			{
				jobs: 0,
				activeJobs: 0,
				failingJobs: 0,
				jobsWithFailures: [],
				totalRuns: 0,
				totalFailures: 0,
				dueBacklog,
				workers,
			}
		);
	};

	getJobs = async (pagination: WorkerJobsPagination) => {
		const { jobs, count } = await this.jobsRepository.findPage(pagination);
		return { jobs: jobs.map(this.toSummary), count };
	};

	flushQueues = async () => {
		await this.shutdown();
		return { success: true };
	};

	// init is the scheduler's startup: register in the registry + (if primary) seed the queue.
	// Subclasses override to ALSO start processing, calling super.init() first.
	// Declared as a prototype method (not an arrow field) so subclasses can reach it via super.init().
	async init(): Promise<boolean> {
		this.stopped = false;
		await this.heartbeat();
		this.timers.set("heartbeat", setInterval(this.heartbeat, HEARTBEAT_MS));
		if (this.queueMode === "primary") {
			await this.reconcile();
		}
		return true;
	}

	// Seed queue
	reconcile = async () => {
		const now = Date.now();
		const monitors = await this.monitorsRepository.findAllForScheduling();
		const heartbeatIds: string[] = [];
		for (const monitor of monitors) {
			await this.jobsRepository.upsertJob(this.toCheckJob(monitor, now));
			if (monitor.type === "heartbeat") heartbeatIds.push(monitor.id);
			if (supportsGeoCheck(monitor.type) && monitor.geoCheckEnabled) {
				await this.jobsRepository.upsertJob(this.toGeoCheckJob(monitor, now));
			}
		}

		await this.jobsRepository.rescheduleOverdueChecks(heartbeatIds, now);

		// Both cleanup jobs run immediately on every startup, then once a day
		await this.jobsRepository.upsertJobAndSchedule(this.toCleanupJob("cleanup-orphaned", now));
		await this.jobsRepository.upsertJobAndSchedule(this.toCleanupJob("cleanup-retention", now));

		// Rollup job
		await this.jobsRepository.upsertJobAndSchedule(this.toGlobalRecurringJob("rollup-checks", ROLLUP_JOB_INTERVAL_MS, now));

		if (this.telemetryEnabled) {
			await this.jobsRepository.upsertJob(this.toTelemetryJob(now));
			this.logger.info("Anonymous telemetry enabled, set TELEMETRY_ENABLED=false to disable");
		} else {
			await this.jobsRepository.deleteGlobalJob("telemetry");
		}
		await this.jobsRepository.upsertJob(this.toConnectHeartbeatJob(now));
		await this.jobsRepository.upsertJob(this.toGlobalRecurringJob("maintenance-start", MAINTENANCE_START_INTERVAL_MS, now));
	};

	// Register worker
	protected heartbeat = async () => {
		try {
			if (this.stopped) return; // Don't re-register if shutting down
			this.heartbeatInFlight = this.queueWorkersRepository.upsert(this.workerId, this.queueMode, this.processesJobs).catch((error: unknown) => {
				this.logger.warn({ err: error }, "Heartbeat failed");
			});
			await this.heartbeatInFlight;
			if (this.afterHeartbeat) await this.afterHeartbeat();
		} catch (error: unknown) {
			this.logger.warn({ err: error }, "Heartbeat failed");
		}
	};

	drain = async () => {
		this.stopped = true;
		this.draining = true;
	};

	shutdown = async () => {
		this.stopped = true;
		// Stop all timers
		for (const timer of this.timers.values()) {
			clearTimeout(timer);
		}
		this.timers.clear(); // Clear the map out
		await this.heartbeatInFlight; // Wait for in flight jobs
		//  Remove workers from registry
		await this.queueWorkersRepository.deleteById(this.workerId);
	};
}
