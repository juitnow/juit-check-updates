import { execFile } from 'node:child_process'

import * as plug from '@plugjs/plug'
import * as semver from 'semver'

import { startRegistry } from './registry.ts'

import type { Registry } from './registry.ts'

describe('Command Line', () => {
  const scriptFile = plug.resolve('./src/main.ts')

  it('should update a simple package', async () => {
    const tempdir: plug.AbsolutePath = plug.mkdtemp()
    try {
      const source = plug.resolve('test', 'resources', 'package.json')
      const target = plug.resolve(tempdir, 'package.json')
      await plug.fs.copyFile(source, target)

      await plug.exec('tsrun', scriptFile, '--bump=major', { cwd: tempdir })

      const original = plug.parseJson(source)
      const modified = plug.parseJson(target)

      expect(modified).toEqual({
        ...original,
        version: '2.0.0', // bump major from 1.2.3 to 2.0.0
        dependencies: {
          ...original.dependencies,
          typescript: expect.toMatch(/^\^\d+\.\d+.\d+$/),
        },
      })

      const originalVersion = semver.minVersion(original.dependencies.typescript)!
      const modifiedVersion = semver.minVersion(modified.dependencies.typescript)!
      const comparison = semver.compare(modifiedVersion, originalVersion)
      expect(
        comparison,
        `New version ${modifiedVersion.toString()} is not greater than old version ${originalVersion.toString()}`,
      ).toBeGreaterThan(0)
    } finally {
      await plug.rmrf(tempdir)
    }
  })

  it('should not update in dry run mode', async () => {
    const tempdir: plug.AbsolutePath = plug.mkdtemp()
    try {
      const source = plug.resolve('test', 'resources', 'package.json')
      const target = plug.resolve(tempdir, 'package.json')
      await plug.fs.copyFile(source, target)

      await plug.exec('tsrun', scriptFile, '--dry-run', '--debug', { cwd: tempdir })

      const original = plug.parseJson(source)
      const modified = plug.parseJson(target)

      expect(modified).toEqual(original)
    } finally {
      await plug.rmrf(tempdir)
    }
  })

  describe('with a fake registry', () => {
    const tsrun = plug.resolve('node_modules', '.bin', 'tsrun')

    let registry: Registry
    let tempdir: plug.AbsolutePath

    beforeAll(async () => {
      registry = await startRegistry({ 'test-dep': { '1.0.0': {}, '1.5.0': {}, '2.0.0': {} } })
    })

    afterAll(() => registry.close())

    beforeEach(async () => {
      tempdir = plug.mkdtemp()
      await plug.fs.cp(plug.resolve('test', 'resources'), tempdir, { recursive: true })
      await plug.fs.writeFile(plug.resolve(tempdir, '.npmrc'), `registry=${registry.url}\n`)
    })

    afterEach(() => plug.rmrf(tempdir))

    /** Run our script, returning its exit code and output */
    function run(...args: string[]): Promise<{ code: unknown; stdout: string; stderr: string }> {
      return new Promise((resolve) => {
        execFile(tsrun, [scriptFile, ...args], { cwd: tempdir }, (error, stdout, stderr) => {
          resolve({ code: error ? error.code : 0, stdout, stderr })
        })
      })
    }

    /** Read back a package from our temporary directory */
    function read(...path: string[]): any {
      return plug.parseJson(plug.resolve(tempdir, ...path))
    }

    for (const [flag, version] of [
      ['--no-errors', '1.2.3'], // no bump
      ['--bump', '1.2.4'],
      ['--bump=patch', '1.2.4'],
      ['--bump=minor', '1.3.0'],
      ['--bump=major', '2.0.0'],
    ] as const) {
      it(`should update the version to ${version} with "${flag}"`, async () => {
        const { code } = await run('package-release.json', flag)
        expect(code).toEqual(0)
        expect(read('package-release.json')).toEqual({
          name: 'test-package',
          version,
          dependencies: { 'test-dep': '^2.0.0' },
        })
      })
    }

    it('should process multiple files with short options', async () => {
      const { code } = await run('-s', '-q', '-b', 'minor', 'package-release.json', 'package-prerelease.json')
      expect(code).toEqual(0)
      for (const file of ['package-release.json', 'package-prerelease.json']) {
        expect(read(file)).toEqual({
          name: 'test-package',
          version: '1.3.0',
          dependencies: { 'test-dep': '^1.5.0' },
        })
      }
    })

    it('should exit with 255 when there are no updates', async () => {
      await run('package-release.json')
      expect(await run('package-release.json')).toInclude({ code: 255 })
      expect(await run('package-release.json', '--no-errors')).toInclude({ code: 0 })
    })

    it('should mention version-less packages only when bumping', async () => {
      const file = 'package-versionless.json'
      const data = JSON.stringify({ dependencies: { 'test-dep': '^1.0.0' } })
      await plug.fs.writeFile(plug.resolve(tempdir, file), data)

      expect((await run(file, '--dry-run')).stdout).not.toMatch('Not bumping')
      expect((await run(file, '--dry-run', '--bump')).stdout).toMatch('Not bumping')
    })

    it('should align workspaces unless told otherwise', async () => {
      const file = plug.resolve(tempdir, 'workspaces', 'package-glob.json')
      const versions = (): string[] => [
        read('workspaces', 'package-glob.json').version,
        read('workspaces', 'packages', 'a', 'package.json').version,
        read('workspaces', 'packages', 'b', 'package.json').version,
      ]

      expect(await run(file, '--no-align')).toInclude({ code: 255 })
      expect(versions()).toEqual(['1.0.0', '1.0.0', '1.2.0'])

      expect(await run(file, '--no-workspaces')).toInclude({ code: 255 })
      expect(versions()).toEqual(['1.0.0', '1.0.0', '1.2.0'])

      expect(await run(file)).toInclude({ code: 0 })
      expect(versions()).toEqual(['1.2.0', '1.2.0', '1.2.0'])
    })

    it('should fail with invalid options', async () => {
      const bump = await run('--bump=wrong')
      expect(bump.code).toEqual(1)
      expect(bump.stdout).toMatch('Invalid flag for --bump: "wrong"')

      const unknown = await run('--wrong')
      expect(unknown.code).toEqual(1)
      expect(unknown.stdout).toMatch('Unsupported / unknown option: --wrong')
    })

    it('should fail when a package file does not exist', async () => {
      const { code, stderr } = await run('missing.json')
      expect(code).toEqual(1)
      expect(stderr).toMatch('ENOENT')
    })

    it('should show the help and version', async () => {
      const { version } = plug.parseJson(plug.resolve('package.json'))
      const help = await run('--help')
      expect(help.code).toEqual(0)
      expect(help.stdout).toMatch('--no-workspaces')

      expect(await run('--version')).toInclude({ code: 0, stdout: `v${version}\n` })
    })
  })
})
