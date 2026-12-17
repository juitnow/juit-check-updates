import { createServer } from 'node:http'

import type { AddressInfo } from 'node:net'

export interface Registry {
  url: string
  requests: { path: string; authorization?: string }[]
  close(): void
}

/** Start a fake NPM registry on a random local port, serving only the given packages */
export async function startRegistry(
  packages: Record<string, Record<string, { deprecated?: string }>>,
): Promise<Registry> {
  const requests: Registry['requests'] = []

  const server = createServer(({ url = '', headers: { authorization } }, response) => {
    const path = decodeURIComponent(url)
    const versions = packages[path.slice(1)]
    requests.push({ path, authorization })
    response.statusCode = versions ? 200 : 404
    response.end(JSON.stringify({ versions }))
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    requests,
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}
