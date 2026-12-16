import { execFileSync } from 'node:child_process';
/**
 * Packs the built packages and checks that TypeScript consumers resolve them.
 * It packs whatever `dist` exists, so run `yarn build` first; the script
 * refuses to run when a package's sources are newer than its build.
 */
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = mkdtempSync(path.join(tmpdir(), 'vest-packed-consumers-'));
const current = JSON.parse(
  readFileSync(path.join(root, 'node_modules/typescript/package.json'), 'utf8'),
).version;
const minimum = '5.4.5';
const packages = ['context', 'vest-utils', 'vestjs-runtime', 'n4s', 'vest'];

function newestMtime(directory) {
  let newest = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name === '__tests__') continue;
    const file = path.join(directory, entry.name);
    newest = Math.max(
      newest,
      entry.isDirectory() ? newestMtime(file) : statSync(file).mtimeMs,
    );
  }
  return newest;
}

function assertBuildIsCurrent() {
  for (const name of packages) {
    const base = path.join(root, 'packages', name);
    if (
      newestMtime(path.join(base, 'src')) > newestMtime(path.join(base, 'dist'))
    ) {
      throw new Error(
        `packages/${name} has changes newer than its build; run yarn build first`,
      );
    }
  }
}

// Every copy of a local package in the install tree must come from its
// tarball. A copy from the registry means a local version stopped satisfying a
// sibling's range and npm quietly installed another one.
function addCopy(copies, name, node) {
  if (!packages.includes(name) || node.resolved === undefined) return;
  copies.set(name, [...(copies.get(name) ?? []), node.resolved]);
}

function collectCopies(dependencies, copies = new Map()) {
  for (const [name, node] of Object.entries(dependencies ?? {})) {
    addCopy(copies, name, node);
    collectCopies(node.dependencies, copies);
  }
  return copies;
}

function isTarball(resolved, archive) {
  return (
    resolved.startsWith('file:') &&
    realpathSync(resolved.slice('file:'.length)) === archive
  );
}

function assertLocalTarballs(archives) {
  const copies = collectCopies(
    JSON.parse(run('npm', ['ls', '--all', '--json'])).dependencies,
  );
  packages.forEach((name, index) => {
    const resolved = copies.get(name) ?? [];
    const archive = realpathSync(archives[index]);
    if (resolved.length !== 1 || !isTarball(resolved[0], archive)) {
      throw new Error(
        `${name} must be installed once, from its tarball; npm ls resolved: ${JSON.stringify(resolved)}`,
      );
    }
  });
}

function run(command, args, cwd = temporary) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

try {
  assertBuildIsCurrent();
  const tarballs = path.join(temporary, 'tarballs');
  mkdirSync(tarballs);
  const archives = packages.map(name => {
    const output = JSON.parse(
      run(
        'npm',
        ['pack', '--json', '--ignore-scripts', '--pack-destination', tarballs],
        path.join(root, 'packages', name),
      ),
    );
    return path.join(tarballs, output[0].filename);
  });
  writeFileSync(
    path.join(temporary, 'package.json'),
    JSON.stringify({ private: true, type: 'module' }),
  );
  run('npm', [
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--package-lock=false',
    ...archives,
    'typescript-current@npm:typescript@' + current,
    'typescript-minimum@npm:typescript@' + minimum,
  ]);
  assertLocalTarballs(archives);
  const fixture = readFileSync(
    path.join(root, 'scripts/fixtures/relationships-consumer.mts'),
    'utf8',
  );
  writeFileSync(path.join(temporary, 'consumer.mts'), fixture);
  writeFileSync(path.join(temporary, 'consumer.cts'), fixture);
  writeFileSync(
    path.join(temporary, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        target: 'ES2022',
        lib: ['ES2022', 'DOM'],
        strict: true,
        skipLibCheck: false,
        declaration: true,
        outDir: 'output',
      },
      files: ['consumer.mts', 'consumer.cts'],
    }),
  );
  for (const version of ['minimum', 'current']) {
    run(process.execPath, [
      path.join(temporary, 'node_modules/typescript-' + version + '/bin/tsc'),
      '-p',
      'tsconfig.json',
    ]);
    run(process.execPath, ['output/consumer.mjs']);
    run(process.execPath, ['output/consumer.cjs']);
    process.stdout.write(
      'Packed ESM/CJS consumers passed on TypeScript ' +
        (version === 'minimum' ? minimum : current) +
        '\n',
    );
  }
} catch (error) {
  process.stderr.write(
    (error.stdout ?? '') + (error.stderr ?? '') + error.message + '\n',
  );
  process.exitCode = 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
