import { Schema, model, type Types } from "mongoose";
import { MonitorTypes } from "@/domain/monitors/monitor.type.js";
import { GeoContinents } from "@/domain/geo-checks/geo-check.type.js";
import type {
	CheckRollup,
	CheckRollupGeo,
	CheckRollupGeoContinent,
	CheckRollupChangeSeconds,
	CheckRollupHardware,
	CheckRollupHardwareDisk,
	CheckRollupHardwareInterface,
	CheckRollupHardwareRaid,
	CheckRollupPageSpeed,
	CheckRollupDockerContainer,
	CheckRollupDocker,
	CheckRollupSumCount,
	CheckRollupUptime,
} from "@/domain/check-rollups/check-rollup.type.js";
type CheckRollupDocumentBase = Omit<CheckRollup, "id" | "monitorId" | "teamId" | "bucketStart" | "updatedAt"> & {
	monitorId: Types.ObjectId;
	teamId: Types.ObjectId;
	bucketStart: Date;
	updatedAt: Date;
};

interface CheckRollupDocument extends CheckRollupDocumentBase {
	_id: Types.ObjectId;
}

const uptimeSchema = new Schema<CheckRollupUptime>(
	{
		dnsSum: { type: Number, default: 0 },
		tcpSum: { type: Number, default: 0 },
		tlsSum: { type: Number, default: 0 },
		requestSum: { type: Number, default: 0 },
		firstByteSum: { type: Number, default: 0 },
		downloadSum: { type: Number, default: 0 },
	},
	{ _id: false }
);

const geoContinentSchema = new Schema<CheckRollupGeoContinent>(
	{
		continent: { type: String, enum: GeoContinents, required: true },
		totalChecks: { type: Number, default: 0 },
		upChecks: { type: Number, default: 0 },
		responseTimeSum: { type: Number, default: 0 },
		responseTimeCount: { type: Number, default: 0 },
	},
	{ _id: false }
);

const geoSchema = new Schema<CheckRollupGeo>(
	{
		continents: { type: [geoContinentSchema], default: [] },
	},
	{ _id: false }
);

const sumCountSchema = new Schema<CheckRollupSumCount>(
	{
		sum: { type: Number, default: 0 },
		count: { type: Number, default: 0 },
	},
	{ _id: false }
);

const changeSecondsSchema = new Schema<CheckRollupChangeSeconds>(
	{
		change: { type: Number, default: 0 },
		seconds: { type: Number, default: 0 },
	},
	{ _id: false }
);

const hardwareDiskSchema = new Schema<CheckRollupHardwareDisk>(
	{
		device: { type: String, required: true },
		mountpoint: { type: String, required: true },
		usedBytes: { type: sumCountSchema, required: true },
		freeBytes: { type: sumCountSchema, required: true },
		usage: { type: sumCountSchema, required: true },
		usedInodes: { type: sumCountSchema, required: true },
		freeInodes: { type: sumCountSchema, required: true },
		inodesUsage: { type: sumCountSchema, required: true },
		readBytes: { type: changeSecondsSchema, required: true },
		writeBytes: { type: changeSecondsSchema, required: true },
		readTime: { type: changeSecondsSchema, required: true },
		writeTime: { type: changeSecondsSchema, required: true },
	},
	{ _id: false }
);

const hardwareInterfaceSchema = new Schema<CheckRollupHardwareInterface>(
	{
		name: { type: String, required: true },
		bytesSent: { type: changeSecondsSchema, required: true },
		bytesRecv: { type: changeSecondsSchema, required: true },
		packetsSent: { type: changeSecondsSchema, required: true },
		packetsRecv: { type: changeSecondsSchema, required: true },
		errIn: { type: changeSecondsSchema, required: true },
		errOut: { type: changeSecondsSchema, required: true },
		dropIn: { type: changeSecondsSchema, required: true },
		dropOut: { type: changeSecondsSchema, required: true },
		fifoIn: { type: changeSecondsSchema, required: true },
		fifoOut: { type: changeSecondsSchema, required: true },
	},
	{ _id: false }
);

