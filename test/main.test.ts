import { afterEach, beforeEach, describe, expect, it, jest, mock } from 'bun:test'
import TickTones from '../main'
import { SoundManager } from '../src/soundManager'
import { DEFAULT_SETTINGS } from '../src/types'

mock.module('howler', () => ({
  Howl: jest.fn(() => ({ volume: jest.fn(), play: jest.fn(), unload: jest.fn() })),
}))

describe('TickTones.saveSettings', () => {
  let plugin: TickTones
  let saveData: jest.Mock

  beforeEach(() => {
    jest.useFakeTimers()
    plugin = new TickTones({} as any, {} as any)
    plugin.settings = { ...DEFAULT_SETTINGS }
    saveData = jest.fn(async () => undefined)
    ;(plugin as any).saveData = saveData
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('coalesces rapid saves into one write', async () => {
    for (let i = 0; i < 200; i++) {
      plugin.settings.tickSoundVolume = i / 1000
      plugin.saveSettings()
    }

    expect(saveData).not.toHaveBeenCalled()

    jest.advanceTimersByTime(250)

    expect(saveData).toHaveBeenCalledTimes(1)
    expect(saveData.mock.calls[0][0].tickSoundVolume).toBeCloseTo(0.199)
  })

  it('copies the default sound arrays when loading settings', async () => {
    ;(plugin as any).loadData = jest.fn(async () => ({}))

    await (plugin as any).loadSettings()
    plugin.settings.tickSounds.push('lorem')

    expect(DEFAULT_SETTINGS.tickSounds).toEqual([])
  })

  it('falls back to empty sound lists for corrupt saved settings', async () => {
    ;(plugin as any).loadData = jest.fn(async () => ({ tickSounds: null, untickSounds: 42 }))

    await (plugin as any).loadSettings()

    expect(plugin.settings.tickSounds).toEqual([])
    expect(plugin.settings.untickSounds).toEqual([])
  })

  it('flushes a pending save on unload', async () => {
    plugin.saveSettings()
    plugin.onunload()

    expect(saveData).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(250)

    expect(saveData).toHaveBeenCalledTimes(1)
  })
})

describe('TickTones.onload', () => {
  let observerCallback: ((mutations: MutationRecord[]) => void) | null
  let observe: jest.Mock
  let disconnect: jest.Mock
  let originalMutationObserver: unknown
  let originalActiveDocument: unknown
  let initSpy: ReturnType<typeof jest.spyOn>
  let playTickSpy: ReturnType<typeof jest.spyOn>
  let playUntickSpy: ReturnType<typeof jest.spyOn>
  let unloadSpy: ReturnType<typeof jest.spyOn>
  let plugin: TickTones

  beforeEach(() => {
    originalMutationObserver = (globalThis as any).MutationObserver
    originalActiveDocument = (globalThis as any).activeDocument
    observerCallback = null
    observe = jest.fn()
    disconnect = jest.fn()
    ;(globalThis as any).MutationObserver = class {
      constructor(callback: (mutations: MutationRecord[]) => void) {
        observerCallback = callback
      }
      observe = observe
      disconnect = disconnect
    }
    ;(globalThis as any).activeDocument = { body: { id: 'body' } }
    initSpy = jest.spyOn(SoundManager.prototype, 'init').mockResolvedValue(undefined)
    playTickSpy = jest.spyOn(SoundManager.prototype, 'playTickSound').mockResolvedValue(undefined)
    playUntickSpy = jest
      .spyOn(SoundManager.prototype, 'playUntickSound')
      .mockResolvedValue(undefined)
    unloadSpy = jest.spyOn(SoundManager.prototype, 'unload').mockImplementation(() => undefined)
    plugin = new TickTones({} as any, { dir: '/plugins/tick-tones' } as any)
  })

  afterEach(() => {
    initSpy.mockRestore()
    playTickSpy.mockRestore()
    playUntickSpy.mockRestore()
    unloadSpy.mockRestore()
    if (originalMutationObserver === undefined) {
      delete (globalThis as any).MutationObserver
    } else {
      ;(globalThis as any).MutationObserver = originalMutationObserver
    }
    if (originalActiveDocument === undefined) {
      delete (globalThis as any).activeDocument
    } else {
      ;(globalThis as any).activeDocument = originalActiveDocument
    }
  })

  it('wires the observer to sound playback and cleans it up on unload', async () => {
    await plugin.onload()

    expect(initSpy).toHaveBeenCalledTimes(1)
    expect(observe).toHaveBeenCalledWith((globalThis as any).activeDocument.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-task'],
      attributeOldValue: true,
    })
    expect(observerCallback).not.toBeNull()

    const checkbox = (checked: boolean) =>
      ({
        checked,
        classList: { contains: () => true },
      }) as unknown as HTMLElement
    const mutation = (target: HTMLElement, oldValue: string | null) =>
      ({
        type: 'attributes',
        attributeName: 'data-task',
        target,
        oldValue,
      }) as unknown as MutationRecord

    observerCallback!([mutation(checkbox(true), null)])
    expect(playTickSpy).toHaveBeenCalledTimes(1)
    expect(playUntickSpy).not.toHaveBeenCalled()

    observerCallback!([mutation(checkbox(false), 'x')])
    expect(playUntickSpy).toHaveBeenCalledTimes(1)

    const cleanup = (plugin.register as unknown as jest.Mock).mock.calls[0][0]
    cleanup()
    expect(disconnect).toHaveBeenCalledTimes(1)

    plugin.onunload()
    expect(unloadSpy).toHaveBeenCalledTimes(1)
  })
})
