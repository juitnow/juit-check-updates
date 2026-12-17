import * as plug from '@plugjs/plug'

import { readNpmRc } from '../src/npmrc.ts'

describe('NPM Configurations', () => {
  const env = { ...process.env }

  let tempdir: plug.AbsolutePath
  let packageFile: plug.AbsolutePath

  beforeEach(() => {
    tempdir = plug.mkdtemp()
    packageFile = plug.resolve(tempdir, 'package.json')
    process.env['NPM_CONFIG_USERCONFIG'] = plug.resolve(tempdir, 'user')
    process.env['NPM_CONFIG_GLOBALCONFIG'] = plug.resolve(tempdir, 'global')
  })

  afterEach(async () => {
    process.env = { ...env }
    await plug.rmrf(tempdir)
  })

  it('should return an empty configuration without files', async () => {
    expect(await readNpmRc(packageFile)).toEqual({})
  })

  it('should merge global, user and local configurations', async () => {
    await plug.fs.writeFile(plug.resolve(tempdir, 'global'), 'a=global\nb=global\nc=global\n')
    await plug.fs.writeFile(plug.resolve(tempdir, 'user'), 'b=user\nc=user\n')
    await plug.fs.writeFile(plug.resolve(tempdir, '.npmrc'), 'c=local\n')

    expect(await readNpmRc(packageFile)).toEqual({ a: 'global', b: 'user', c: 'local' })
  })

  it('should read the user configuration from the home directory', async () => {
    delete process.env['NPM_CONFIG_USERCONFIG']
    process.env['HOME'] = plug.resolve(tempdir, 'home')
    await plug.fs.mkdir(process.env['HOME'])
    await plug.fs.writeFile(plug.resolve(tempdir, 'home', '.npmrc'), 'a=home\n')

    expect(await readNpmRc(packageFile)).toEqual({ a: 'home' })
  })

  it('should read the local configuration without any environment variable', async () => {
    delete process.env['NPM_CONFIG_USERCONFIG']
    delete process.env['NPM_CONFIG_GLOBALCONFIG']
    delete process.env['HOME']
    await plug.fs.writeFile(plug.resolve(tempdir, '.npmrc'), 'a=local\n')

    // "/etc/npmrc" might exist on this machine, so only check our own key
    expect(await readNpmRc(packageFile)).toInclude({ a: 'local' })
  })

  it('should replace environment variables', async () => {
    process.env['TEST_TOKEN'] = 'secret'
    delete process.env['TEST_MISSING']
    await plug.fs.writeFile(
      plug.resolve(tempdir, '.npmrc'),
      `whole=\${TEST_TOKEN}
       embedded=http://\${TEST_TOKEN}:\${TEST_TOKEN}/
       \${TEST_TOKEN}-key=value
       unbraced=$TEST_TOKEN
       missing=\${TEST_MISSING}
       optional=\${TEST_MISSING?}
       escaped=\\\${TEST_TOKEN}
       bool=true`,
    )

    expect(await readNpmRc(packageFile)).toEqual({
      'whole': 'secret',
      'embedded': 'http://secret:secret/',
      'secret-key': 'value',
      'unbraced': '$TEST_TOKEN',
      'missing': `\${TEST_MISSING}`,
      'optional': '',
      'escaped': `\${TEST_TOKEN}`,
      'bool': true,
    })
  })

  it('should fail when a configuration can not be read', async () => {
    await plug.fs.mkdir(plug.resolve(tempdir, '.npmrc'))
    await expect(readNpmRc(packageFile)).toBeRejectedWithError(/EISDIR/)
  })
})
