export function shouldCheckUpstream(options: { enabled: boolean; intervalHours: number; lastCheckMs: number; nowMs: number }): boolean {
  if (!options.enabled) return false;
  const hours = Number.isFinite(options.intervalHours) ? Math.max(24, Math.min(720, options.intervalHours)) : 168;
  return options.nowMs - options.lastCheckMs >= hours * 60 * 60 * 1000;
}
