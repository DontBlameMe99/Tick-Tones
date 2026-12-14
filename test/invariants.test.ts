import { afterEach, beforeEach, describe, expect, it, jest, mock } from 'bun:test'
import { type App, Notice } from 'obsidian'
import { handleCheckboxMutation } from 'src/mutationHandler'
import { SoundLoader } from 'src/soundLoader'
import { TickTonesSettingsTab } from '../src/settings'
import { DEFAULT_SETTINGS, normalizeSettings, type TickTonesSettings } from '../src/types'

const mockHowlInstance = { volume: jest.fn(), play: jest.fn(), unload: jest.fn() }
mock.module('howler', () => ({ Howl: jest.fn(() => mockHowlInstance) }))

const { SoundManager } = await import('../src/soundManager')
const { default: TickTonesPlugin } = await import('../main')
const { Howl } = await import('howler')
const HowlMock = Howl as unknown as jest.Mock
const NoticeMock = Notice as unknown as jest.Mock

function checkboxEl(checked: boolean): HTMLElement {
  return {
    checked,
    classList: { contains: jest.fn().mockReturnValue(true) },
    querySelector: jest.fn(),
  } as unknown as HTMLElement
}

function mutation(target: HTMLElement, oldValue: string | null): MutationRecord {
  return {
    type: 'attributes',
    attributeName: 'data-task',
    target,
    oldValue,
  } as unknown as MutationRecord
}

describe('invariant: mutation transition truth table (single mutation)', () => {
  const oldValues: Array<string | null> = [null, '', ' ', 'x', 'X', '/']
  for (const oldValue of oldValues) {
    for (const checked of [true, false]) {
      it(`oldValue=${JSON.stringify(oldValue)} checked=${checked}`, () => {
        const onCheck = jest.fn()
        const onUncheck = jest.fn()
        handleCheckboxMutation([mutation(checkboxEl(checked), oldValue)], onCheck, onUncheck)
        const wasChecked = oldValue !== null && oldValue.trim().length > 0
        expect(onCheck).toHaveBeenCalledTimes(checked && !wasChecked ? 1 : 0)
        expect(onUncheck).toHaveBeenCalledTimes(!checked && wasChecked ? 1 : 0)
      })
    }
  }

  it('batch: a non-transition record does not suppress a later real transition', () => {
    const onCheck = jest.fn()
    const onUncheck = jest.fn()
    const el = checkboxEl(true)
    handleCheckboxMutation([mutation(el, 'x'), mutation(el, '')], onCheck, onUncheck)
    expect(onCheck).toHaveBeenCalledTimes(1)
    expect(onUncheck).not.toHaveBeenCalled()
  })

  it('batch: a non-transition record does not suppress a later uncheck', () => {
    const onCheck = jest.fn()
    const onUncheck = jest.fn()
    const el = checkboxEl(false)
    handleCheckboxMutation([mutation(el, ''), mutation(el, 'x')], onCheck, onUncheck)
    expect(onUncheck).toHaveBeenCalledTimes(1)
    expect(onCheck).not.toHaveBeenCalled()
  })

  it('batch: at most one callback per checkbox per batch', () => {
    const onCheck = jest.fn()
    const onUncheck = jest.fn()
    const el = checkboxEl(true)
    handleCheckboxMutation([mutation(el, ''), mutation(el, '')], onCheck, onUncheck)
    expect(onCheck).toHaveBeenCalledTimes(1)
  })

  it('ignores attribute mutations for attributes other than data-task', () => {
    const onCheck = jest.fn()
    const onUncheck = jest.fn()
    const record = {
      type: 'attributes',
      attributeName: 'class',
      target: checkboxEl(false),
      oldValue: 'x',
    } as unknown as MutationRecord
    handleCheckboxMutation([record], onCheck, onUncheck)
    expect(onCheck).not.toHaveBeenCalled()
    expect(onUncheck).not.toHaveBeenCalled()
  })

  it('a non-string oldValue counts as unchecked instead of throwing', () => {
    const onCheck = jest.fn()
    const onUncheck = jest.fn()
    const record = {
      type: 'attributes',
      attributeName: 'data-task',
      target: checkboxEl(true),
      oldValue: undefined,
    } as unknown as MutationRecord
    handleCheckboxMutation([record], onCheck, onUncheck)
    expect(onCheck).toHaveBeenCalledTimes(1)
    expect(onUncheck).not.toHaveBeenCalled()
  })
})

