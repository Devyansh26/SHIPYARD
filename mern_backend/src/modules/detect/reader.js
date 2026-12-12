// Reads the two directory listings the engine wants out of GitHub, and turns
// GitHub's answers into ShipYard's error codes.
//
// Split out of `routes.js` so the part that can go wrong — a root directory
// that does not exist, a branch that does not exist, a monorepo whose lockfile
// is one level up — is reachable without a session, a database or a network.
// The GitHub client is a parameter for exactly that reason; `routes.js` passes
// the real one.

import { github, readRepoFile } from '../auth/github.js';
import { detectStack } from './engine.js';

/** Strips the leading `./`, leading slashes and trailing slashes a pasted path carries. */
export function normalizeRootDir(dir) {
  const trimmed = String(dir ?? '').trim().replace(/^\.?\/+/, '').replace(/\/+$/, '');
  return trimmed === '' || trimmed === '.' ? '' : trimmed;
}

/** The default client — the real GitHub one. Overridden in tests. */
const DEFAULT_CLIENT = { contents: github.contents, readFile: readRepoFile };

/**
 * Detects the stack in one directory of one repository.
 *
 * @param {object} args
 * @param {string} args.token          the user's GitHub access token
 * @param {string} args.owner
 * @param {string} args.repo
 * @param {string} args.fullName       `owner/repo`, used only in error messages
 * @param {string} args.branch
 * @param {string} args.rootDirectory  already normalized; '' means the repo root
 * @param {object} [args.client]       `{ contents, readFile }` — injectable for tests
 */
export async function inspectRepoDirectory({
  token, owner, repo, fullName, branch, rootDirectory, client = DEFAULT_CLIENT,
}) {
  const listDir = async (dir) => {
    const entries = await client.contents(token, owner, repo, dir, branch);
    if (!Array.isArray(entries)) {
      const e = new Error(`"${dir || '.'}" is a file, not a directory`);
      e.status = 400; e.code = 'ROOT_DIRECTORY_NOT_A_DIRECTORY'; throw e;
    }
    return entries;
  };

  let entries;
  try {
    entries = await listDir(rootDirectory);
  } catch (e) {
    // A bad `ref` and a bad path both answer 404, so the message has to name
    // whichever one the caller could actually have got wrong.
    if (e.status !== 404) throw e;
    const notFound = new Error(
      rootDirectory === ''
        ? `Branch "${branch}" was not found in ${fullName}`
        : `"${rootDirectory}" does not exist on branch "${branch}" of ${fullName}`,
    );
    notFound.status = 404;
    notFound.code = rootDirectory === '' ? 'BRANCH_NOT_FOUND' : 'ROOT_DIRECTORY_NOT_FOUND';
    throw notFound;
  }

  // Fetched only for a subdirectory, and only so a monorepo's top-level
  // lockfile is visible. Non-fatal: without it the stack is still detected,
  // just with the default package manager.
  const rootEntries = rootDirectory === '' ? entries : await listDir('').catch(() => entries);

  const at = (name) => (rootDirectory === '' ? name : `${rootDirectory}/${name}`);

  return detectStack({
    entries,
    rootEntries,
    readText: (name) => client.readFile(token, owner, repo, at(name), branch),
    readRootText: (name) => client.readFile(token, owner, repo, name, branch),
  });
}
