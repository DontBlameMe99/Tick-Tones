import {
  type App,
  FileSystemAdapter,
  Notice,
  normalizePath,
  type Plugin,
  PluginSettingTab,
  requestUrl,
  type Setting,
  type SettingDefinitionItem,
  type SettingDefinitionRender,
} from 'obsidian'
import type { SoundManager } from './soundManager'
import { DEFAULT_SETTINGS, sanitizeVolume, type TickTonesSettings } from './types'

const SAMPLE_SOUNDS = [
  'https://raw.githubusercontent.com/DontBlameMe99/Tick-Tones/main/assets/Microsoft_ToDo.wav',
  'https://raw.githubusercontent.com/DontBlameMe99/Tick-Tones/main/assets/Task_Completed.wav',
]
const sampleName = (url: string) => url.split('/').pop()!

type Key = keyof TickTonesSettings
type ButtonSpec = { name: string; desc: string; icon: string; tooltip: string; onClick: () => void }

interface SettingsPlugin extends Plugin {
  settings: TickTonesSettings
  saveSettings(): void
}

export class TickTonesSettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: SettingsPlugin,
    private soundManager: SoundManager
  ) {
    super(app, plugin)
  }

  private async openSoundsFolder(): Promise<void> {
    const adapter = this.plugin.app.vault.adapter
    if (adapter instanceof FileSystemAdapter) {
      const assetsPath = normalizePath(
        `${adapter.getBasePath()}/${this.plugin.manifest.dir}/assets`
      )
      await this.plugin.app.vault.adapter.mkdir(assetsPath).catch(() => {})
      require('electron').shell.openPath(assetsPath)
    }
  }
  private async downloadSampleSounds(): Promise<void> {
    const adapter = this.plugin.app.vault.adapter
    const assetsPath = normalizePath(`${this.plugin.manifest.dir}/assets`)
    await adapter.mkdir(assetsPath).catch(() => {})
    const results = await Promise.allSettled(
      SAMPLE_SOUNDS.map(async (url) => {
        const response = await requestUrl(url)
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`)
        const filePath = normalizePath(`${assetsPath}/${sampleName(url)}`)
        await adapter.writeBinary(filePath, response.arrayBuffer)
      })
    )
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        console.error(
          `Failed to download sample sound: ${sampleName(SAMPLE_SOUNDS[i])}`,
          result.reason
        )
        new Notice(`Failed to download ${sampleName(SAMPLE_SOUNDS[i])}`)
      }
    })
    const downloaded = results.filter((r) => r.status === 'fulfilled').length
    new Notice(`Downloaded ${downloaded} sample sound${downloaded === 1 ? '' : 's'}.`)
  }

  private buttonItem(spec: ButtonSpec, name = ''): SettingDefinitionRender {
    return {
      name,
      render: (setting: Setting) => {
        setting.setName(spec.name).setDesc(spec.desc)
        setting.addButton((button) =>
          button.setIcon(spec.icon).setTooltip(spec.tooltip).onClick(spec.onClick)
        )
      },
    }
  }

  private soundGroup(label: 'tick' | 'untick', sounds: string[]): SettingDefinitionItem<Key> {
    const cap = `${label[0].toUpperCase()}${label.slice(1)}`
    const key = (suffix: string) => `${label}${suffix}` as Key
    const enabledKey = key('SoundEnabled')
    const enabled = () => this.plugin.settings[enabledKey] as boolean
    const randomKey = `useRandom${cap}Sound` as Key
    const randomEnabled = () => this.plugin.settings[randomKey] as boolean
    const soundOptions = Object.fromEntries(sounds.map((s) => [s, s]))
    return {
      type: 'group',
      heading: `${cap} sound`,
      visible: sounds.length > 0,
      items: [
        {
          name: 'Enabled',
          desc: `Play a sound when you ${label} a checkbox.`,
          control: { type: 'toggle', key: enabledKey },
        },
        {
          name: 'Random',
          desc: 'Pick from a selection of sounds each time.',
          visible: enabled,
          control: { type: 'toggle', key: randomKey },
        },
        {
          name: 'Sounds',
          desc: 'Click a sound to add or remove it from the rotation.',
          visible: () => enabled() && randomEnabled(),
          render: (setting: Setting) => {
            setting.setName('Sounds')
            const selected = this.plugin.settings[key('Sounds')] as string[]
            const updateDesc = () => {
              const available = selected.filter((sound) => sounds.includes(sound))
              setting.setDesc(
                available.length > 0
                  ? `${available.length} selected: ${available.join(', ')}`
                  : 'Click a sound above to add it to the rotation.'
              )
            }
            updateDesc()
            setting.controlEl.empty()
            const list = setting.controlEl.createDiv(`${label}-sound-list`)
            sounds.forEach((sound) => {
              const btnClass = label === 'tick' ? 'tick-sound-btn' : ''
              const cls = [btnClass, selected.includes(sound) && 'mod-cta']
                .filter(Boolean)
                .join(' ')
              const button = list.createEl('button', { text: sound, cls })
              button.onclick = () => {
                const idx = selected.indexOf(sound)
                if (idx >= 0) {
                  selected.splice(idx, 1)
                  button.removeClass('mod-cta')
                } else {
                  selected.push(sound)
                  button.addClass('mod-cta')
                }
                this.plugin.saveSettings()
                updateDesc()
              }
            })
          },
        },
        {
          name: 'Single sound',
          desc: `Pick a single sound to play on ${label}.`,
          visible: () => enabled() && !randomEnabled(),
          control: { type: 'dropdown', key: key('Sound'), options: soundOptions },
        },
        {
          name: 'Volume',
          desc: `How loud the ${label} sound plays.`,
          visible: enabled,
          control: { type: 'slider', key: key('SoundVolume'), min: 1, max: 100, step: 1 },
        },
        {
          ...this.buttonItem({
            name: 'Preview',
            desc: `Play the current ${label} sound to test it.`,
            icon: 'play',
            tooltip: `Play ${label} sound`,
            onClick: () =>
              label === 'tick'
                ? this.soundManager.playTickSound()
                : this.soundManager.playUntickSound(),
          }),
          visible: enabled,
        },
      ],
    }
  }

  public getSettingDefinitions(): SettingDefinitionItem<Key>[] {
    const sounds = this.soundManager.getSounds()
    return [
      {
        type: 'group',
        heading: 'Get started',
        visible: sounds.length === 0,
        items: [
          { name: 'Drop your audio files into the plugin sounds folder, then reload below.' },
          this.buttonItem({
            name: 'Download sample sounds',
            desc: 'Get started with pre-made sounds.',
            icon: 'download',
            tooltip: 'Download sample sounds',
            onClick: async () => {
              await this.downloadSampleSounds()
              await this.soundManager.reloadSounds()
              this.update()
            },
          }),
          this.buttonItem(
            {
              name: 'New to Tick Tones?',
              desc: 'Head over to Tangled for guides and examples.',
              icon: 'external-link',
              tooltip: 'Open Tangled',
              onClick: () =>
                window.open('https://tangled.org/dontblameme.dontblameme.dev/tick-tones'),
            },
            'New to Tick Tones?'
          ),
        ],
      },
      this.soundGroup('tick', sounds),
      this.soundGroup('untick', sounds),
      {
        type: 'group',
        heading: 'Sound files',
        items: [
          {
            name: 'Open the sounds folder to add or remove audio files, then reload.',
            render: (setting: Setting) => {
              setting.addButton((button) =>
                button
                  .setIcon('folder-open')
                  .setTooltip('Open sounds folder')
                  .onClick(() => this.openSoundsFolder())
              )
              setting.addButton((button) =>
                button
                  .setIcon('refresh-cw')
                  .setTooltip('Reload sounds')
                  .onClick(async () => {
                    button.setDisabled(true)
                    button.setIcon('loader')
                    try {
                      await this.soundManager.reloadSounds()
                      this.update()
                    } catch (err) {
                      console.error('Failed to reload sounds.', err)
                    } finally {
                      button.setDisabled(false)
                      button.setIcon('refresh-cw')
                    }
                  })
              )
            },
          },
        ],
      },
    ]
  }

  public getControlValue(key: string): unknown {
    const settings = this.plugin.settings as unknown as Record<string, unknown>
    return key === 'tickSoundVolume' || key === 'untickSoundVolume'
      ? Math.round(Number(settings[key]) * 100)
      : settings[key]
  }

  public setControlValue(key: string, value: unknown): void {
    if (!Object.hasOwn(DEFAULT_SETTINGS, key)) return
    const settings = this.plugin.settings as unknown as Record<string, unknown>
    settings[key] =
      key === 'tickSoundVolume' || key === 'untickSoundVolume'
        ? sanitizeVolume(
            Number(value) / 100,
            key === 'tickSoundVolume'
              ? DEFAULT_SETTINGS.tickSoundVolume
              : DEFAULT_SETTINGS.untickSoundVolume
          )
        : value
    this.plugin.saveSettings()
    // No setting visibility depends on a volume value, so slider drags skip the DOM refresh.
    if (key !== 'tickSoundVolume' && key !== 'untickSoundVolume') {
      this.refreshDomState()
    }
  }
}
