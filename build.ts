import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

import '@plugjs/cov8'
import '@plugjs/expect5'
import { oxc } from '@plugjs/oxc'
import { banner, find, isDirectory, plugjs, resolve, rmrf } from '@plugjs/plug'
import { tsc } from '@plugjs/tsgo'

/** Write the licenses of all packages bundled in our JavaScript code */
function writeLicenses(inputs: string[]): void {
  const licenses = inputs.map((input) => {
    const dir = /^.*node_modules\/(@[^/]+\/)?[^/]+/.exec(resolve('src', input))?.[0]
    if (!dir) return '' // our own sources

    const { name, version, license, author } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf-8'))
    const file = readdirSync(dir).find((file) => /^licen[cs]e/i.test(file))
    const text = file ? readFileSync(`${dir}/${file}`, 'utf-8').trim() : `Copyright (c) ${author?.name || author}`
    return `${name}@${version} (${license})\nhttps://www.npmjs.com/package/${name}/v/${version}\n\n${text}\n`
  })

  const unique = [...new Set(licenses)].filter(Boolean).sort()
  writeFileSync('dist/LICENSES.txt', unique.join(`\n${'-'.repeat(80)}\n\n`))
}

export default plugjs({
  /** Flag indicating whether linting/formatting errors should be fixed or not */
  lintFix: 'false',
  /** Flag indicating whether uncovered lines should be listed in the coverage report */
  reportUncoveredLines: 'false',

  /** Generate type declarations and bundle our JavaScript code in 'dist' */
  async transpile(): Promise<void> {
    banner('Transpiling TypeScript Sources')

    // Wipe old distribution
    if (isDirectory('dist')) await rmrf('dist')
    // Check types and emit ".d.ts" files
    await tsc('src/tsconfig.json')
    // Bundle our dependencies locally
    await find('index.ts', 'main.ts', { directory: 'src' }).esbuild({
      outdir: 'dist',
      bundle: true,
      minify: true,
      sourcemap: true,
      // optional dependency of "minipass-fetch", huge and never used by us
      external: ['iconv-lite'],
      // "glob" is pre-bundled, use its sources so that we see what's inside it
      alias: { glob: 'glob/raw' },
      // bundled CommonJS dependencies need "require" for NodeJS' own modules
      banner: {
        js: "import { createRequire as __cr } from 'node:module';const require=__cr(import.meta.url);",
      },
      // "main.js" imports "index.js", rather than bundling it all over again
      plugins: [
        {
          name: 'external-index',
          setup: (build) =>
            build.onResolve({ filter: /^\.\/index\.ts$/ }, ({ kind }) =>
              kind === 'entry-point' ? null : { path: './index.js', external: true },
            ),
        },
        {
          name: 'licenses',
          setup: (build) => build.onEnd(({ metafile }) => writeLicenses(Object.keys(metafile!.inputs))),
        },
      ],
    })
  },

  /** Run all tests */
  async test(): Promise<void> {
    banner('Running Tests')
    await rmrf('.coverage-data') // wipe existing coverage data
    await tsc('test/tsconfig.json') // type check our tests
    await find('**/*.test.*', { directory: 'test' }) // find all our test files
      .test({ coverageDir: '.coverage-data' }) // run tests
  },

  /** Run tests capturing errors, but always producing coverage */
  async coverage(): Promise<void> {
    try {
      await this.test()
    } finally {
      banner('Preparing coverage report')
      await find('**/*.ts', { directory: 'src' }) //
        .coverage('.coverage-data', {
          reportDir: 'coverage',
          minimumCoverage: 100,
          minimumFileCoverage: 100,
          reportUncoveredLines: this.reportUncoveredLines === 'true',
        })
    }
  },

  /** Format and lint all our sources (optionally fixing them) */
  async lint(): Promise<void> {
    banner('Linting Sources')
    await oxc({ fix: this.lintFix === 'true' })
  },

  /** Generate our exports from the list of transpiled files */
  async exports(): Promise<void> {
    await this.transpile()

    banner('Generating Exports')
    await find('index.*', { directory: 'dist' }).exports({})
  },

  /** Default task: transpile, test and lint */
  async default(): Promise<void> {
    await this.transpile()
    await this.coverage()
    await this.lint()
  },
})
