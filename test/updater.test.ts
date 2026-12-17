import * as plug from '@plugjs/plug'

import { Updater } from '../src/updater.ts'
import { VersionsCache } from '../src/versions.ts'
import { startRegistry } from './registry.ts'

import type { UpdaterOptions } from '../src/updater.ts'

describe('Dependencies Updater', () => {
  it('should not upgrade from release to pre-release', async () => {
    const source = plug.resolve('test', 'resources', 'package-release.json')

    const cache = new VersionsCache()
    ;(cache as any)._cache.set('test-dep', ['0.9', '0.8', '0.7'])
    ;(cache as any)._cache.set('test-dep+prerelease', ['1.0.0-beta.2', '1.0.0-beta.1'])

    const updater = new Updater(
      source,
      {
        bump: 'patch',
        debug: false,
        quick: false,
        strict: false,
        workspaces: false,
      },
      cache,
    )

    await updater.init()
    await updater.update()

    expect((updater as any)._packageData.dependencies['test-dep']).toEqual('^1.0.0')
  })

  it('should upgrade from pre-release to pre-release', async () => {
    const source = plug.resolve('test', 'resources', 'package-prerelease.json')

    const cache = new VersionsCache()
    ;(cache as any)._cache.set('test-dep', ['0.9', '0.8', '0.7'])
    ;(cache as any)._cache.set('test-dep+prerelease', ['1.1.0-beta.3', '1.0.0-beta.2', '1.0.0-beta.1'])

    const updater = new Updater(
      source,
      {
        bump: 'patch',
        debug: false,
        quick: false,
        strict: false,
        workspaces: false,
      },
      cache,
    )

    await updater.init()
    await updater.update()

    expect((updater as any)._packageData.dependencies['test-dep']).toEqual('^1.0.0-beta.2')
  })

  it('should stop upgrading pre-releases at the next release', async () => {
    const source = plug.resolve('test', 'resources', 'package-prerelease.json')

    const cache = new VersionsCache()
    ;(cache as any)._cache.set('test-dep', ['1.1.0', '1.0.0', '0.9.0', '0.8.0', '0.7.0'])
    ;(cache as any)._cache.set('test-dep+prerelease', ['1.1.0-beta.3', '1.0.0-beta.2', '1.0.0-beta.1'])

    const updater = new Updater(
      source,
      {
        bump: 'patch',
        debug: false,
        quick: false,
        strict: false,
        workspaces: false,
      },
      cache,
    )

    await updater.init()
    await updater.update()

    expect((updater as any)._packageData.dependencies['test-dep']).toEqual('^1.1.0')
  })

  it('should update partial tilde ranges', async () => {
    const source = plug.resolve('test', 'resources', 'package-tilde.json')

    const cache = new VersionsCache()
    ;(cache as any)._cache.set('test-dep', ['2.0.0', '1.9.0', '1.2.5'])

    const updater = new Updater(
      source,
      {
        bump: undefined,
        debug: false,
        quick: false,
        strict: false,
        workspaces: false,
      },
      cache,
    )

    await updater.init()
    await updater.update()

    expect((updater as any)._packageData.dependencies['test-dep']).toEqual('~1.9.0')
  })

  for (const [type, rootVersion] of [
    ['glob', '1.2.0'],
    ['versionless', null],
  ] as const) {
    it(`should align workspaces with a ${type} root package`, async () => {
      const updater = new Updater(
        plug.resolve('test', 'resources', 'workspaces', `package-${type}.json`),
        {
          bump: undefined,
          debug: false,
          quick: false,
          strict: false,
          workspaces: true,
        },
        new VersionsCache(),
      )

      await updater.init()
      await updater.update()
      updater.align()

      const children: Updater[] = (updater as any)._children
      expect(updater.version).toEqual(rootVersion)
      expect(Object.fromEntries(children.map(({ name, version }) => [name, version]))).toEqual({
        'test-a': '1.2.0',
        'test-b': '1.2.0',
      })
    })
  }

  describe('with temporary packages', () => {
    let tempdir: plug.AbsolutePath

    beforeEach(() => void (tempdir = plug.mkdtemp()))
    afterEach(() => plug.rmrf(tempdir))

    /** Write the given packages (by directory) and load an updater for the root one */
    async function load(
      packages: Record<string, unknown>,
      options: Partial<UpdaterOptions> = {},
      versions: Record<string, string[]> = {},
    ): Promise<Updater> {
      for (const [directory, data] of Object.entries(packages)) {
        await plug.fs.mkdir(plug.resolve(tempdir, directory), { recursive: true })
        await plug.fs.writeFile(plug.resolve(tempdir, directory, 'package.json'), JSON.stringify(data))
      }

      const cache = new VersionsCache()
      for (const [name, list] of Object.entries(versions)) (cache as any)._cache.set(name, list)

      return new Updater(
        plug.resolve(tempdir, 'package.json'),
        { bump: undefined, debug: false, quick: false, strict: false, workspaces: true, ...options },
        cache,
      ).init()
    }

    /** Read back a package from our temporary directory */
    function read(directory: string = '.'): any {
      return plug.parseJson(plug.resolve(tempdir, directory, 'package.json'))
    }

    it('should update and sort all types of dependencies', async () => {
      const updater = await load(
        {
          '.': {
            dependencies: { 'z-dep': '^1.0.0', 'a-dep-with-long-name': '^1.0.0' },
            devDependencies: { 'dev-dep': '^1.0.0' },
            peerDependencies: { 'dev-dep': '^1.0', 'peer-dep': '^1.0.0' },
            optionalDependencies: { 'optional-dep': '^1.0.0' },
          },
        },
        {},
        {
          'z-dep': ['1.0.1'],
          'a-dep-with-long-name': ['10.20.30'],
          'dev-dep': ['2.0.0'],
          'peer-dep': ['3.0.0'],
          'optional-dep': ['4.0.0'],
        },
      )

      await updater.update()
      await updater.write()

      expect(updater.changed).toBeTrue()
      expect(read()).toEqual({
        dependencies: { 'a-dep-with-long-name': '^10.20.30', 'z-dep': '^1.0.1' },
        devDependencies: { 'dev-dep': '^2.0.0' },
        peerDependencies: { 'dev-dep': '^2.0.0', 'peer-dep': '^3.0.0' },
        optionalDependencies: { 'optional-dep': '^4.0.0' },
      })
      expect(Object.keys(read().dependencies)).toEqual(['a-dep-with-long-name', 'z-dep'])
    })

    it('should adhere to semver ranges in strict mode', async () => {
      const updater = await load(
        { '.': { dependencies: { caret: '^1.0.0', tilde: '~1.0.0' } } },
        { strict: true },
        { caret: ['2.0.0', '1.1.0', '1.0.1'], tilde: ['2.0.0', '1.1.0', '1.0.1'] },
      )

      await updater.update()
      await updater.write()

      expect(read()).toEqual({ dependencies: { caret: '^1.1.0', tilde: '~1.0.1' } })
    })

    it('should only check main dependencies in quick mode when they have no updates', async () => {
      const data = { dependencies: { main: '^1.0.0' }, devDependencies: { dev: '^1.0.0' } }

      const unchanged = await load({ '.': data }, { quick: true }, { main: ['1.0.0'], dev: ['2.0.0'] })
      await unchanged.update()
      await unchanged.write()

      expect(unchanged.changed).toBeFalse()
      expect(read()).toEqual(data)

      const changed = await load({ '.': data }, { quick: true }, { main: ['2.0.0'], dev: ['2.0.0'] })
      await changed.update()
      await changed.write()

      expect(changed.changed).toBeTrue()
      expect(read()).toEqual({ dependencies: { main: '^2.0.0' }, devDependencies: { dev: '^2.0.0' } })
    })

    it('should not update anything but caret and tilde ranges', async () => {
      const dependencies = {
        exact: '1.0.0',
        git: 'github:test/git',
        range: '>=1.0.0',
        tag: 'latest',
      }

      const updater = await load({ '.': { dependencies } })
      await updater.update()

      expect(updater.changed).toBeFalse()
    })

    it('should not bump packages without a version', async () => {
      const updater = await load(
        { '.': { dependencies: { 'test-dep': '^1.0.0' } } },
        { bump: 'major' },
        { 'test-dep': ['2.0.0'] },
      )

      await updater.update()
      await updater.write()

      expect(read()).toEqual({ dependencies: { 'test-dep': '^2.0.0' } })
    })

    it('should bump workspaces depending on updated ones', async () => {
      const updater = await load(
        {
          '.': { name: 'root', version: '1.0.0', workspaces: ['*'] },
          'updated': { name: 'updated', version: '1.0.0', dependencies: { 'test-dep': '^1.0.0' } },
          'dependant': { name: 'dependant', version: '1.0.0', dependencies: { updated: '^1.0.0' } },
          'pinned': { name: 'pinned', version: '1.0.0', dependencies: { updated: '1.1.0' } },
          'protocol': { name: 'protocol', version: '1.0.0', dependencies: { updated: 'workspace:*' } },
        },
        { bump: 'minor' },
        { 'test-dep': ['2.0.0'] },
      )

      await updater.update()
      expect(updater.changed).toBeTrue() // only workspaces changed, not the root
      expect(updater.version).toEqual('1.0.0')

      await updater.write()
      expect(read('updated')).toEqual({ name: 'updated', version: '1.1.0', dependencies: { 'test-dep': '^2.0.0' } })
      expect(read('dependant')).toEqual({ name: 'dependant', version: '1.1.0', dependencies: { updated: '1.1.0' } })
      expect(read('pinned').version).toEqual('1.0.0')
      expect(read('protocol')).toEqual({
        name: 'protocol',
        version: '1.0.0',
        dependencies: { updated: 'workspace:*' },
      })

      updater.align()
      await updater.write()
      for (const directory of ['.', 'updated', 'dependant', 'pinned', 'protocol']) {
        expect(read(directory).version, directory).toEqual('1.1.0')
      }
    })

    it('should not bump workspaces while aligning them', async () => {
      for (const version of ['1.0.0', '1.5.0']) {
        const updater = await load(
          {
            '.': { name: 'root', version, workspaces: ['*'], dependencies: { b: '1.0.0' } },
            'a': { name: 'a', version: '1.0.0', dependencies: { b: '1.0.0' } },
            'b': { name: 'b', version: '1.0.0' },
            'c': { name: 'c', version: '1.5.0', dependencies: { b: '1.0.0' } },
          },
          { bump: 'minor' },
        )

        await updater.update()
        updater.align()
        await updater.write()

        for (const directory of ['.', 'a', 'b', 'c']) {
          expect(read(directory).version, `${directory} with root ${version}`).toEqual('1.5.0')
        }
      }
    })

    it('should use the root ".npmrc" for workspaces', async () => {
      const registry = await startRegistry({ 'test-dep': { '2.0.0': {} } })
      try {
        await plug.fs.writeFile(plug.resolve(tempdir, '.npmrc'), `registry=${registry.url}\n`)
        const updater = await load({
          '.': { name: 'root', workspaces: ['child'] },
          'child': { name: 'child', dependencies: { 'test-dep': '^1.0.0' } },
        })

        await updater.update()
        await updater.write()

        expect(read('child').dependencies).toEqual({ 'test-dep': '^2.0.0' })
      } finally {
        registry.close()
      }
    })

    it('should support workspaces declared as an object', async () => {
      const updater = await load({
        '.': { name: 'root', version: '1.0.0', workspaces: { packages: ['child'] } },
        'child': { name: 'child', version: '1.2.0' },
      })

      updater.align()
      expect(updater.version).toEqual('1.2.0')
    })

    it('should update dependencies named like object properties', async () => {
      const updater = await load({ '.': { dependencies: { constructor: '^1.0.0' } } }, {}, { constructor: ['2.0.0'] })

      await updater.update()
      await updater.write()

      expect(read().dependencies).toEqual({ constructor: '^2.0.0' })
    })

    it('should align workspaces to a nameless root package', async () => {
      const updater = await load({
        '.': { version: '5.0.0', workspaces: ['a', 'b'] },
        'a': { name: 'a', version: '1.0.0' },
        'b': { name: 'b', version: '1.2.0' },
      })

      updater.align()
      await updater.write()
      for (const directory of ['.', 'a', 'b']) expect(read(directory).version, directory).toEqual('5.0.0')
    })

    it('should align workspaces to a specific version', async () => {
      const updater = await load({
        '.': { name: 'root', version: '1.0.0', workspaces: ['child'] },
        'child': { name: 'child', version: '1.2.0' },
      })

      expect(() => updater.align('1.1.0')).toThrowError(/less than original version "1\.2\.0"/)

      updater.align('2.0.0')
      await updater.write()
      expect(read().version).toEqual('2.0.0')
      expect(read('child').version).toEqual('2.0.0')
    })

    it('should ignore packages in "node_modules"', async () => {
      const updater = await load({
        '.': { name: 'root', version: '1.0.0', workspaces: ['packages/**'] },
        'packages/child': { name: 'child', version: '1.0.0' },
        'packages/child/node_modules/other': { name: 'other', version: '9.0.0' },
      })

      updater.align()
      expect(updater.version).toEqual('1.0.0')
    })

    it('should reject invalid packages', async () => {
      await expect(load({ '.': ['not', 'an', 'object'] })).toBeRejectedWithError(/is not a valid/)
      await expect(
        load({ '.': { name: 'same', workspaces: ['child'] }, 'child': { name: 'same' } }),
      ).toBeRejectedWithError('Package "same" already registered')
    })
  })

  it('should fail when not initialized', async () => {
    const options = { bump: undefined, debug: false, quick: false, strict: false, workspaces: false }
    const updater = new Updater('package.json', options, new VersionsCache())

    expect(() => updater.name).toThrowError('Updater not initialized')
    expect(() => updater.version).toThrowError('Updater not initialized')
    await expect(updater.update()).toBeRejectedWithError('Updater not initialized')
    await expect(updater.write()).toBeRejectedWithError('Updater not initialized')
  })
})
