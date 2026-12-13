import { Plugin } from 'obsidian'
import { handleCheckboxMutation } from 'src/mutationHandler'
import { TickTonesSettingsTab } from 'src/settings'
import { SoundManager } from 'src/soundManager'
import { DEFAULT_SETTINGS, type TickTonesSettings } from 'src/types'

export default class TickTones extends Plugin {
  settings: TickTonesSettings = DEFAULT_SETTINGS
  private soundManager!: SoundManager

  async onload() {
    await this.loadSettings()
    this.soundManager = new SoundManager(this.app, this.settings, this.manifest.dir!)
    await this.soundManager.init()
    this.addSettingTab(new TickTonesSettingsTab(this.app, this, this.soundManager))
    const observer = new MutationObserver((mutations) =>
      handleCheckboxMutation(
        mutations,
        () => void this.soundManager.playTickSound(),
        () => void this.soundManager.playUntickSound()
      )
    )
    observer.observe(activeDocument.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-task'],
      attributeOldValue: true,
    })
    this.register(() => observer.disconnect())
  }

  onunload() {
    this.soundManager?.unload()
  }

  private async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData().catch(() => null))
  }

  saveSettings() {
    this.saveData(this.settings).catch((err) => console.error('Failed to save settings.', err))
  }
}
