import { beforeEach, describe, expect, it, jest } from 'bun:test'
import { SoundLoader } from 'src/soundLoader'

describe('SoundLoader', () => {
  let app: any
  let adapter: any

  beforeEach(() => {
    adapter = {
      exists: jest.fn(),
      list: jest.fn(),
      readBinary: jest.fn(),
    }
    app = { vault: { adapter } }
  })

  it('returns empty object if assets folder does not exist', async () => {
    // Turn off console.error
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})

    adapter.exists.mockResolvedValue(false)

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    expect(adapter.exists).toHaveBeenCalledWith('/plugins/my-plugin/assets')
    expect(sounds).toEqual({})
    errorSpy.mockRestore()
  })

  it('loads only supported audio files and encodes as base64', async () => {
    adapter.exists.mockResolvedValue(true)
    adapter.list.mockResolvedValue({
      files: [
        '/plugins/my-plugin/assets/ding.mp3',
        '/plugins/my-plugin/assets/bloop.wav',
        '/plugins/my-plugin/assets/readme.txt', // unsupported
        '/plugins/my-plugin/assets/sound.ogg',
        '/plugins/my-plugin/assets/my.sound.wav',
      ],
    })

    // Mock readBinary for each file
    adapter.readBinary
      .mockResolvedValueOnce([100, 105, 110, 103]) // "ding"
      .mockResolvedValueOnce([98, 108, 111, 111, 112]) // "bloop"
      .mockResolvedValueOnce([115, 111, 117, 110, 100]) // "sound"
      .mockResolvedValueOnce([120]) // "x"

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    // Validate keys and values
    expect(Object.keys(sounds).sort()).toEqual(['bloop', 'ding', 'my.sound', 'sound'])
    expect(sounds.ding).toMatch(/^data:audio\/mpeg;base64,/)
    expect(sounds.bloop).toMatch(/^data:audio\/wav;base64,/)
    expect(sounds.sound).toMatch(/^data:audio\/ogg;base64,/)

    // Validate actual base64 content
    const base64ForDing = Buffer.from('ding', 'binary').toString('base64')
    expect(sounds.ding).toContain(base64ForDing)
  })

  it('encodes all 256 byte values exactly', async () => {
    adapter.exists.mockResolvedValue(true)
    adapter.list.mockResolvedValue({
      files: ['/plugins/my-plugin/assets/full.wav'],
    })
    const allBytes = Array.from({ length: 256 }, (_, i) => i)
    adapter.readBinary.mockResolvedValue(allBytes)

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    const base64 = sounds.full.split(',')[1]
    expect(Array.from(Buffer.from(base64, 'base64'))).toEqual(allBytes)
  })

  it('encodes multiple chunks exactly without Buffer', async () => {
    adapter.exists.mockResolvedValue(true)
    adapter.list.mockResolvedValue({
      files: ['/plugins/my-plugin/assets/large.wav'],
    })
    const bytes = Array.from({ length: 60_000 }, (_, i) => (i * 37) & 0xff)
    adapter.readBinary.mockResolvedValue(bytes)

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Buffer')
    let sounds!: Record<string, string>
    Object.defineProperty(globalThis, 'Buffer', {
      value: undefined,
      configurable: true,
      writable: true,
    })
    try {
      sounds = await loader.loadSounds()
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'Buffer', descriptor)
      } else {
        Reflect.deleteProperty(globalThis, 'Buffer')
      }
    }

    const base64 = sounds.large.split(',')[1]
    expect(Array.from(Buffer.from(base64, 'base64'))).toEqual(bytes)
  })

  it('handles errors gracefully and returns empty object', async () => {
    // Turn off console.error
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})

    adapter.exists.mockRejectedValue(new Error('adapter error'))

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    expect(sounds).toEqual({})
    errorSpy.mockRestore()
  })
})
