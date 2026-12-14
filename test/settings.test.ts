import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'
import type { App } from 'obsidian'
import { Notice, requestUrl } from 'obsidian'
import type TickTones from '../main'
import { TickTonesSettingsTab } from '../src/settings'
import type { SoundManager } from '../src/soundManager'
import { DEFAULT_SETTINGS } from '../src/types'

const getGroup = (definitions: any[], heading: string) =>
  definitions.find((item) => item.type === 'group' && item.heading === heading)

const isVisible = (visible: boolean | (() => boolean) | undefined) =>
  typeof visible === 'function' ? visible() : visible !== false

function renderSoundList(item: any) {
  const buttons: any[] = []
  const mockCreateEl = jest.fn((type: string, options: any) => {
    const button = {
      type,
      onclick: null as null | (() => void),
      addClass: jest.fn(),
      removeClass: jest.fn(),
      ...options,
    }
    buttons.push(button)
    return button
  })
  const mockControlEl = {
    empty: jest.fn(),
    createDiv: jest.fn().mockReturnValue({ createEl: mockCreateEl }),
  }
  const mockSetting = {
    setName: jest.fn().mockReturnThis(),
    setDesc: jest.fn().mockReturnThis(),
    controlEl: mockControlEl,
  }
  item.render(mockSetting, {} as any)
  return { buttons, mockControlEl, mockSetting }
}

function renderFirstButton(item: any) {
  const mockButton: any = {
    click: null,
    setIcon: jest.fn().mockReturnThis(),
    setTooltip: jest.fn().mockReturnThis(),
    setDisabled: jest.fn().mockReturnThis(),
    onClick: jest.fn((cb: any) => {
      mockButton.click = cb
    }),
  }
  const mockSetting: any = {
    setName: jest.fn().mockReturnThis(),
    setDesc: jest.fn().mockReturnThis(),
    addButton: jest.fn((cb: (button: any) => void) => {
      cb(mockButton)
      return mockSetting
    }),
  }
  item.render(mockSetting, {} as any)
  return mockButton
}

