import { exec } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import process, { exit } from 'node:process'
import { parse } from 'semver'

const ReleaseTypes = ['major', 'premajor', 'minor', 'preminor', 'patch', 'prepatch', 'prerelease']

let bump = 'patch'

let cmdType = 'version'

for (let arg of process.argv.slice(2)) {
  arg = arg.toLowerCase()
  if (arg === 'bump') {
    cmdType = 'bump'
    continue
  }
  if (ReleaseTypes.includes(arg)) {
    bump = arg
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

if (cmdType === 'version') {
  console.log(pkg.version)
  exit()
}

let semver = parse(pkg.version)
if (!semver) {
  console.error(`Invalid version in package.json: ${pkg.version}`)
  exit(1)
}
semver = semver.inc(bump)

// Validate before writing anything, so a bad manifest cannot leave a
// half-bumped tree (package updated, versions.json entry dropped).
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'))
const { minAppVersion } = manifest
if (!parse(minAppVersion)) {
  console.error(`Invalid minAppVersion in manifest.json: ${minAppVersion}`)
  exit(1)
}
const versions = JSON.parse(readFileSync('versions.json', 'utf8'))

if (semver?.toString() !== pkg.version) {
  pkg.version = semver.version
  writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`)
  exec('git add package.json')
}

// bump version to target version
manifest.version = pkg.version
manifest.description = pkg.description
writeFileSync('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)

// update versions.json with target version and minAppVersion from manifest.json
versions[pkg.version] = minAppVersion
writeFileSync('versions.json', `${JSON.stringify(versions, null, 2)}\n`)

exec('git add manifest.json versions.json')
