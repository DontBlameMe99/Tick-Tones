import { Howl } from 'howler'
import { type App, Notice } from 'obsidian'
import { SoundLoader } from './soundLoader'
import type { TickTonesSettings } from './types'

export class SoundManager {
  soundCache: Record<string, Howl> = {}
  private loadedSounds: Record<string, string> = {}
  private soundLoader: SoundLoader
  private soundVolumes: Record<string, number> = {}

  constructor(
    app: App,
    private settings: TickTonesSettings,
    pluginDir: string
  ) {
    this.soundLoader = new SoundLoader(app, pluginDir)
  }

  async init(): Promise<void> {
    this.loadedSounds = await this.soundLoader.loadSounds()
  }

  playSound(sound: string, volume: number): void {
    if (Object.keys(this.loadedSounds).length === 0) {
      console.warn('No sounds found.  Aborting.')
      return
    }
    const soundData = this.loadedSounds[sound]
    if (!soundData) {
      console.error(`Sound "${sound}" not found.`)
      return
    }
    let howl = this.soundCache[sound]
    if (!howl) {
      howl = new Howl({ src: [soundData], preload: true })
      this.soundCache[sound] = howl
    }
    if (this.soundVolumes[sound] !== volume) {
      howl.volume(volume)
      this.soundVolumes[sound] = volume
    }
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
    const volume = s[`${kind}SoundVolume`]
    if (!s[`useRandom${cap}Sound`]) {
      this.playSound(s[`${kind}Sound`], volume)
      return
    }
    const randomSound = this.getRandomSound(s[`${kind}Sounds`])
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

  private disposeSounds(): void {
    Object.values(this.soundCache).forEach((howl) => {
      howl.unload()
    })
    this.soundCache = {}
    this.soundVolumes = {}
  }

  public async reloadSounds(): Promise<void> {
    this.loadedSounds = await this.soundLoader.loadSounds()
    this.disposeSounds()
  }

  public unload(): void {
    this.disposeSounds()
  }
}
