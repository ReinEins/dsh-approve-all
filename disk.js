/**
 * The one file the persisted tier lives in.
 *
 * `<DSH_HOME>/approve-all/grants.json`, written whole and replaced atomically: a crash mid-write
 * leaves the previous file intact, because the new content only becomes visible through `rename`.
 * A damaged file costs the user their remembered exemptions (the loader drops what it cannot
 * read) and never a failed start.
 *
 * `DSH_HOME` is what the Host itself uses for sessions, storages and every other local plugin
 * store, so this bundle needs no path of its own.
 *
 * @module dsh-approve-all/disk
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

/**
 * The DSH home this Host writes its state under.
 * @returns an absolute directory.
 */
export function homeDir() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return path.resolve(fromEnv)
  return path.join(homedir(), '.dsh')
}

/**
 * The store directory for this bundle.
 * @returns an absolute directory.
 */
export function dataDir() {
  return path.join(homeDir(), 'approve-all')
}

/**
 * The file the persisted grants are written to.
 * @returns an absolute path.
 */
export function dataFile() {
  return path.join(dataDir(), 'grants.json')
}

/**
 * Read the previous run's grants.
 *
 * A missing file is the normal first-run state; anything unreadable is reported once and then
 * treated as empty, because a failing reader must not take the switch down with it.
 * @param report - called with a human-readable description of a non-fatal failure.
 * @returns the parsed object, or `undefined` when there is nothing usable to restore.
 */
export async function loadRecords(report) {
  const file = dataFile()
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code !== 'ENOENT') report?.(`could not read ${file}: ${error?.message ?? error}`)
    return undefined
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    report?.(`ignoring unreadable ${file}: ${error?.message ?? error}`)
    return undefined
  }
}

/**
 * Replace the store with one complete snapshot.
 *
 * The temporary file is a sibling of the target so the rename stays on one volume, which is what
 * makes it atomic on Windows as well.
 * @param data - the snapshot to write.
 */
export async function saveRecords(data) {
  const file = dataFile()
  await mkdir(dataDir(), { recursive: true })
  const temporary = `${file}.tmp`
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}
