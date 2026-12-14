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
      stat: jest.fn().mockResolvedValue({ type: 'file', size: 100, mtime: 0 }),
    }
    app = { vault: { adapter } }
  })

  it('returns empty object if assets folder does not exist', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})

    adapter.exists.mockResolvedValue(false)

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    expect(adapter.exists).toHaveBeenCalledWith('/plugins/my-plugin/assets')
    expect(sounds).toEqual({})
    errorSpy.mockRestore()
  })

  it('lists only supported audio files by path without reading contents', async () => {
    adapter.exists.mockResolvedValue(true)
    adapter.list.mockResolvedValue({
      files: [
        '/plugins/my-plugin/assets/ding.mp3',
        '/plugins/my-plugin/assets/bloop.wav',
        '/plugins/my-plugin/assets/readme.txt',
        '/plugins/my-plugin/assets/sound.ogg',
        '/plugins/my-plugin/assets/my.sound.wav',
      ],
    })

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    expect(sounds).toEqual({
      ding: '/plugins/my-plugin/assets/ding.mp3',
      bloop: '/plugins/my-plugin/assets/bloop.wav',
      sound: '/plugins/my-plugin/assets/sound.ogg',
      'my.sound': '/plugins/my-plugin/assets/my.sound.wav',
    })
    expect(adapter.readBinary).not.toHaveBeenCalled()
  })

  it('loadSoundData encodes a file as a base64 data URI', async () => {
    adapter.readBinary.mockResolvedValue([100, 105, 110, 103])

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const uri = await loader.loadSoundData('/plugins/my-plugin/assets/ding.mp3')

    expect(adapter.readBinary).toHaveBeenCalledWith('/plugins/my-plugin/assets/ding.mp3')
    expect(uri).toMatch(/^data:audio\/mpeg;base64,/)
    expect(uri).toContain(Buffer.from('ding', 'binary').toString('base64'))
  })

  it('encodes all 256 byte values exactly', async () => {
    const allBytes = Array.from({ length: 256 }, (_, i) => i)
    adapter.readBinary.mockResolvedValue(allBytes)

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const uri = await loader.loadSoundData('/plugins/my-plugin/assets/full.wav')

    const base64 = uri.split(',')[1]
    expect(Array.from(Buffer.from(base64, 'base64'))).toEqual(allBytes)
  })

  it('encodes multiple chunks exactly without Buffer', async () => {
    const bytes = Array.from({ length: 60_000 }, (_, i) => (i * 37) & 0xff)
    adapter.readBinary.mockResolvedValue(bytes)

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Buffer')
    let uri!: string
    Object.defineProperty(globalThis, 'Buffer', {
      value: undefined,
      configurable: true,
      writable: true,
    })
    try {
      uri = await loader.loadSoundData('/plugins/my-plugin/assets/large.wav')
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'Buffer', descriptor)
      } else {
        Reflect.deleteProperty(globalThis, 'Buffer')
      }
    }

    const base64 = uri.split(',')[1]
    expect(Array.from(Buffer.from(base64, 'base64'))).toEqual(bytes)
  })

  it('handles errors gracefully and returns empty object', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})

    adapter.exists.mockRejectedValue(new Error('adapter error'))

    const loader = new SoundLoader(app, '/plugins/my-plugin')
    const sounds = await loader.loadSounds()

    expect(sounds).toEqual({})
    errorSpy.mockRestore()
  })
})
