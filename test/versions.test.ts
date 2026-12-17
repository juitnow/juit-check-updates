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
