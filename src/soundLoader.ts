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
    // Null prototype: a sound literally named "__proto__" or "toString" must be
    // an ordinary own key, not prototype machinery.
    const soundFiles: Record<string, string> = Object.create(null)
    try {
      const assetsExist = await this.vault.adapter.exists(this.assetsPath)
      if (!assetsExist) {
        console.error('Assets folder not found:', this.assetsPath)
        return soundFiles
      }
      const files = await this.vault.adapter.list(this.assetsPath)
      for (const file of files.files) {
        try {
          const baseName = file.split('/').pop()!
          const ext = baseName.slice(baseName.lastIndexOf('.')).toLowerCase()
          const mimeType = MIME_TYPES[ext]
          if (!mimeType) continue
          const fileData = await this.vault.adapter.readBinary(file)
          if (fileData.byteLength === 0) {
            console.error(`Skipping empty sound file: "${file}"`)
            continue
          }
          const base64Data = uint8ToBase64(new Uint8Array(fileData))
          // Stem is the basename minus only the final extension, so
          // "my.sound.mp3" keeps its dot. A same-stem file with another
          // extension falls back to its full basename so both stay reachable.
          const stem = baseName.slice(0, baseName.length - ext.length) || baseName
          soundFiles[uniqueSoundName(stem, baseName, soundFiles)] =
            `data:${mimeType};base64,${base64Data}`
        } catch (err) {
          console.error(`Error loading sound "${file}":`, err)
        }
      }
    } catch (err) {
      console.error('Error loading sounds:', err)
    }
    return soundFiles
  }
}

function uniqueSoundName(stem: string, baseName: string, taken: Record<string, string>): string {
  if (!Object.hasOwn(taken, stem)) return stem
  if (!Object.hasOwn(taken, baseName)) return baseName
  let n = 2
  while (Object.hasOwn(taken, `${stem}-${n}`)) n++
  return `${stem}-${n}`
}
function uint8ToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 24 * 1024) {
    const chunk = bytes.subarray(i, i + 24 * 1024)
    parts.push(btoa(Reflect.apply(String.fromCharCode, null, chunk as unknown as number[])))
  }
  return parts.join('')
}