describe('invariant: persisted settings normalize to the declared shape', () => {
  it('null, undefined, and non-objects yield fresh defaults', () => {
    for (const input of [null, undefined, 42, 'nope', [1, 2]]) {
      const result = normalizeSettings(input)
      expect(result).toEqual(DEFAULT_SETTINGS)
      expect(result.tickSounds).not.toBe(DEFAULT_SETTINGS.tickSounds)
      expect(result.untickSounds).not.toBe(DEFAULT_SETTINGS.untickSounds)
    }
  })

  it('corrupt field types fall back per-field and extra keys are dropped', () => {
    const result = normalizeSettings({
      tickSoundEnabled: 'false',
      tickSound: 42,
      tickSounds: 'lorem',
      tickSoundVolume: 1.5,
      untickSoundEnabled: 1,
      untickSound: null,
      untickSounds: ['a', 'a', 2, 'b', '', null],
      untickSoundVolume: Number.NaN,
      useRandomTickSound: 'yes',
      useRandomUntickSound: true,
      extraKey: 'x',
    })
    expect(result).toEqual({
      tickSoundEnabled: true,
      tickSound: 'Task_Completed',
      tickSounds: [],
      tickSoundVolume: 1,
      untickSoundEnabled: false,
      untickSound: 'Task_Completed',
      untickSounds: ['a', 'b'],
      untickSoundVolume: 0.6,
      useRandomTickSound: false,
      useRandomUntickSound: true,
    })
    expect(Object.keys(result).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())
  })

  it('finite out-of-range volumes clamp to [0, 1], non-numbers use the default', () => {
    expect(normalizeSettings({ tickSoundVolume: -0.5 }).tickSoundVolume).toBe(0)
    expect(normalizeSettings({ tickSoundVolume: 2 }).tickSoundVolume).toBe(1)
    expect(normalizeSettings({ tickSoundVolume: 0.25 }).tickSoundVolume).toBeCloseTo(0.25)
    expect(normalizeSettings({ tickSoundVolume: '0.5' }).tickSoundVolume).toBe(0.6)
    expect(normalizeSettings({ tickSoundVolume: Infinity }).tickSoundVolume).toBe(0.6)
  })

  it('plugin loadSettings applies normalization to persisted data', async () => {
    const plugin = new TickTonesPlugin({} as App, {} as any)
    ;(plugin as any).loadData = jest
      .fn()
      .mockResolvedValue({ tickSoundVolume: 7, tickSounds: 'lorem', tickSoundEnabled: 'false' })
    await plugin.loadSettings()
    expect(plugin.settings.tickSoundVolume).toBe(1)
    expect(plugin.settings.tickSounds).toEqual([])
    expect(plugin.settings.tickSoundEnabled).toBe(true)
    plugin.settings.tickSounds.push('polluted')
    expect(DEFAULT_SETTINGS.tickSounds).toEqual([])
  })

  it('a failed reload preserves the current settings instead of resetting to defaults', async () => {
    const plugin = new TickTonesPlugin({} as App, {} as any)
    ;(plugin as any).loadData = jest.fn().mockResolvedValueOnce({ tickSoundVolume: 0.9 })
    await plugin.loadSettings()
    expect(plugin.settings.tickSoundVolume).toBeCloseTo(0.9)
    ;(plugin as any).loadData = jest.fn().mockRejectedValue(new Error('io error'))
    await plugin.loadSettings()
    expect(plugin.settings.tickSoundVolume).toBeCloseTo(0.9)
  })
})

