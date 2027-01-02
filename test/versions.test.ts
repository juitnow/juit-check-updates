import { VersionsCache } from '../src/versions.ts'
import { startRegistry } from './registry.ts'

import type { Registry } from './registry.ts'

describe('Versions Cache', () => {
  let registry: Registry

  beforeEach(async () => {
    registry = await startRegistry({
      'test-dep': {
        '1.0.0': {},
        '1.10.0': {},
        '1.9.0': {},
        '2.0.0-beta.1': {},
        '3.0.0': { deprecated: 'Do not use' },
      },
      '@test/scoped': { '1.0.0': {} },
    })
  })

  afterEach(() => registry.close())

  it('should return sorted versions without deprecated ones and pre-releases', async () => {
    const versions = await new VersionsCache().getVersions('test-dep', { registry: registry.url }, false)
    expect(versions).toEqual(['1.10.0', '1.9.0', '1.0.0'])
  })

  it('should include pre-releases when asked to', async () => {
    const versions = await new VersionsCache().getVersions('test-dep', { registry: registry.url }, true)
    expect(versions).toEqual(['2.0.0-beta.1', '1.10.0', '1.9.0', '1.0.0'])
  })

  it('should request the same package only once', async () => {
    const cache = new VersionsCache()
    const npmrc = { registry: registry.url }

    const [first, second] = await Promise.all([
      cache.getVersions('test-dep', npmrc, false),
      cache.getVersions('test-dep', npmrc, false),
    ])

    expect(first).toStrictlyEqual(second)
    expect(registry.requests).toHaveLength(1)
  })

  it('should keep versions separate across registries for the same package', async () => {
    const other = await startRegistry({ 'test-dep': { '2.0.0': {} } })
    try {
      const cache = new VersionsCache()
      const first = await cache.getVersions('test-dep', { registry: registry.url }, false)
      const second = await cache.getVersions('test-dep', { registry: other.url }, false)

      expect(first).toEqual(['1.10.0', '1.9.0', '1.0.0'])
      expect(second).toEqual(['2.0.0'])
      expect(other.requests).toHaveLength(1)
    } finally {
      other.close()
    }
  })

  it('should use the registry and token of a scope', async () => {
    const versions = await new VersionsCache().getVersions(
      '@test/scoped',
      {
        '@test:registry': registry.url,
        [`${registry.url.replace('http:', '')}:_authToken`]: 'secret',
      },
      false,
    )

    expect(versions).toEqual(['1.0.0'])
    expect(registry.requests).toEqual([{ path: '/@test/scoped', authorization: 'Bearer secret' }])
  })

  it('should fail when a package does not exist', async () => {
    await expect(new VersionsCache().getVersions('missing', { registry: registry.url }, false)).toBeRejectedWithError(
      /404/,
    )
  })
})
