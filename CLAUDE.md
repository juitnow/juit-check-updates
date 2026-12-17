# Agent notes: `@juit/check-updates`

Knowledge collected while working on this repository. Read it before changing or
reviewing anything, and keep it up to date when something here changes. This file
is for us only: `package.json` excludes it from the published package.

## Working rules

- **Never modify code unless explicitly asked.** "Check", "look at", "WDYT?" and
  similar mean: investigate and report, without any edit.
- **The user writes code in parallel.** Re-read a file before talking about it.
- **Less code is better.** Prefer removing lines, and don't add options, exports
  or guards "just in case".
- Use a scratch directory for experiments, and commit only when asked.

## What the project is

A small CLI (and library) updating the dependencies in `package.json` files.

| File              | Role                                                                     |
| ----------------- | ------------------------------------------------------------------------ |
| `src/main.ts`     | The `check-updates` script: options, help and exit codes                 |
| `src/updater.ts`  | `Updater`, all the logic: ranges, bumping, workspaces, aligning, writing |
| `src/versions.ts` | `VersionsCache`, gets (and caches) the versions from the registry        |
| `src/npmrc.ts`    | Reads and merges the `.npmrc` files                                      |
| `src/debug.ts`    | Colours and debug logging                                                |
| `src/index.ts`    | What the library exports                                                 |

## Build and test

| Command                                       | What it does                                 |
| --------------------------------------------- | -------------------------------------------- |
| `npm run build`                               | Everything: transpile, test, coverage, lint  |
| `npm test`                                    | Type check and run the tests                 |
| `npx plug coverage reportUncoveredLines=true` | Tests and coverage, listing uncovered lines  |
| `npx plug lint lintFix=true`                  | Format and lint, fixing what can be fixed    |
| `npx tsc -p tsconfig.json`                    | Type check `build.ts`, as the build does not |

Coverage must stay at **100%**, or the build fails. If some code can't be reached,
remove it rather than ignoring it.

### The tests

- `src/<name>.ts` is tested by `test/<name>.test.ts`, fixtures are in
  `test/resources`. `debug.ts` has no test of its own.
- `test/registry.ts` is a fake NPM registry: use it, rather than the real one. Only
  the first two tests in `main.test.ts` need the network.
- `main.test.ts` runs the real script in a child process, so it is slower: test the
  logic in `updater.test.ts` instead.

### The bundle

- All dependencies are bundled by ESBuild, hence they **must** be in
  `devDependencies`: the published package has no dependencies at all.
- `main.js` imports `index.js`, so that dependencies are not bundled twice.
- `dist/LICENSES.txt` is generated from what ends up in the bundle. We must ship
  those licenses, don't remove it.
- `iconv-lite` is external on purpose (optional, huge, never used), and `glob` is
  aliased to its sources so that its own dependencies show up in the licenses.
- Source maps are enabled by the shebang in `main.ts`. Calling
  `process.setSourceMapsEnabled()` there is too late, as `index.js` is loaded already.
- `npm run build exports` drops the `module` field from `package.json`.

## How it behaves

- **Versions:** the highest one that is not deprecated. The `latest` tag is ignored.
- **Ranges:** only `~` and `^` followed by one version. By default `^` goes up to any
  version and `~` stays in the same major, `--strict` follows `semver`.
- **Pre-releases** are considered only if the range has one already (`alpha`, `beta`
  or `rc`), and only until a matching release is available.
- **Bumping** always starts from the original version: bumping twice is harmless.
- **Workspaces** share one `Workspaces` instance. When a version changes, every
  package depending on it is pinned to that exact version, and bumped in turn.
- **Aligning** happens after bumping, and must never bump (see `aligning`). Doing so
  left packages with different versions, depending on the order of the workspaces.
- **`.npmrc`:** local wins over user, and user over global. As in NPM, workspaces use
  the one of the root. Variables are replaced as `env-replace.js` in `@npmcli/config`
  does: compare with it before changing anything.

## Decisions, not bugs

- Files are written (with sorted dependencies) even when nothing changed. It is used
  just to sort dependencies.
- `--bump package.json` fails, as `yargs-parser` takes the file as the value.
- Workspaces lose their `^` or `~` when they are pinned.
- With 100 or more workspaces NodeJS warns about a possible memory leak.
- Other NPM settings are ignored: `npm_config_*` variables, `strict-ssl`, the prefix
  of the global `.npmrc`...
- `npm-registry-fetch` stays, even if it is most of the bundle: it deals with scopes,
  authentication and retries for us.

Known limitations, never asked for so far:

- Negated workspaces (`!packages/b`) are still processed, missing ones are skipped
  silently, and workspaces of workspaces are updated but not aligned.
- Aligning fails if a workspace without a name has the highest version.

## When something changes

- **Options or behaviour:** update the help in `main.ts`, its copy in `README.md`, the
  rest of `README.md`, and `SKILL.md` (for the agents of those _using_ this package).
- **NodeJS APIs:** check `engines` in `package.json`, and the version in `README.md` and
  `SKILL.md`. It is 22.14 as `glob` takes patterns in `exclude` only since then.
- **Exit codes:** scripts depend on `255` for "no changes", our own
  `auto-update.yml` included.
- **Published files:** check them with `npm pack --dry-run`.

## Releases

- Pushing to `main` runs the shared release workflow.
- `auto-update.yml` runs every Friday: it updates this package with its own build,
  bumps the version, and pushes directly to the branch.
