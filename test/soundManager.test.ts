import { afterEach, beforeEach, describe, expect, it, jest, mock } from 'bun:test'
import type { App } from 'obsidian'
import type { SoundManager as SoundManagerType } from '../src/soundManager'
import { DEFAULT_SETTINGS } from '../src/types'

const mockHowlInstance = {
  volume: jest.fn(),
  play: jest.fn(),
  unload: jest.fn(),
}

mock.module('howler', () => ({
  Howl: jest.fn(() => mockHowlInstance),
}))

const { SoundManager: SoundManagerClass } = await import('../src/soundManager')
const { SoundLoader } = await import('../src/soundLoader')
const { Howl } = await import('howler')
const HowlMock = Howl as unknown as jest.Mock

describe('SoundManager', () => {
  let app: App
  let settings: typeof DEFAULT_SETTINGS
  let soundManager: SoundManagerType
  let mockLoadSounds: jest.Mock
  let loadSoundsSpy: ReturnType<typeof jest.spyOn>
  let loadSoundDataSpy: ReturnType<typeof jest.spyOn>
  let consoleWarnSpy: ReturnType<typeof jest.spyOn>
  let consoleErrorSpy: ReturnType<typeof jest.spyOn>

  beforeEach(() => {
    jest.clearAllMocks()

    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    app = {} as App
    settings = { ...DEFAULT_SETTINGS }

    mockLoadSounds = jest.fn().mockResolvedValue({})
    loadSoundsSpy = jest
      .spyOn(SoundLoader.prototype, 'loadSounds')
      .mockImplementation(mockLoadSounds)
    loadSoundDataSpy = jest
      .spyOn(SoundLoader.prototype, 'loadSoundData')
      .mockImplementation(async (path: string) => `data:audio;base64,${path}`)

    soundManager = new SoundManagerClass(app, settings, '/fake/path')
    HowlMock.mockClear()
    mockHowlInstance.volume.mockClear()
    mockHowlInstance.play.mockClear()
    mockHowlInstance.unload.mockClear()
  })

  afterEach(() => {
    loadSoundsSpy.mockRestore()
    loadSoundDataSpy.mockRestore()
    consoleWarnSpy.mockRestore()
    consoleErrorSpy.mockRestore()
  })

  describe('playSound', () => {
    beforeEach(async () => {
      mockLoadSounds.mockResolvedValue({
        lorem: 'lorem.mp3',
        ipsum: 'ipsum.wav',
      })
      await soundManager.init()
    })

    it('does nothing when no sounds are loaded, and errors for an unknown sound', async () => {
      const emptySoundManager = new SoundManagerClass(app, { ...DEFAULT_SETTINGS }, '/fake/path')
      mockLoadSounds.mockResolvedValue({})
      await emptySoundManager.init()
      await emptySoundManager.playSound('lorem', 0.5)
      expect(consoleWarnSpy).toHaveBeenCalledWith('No sounds found.  Aborting.')

      mockLoadSounds.mockResolvedValue({
        lorem: 'lorem.mp3',
        ipsum: 'ipsum.wav',
      })
      await soundManager.init()
      await soundManager.playSound('nonexistent', 0.5)
      expect(consoleErrorSpy).toHaveBeenCalledWith('Sound "nonexistent" not found.')

      await soundManager.playSound('toString', 0.5)
      expect(consoleErrorSpy).toHaveBeenCalledWith('Sound "toString" not found.')
    })

    it('creates the Howl once, reuses it, and applies volume on every play', async () => {
      await soundManager.playSound('lorem', 0.5)
      expect(HowlMock).toHaveBeenCalledWith({
        src: ['data:audio;base64,lorem.mp3'],
        preload: true,
      })
      await soundManager.playSound('lorem', 0.5)
      await soundManager.playSound('lorem', 0.7)

      expect(HowlMock).toHaveBeenCalledTimes(1)
      expect(mockHowlInstance.volume).toHaveBeenCalledTimes(3)
      expect(mockHowlInstance.volume).toHaveBeenLastCalledWith(0.7)
      expect(mockHowlInstance.play).toHaveBeenCalledTimes(3)
    })
  })

  describe('lazy loading', () => {
    beforeEach(async () => {
      mockLoadSounds.mockResolvedValue({ lorem: 'lorem.mp3', ipsum: 'ipsum.wav' })
      await soundManager.init()
    })

    it('loads sound data once for concurrent first plays', async () => {
      await Promise.all([
        soundManager.playSound('lorem', 0.5),
        soundManager.playSound('lorem', 0.5),
      ])

      expect(loadSoundDataSpy).toHaveBeenCalledTimes(1)
      expect(HowlMock).toHaveBeenCalledTimes(1)
      expect(mockHowlInstance.play).toHaveBeenCalledTimes(2)
    })

    it('does not cache or play a sound whose load finishes after reload', async () => {
      let resolveLoad!: (value: string) => void
      loadSoundDataSpy.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveLoad = resolve
          })
      )

      const played = soundManager.playSound('lorem', 0.5)
      mockLoadSounds.mockResolvedValue({ ipsum: 'ipsum.wav' })
      await soundManager.reloadSounds()
      resolveLoad('data:audio;base64,lorem.mp3')
      await played

      expect(HowlMock).not.toHaveBeenCalled()
      expect(mockHowlInstance.play).not.toHaveBeenCalled()
    })

    it('warms the configured tick sound in the background at init', async () => {
      const warmingManager = new SoundManagerClass(
        app,
        { ...DEFAULT_SETTINGS, tickSound: 'lorem' },
        '/fake/path'
      )

      await warmingManager.init()

      expect(loadSoundDataSpy).toHaveBeenCalledWith('lorem.mp3')

      await warmingManager.playSound('lorem', 0.5)

      expect(loadSoundDataSpy).toHaveBeenCalledTimes(1)
      expect(mockHowlInstance.play).toHaveBeenCalledTimes(1)
    })
  })

  describe('playTickSound and playUntickSound', () => {
    let playSoundSpy: ReturnType<typeof jest.spyOn>

    beforeEach(async () => {
      mockLoadSounds.mockResolvedValue({
        lorem: 'lorem.mp3',
        ipsum: 'ipsum.wav',
        dolor: 'dolor.wav',
      })
      await soundManager.init()
      playSoundSpy = jest.spyOn(soundManager as any, 'playSound').mockResolvedValue(undefined)
    })

    it('does nothing when the matching sound is disabled', async () => {
      settings.tickSoundEnabled = false
      settings.untickSoundEnabled = true
      settings.useRandomUntickSound = false
      settings.untickSound = 'ipsum'
      settings.untickSoundVolume = 0.99
      await soundManager.playTickSound()
      expect(playSoundSpy).not.toHaveBeenCalled()

      settings.tickSoundEnabled = true
      settings.untickSoundEnabled = false
      await soundManager.playUntickSound()
      expect(playSoundSpy).not.toHaveBeenCalled()
    })

    it('plays the fixed sound and volume for tick and untick', async () => {
      settings.tickSoundEnabled = true
      settings.tickSound = 'lorem'
      settings.tickSoundVolume = 0.7
      settings.useRandomTickSound = false
      settings.untickSoundEnabled = true
      settings.untickSound = 'ipsum'
      settings.untickSoundVolume = 0.6
      settings.useRandomUntickSound = false

      await soundManager.playTickSound()
      expect(playSoundSpy).toHaveBeenCalledWith('lorem', 0.7)

      playSoundSpy.mockClear()
      await soundManager.playUntickSound()
      expect(playSoundSpy).toHaveBeenCalledWith('ipsum', 0.6)
    })

    it('plays a random sound from the matching list and volume', async () => {
      settings.tickSoundEnabled = true
      settings.useRandomTickSound = true
      settings.tickSounds = ['lorem', 'ipsum', 'dolor']
      settings.tickSoundVolume = 0.8
      settings.untickSoundEnabled = true
      settings.useRandomUntickSound = true
      settings.untickSounds = ['ipsum']
      settings.untickSoundVolume = 0.9

      await soundManager.playTickSound()
      expect(playSoundSpy).toHaveBeenCalledTimes(1)
      expect(playSoundSpy).toHaveBeenCalledWith(expect.stringMatching(/^(lorem|ipsum|dolor)$/), 0.8)

      playSoundSpy.mockClear()
      settings.tickSounds = ['dolor']
      settings.tickSoundVolume = 0.7
      await soundManager.playUntickSound()
      expect(playSoundSpy).toHaveBeenCalledTimes(1)
      expect(playSoundSpy).toHaveBeenCalledWith(expect.stringMatching(/^(lorem|ipsum)$/), 0.9)
    })

    it('does nothing when random is enabled but the matching list is empty', async () => {
      settings.tickSoundEnabled = true
      settings.useRandomTickSound = true
      settings.tickSounds = []
      settings.untickSoundEnabled = true
      settings.useRandomUntickSound = true
      settings.untickSounds = ['ipsum']

      await soundManager.playTickSound()
      expect(consoleWarnSpy).toHaveBeenCalledWith('No random sound available, playing nothing.')
      expect(playSoundSpy).not.toHaveBeenCalled()

      settings.tickSounds = ['lorem']
      settings.untickSounds = []
      await soundManager.playUntickSound()
      expect(playSoundSpy).not.toHaveBeenCalled()
    })
  })

  describe('reloadSounds', () => {
    it('reloads sounds and unloads cached Howls', async () => {
      mockLoadSounds.mockResolvedValue({ lorem: 'data:audio/mp3;base64,lorem' })
      await soundManager.init()
      expect(soundManager.getSounds()).toEqual(['lorem'])

      await soundManager.playSound('lorem', 0.5)
      expect(mockHowlInstance.volume).toHaveBeenCalledTimes(1)

      mockLoadSounds.mockResolvedValue({
        lorem: 'lorem.mp3',
        ipsum: 'ipsum.wav',
      })
      await soundManager.reloadSounds()

      expect(soundManager.getSounds()).toEqual(['lorem', 'ipsum'])
      expect(mockHowlInstance.unload).toHaveBeenCalledTimes(1)
      expect(soundManager.soundCache).toEqual({})

      await soundManager.playSound('lorem', 0.5)
      expect(mockHowlInstance.volume).toHaveBeenCalledTimes(2)
    })
  })

  describe('unload', () => {
    it('unloads all cached Howl instances', async () => {
      mockLoadSounds.mockResolvedValue({
        lorem: 'lorem.mp3',
        ipsum: 'ipsum.wav',
      })
      await soundManager.init()
      await soundManager.playSound('lorem', 0.5)
      await soundManager.playSound('ipsum', 0.5)

      soundManager.unload()

      expect(mockHowlInstance.unload).toHaveBeenCalledTimes(2)
      expect(soundManager.soundCache).toEqual({})
    })
  })

  describe('getRandomSound', () => {
    it('returns null for empty, the only element for length 1, and first/middle/last at random boundaries', () => {
      expect(soundManager.getRandomSound([])).toBeNull()
      expect(consoleWarnSpy).toHaveBeenCalledWith('No random sound available, playing nothing.')
      expect(soundManager.getRandomSound(['single'])).toBe('single')

      const sounds = ['lorem', 'ipsum', 'dolor']
      const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0)
      try {
        expect(soundManager.getRandomSound(sounds)).toBe('lorem')
        randomSpy.mockReturnValue(0.5)
        expect(soundManager.getRandomSound(sounds)).toBe('ipsum')
        randomSpy.mockReturnValue(0.999)
        expect(soundManager.getRandomSound(sounds)).toBe('dolor')
        expect(consoleWarnSpy).toHaveBeenCalledTimes(1)
      } finally {
        randomSpy.mockRestore()
      }
    })
  })
})
