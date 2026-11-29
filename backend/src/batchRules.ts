/**
 * Batch rules a person can set: how long the seeds soak in stage 1.
 *
 * The soak stage's recipe length (plant_stages.duration_hours, 8 h for
 * sunflower) is the minimum. The chosen soak length is stored the same way
 * every stage extension is: batches.stage_extended_hours = soak - recipe,
 * so the dashboard, the overdue reminder and the program grid all read it
 * without a schema change.
 */

export const SOAK_STAGE_KEY = 'soak';
export const SOAK_MIN_HOURS = 8;
export const SOAK_MAX_HOURS = 24;

export const BLACKOUT_STAGE_KEY = 'blackout';
export const BLACKOUT_MIN_HOURS = 8;
export const BLACKOUT_MAX_HOURS = 72;

/** A soak length in hours, or null when it is missing, not a number, or outside 8 to 24. */
export function parseSoakHours(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < SOAK_MIN_HOURS || n > SOAK_MAX_HOURS) return null;
  // keep to the half hour: the stage timer and reminders are hour-grained
  return Math.round(n * 2) / 2;
}

/** The stage_extended_hours that makes the soak stage last `soakHours`. Never negative. */
export function soakExtensionHours(soakHours: number, recipeDurationHours: number): number {
  return Math.max(0, soakHours - recipeDurationHours);
}

/** A blackout length in hours, or null when missing, not a number, or outside 8 to 72. */
export function parseBlackoutHours(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < BLACKOUT_MIN_HOURS || n > BLACKOUT_MAX_HOURS) return null;
  return Math.round(n * 2) / 2;
}

/** Signed stage_extended_hours delta so recipeDurationHours + delta === blackoutHours. */
export function blackoutExtensionHours(blackoutHours: number, recipeDurationHours: number): number {
  return blackoutHours - recipeDurationHours;
}
