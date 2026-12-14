import { beforeEach, describe, expect, it, jest, mock } from 'bun:test'
import TickTones from '../main'
import { DEFAULT_SETTINGS } from '../src/types'

mock.module('howler', () => ({
  Howl: jest.fn(() => ({ volume: jest.fn(), play: jest.fn(), unload: jest.fn() })),
}))

describe('TickTones.saveSettings', () => {
  let plugin: TickTones
  let saveData: jest.Mock

  beforeEach(() => {
    plugin = new TickTones({} as any, {} as any)
    plugin.settings = { ...DEFAULT_SETTINGS }
    saveData = jest.fn(async () => undefined)
    ;(plugin as any).saveData = saveData
  })

  it('coalesces rapid saves into one write', async () => {
    for (let i = 0; i < 200; i++) {
      plugin.settings.tickSoundVolume = i / 1000
      plugin.saveSettings()
    }

    expect(saveData).not.toHaveBeenCalled()

    await new Promise((resolve) => setTimeout(resolve, 350))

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

    await new Promise((resolve) => setTimeout(resolve, 350))

    expect(saveData).toHaveBeenCalledTimes(1)
  })
})
