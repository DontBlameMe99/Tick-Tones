import { jest } from 'bun:test'

export const Notice = jest.fn()
export const FileSystemAdapter = jest.fn()

export class Plugin {
  app: any
  manifest: any
  loadData = jest.fn().mockResolvedValue(null)
  saveData = jest.fn().mockResolvedValue(undefined)
  register = jest.fn()
  addSettingTab = jest.fn()
  constructor(app?: any, manifest?: any) {
    this.app = app
    this.manifest = manifest
  }
}
export const normalizePath = jest.fn((p: string) => p.replace(/\/+/g, '/'))
export const requestUrl = jest
  .fn()
  .mockResolvedValue({ status: 200, arrayBuffer: new ArrayBuffer(0) })

export class PluginSettingTab {
  app: any
  plugin: any
  update = jest.fn()
  refreshDomState = jest.fn()
  constructor(app: any, plugin: any) {
    this.app = app
    this.plugin = plugin
  }
}
