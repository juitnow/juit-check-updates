---
name: juit-check-updates
description: How to use `@juit/check-updates` (the `check-updates` command) to update dependency versions in `package.json` files. Use it when checking for or applying NPM dependency updates, bumping or aligning the versions of workspaces, or scripting automatic updates in a project using this package.
---

# Using `@juit/check-updates`

`check-updates` looks up the dependencies of a `package.json` in the NPM registry,
and rewrites the file with their newest versions. See [README.md](README.md) for all
the options. It requires NodeJS 22.14 or later.

It only changes `package.json` files. Always run the package manager afterwards, to
update the lock file and `node_modules`, then build and test.

```bash
npx '@juit/check-updates' --dry-run   # only show what would change
npx '@juit/check-updates'             # update "package.json"
npm install
```

## Expect major updates

**By default ranges are extended beyond `semver`**, so breaking changes are likely:

| Range    | Default                         | With `--strict` |
| -------- | ------------------------------- | --------------- |
| `^1.2.3` | Any later version, `5.0.0` too  | Below `2.0.0`   |
| `~1.2.3` | Any later version below `2.0.0` | Below `1.3.0`   |

- Use `--strict` when only compatible updates are wanted.
- Run with `--dry-run` first, and read the changelogs of major updates.
- The highest version wins, even if it isn't tagged as `latest`. Deprecated versions
  are skipped.
- Pre-releases are used only for ranges that have one already, like `^2.0.0-beta.1`.
- **Peer dependencies are updated too:** `^6.0.0` becomes `^7.8.6`, dropping support for
  version 6. Review them when updating a library.

## Holding back a dependency

There is no option to include or exclude packages. Only simple `^` and `~` ranges are
updated, so use an exact version (`1.2.3`) to keep a dependency as it is. Ranges like
`>=1.0.0` or `^8 || ^9`, tags, `npm:`, `git` and `workspace:` are also left alone.

## Exit codes

| Code  | Meaning                                                      |
| ----- | ------------------------------------------------------------ |
| `0`   | There are changes (written, unless using `--dry-run`)        |
| `255` | No changes. **This is not a failure**                        |
| `1`   | An error, like wrong options or a package that doesn't exist |

Use `--no-errors` to get `0` also without changes. To continue a script only when
something changed:

```bash
npx '@juit/check-updates' --bump || exit $(( $? == 255 ? 0 : $? ))
```

Even without changes the file is rewritten, with sorted dependencies and two spaces
of indentation. Use `--dry-run` to leave it untouched.

## Bumping versions

`--bump` also increases the version of the package, but only if its dependencies have
changed. It can be `patch` (the default), `minor` or `major`.

When specifying files too, always use `=`: in `--bump package.json` the file would be
taken as the value, and fail. Use `--bump=patch package.json`.

## Workspaces

Run it on the root `package.json`: all its `workspaces` are processed as well (those in
`pnpm-workspace.yaml` are not). Unless told otherwise:

- **All versions are aligned** to the highest one, even without `--bump`. Use
  `--no-align` when workspaces have independent versions.
- **Dependencies between workspaces are pinned** when a version changes: `^1.0.0` becomes
  `1.1.0`. Use `workspace:` ranges to avoid this.
- `--no-workspaces` processes only the root package.

## Private registries

Registries and tokens come from `.npmrc`: the one next to `package.json`, the one of the
user, and the global one. Workspaces use the one of their root. Variables must be
written as `${NAME}`.

Other NPM settings, like the `npm_config_registry` variable, are ignored. If a private
package fails with a `404`, check that its scope has a registry in one of those files.

## From code

```ts
import { Updater, VersionsCache } from '@juit/check-updates'

const options = { bump: undefined, debug: false, quick: false, strict: true, workspaces: true }
const updater = await new Updater('package.json', options, new VersionsCache()).init()

await updater.update()
updater.align() // only for workspaces
if (updater.changed) await updater.write()
```

All options are required. Always call `init()` first, and share the `VersionsCache` when
updating more than one package.