describe('invariant: SoundLoader file-name mapping', () => {
  let adapter: any
  let app: any

  beforeEach(() => {
    adapter = {
      exists: jest.fn(),
      list: jest.fn(),
      readBinary: jest.fn(),
      stat: jest.fn().mockResolvedValue({ type: 'file', size: 100, mtime: 0 }),
    }
    app = { vault: { adapter } }
    adapter.exists.mockResolvedValue(true)
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const decode = (uri: string) => Buffer.from(uri.split(',')[1], 'base64').toString()

  it('preserves dots in the stem and isolates per-file read failures', async () => {
    adapter.list.mockResolvedValue({
      files: [
        '/plugins/p/assets/my.sound.mp3',
        '/plugins/p/assets/LOUD.MP3',
        '/plugins/p/assets/.mp3',
      ],
    })
    adapter.readBinary
      .mockResolvedValueOnce(new TextEncoder().encode('dotted').buffer)
      .mockResolvedValueOnce(new TextEncoder().encode('loud').buffer)
      .mockResolvedValueOnce(new TextEncoder().encode('hidden').buffer)
    const loader = new SoundLoader(app, '/plugins/p')
    const sounds = await loader.loadSounds()
    expect(Object.keys(sounds).sort()).toEqual(['.mp3', 'LOUD', 'my.sound'])
    expect(sounds['my.sound']).toBe('/plugins/p/assets/my.sound.mp3')
    expect(decode(await loader.loadSoundData(sounds['my.sound']))).toBe('dotted')
    expect(decode(await loader.loadSoundData(sounds.LOUD))).toBe('loud')
  })

  it('same-stem files with different extensions are each reachable', async () => {
    adapter.list.mockResolvedValue({
      files: ['/plugins/p/assets/ding.mp3', '/plugins/p/assets/ding.wav'],
    })
    adapter.readBinary
      .mockResolvedValueOnce(new TextEncoder().encode('mp3data').buffer)
      .mockResolvedValueOnce(new TextEncoder().encode('wavdata').buffer)
    const loader = new SoundLoader(app, '/plugins/p')
    const sounds = await loader.loadSounds()
    expect(Object.keys(sounds)).toHaveLength(2)
    expect(sounds.ding).toBe('/plugins/p/assets/ding.mp3')
    const decoded = (
      await Promise.all(Object.values(sounds).map((path) => loader.loadSoundData(path)))
    )
      .map(decode)
      .sort()
    expect(decoded).toEqual(['mp3data', 'wavdata'])
  })

  it('names colliding with Object.prototype members load and stay distinct', async () => {
    adapter.list.mockResolvedValue({
      files: ['/plugins/p/assets/__proto__.mp3', '/plugins/p/assets/toString.mp3'],
    })
    adapter.readBinary
      .mockResolvedValueOnce(new TextEncoder().encode('proto').buffer)
      .mockResolvedValueOnce(new TextEncoder().encode('tostr').buffer)
    const loader = new SoundLoader(app, '/plugins/p')
    const sounds = await loader.loadSounds()
    expect(Object.keys(sounds).sort()).toEqual(['__proto__', 'toString'])
    const protoKey = '__proto__'
    const toStringKey = 'toString'
    expect(decode(await loader.loadSoundData(sounds[protoKey]))).toBe('proto')
    expect(decode(await loader.loadSoundData(sounds[toStringKey]))).toBe('tostr')
  })

  it('one unreadable file does not abort listing or the remaining files', async () => {
    adapter.list.mockResolvedValue({
      files: ['/plugins/p/assets/bad.mp3', '/plugins/p/assets/good.mp3'],
    })
    adapter.readBinary.mockImplementation(async (path: string) => {
      if (path.includes('bad')) throw new Error('io error')
      return new TextEncoder().encode('good').buffer
    })
    const loader = new SoundLoader(app, '/plugins/p')
    const sounds = await loader.loadSounds()
    expect(Object.keys(sounds).sort()).toEqual(['bad', 'good'])
    await expect(loader.loadSoundData(sounds.bad)).rejects.toThrow('io error')
    expect(decode(await loader.loadSoundData(sounds.good))).toBe('good')
  })

  it('a malformed list entry does not abort the remaining files', async () => {
    adapter.list.mockResolvedValue({
      files: ['/plugins/p/assets/first.mp3', null, '/plugins/p/assets/second.mp3'],
    })
    adapter.readBinary
      .mockResolvedValueOnce(new TextEncoder().encode('first').buffer)
      .mockResolvedValueOnce(new TextEncoder().encode('second').buffer)
    const sounds = await new SoundLoader(app, '/plugins/p').loadSounds()
    expect(Object.keys(sounds).sort()).toEqual(['first', 'second'])
  })

  it('zero-byte files are skipped, not offered as playable sounds', async () => {
    adapter.list.mockResolvedValue({
      files: ['/plugins/p/assets/empty.mp3', '/plugins/p/assets/good.mp3'],
    })
    adapter.stat
      .mockResolvedValueOnce({ type: 'file', size: 0, mtime: 0 })
      .mockResolvedValueOnce({ type: 'file', size: 4, mtime: 0 })
    const sounds = await new SoundLoader(app, '/plugins/p').loadSounds()
    expect(Object.keys(sounds)).toEqual(['good'])
    expect(adapter.readBinary).not.toHaveBeenCalled()
  })
})

describe('invariant: SoundManager playback guarantees', () => {
  let app: App
  let mockLoadSounds: jest.Mock
  let loadSoundsSpy: ReturnType<typeof jest.spyOn>
  let loadSoundDataSpy: ReturnType<typeof jest.spyOn>

  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    app = {} as App
    mockLoadSounds = jest.fn()
    loadSoundsSpy = jest
      .spyOn(SoundLoader.prototype, 'loadSounds')
      .mockImplementation(mockLoadSounds)
    loadSoundDataSpy = jest
      .spyOn(SoundLoader.prototype, 'loadSoundData')
      .mockImplementation(async (path: string) => path)
    HowlMock.mockClear()
    mockHowlInstance.volume.mockClear()
    mockHowlInstance.play.mockClear()
    mockHowlInstance.unload.mockClear()
  })

  afterEach(() => {
    loadSoundsSpy.mockRestore()
    loadSoundDataSpy.mockRestore()
    jest.restoreAllMocks()
  })

  async function makeManager(
    loaded: Record<string, string>,
    overrides: Partial<TickTonesSettings> = {}
  ) {
    mockLoadSounds.mockResolvedValue(loaded)
    const settings: TickTonesSettings = {
      ...DEFAULT_SETTINGS,
      tickSounds: [],
      untickSounds: [],
      ...overrides,
    }
    const manager = new SoundManager(app, settings, '/fake/path')
    await manager.init()
    return manager
  }

  it('random tick with only stale selections logs no success and plays nothing', async () => {
    const manager = await makeManager(
      { lorem: 'data:audio/mp3;base64,lorem' },
      { tickSoundEnabled: true, useRandomTickSound: true, tickSounds: ['gone', 'also-gone'] }
    )
    manager.playTickSound()
    expect(HowlMock).not.toHaveBeenCalled()
    expect(mockHowlInstance.play).not.toHaveBeenCalled()
    expect(NoticeMock).toHaveBeenCalledWith(
      'No random sound available, please check your settings and select sound(s).',
      10 * 1000
    )
    expect(console.warn).toHaveBeenCalledWith('No random sound available, playing nothing.')
  })

  it('random tick skips stale selections deterministically (Math.random = 0)', async () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0)
    try {
      const manager = await makeManager(
        { lorem: 'data:audio/mp3;base64,lorem' },
        { tickSoundEnabled: true, useRandomTickSound: true, tickSounds: ['gone', 'lorem'] }
      )
      await manager.playTickSound()
      expect(HowlMock).toHaveBeenCalledWith({
        src: ['data:audio/mp3;base64,lorem'],
        preload: true,
      })
      expect(mockHowlInstance.play).toHaveBeenCalledTimes(1)
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('random untick skips stale selections', async () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0)
    try {
      const manager = await makeManager(
        { ipsum: 'data:audio/wav;base64,ipsum' },
        {
          untickSoundEnabled: true,
          useRandomUntickSound: true,
          untickSounds: ['gone', 'ipsum'],
        }
      )
      await manager.playUntickSound()
      expect(HowlMock).toHaveBeenCalledWith({
        src: ['data:audio/wav;base64,ipsum'],
        preload: true,
      })
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('a sound named like an Object.prototype member plays when loaded', async () => {
    const manager = await makeManager({ toString: 'data:audio/mp3;base64,ts' })
    await manager.playSound('toString', 0.5)
    expect(HowlMock).toHaveBeenCalledWith({ src: ['data:audio/mp3;base64,ts'], preload: true })
    expect(mockHowlInstance.play).toHaveBeenCalledTimes(1)
  })

  it('an unloaded name colliding with Object.prototype is treated as missing', async () => {
    const manager = await makeManager({ lorem: 'data:audio/mp3;base64,lorem' })
    manager.playSound('toString', 0.5)
    manager.playSound('constructor', 0.5)
    expect(HowlMock).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledWith('Sound "toString" not found.')
    expect(console.error).toHaveBeenCalledWith('Sound "constructor" not found.')
  })

  it('getRandomSound maps stubbed Math.random values onto exact indices', async () => {
    const manager = await makeManager({})
    const sounds = ['a', 'b', 'c', 'd', 'e']
    const randomSpy = jest.spyOn(Math, 'random')
    try {
      for (let i = 0; i < sounds.length; i++) {
        randomSpy.mockReturnValue((i + 0.5) / sounds.length)
        expect(manager.getRandomSound(sounds)).toBe(sounds[i])
      }
      randomSpy.mockReturnValue(0)
      expect(manager.getRandomSound(sounds)).toBe('a')
      randomSpy.mockReturnValue(0.999999)
      expect(manager.getRandomSound(sounds)).toBe('e')
    } finally {
      randomSpy.mockRestore()
    }
  })

  it('unload clears the Howl cache', async () => {
    const manager = await makeManager({ lorem: 'data:audio/mp3;base64,lorem' })
    await manager.playSound('lorem', 0.4)
    manager.unload()
    expect(manager.soundCache).toEqual({})
    expect(mockHowlInstance.unload).toHaveBeenCalledTimes(1)
  })

  it('unload also clears loaded sounds so playback stays off', async () => {
    const manager = await makeManager({ lorem: 'data:audio/mp3;base64,lorem' })
    manager.unload()
    expect(manager.getSounds()).toEqual([])
    manager.playSound('lorem', 0.5)
    expect(HowlMock).not.toHaveBeenCalled()
  })

  it('re-init disposes Howls created from the previous sound set', async () => {
    const manager = await makeManager({ lorem: 'data:audio/mp3;base64,one' })
    await manager.playSound('lorem', 0.5)
    mockLoadSounds.mockResolvedValue({ lorem: 'data:audio/mp3;base64,two' })
    await manager.init()
    expect(mockHowlInstance.unload).toHaveBeenCalledTimes(1)
    await manager.playSound('lorem', 0.5)
    expect(HowlMock).toHaveBeenCalledTimes(2)
    expect(HowlMock.mock.calls[1][0].src).toEqual(['data:audio/mp3;base64,two'])
  })

  it('playSound clamps out-of-range and non-finite volumes', async () => {
    const manager = await makeManager({ lorem: 'data:audio/mp3;base64,lorem' })
    await manager.playSound('lorem', 2)
    await manager.playSound('lorem', -1)
    await manager.playSound('lorem', Number.NaN)
    expect(mockHowlInstance.volume.mock.calls.map((c) => c[0])).toEqual([1, 0, 1])
  })

  it('random playback before init is silent and shows no Notice', () => {
    const manager = new SoundManager(
      app,
      {
        ...DEFAULT_SETTINGS,

        untickSounds: [],
        tickSoundEnabled: true,
        useRandomTickSound: true,
        tickSounds: ['lorem'],
      },
      '/fake/path'
    )
    NoticeMock.mockClear()
    manager.playTickSound()
    expect(NoticeMock).not.toHaveBeenCalled()
    expect(HowlMock).not.toHaveBeenCalled()
  })
})

describe('invariant: settings tab volume round-trip and visibility', () => {
  let plugin: any
  let soundManager: any
  let tab: TickTonesSettingsTab

  beforeEach(() => {
    jest.clearAllMocks()
    plugin = {
      settings: { ...DEFAULT_SETTINGS, tickSounds: [], untickSounds: [] },
      saveSettings: jest.fn(),
    }
    soundManager = {
      getSounds: jest.fn().mockReturnValue(['lorem']),
      reloadSounds: jest.fn().mockResolvedValue(undefined),
      playTickSound: jest.fn(),
      playUntickSound: jest.fn(),
    }
    tab = new TickTonesSettingsTab({} as App, plugin, soundManager)
  })

  it('slider values 1..100 round-trip exactly for both volumes', () => {
    for (let k = 1; k <= 100; k++) {
      tab.setControlValue('tickSoundVolume', k)
      expect(plugin.settings.tickSoundVolume).toBeCloseTo(k / 100)
      expect(tab.getControlValue('tickSoundVolume')).toBe(k)
      tab.setControlValue('untickSoundVolume', k)
      expect(plugin.settings.untickSoundVolume).toBeCloseTo(k / 100)
      expect(tab.getControlValue('untickSoundVolume')).toBe(k)
    }
  })

  it('setControlValue rejects unknown keys and sanitizes volumes', () => {
    tab.setControlValue('bogus', 123)
    expect(plugin.settings).not.toHaveProperty('bogus')
    expect(plugin.saveSettings).not.toHaveBeenCalled()
    tab.setControlValue('tickSoundVolume', 150)
    expect(plugin.settings.tickSoundVolume).toBe(1)
    tab.setControlValue('tickSoundVolume', -5)
    expect(plugin.settings.tickSoundVolume).toBe(0)
    tab.setControlValue('tickSoundVolume', 'abc')
    expect(plugin.settings.tickSoundVolume).toBeCloseTo(0.6)
  })

  const isVisible = (visible: any) =>
    typeof visible === 'function' ? visible() : visible !== false
  const group = (defs: any[], heading: string) =>
    defs.find((d: any) => d.type === 'group' && d.heading === heading)
  const item = (defs: any[], heading: string, name: string) =>
    group(defs, heading).items.find((i: any) => i.name === name)

  it('visibility equals the documented truth table for all flag combinations', () => {
    for (const hasSounds of [false, true]) {
      soundManager.getSounds.mockReturnValue(hasSounds ? ['lorem'] : [])
      for (const tickEnabled of [false, true]) {
        for (const untickEnabled of [false, true]) {
          for (const randomTick of [false, true]) {
            for (const randomUntick of [false, true]) {
              plugin.settings.tickSoundEnabled = tickEnabled
              plugin.settings.untickSoundEnabled = untickEnabled
              plugin.settings.useRandomTickSound = randomTick
              plugin.settings.useRandomUntickSound = randomUntick
              const defs = tab.getSettingDefinitions()
              expect(isVisible(group(defs, 'Get started').visible)).toBe(!hasSounds)
              expect(isVisible(group(defs, 'Tick sound').visible)).toBe(hasSounds)
              expect(isVisible(group(defs, 'Untick sound').visible)).toBe(hasSounds)
              if (!hasSounds) continue
              expect(isVisible(item(defs, 'Tick sound', 'Random').visible)).toBe(tickEnabled)
              expect(isVisible(item(defs, 'Tick sound', 'Sounds').visible)).toBe(
                tickEnabled && randomTick
              )
              expect(isVisible(item(defs, 'Tick sound', 'Single sound').visible)).toBe(
                tickEnabled && !randomTick
              )
              expect(isVisible(item(defs, 'Tick sound', 'Volume').visible)).toBe(tickEnabled)
              expect(isVisible(item(defs, 'Tick sound', '').visible)).toBe(tickEnabled)
              expect(isVisible(item(defs, 'Untick sound', 'Random').visible)).toBe(untickEnabled)
              expect(isVisible(item(defs, 'Untick sound', 'Sounds').visible)).toBe(
                untickEnabled && randomUntick
              )
              expect(isVisible(item(defs, 'Untick sound', 'Single sound').visible)).toBe(
                untickEnabled && !randomUntick
              )
              expect(isVisible(item(defs, 'Untick sound', 'Volume').visible)).toBe(untickEnabled)
              expect(isVisible(item(defs, 'Untick sound', '').visible)).toBe(untickEnabled)
            }
          }
        }
      }
    }
  })
})

describe('invariant: random-sound description only counts loaded sounds', () => {
  it('stale selections are not reported as selected in either direction', () => {
    const cases = [
      { heading: 'Tick sound', listKey: 'tickSounds' },
      { heading: 'Untick sound', listKey: 'untickSounds' },
    ] as const
    for (const { heading, listKey } of cases) {
      const plugin: any = {
        settings: {
          ...DEFAULT_SETTINGS,
          tickSounds: [],
          untickSounds: [],
          [listKey]: ['gone', 'lorem'],
        },
        saveSettings: jest.fn(),
      }
      const soundManager: any = {
        getSounds: jest.fn().mockReturnValue(['lorem']),
        reloadSounds: jest.fn().mockResolvedValue(undefined),
        playTickSound: jest.fn(),
        playUntickSound: jest.fn(),
      }
      const tab = new TickTonesSettingsTab({} as App, plugin, soundManager)
      const defs = tab.getSettingDefinitions()
      const group: any = defs.find((d: any) => d.heading === heading)
      const soundsItem = group.items.find((i: any) => i.name === 'Sounds')
      const descriptions: string[] = []
      const mockSetting: any = {
        setName: jest.fn().mockReturnThis(),
        setDesc: jest.fn((d: string) => {
          descriptions.push(d)
          return mockSetting
        }),
        controlEl: {
          empty: jest.fn(),
          createDiv: jest.fn().mockReturnValue({ createEl: jest.fn(() => ({})) }),
        },
      }
      soundsItem.render(mockSetting, {} as any)
      expect(descriptions).toContain('1 selected: lorem')
    }
  })
})