describe('TickTonesSettingsTab', () => {
  let app: App
  let plugin: TickTones
  let soundManager: SoundManager
  let tab: TickTonesSettingsTab

  beforeEach(() => {
    jest.clearAllMocks()
    app = {} as App
    plugin = {
      settings: { ...DEFAULT_SETTINGS },
      saveSettings: jest.fn(),
    } as any
    soundManager = {
      getSounds: jest.fn().mockReturnValue([]),
      reloadSounds: jest.fn().mockResolvedValue(undefined),
      playTickSound: jest.fn().mockResolvedValue(undefined),
      playUntickSound: jest.fn().mockResolvedValue(undefined),
    } as any
    tab = new TickTonesSettingsTab(app, plugin, soundManager)
  })

  it('shows the welcome group without sounds and tick/untick controls with sounds', () => {
    let definitions = tab.getSettingDefinitions()
    const welcome = getGroup(definitions, 'Get started')
    expect(isVisible(welcome.visible)).toBe(true)
    expect(isVisible(getGroup(definitions, 'Tick sound').visible)).toBe(false)
    expect(isVisible(getGroup(definitions, 'Untick sound').visible)).toBe(false)

    soundManager.getSounds = jest.fn().mockReturnValue(['lorem', 'ipsum'])
    definitions = tab.getSettingDefinitions()
    expect(isVisible(getGroup(definitions, 'Get started').visible)).toBe(false)
    const tickGroup = getGroup(definitions, 'Tick sound')
    expect(isVisible(tickGroup.visible)).toBe(true)
    expect(isVisible(getGroup(definitions, 'Untick sound').visible)).toBe(true)

    const dropdown = tickGroup.items.find((item: any) => item.name === 'Single sound')
    expect(dropdown.control.type).toBe('dropdown')
    expect(dropdown.control.options).toEqual({ lorem: 'lorem', ipsum: 'ipsum' })
    expect(isVisible(dropdown.visible)).toBe(true)
  })

  it('maps toggle and volume controls to stored settings', () => {
    tab.setControlValue('tickSoundEnabled', false)
    expect(plugin.settings.tickSoundEnabled).toBe(false)
    expect(plugin.saveSettings).toHaveBeenCalled()
    expect(tab.update as jest.Mock).not.toHaveBeenCalled()
    expect(tab.refreshDomState as jest.Mock).toHaveBeenCalled()

    ;(tab.refreshDomState as jest.Mock).mockClear()
    expect(tab.getControlValue('tickSoundVolume')).toBe(60)
    tab.setControlValue('tickSoundVolume', 75)
    expect(plugin.settings.tickSoundVolume).toBeCloseTo(0.75)

    expect(tab.getControlValue('untickSoundVolume')).toBe(60)
    tab.setControlValue('untickSoundVolume', 25)
    expect(plugin.settings.untickSoundVolume).toBeCloseTo(0.25)
    expect(plugin.saveSettings).toHaveBeenCalled()
    expect(tab.refreshDomState as jest.Mock).not.toHaveBeenCalled()
  })

  it('renders tick and untick random lists and toggles sounds in each', () => {
    soundManager.getSounds = jest.fn().mockReturnValue(['lorem', 'ipsum', 'dolor'])
    plugin.settings.tickSoundEnabled = true
    plugin.settings.useRandomTickSound = true
    plugin.settings.tickSounds = ['lorem']
    plugin.settings.untickSoundEnabled = true
    plugin.settings.useRandomUntickSound = true
    plugin.settings.untickSounds = ['lorem']

    const definitions = tab.getSettingDefinitions()
    const tickItem = getGroup(definitions, 'Tick sound').items.find(
      (item: any) => item.name === 'Sounds'
    )
    const tick = renderSoundList(tickItem)
    expect(tick.mockControlEl.createDiv).toHaveBeenCalledWith('tick-sound-list')
    expect(tick.buttons).toHaveLength(3)
    expect(tick.buttons[0].cls).toBe('tick-sound-btn mod-cta')
    expect(tick.buttons[1].cls).toBe('tick-sound-btn')

    tick.buttons[1].onclick?.()
    expect(plugin.settings.tickSounds).toContain('ipsum')
    expect(plugin.saveSettings).toHaveBeenCalled()
    expect(tick.buttons[1].addClass).toHaveBeenCalledWith('mod-cta')

    tick.buttons[0].onclick?.()
    expect(plugin.settings.tickSounds).not.toContain('lorem')
    expect(tick.buttons[0].removeClass).toHaveBeenCalledWith('mod-cta')

    const untickItem = getGroup(definitions, 'Untick sound').items.find(
      (item: any) => item.name === 'Sounds'
    )
    const untick = renderSoundList(untickItem)
    expect(untick.mockControlEl.createDiv).toHaveBeenCalledWith('untick-sound-list')
    expect(untick.buttons).toHaveLength(3)
    expect(untick.buttons[0].cls).toBe('mod-cta')
    expect(untick.buttons[1].cls).toBe('')
    ;(plugin.saveSettings as unknown as jest.Mock).mockClear()
    untick.buttons[1].onclick?.()
    expect(plugin.saveSettings).toHaveBeenCalled()
    expect(plugin.settings.untickSounds).toContain('ipsum')
    expect(untick.buttons[1].addClass).toHaveBeenCalledWith('mod-cta')

    untick.buttons[0].onclick?.()
    expect(plugin.settings.untickSounds).not.toContain('lorem')
    expect(untick.buttons[0].removeClass).toHaveBeenCalledWith('mod-cta')

    plugin.settings.tickSounds = []
    plugin.settings.untickSounds = []
    const emptyDefinitions = tab.getSettingDefinitions()
    const emptyTickItem = getGroup(emptyDefinitions, 'Tick sound').items.find(
      (item: any) => item.name === 'Sounds'
    )
    const emptyTick = renderSoundList(emptyTickItem)
    expect(emptyTick.mockSetting.setDesc).toHaveBeenCalledWith(
      'Click a sound above to add it to the rotation.'
    )
    const emptyUntickItem = getGroup(emptyDefinitions, 'Untick sound').items.find(
      (item: any) => item.name === 'Sounds'
    )
    const emptyUntick = renderSoundList(emptyUntickItem)
    expect(emptyUntick.mockSetting.setDesc).toHaveBeenCalledWith(
      'Click a sound above to add it to the rotation.'
    )
  })

  it('reloads sounds and updates when the reload button is clicked', async () => {
    const definitions = tab.getSettingDefinitions()
    const reloadItem = getGroup(definitions, 'Sound files').items[0]
    const button = renderFirstButton(reloadItem)

    await button.click()

    expect(soundManager.reloadSounds).toHaveBeenCalled()
    expect(tab.update as jest.Mock).toHaveBeenCalled()
  })

  describe('downloadSampleSounds', () => {
    let mockAdapter: { mkdir: jest.Mock; writeBinary: jest.Mock }

    beforeEach(() => {
      mockAdapter = {
        mkdir: jest.fn().mockResolvedValue(undefined),
        writeBinary: jest.fn().mockResolvedValue(undefined),
      }
      ;(app as any).vault = { adapter: mockAdapter }
      ;(plugin as any).manifest = { dir: '.obsidian/plugins/tick-tones' }
      ;(plugin as any).app = app
      ;(requestUrl as any).mockResolvedValue({
        status: 200,
        arrayBuffer: new ArrayBuffer(8),
      })
    })

    afterEach(() => {
      jest.clearAllMocks()
      ;(app as any).vault = undefined
      ;(plugin as any).manifest = undefined
      ;(plugin as any).app = undefined
    })

    it('downloads sample sounds successfully', async () => {
      await (tab as any).downloadSampleSounds()

      expect(requestUrl).toHaveBeenCalledTimes(2)
      expect(requestUrl).toHaveBeenCalledWith(
        'https://raw.githubusercontent.com/DontBlameMeDev/Tick-Tones/main/assets/Microsoft_ToDo.wav'
      )
      expect(requestUrl).toHaveBeenCalledWith(
        'https://raw.githubusercontent.com/DontBlameMeDev/Tick-Tones/main/assets/Task_Completed.wav'
      )
      expect(mockAdapter.mkdir).toHaveBeenCalledWith('.obsidian/plugins/tick-tones/assets')
      expect(mockAdapter.writeBinary).toHaveBeenCalledTimes(2)
      expect(Notice).toHaveBeenCalledWith('Downloaded 2 sample sounds.')
    })

    it('reports failures for network errors and HTTP error statuses', async () => {
      ;(requestUrl as any).mockRejectedValue(new Error('Network error'))
      await (tab as any).downloadSampleSounds()
      expect(Notice).toHaveBeenCalledWith('Failed to download Microsoft_ToDo.wav')
      expect(Notice).toHaveBeenCalledWith('Failed to download Task_Completed.wav')
      expect(mockAdapter.writeBinary).not.toHaveBeenCalled()

      jest.clearAllMocks()
      mockAdapter.writeBinary.mockClear()
      ;(requestUrl as any).mockResolvedValue({
        status: 404,
        arrayBuffer: new ArrayBuffer(0),
      })
      await (tab as any).downloadSampleSounds()
      expect(Notice).toHaveBeenCalledWith('Failed to download Microsoft_ToDo.wav')
      expect(Notice).toHaveBeenCalledWith('Failed to download Task_Completed.wav')
      expect(mockAdapter.writeBinary).not.toHaveBeenCalled()
    })

    it('handles partial download failure', async () => {
      ;(requestUrl as any)
        .mockResolvedValueOnce({ status: 200, arrayBuffer: new ArrayBuffer(8) })
        .mockResolvedValueOnce({ status: 500, arrayBuffer: new ArrayBuffer(0) })

      await (tab as any).downloadSampleSounds()

      expect(mockAdapter.writeBinary).toHaveBeenCalledTimes(1)
      expect(Notice).toHaveBeenCalledWith('Failed to download Task_Completed.wav')
      expect(Notice).toHaveBeenCalledWith('Downloaded 1 sample sound.')
    })

    it('continues when the sounds folder already exists', async () => {
      mockAdapter.mkdir = jest.fn().mockRejectedValue(new Error('folder exists'))

      await (tab as any).downloadSampleSounds()

      expect(mockAdapter.writeBinary).toHaveBeenCalledTimes(2)
      expect(Notice).toHaveBeenCalledWith('Downloaded 2 sample sounds.')
    })
  })

  it('downloads, reloads, and updates when the welcome download button is clicked', async () => {
    const mockAdapter = {
      mkdir: jest.fn().mockResolvedValue(undefined),
      writeBinary: jest.fn().mockResolvedValue(undefined),
    }
    ;(app as any).vault = { adapter: mockAdapter }
    ;(plugin as any).manifest = { dir: '.obsidian/plugins/tick-tones' }
    ;(plugin as any).app = app
    ;(requestUrl as any).mockResolvedValue({
      status: 200,
      arrayBuffer: new ArrayBuffer(8),
    })

    const definitions = tab.getSettingDefinitions()
    const downloadItem = getGroup(definitions, 'Get started').items.find(
      (item: any) => item.name === ''
    )
    const button = renderFirstButton(downloadItem)
    await button.click()

    expect(requestUrl).toHaveBeenCalled()
    expect(soundManager.reloadSounds).toHaveBeenCalled()
    expect(tab.update as jest.Mock).toHaveBeenCalled()

    ;(app as any).vault = undefined
    ;(plugin as any).manifest = undefined
    ;(plugin as any).app = undefined
  })

  it('previews tick and untick sounds and hides previews while disabled', () => {
    soundManager.getSounds = jest.fn().mockReturnValue(['lorem', 'ipsum'])
    plugin.settings.tickSoundEnabled = true
    plugin.settings.untickSoundEnabled = true

    let definitions = tab.getSettingDefinitions()
    const tickPreview = getGroup(definitions, 'Tick sound').items.find(
      (item: any) => item.name === ''
    )
    const untickPreview = getGroup(definitions, 'Untick sound').items.find(
      (item: any) => item.name === ''
    )
    expect(isVisible(tickPreview.visible)).toBe(true)
    expect(isVisible(untickPreview.visible)).toBe(true)

    renderFirstButton(tickPreview).click()
    expect(soundManager.playTickSound).toHaveBeenCalled()

    renderFirstButton(untickPreview).click()
    expect(soundManager.playUntickSound).toHaveBeenCalled()

    plugin.settings.tickSoundEnabled = false
    plugin.settings.untickSoundEnabled = false
    definitions = tab.getSettingDefinitions()
    const tickHidden = getGroup(definitions, 'Tick sound').items.find(
      (item: any) => item.name === ''
    )
    const untickHidden = getGroup(definitions, 'Untick sound').items.find(
      (item: any) => item.name === ''
    )
    expect(isVisible(tickHidden.visible)).toBe(false)
    expect(isVisible(untickHidden.visible)).toBe(false)
  })
})
