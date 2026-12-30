import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { CalendarClock, Wrench } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { Monitor } from "@/Types/Monitor";
import type { PublicMaintenanceWindow } from "@/Types/StatusPage";
import { useStatusPageTheme } from "@/Pages/StatusPage/Status/themes/StatusPageThemeProvider";
import { EDITORIAL_SECONDARY_SANS_STACK } from "@/Pages/StatusPage/Status/themes/shared/fontStacks";
import { formatDate, formatDuration } from "@/Utils/TimeUtils";

interface MaintenanceWindowsSectionProps {
	maintenanceWindows: PublicMaintenanceWindow[];
	monitors: Pick<Monitor, "id" | "name">[];
	bucketTimezone: string;
}

interface ResolvedOccurrence {
	occurrenceStart: number;
	occurrenceEnd: number;
	isActive: boolean;
	startsInMs: number | null;
}

const resolveOccurrence = (
	window: PublicMaintenanceWindow,
	nowMs: number
): ResolvedOccurrence | null => {
	const start = new Date(window.start).getTime();
	const end = new Date(window.end).getTime();
	if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
		return null;
	}
	if (typeof window.repeat !== "number" || !Number.isFinite(window.repeat)) {
		return null;
	}

	const duration = end - start;
	const isRecurring = window.repeat > 0;

	if (!isRecurring) {
		return {
			occurrenceStart: start,
			occurrenceEnd: end,
			isActive: window.isActive,
			startsInMs: !window.isActive && start > nowMs ? start - nowMs : null,
		};
	}

	if (nowMs < start) {
		return {
			occurrenceStart: start,
			occurrenceEnd: end,
			isActive: false,
			startsInMs: start - nowMs,
		};
	}

	const elapsed = nowMs - start;
	const occurrenceIndex = Math.floor(elapsed / window.repeat);
	const isCurrentlyActive = elapsed % window.repeat <= duration;

	if (isCurrentlyActive) {
		const occurrenceStart = start + occurrenceIndex * window.repeat;
		return {
			occurrenceStart,
			occurrenceEnd: occurrenceStart + duration,
			isActive: true,
			startsInMs: null,
		};
	}

	const nextStart = start + (occurrenceIndex + 1) * window.repeat;
	return {
		occurrenceStart: nextStart,
		occurrenceEnd: nextStart + duration,
		isActive: false,
		startsInMs: Math.max(0, nextStart - nowMs),
	};
};

