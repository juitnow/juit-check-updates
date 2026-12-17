import fs from 'node:fs/promises'
import path from 'node:path'

import { parse } from 'ini'

/** Replace `${VAR}` and `${VAR?}` exactly like NPM does (see `env-replace.js` in `@npmcli/config`) */
function replaceEnvironmentVariables(string: string): string {
  return string.replace(/(?<!\\)(\\*)\$\{([^${}?]+)(\?)?\}/g, (match, escapes: string, name: string, optional) => {
    if (escapes.length % 2) return match.slice((escapes.length + 1) / 2)
    return escapes.slice(escapes.length / 2) + (process.env[name] ?? (optional ? '' : `\${${name}}`))
  })
}

async function readIniFile(filename: string): Promise<Record<string, any>> {
  try {
    const data = await fs.readFile(filename, 'utf8')
    return Object.fromEntries(
      Object.entries(parse(data)).map(([key, value]) => [
        replaceEnvironmentVariables(key),
        typeof value === 'string' ? replaceEnvironmentVariables(value) : value,
      ]),
    )
  } catch (error: any) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

export async function readNpmRc(packageJsonFile: string): Promise<Record<string, any>> {
  const local = readIniFile(path.resolve(packageJsonFile, '..', '.npmrc'))
  const user = readIniFile(
    process.env['NPM_CONFIG_USERCONFIG']
      ? process.env['NPM_CONFIG_USERCONFIG']
      : process.env['HOME']
        ? path.resolve(process.env['HOME'], '.npmrc')
        : '',
  )
  const global = readIniFile(
    process.env['NPM_CONFIG_GLOBALCONFIG'] ? process.env['NPM_CONFIG_GLOBALCONFIG'] : '/etc/npmrc',
  )
  return Object.assign({}, ...(await Promise.all([global, user, local])))
}