const hardwareRaidSchema = new Schema<CheckRollupHardwareRaid>(
	{
		device: { type: String, required: true },
		states: { type: [String], default: [] },
		syncActions: { type: [String], default: [] },
		maxDegradedDisks: { type: Number, default: null },
	},
	{ _id: false }
);

const hardwareSchema = new Schema<CheckRollupHardware>(
	{
		cpuUsage: { type: sumCountSchema, required: true },
		cpuCurrentFrequency: { type: sumCountSchema, required: true },
		memoryUsedBytes: { type: sumCountSchema, required: true },
		memoryAvailableBytes: { type: sumCountSchema, required: true },
		memoryUsage: { type: sumCountSchema, required: true },
		temperature: { type: [sumCountSchema], default: [] },
		disks: { type: [hardwareDiskSchema], default: undefined },
		interfaces: { type: [hardwareInterfaceSchema], default: undefined },
		raid: { type: [hardwareRaidSchema], default: undefined },
	},
	{ _id: false }
);

const pageSpeedSchema = new Schema<CheckRollupPageSpeed>(
	{
		performance: { type: sumCountSchema, required: true },
		accessibility: { type: sumCountSchema, required: true },
		bestPractices: { type: sumCountSchema, required: true },
		seo: { type: sumCountSchema, required: true },
	},
	{ _id: false }
);

const dockerContainerSchema = new Schema<CheckRollupDockerContainer>(
	{
		name: { type: String, required: true },
		cpuPct: { type: sumCountSchema, required: true },
		memoryUsedBytes: { type: sumCountSchema, required: true },
		memoryPct: { type: sumCountSchema, required: true },
		minRestartCount: { type: Number, default: null },
		maxRestartCount: { type: Number, default: null },
	},
	{ _id: false }
);

const dockerSchema = new Schema<CheckRollupDocker>(
	{
		running: { type: sumCountSchema, required: true },
		total: { type: sumCountSchema, required: true },
		unhealthy: { type: sumCountSchema, required: true },
		containers: { type: [dockerContainerSchema], default: undefined },
	},
	{ _id: false }
);

const CheckRollupSchema = new Schema<CheckRollupDocument>({
	monitorId: { type: Schema.Types.ObjectId, ref: "Monitor", required: true, immutable: true },
	teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, immutable: true },
	type: { type: String, enum: MonitorTypes, required: true },
	bucketStart: { type: Date, required: true, immutable: true },
	totalChecks: { type: Number, default: 0 },
	upChecks: { type: Number, default: 0 },
	downChecks: { type: Number, default: 0 },
	degradedChecks: { type: Number, default: 0 },
	responseTimeSum: { type: Number, default: 0 },
	responseTimeCount: { type: Number, default: 0 },
	upResponseTimeSum: { type: Number, default: 0 },
	upResponseTimeCount: { type: Number, default: 0 },
	downResponseTimeSum: { type: Number, default: 0 },
	downResponseTimeCount: { type: Number, default: 0 },
	uptime: { type: uptimeSchema, default: undefined },
	geo: { type: geoSchema, default: undefined },
	hardware: { type: hardwareSchema, default: undefined },
	pagespeed: { type: pageSpeedSchema, default: undefined },
	docker: { type: dockerSchema, default: undefined },
	updatedAt: { type: Date, required: true },
});

CheckRollupSchema.index({ monitorId: 1, bucketStart: 1 }, { unique: true });
CheckRollupSchema.index({ teamId: 1, bucketStart: 1 });
CheckRollupSchema.index({ bucketStart: 1 });

const CheckRollupModel = model<CheckRollupDocument>("CheckRollup", CheckRollupSchema);

export type { CheckRollupDocument };
export { CheckRollupModel };
export default CheckRollupModel;
