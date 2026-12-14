import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const semverTuple = (v: string) => v.split('.').map(Number)
const cmpSemver = (a: string, b: string) => {
  const [a1, a2, a3] = semverTuple(a)
  const [b1, b2, b3] = semverTuple(b)
  return a1 - b1 || a2 - b2 || a3 - b3
}

describe('invariant: release version files agree', () => {
  const pkg = readJson('package.json')
  const manifest = readJson('manifest.json')
  const versions = readJson('versions.json')

  it('package.json and manifest.json carry the same version', () => {
    expect(manifest.version).toBe(pkg.version)
  })

  it('package identity fields match the manifest', () => {
    expect(manifest.id).toBe(pkg.name)
    expect(manifest.author).toBe(pkg.author)
    expect(manifest.description).toBe(pkg.description)
  })

  it('versions.json maps the current version to manifest minAppVersion', () => {
    expect(versions[pkg.version]).toBe(manifest.minAppVersion)
  })

  it('every versions.json key and value is a plain x.y.z version', () => {
    const plain = /^\d+\.\d+\.\d+$/
    for (const [version, minAppVersion] of Object.entries(versions) as Array<[string, string]>) {
      expect(plain.test(version)).toBe(true)
      expect(plain.test(minAppVersion)).toBe(true)
    }
  })

  it('minAppVersion is non-decreasing across versions.json keys in semver order', () => {
    const sorted = Object.keys(versions).sort(cmpSemver)
    for (let i = 1; i < sorted.length; i++) {
      expect(cmpSemver(versions[sorted[i]], versions[sorted[i - 1]])).toBeGreaterThanOrEqual(0)
    }
    expect(sorted[sorted.length - 1]).toBe(pkg.version)
  })

  it('README minimum Obsidian version matches manifest minAppVersion', () => {
    const readme = readFileSync('README.md', 'utf8')
    expect(readme).toContain(`Minimum Obsidian version:** ${manifest.minAppVersion}`)
  })

  it('every downloadable sample sound exists in the repo assets and covers the defaults', () => {
    const settingsSource = readFileSync('src/settings.ts', 'utf8')
    const sampleNames = [...settingsSource.matchAll(/main\/assets\/([A-Za-z0-9_.]+)'/g)].map(
      (m) => m[1]
    )
    expect(sampleNames.length).toBeGreaterThan(0)
    for (const name of sampleNames) {
      expect(existsSync(`assets/${name}`)).toBe(true)
    }
    const typesSource = readFileSync('src/types.ts', 'utf8')
    const defaultNames = [...typesSource.matchAll(/Sound: '([A-Za-z0-9_.]+)'/g)].map((m) => m[1])
    const stems = sampleNames.map((n) => n.replace(/\.[^.]+$/, ''))
    for (const name of defaultNames) {
      expect(stems).toContain(name)
    }
  })
})
