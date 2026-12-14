import { Howl } from 'howler'
import { type App, Notice } from 'obsidian'
import { SoundLoader } from './soundLoader'
import { sanitizeVolume, type TickTonesSettings } from './types'

export class SoundManager {
  soundCache: Record<string, Howl> = Object.create(null)
  private loadedSounds: Record<string, string> = Object.create(null)
  private soundNames: string[] = []
  private pendingSounds = new Map<string, Promise<Howl | null>>()
  private loadGeneration = 0
  private soundLoader: SoundLoader

  constructor(
    app: App,
    private settings: TickTonesSettings,
    pluginDir: string
  ) {
    this.soundLoader = new SoundLoader(app, pluginDir)
  }

  async init(): Promise<void> {
    const generation = this.loadGeneration
    const loaded = await this.soundLoader.loadSounds()
    if (generation !== this.loadGeneration) return
    this.installSounds(loaded)
    this.disposeCache()
    this.warmConfiguredSounds()
  }

  private installSounds(loaded: Record<string, string>): void {
    this.loadedSounds = Object.assign(Object.create(null), loaded)
    this.soundNames = Object.keys(this.loadedSounds)
  }

  playSound(sound: string, volume: number): Promise<void> {
    if (this.soundNames.length === 0) {
      console.warn('No sounds found.  Aborting.')
      return Promise.resolve()
    }
    const soundPath = Object.hasOwn(this.loadedSounds, sound) ? this.loadedSounds[sound] : undefined
    if (!soundPath) {
      console.error(`Sound "${sound}" not found.`)
      return Promise.resolve()
    }
    const cleanVolume = sanitizeVolume(volume, 1)
    const cached = this.soundCache[sound]
    if (cached) {
      cached.volume(cleanVolume)
      cached.play()
      return Promise.resolve()
    }
    return this.ensureHowl(sound, soundPath).then((howl) => {
      if (howl) {
        howl.volume(cleanVolume)
        howl.play()
      }
    })
  }

  private ensureHowl(sound: string, soundPath: string): Promise<Howl | null> {
    const cached = this.soundCache[sound]
    if (cached) return Promise.resolve(cached)

    let pending = this.pendingSounds.get(sound)
    if (pending) return pending

    const generation = this.loadGeneration
    pending = this.soundLoader
      .loadSoundData(soundPath)
      .then((soundData) => {
        if (generation !== this.loadGeneration) return null
        this.pendingSounds.delete(sound)
        const howl = new Howl({ src: [soundData], preload: true })
        this.soundCache[sound] = howl
        return howl
      })
      .catch((err) => {
        if (generation !== this.loadGeneration) return null
        this.pendingSounds.delete(sound)
        console.error(`Failed to load sound "${sound}".`, err)
        return null
      })
    this.pendingSounds.set(sound, pending)
    return pending
  }

  private warmConfiguredSounds(): void {
    const configured = new Set<string>()
    if (this.settings.tickSoundEnabled) {
      if (this.settings.useRandomTickSound) {
        for (const name of this.playableSounds(this.settings.tickSounds)) configured.add(name)
      } else if (Object.hasOwn(this.loadedSounds, this.settings.tickSound)) {
        configured.add(this.settings.tickSound)
      }
    }
    if (this.settings.untickSoundEnabled) {
      if (this.settings.useRandomUntickSound) {
        for (const name of this.playableSounds(this.settings.untickSounds)) configured.add(name)
      } else if (Object.hasOwn(this.loadedSounds, this.settings.untickSound)) {
        configured.add(this.settings.untickSound)
      }
    }
    for (const name of configured) {
      void this.ensureHowl(name, this.loadedSounds[name])
    }
  }

  getRandomSound(sounds: string[]): string | null {
    if (sounds.length === 0) {
      new Notice(
        'No random sound available, please check your settings and select sound(s).',
        10 * 1000
      )
      console.warn('No random sound available, playing nothing.')
      return null
    }
    return sounds[Math.floor(Math.random() * sounds.length)]
  }

  // Settings may name sounds whose files were deleted after selection.
  // Random playback must only ever pick a sound that is actually loaded.
  private playableSounds(sounds: string[]): string[] {
    return sounds.filter((sound) => Object.hasOwn(this.loadedSounds, sound))
  }

  private playFor(kind: 'tick' | 'untick'): Promise<void> {
    const s = this.settings
    const cap = kind === 'tick' ? 'Tick' : 'Untick'
    if (!s[`${kind}SoundEnabled`]) return Promise.resolve()
    if (this.soundNames.length === 0) return Promise.resolve()
    const volume = s[`${kind}SoundVolume`]
    if (!s[`useRandom${cap}Sound`]) {
      return this.playSound(s[`${kind}Sound`], volume)
    }
    const randomSound = this.getRandomSound(this.playableSounds(s[`${kind}Sounds`]))
    if (!randomSound) return Promise.resolve()
    return this.playSound(randomSound, volume)
  }

  public playTickSound(): Promise<void> {
    return this.playFor('tick')
  }

  public playUntickSound(): Promise<void> {
    return this.playFor('untick')
  }

  public getSounds(): string[] {
    return this.soundNames
  }

  private disposeCache(): void {
    this.loadGeneration++
    this.pendingSounds.clear()
    for (const howl of Object.values(this.soundCache)) {
      howl.unload()
    }
    this.soundCache = Object.create(null)
  }

  public async reloadSounds(): Promise<void> {
    const generation = this.loadGeneration
    const loaded = await this.soundLoader.loadSounds()
    if (generation !== this.loadGeneration) return
    this.installSounds(loaded)
    this.disposeCache()
    this.warmConfiguredSounds()
  }

  public unload(): void {
    this.disposeCache()
    this.loadedSounds = Object.create(null)
    this.soundNames = []
  }
}
