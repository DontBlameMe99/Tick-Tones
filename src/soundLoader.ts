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

  /**
   * Lists the supported, non-empty audio files in the plugin's assets folder.
   * File contents are read lazily by loadSoundData, so startup pays only for
   * the listing, one metadata stat per file, and no encoding.
   * @returns Record mapping sound names to vault file paths
   */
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
      const entries = await Promise.all(
        files.files.map(async (file) => {
          try {
            const baseName = file.split('/').pop()!
            const ext = baseName.slice(baseName.lastIndexOf('.')).toLowerCase()
            if (!MIME_TYPES[ext]) return null
            const stat = await this.vault.adapter.stat(file)
            if (!stat?.size) {
              console.error(`Skipping empty sound file: "${file}"`)
              return null
            }
            // Stem is the basename minus only the final extension, so
            // "my.sound.mp3" keeps its dot.
            const stem = baseName.slice(0, baseName.length - ext.length) || baseName
            return { stem, baseName, file }
          } catch (err) {
            console.error(`Error loading sound "${file}":`, err)
            return null
          }
        })
      )
      for (const entry of entries) {
        if (!entry) continue
        // A same-stem file with another extension falls back to its full
        // basename so both stay reachable.
        soundFiles[uniqueSoundName(entry.stem, entry.baseName, soundFiles)] = entry.file
      }
    } catch (err) {
      console.error('Error loading sounds:', err)
    }
    return soundFiles
  }

  /**
   * Reads one sound file and encodes it as a base64 data URI.
   * Callers cache the result, so each file is encoded at most once.
   */
  public async loadSoundData(filePath: string): Promise<string> {
    const baseName = filePath.split('/').pop()!
    const ext = baseName.slice(baseName.lastIndexOf('.')).toLowerCase()
    const fileData = await this.vault.adapter.readBinary(filePath)
    if (fileData.byteLength === 0) {
      throw new Error(`Empty sound file: "${filePath}"`)
    }
    const base64Data = uint8ToBase64(new Uint8Array(fileData))
    return `data:${MIME_TYPES[ext] ?? 'audio/wav'};base64,${base64Data}`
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
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 24 * 1024) {
    const chunk = bytes.subarray(i, i + 24 * 1024)
    parts.push(btoa(Reflect.apply(String.fromCharCode, null, chunk as unknown as number[])))
  }
  return parts.join('')
}
