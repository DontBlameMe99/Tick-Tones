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