export const MaintenanceWindowsSection = ({
	maintenanceWindows,
	monitors,
	bucketTimezone,
}: MaintenanceWindowsSectionProps) => {
	const { tokens, theme } = useStatusPageTheme();
	const { t, i18n } = useTranslation();
	const locale = i18n.resolvedLanguage ?? "en";
	const isEditorial = theme === "editorial" || tokens.cardStyle === "hairline";
	const secondaryFont = isEditorial ? EDITORIAL_SECONDARY_SANS_STACK : undefined;
	const badgeRadius = isEditorial ? 0 : "999px";

	const monitorNameById = useMemo(
		() => new Map(monitors.map((monitor) => [monitor.id, monitor.name])),
		[monitors]
	);

	const nowMs = Date.now();
	const entries = useMemo(
		() =>
			maintenanceWindows
				.map((window) => {
					const occurrence = resolveOccurrence(window, nowMs);
					if (!occurrence) return null;
					const affectedNames = window.monitorIds
						.map((id) => monitorNameById.get(id))
						.filter((name): name is string => Boolean(name));
					return { window, occurrence, affectedNames };
				})
				.filter(
					(
						entry
					): entry is {
						window: PublicMaintenanceWindow;
						occurrence: ResolvedOccurrence;
						affectedNames: string[];
					} => entry !== null
				),
		[maintenanceWindows, monitorNameById, nowMs]
	);

	if (entries.length === 0) {
		return null;
	}

	const formatOccurrenceTime = (timestampMs: number) =>
		formatDate(timestampMs, "dateTimeShort", {
			timeZone: bucketTimezone,
			locale,
			timeFormat: "24h",
		});

	return (
		<Box
			component="section"
			aria-label={t("pages.statusPages.maintenance.sectionLabel")}
			sx={{ mb: { xs: "24px", md: "28px" } }}
		>
			<Stack
				direction="row"
				alignItems="center"
				justifyContent="space-between"
				gap={1}
				sx={{ mb: "12px" }}
			>
				<Typography
					component="h2"
					sx={{
						m: 0,
						fontFamily: secondaryFont,
						fontSize: isEditorial ? 11 : 12,
						fontWeight: 700,
						textTransform: "uppercase",
						letterSpacing: isEditorial ? "0.18em" : "0.08em",
						color: tokens.textMuted,
					}}
				>
					{t("pages.statusPages.maintenance.sectionLabel")}
				</Typography>
			</Stack>

			<Stack spacing={isEditorial ? 0 : "12px"}>
				{entries.map(({ window, occurrence, affectedNames }) => {
					const description = window.description?.trim();
					return (
						<Box
							key={window.id}
							sx={
								isEditorial
									? {
											background: "transparent",
											border: 0,
											borderTop: `1px solid ${tokens.border}`,
											"&:last-of-type": {
												borderBottom: `1px solid ${tokens.border}`,
											},
											py: "20px",
											color: tokens.text,
										}
									: {
											backgroundColor: tokens.surface,
											border: `1px solid ${tokens.border}`,
											borderRadius: tokens.radius,
											p: { xs: "16px", md: "20px 24px" },
											color: tokens.text,
											boxShadow:
												theme === "minimal" ? "none" : "0 1px 2px rgba(10, 16, 32, 0.04)",
										}
							}
						>
							{/* Title + status badge header */}
							<Stack
								direction={{ xs: "column", sm: "row" }}
								alignItems={{ xs: "flex-start", sm: "center" }}
								justifyContent="space-between"
								gap={{ xs: "10px", sm: "16px" }}
							>
								<Stack
									direction="row"
									alignItems="center"
									gap="10px"
									sx={{ minWidth: 0, flex: 1 }}
								>
									<Box
										component="span"
										sx={{
											display: "inline-flex",
											alignItems: "center",
											justifyContent: "center",
											width: 28,
											height: 28,
											borderRadius: isEditorial ? 0 : "8px",
											backgroundColor: tokens.warnSoft,
											color: tokens.warn,
											flexShrink: 0,
										}}
									>
										{occurrence.isActive ? (
											<Wrench size={15} />
										) : (
											<CalendarClock size={15} />
										)}
									</Box>
									<Typography
										component="h3"
										sx={{
											m: 0,
											fontFamily: tokens.headingFontFamily,
											fontSize: isEditorial ? 19 : 15,
											fontWeight: isEditorial ? 700 : 600,
											letterSpacing: "-0.01em",
											lineHeight: 1.35,
											color: tokens.text,
											overflowWrap: "anywhere",
											minWidth: 0,
										}}
									>
										{window.name}
									</Typography>
								</Stack>

								<Box
									component="span"
									sx={{
										display: "inline-flex",
										alignItems: "center",
										fontFamily: secondaryFont,
										fontSize: isEditorial ? 10 : 11,
										fontWeight: isEditorial ? 700 : 600,
										textTransform: isEditorial ? "uppercase" : "none",
										letterSpacing: isEditorial ? "0.15em" : "0.01em",
										px: "10px",
										py: "4px",
										borderRadius: badgeRadius,
										backgroundColor: tokens.warnSoft,
										color: tokens.warn,
										whiteSpace: "nowrap",
										flexShrink: 0,
									}}
								>
									{occurrence.isActive
										? t("pages.statusPages.maintenance.inProgress")
										: t("pages.statusPages.maintenance.scheduled")}
								</Box>
							</Stack>

							{/* Description */}
							{description && (
								<Typography
									sx={{
										mt: "12px",
										mb: 0,
										fontSize: isEditorial ? 15 : 13.5,
										lineHeight: 1.6,
										color: tokens.textMuted,
										whiteSpace: "pre-line",
										overflowWrap: "anywhere",
									}}
								>
									{description}
								</Typography>
							)}

							{/* Schedule & countdown + affected monitors footer */}
							<Stack
								direction={{ xs: "column", md: "row" }}
								alignItems={{ xs: "flex-start", md: "center" }}
								justifyContent="space-between"
								gap={{ xs: "12px", md: "16px" }}
								sx={{
									mt: "16px",
									pt: "14px",
									borderTop: `1px solid ${tokens.border}`,
								}}
							>
								<Stack
									direction={{ xs: "column", sm: "row" }}
									alignItems={{ xs: "flex-start", sm: "center" }}
									flexWrap="wrap"
									columnGap="12px"
									rowGap="6px"
									sx={{ minWidth: 0 }}
								>
									<Typography
										sx={{
											fontFamily: secondaryFont,
											fontSize: 12.5,
											lineHeight: 1.4,
											color: tokens.textMuted,
										}}
									>
										{formatOccurrenceTime(occurrence.occurrenceStart)} {"\u2013"}{" "}
										{formatOccurrenceTime(occurrence.occurrenceEnd)}{" "}
										<Box
											component="span"
											sx={{ opacity: 0.78 }}
										>
											({bucketTimezone})
										</Box>
									</Typography>

									{!occurrence.isActive && occurrence.startsInMs !== null && (
										<Box
											component="span"
											sx={{
												display: "inline-flex",
												alignItems: "center",
												fontFamily: secondaryFont,
												fontSize: 11.5,
												fontWeight: 600,
												color: tokens.warn,
												px: "8px",
												py: "2px",
												borderRadius: badgeRadius,
												border: `1px solid ${tokens.border}`,
												whiteSpace: "nowrap",
											}}
										>
											{t("pages.statusPages.maintenance.startsIn", {
												duration: formatDuration(occurrence.startsInMs),
											})}
										</Box>
									)}
								</Stack>

								{affectedNames.length > 0 && (
									<Stack
										direction="row"
										flexWrap="wrap"
										gap="6px"
										sx={{
											justifyContent: { xs: "flex-start", md: "flex-end" },
											maxWidth: "100%",
										}}
									>
										{affectedNames.map((monitorName, index) => (
											<Box
												component="span"
												key={`${window.id}-monitor-${index}`}
												sx={{
													display: "inline-flex",
													alignItems: "center",
													fontFamily: secondaryFont,
													fontSize: 10.5,
													fontWeight: 600,
													letterSpacing: "0.03em",
													px: "8px",
													py: "3px",
													borderRadius: badgeRadius,
													border: `1px solid ${tokens.border}`,
													color: tokens.textMuted,
													maxWidth: "100%",
													overflowWrap: "anywhere",
												}}
											>
												{monitorName}
											</Box>
										))}
									</Stack>
								)}
							</Stack>
						</Box>
					);
				})}
			</Stack>
		</Box>
	);
};
