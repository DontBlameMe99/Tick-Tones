import { type App, normalizePath, type Vault } from 'obsidian'

const MIME_TYPES: Record<string, string> = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
}

export class SoundLoader {
  private vault: Vault
  private assetsPath: string

  constructor(app: App, pluginDir: string) {
    this.vault = app.vault
    this.assetsPath = normalizePath(`${pluginDir}/assets`)
  }

  public async loadSounds(): Promise<Record<string, string>> {
    const soundFiles: Record<string, string> = {}
    try {
      const assetsExist = await this.vault.adapter.exists(this.assetsPath)
      if (!assetsExist) {
        console.error('Assets folder not found:', this.assetsPath)
        return soundFiles
      }
      const files = await this.vault.adapter.list(this.assetsPath)
      for (const file of files.files) {
        const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
        const mimeType = MIME_TYPES[ext]
        if (!mimeType) continue
        const fileName = file.slice(file.lastIndexOf('/') + 1, file.lastIndexOf('.'))
        const fileData = await this.vault.adapter.readBinary(file)
        const base64Data = uint8ToBase64(new Uint8Array(fileData))
        soundFiles[fileName] = `data:${mimeType};base64,${base64Data}`
      }
    } catch (err) {
      console.error('Error loading sounds:', err)
    }
    return soundFiles
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 24 * 1024) {
    const chunk = bytes.subarray(i, i + 24 * 1024)
    parts.push(btoa(Reflect.apply(String.fromCharCode, null, chunk as unknown as number[])))
  }
  return parts.join('')
}
