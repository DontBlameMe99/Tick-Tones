export const DEFAULT_SETTINGS = {
  tickSoundEnabled: true,
  tickSound: 'Task_Completed',
  tickSounds: [] as string[],
  tickSoundVolume: 0.6,
  untickSoundEnabled: false,
  untickSound: 'Task_Completed',
  untickSounds: [] as string[],
  untickSoundVolume: 0.6,
  useRandomTickSound: false,
  useRandomUntickSound: false,
}

export type TickTonesSettings = typeof DEFAULT_SETTINGS
function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function asSoundList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((s): s is string => typeof s === 'string' && s.length > 0))]
}

export function sanitizeVolume(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback
}

// Persisted data is untrusted: hand-edited, stale, or corrupt data.json must still
// produce a TickTonesSettings with the exact declared shape and fresh arrays.
export function normalizeSettings(input: unknown): TickTonesSettings {
  const src: Partial<Record<keyof TickTonesSettings, unknown>> =
    typeof input === 'object' && input !== null
      ? (input as Partial<Record<keyof TickTonesSettings, unknown>>)
      : {}
  return {
    tickSoundEnabled: asBoolean(src.tickSoundEnabled, DEFAULT_SETTINGS.tickSoundEnabled),
    tickSound: asString(src.tickSound, DEFAULT_SETTINGS.tickSound),
    tickSounds: asSoundList(src.tickSounds),
    tickSoundVolume: sanitizeVolume(src.tickSoundVolume, DEFAULT_SETTINGS.tickSoundVolume),
    untickSoundEnabled: asBoolean(src.untickSoundEnabled, DEFAULT_SETTINGS.untickSoundEnabled),
    untickSound: asString(src.untickSound, DEFAULT_SETTINGS.untickSound),
    untickSounds: asSoundList(src.untickSounds),
    untickSoundVolume: sanitizeVolume(src.untickSoundVolume, DEFAULT_SETTINGS.untickSoundVolume),
    useRandomTickSound: asBoolean(src.useRandomTickSound, DEFAULT_SETTINGS.useRandomTickSound),
    useRandomUntickSound: asBoolean(
      src.useRandomUntickSound,
      DEFAULT_SETTINGS.useRandomUntickSound
    ),
  }
}
