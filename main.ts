import { Plugin } from 'obsidian'
import { handleCheckboxMutation } from 'src/mutationHandler'
import { TickTonesSettingsTab } from 'src/settings'
import { SoundManager } from 'src/soundManager'
import { normalizeSettings, type TickTonesSettings } from 'src/types'

export default class TickTones extends Plugin {
  settings: TickTonesSettings = normalizeSettings(undefined)
  private soundManager!: SoundManager
  private saveTimer: ReturnType<typeof setTimeout> | null = null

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
    this.flushSettings()
    this.soundManager?.unload()
  }

  async loadSettings() {
    try {
      this.settings = normalizeSettings(await this.loadData())
    } catch {
      // Keep the current settings (defaults on first load) rather than
      // replacing a good in-memory state with defaults on a transient error.
    }
  }

  saveSettings() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.writeSettings()
    }, 250)
  }

  private flushSettings(): void {
    if (!this.saveTimer) return
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    this.writeSettings()
  }

  private writeSettings(): void {
    this.saveData(this.settings).catch((err) => console.error('Failed to save settings.', err))
  }
}
