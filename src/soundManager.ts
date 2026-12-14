import { Howl } from 'howler'
import { type App, Notice } from 'obsidian'
import { SoundLoader } from './soundLoader'
import { sanitizeVolume, type TickTonesSettings } from './types'

export class SoundManager {
  soundCache: Record<string, Howl> = Object.create(null)
  private loadedSounds: Record<string, string> = Object.create(null)
  private soundLoader: SoundLoader

  constructor(
    app: App,
    private settings: TickTonesSettings,
    pluginDir: string
  ) {
    this.soundLoader = new SoundLoader(app, pluginDir)
  }

  async init(): Promise<void> {
    this.loadedSounds = await this.soundLoader.loadSounds()
    this.disposeCache()
  }

  playSound(sound: string, volume: number): void {
    if (Object.keys(this.loadedSounds).length === 0) {
      console.warn('No sounds found.  Aborting.')
      return
    }
    const soundData = Object.hasOwn(this.loadedSounds, sound) ? this.loadedSounds[sound] : undefined
    if (!soundData) {
      console.error(`Sound "${sound}" not found.`)
      return
    }
    let howl = this.soundCache[sound]
    if (!howl) {
      howl = new Howl({ src: [soundData], preload: true })
      this.soundCache[sound] = howl
    }
    howl.volume(sanitizeVolume(volume, 1))
    howl.play()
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

  private playFor(kind: 'tick' | 'untick'): void {
    const s = this.settings
    const cap = kind === 'tick' ? 'Tick' : 'Untick'
    if (!s[`${kind}SoundEnabled`]) return
    if (Object.keys(this.loadedSounds).length === 0) return
    const volume = s[`${kind}SoundVolume`]
    if (!s[`useRandom${cap}Sound`]) {
      this.playSound(s[`${kind}Sound`], volume)
      return
    }
    const randomSound = this.getRandomSound(this.playableSounds(s[`${kind}Sounds`]))
    if (randomSound) this.playSound(randomSound, volume)
  }

  public playTickSound(): void {
    this.playFor('tick')
  }

  public playUntickSound(): void {
    this.playFor('untick')
  }

  public getSounds(): string[] {
    return Object.keys(this.loadedSounds)
  }

  // Settings may name sounds whose files were deleted after selection.
  // Random playback must only ever pick a sound that is actually loaded.
  private playableSounds(sounds: string[]): string[] {
    return sounds.filter((sound) => Object.hasOwn(this.loadedSounds, sound))
  }

  private disposeCache(): void {
    for (const howl of Object.values(this.soundCache)) {
      howl.unload()
    }
    this.soundCache = Object.create(null)
  }

  public async reloadSounds(): Promise<void> {
    this.loadedSounds = await this.soundLoader.loadSounds()
    this.disposeCache()
  }

  public unload(): void {
    this.disposeCache()
    this.loadedSounds = Object.create(null)
  }
}
