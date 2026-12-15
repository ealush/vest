import fs from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as vest from 'vest';
import { memo } from 'vest/memo';
import * as relationships from 'vest/relationships';

function readTemplateLiteral(url, constantName) {
  const source = fs.readFileSync(url, 'utf8');
  const marker = `const ${constantName} = \``;
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`Missing ${constantName} in ${url}`);

  const valueStart = start + marker.length;
  for (let index = valueStart; index < source.length; index++) {
    if (source[index] === '`' && source[index - 1] !== '\\') {
      const literal = source.slice(valueStart, index);
      return new Function(`return \`${literal}\`;`)();
    }
  }

  throw new Error(`Unterminated ${constantName} in ${url}`);
}

const getStartedSource = new URL('./Sandpack/GetStarted.js', import.meta.url);
const anyTestRecipeSource = new URL(
  './Sandpack/AnyTestRecipe.js',
  import.meta.url,
);
const asyncTestsSource = new URL('./Sandpack/AsyncTests.js', import.meta.url);
const schemaRelationshipsSource = new URL(
  './Sandpack/SchemaRelationships.js',
  import.meta.url,
);
const rawExampleSource = new URL('./RawExample.js', import.meta.url);
const homepageSource = new URL('../pages/index.js', import.meta.url);
const anyTestRecipeSuiteCode = readTemplateLiteral(
  anyTestRecipeSource,
  'SuiteCode',
);
const getStartedSuiteCode = readTemplateLiteral(getStartedSource, 'SuiteCode');
const rawExampleApiCode = readTemplateLiteral(rawExampleSource, 'ApiCode');
const rawExampleSuiteCode = readTemplateLiteral(rawExampleSource, 'SuiteCode');
const heroSuiteCode = readTemplateLiteral(homepageSource, 'HeroSuiteCode');

function executeDefaultExport(source, modules, scope = {}) {
  const scopeNames = Object.keys(scope);

  scopeNames.forEach(name => {
    if (name === 'modules' || !/^[A-Za-z_$][\w$]*$/.test(name)) {
      throw new Error(`Invalid injected scope name: ${name}`);
    }
  });

  const executable = source
    .replace(
      /import \{ ([^}]+) \} from '([^']+)';/g,
      (_match, names, moduleName) =>
        `const { ${names} } = modules['${moduleName}'];`,
    )
    .replace(
      /import \{ ([^}]+) \} from "([^"]+)";/g,
      (_match, names, moduleName) =>
        `const { ${names} } = modules['${moduleName}'];`,
    )
    .replace(/^import '([^']+)';$/gm, (_match, moduleName) => {
      if (!(moduleName in modules)) {
        throw new Error(`Unmapped side-effect import: ${moduleName}`);
      }
      return '';
    })
    .replace(/^import suite from '\.\/suite';$/gm, '')
    .replace(/^export const /gm, 'const ')
    .replace(/export default ([A-Za-z_$][\w$]*);/, 'return $1;');

  return new Function('modules', ...scopeNames, executable)(
    modules,
    ...scopeNames.map(name => scope[name]),
  );
}

function executeNamedFunction(source, functionName) {
  const executable = source.replace(
    `export async function ${functionName}`,
    `async function ${functionName}`,
  );
  return new Function(`${executable}\nreturn ${functionName};`)();
}

describe('interactive code playgrounds', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects invalid injected scope names', () => {
    expect(() =>
      executeDefaultExport('export default true;', {}, { modules: true }),
    ).toThrow('Invalid injected scope name: modules');
    expect(() =>
      executeDefaultExport(
        'export default true;',
        {},
        { 'invalid-name': true },
      ),
    ).toThrow('Invalid injected scope name: invalid-name');
  });

  it('executes the exact Getting Started Sandpack suite', () => {
    const suite = executeDefaultExport(getStartedSuiteCode, { vest });

    const empty = suite.runStatic({ password: '', username: '' });
    expect(empty.getErrors('username')).toContain('Username is required');
    expect(empty.getErrors('password')).toContain('Password is required');

    const valid = suite.runStatic({ password: 'secret', username: 'ada' });
    expect(valid.isValid()).toBe(true);
  });

  it('returns the summary failure shape used by the any-test recipe', () => {
    const suite = executeDefaultExport(anyTestRecipeSuiteCode, { vest });

    const empty = suite.runStatic({ email: false, push: false, sms: false });
    expect(empty.getError()).toMatchObject({
      fieldName: 'email',
      message: 'Provide at least one channel',
    });

    const valid = suite.runStatic({ email: true, push: false, sms: false });
    expect(valid.isValid()).toBe(true);
  });

  it('keeps Sandpack examples on the latest published Vest release', () => {
    const sandpackDirectory = new URL('./Sandpack/', import.meta.url);
    const sandpackSources = fs
      .readdirSync(sandpackDirectory)
      .filter(fileName => fileName.endsWith('.js'))
      .map(fileName =>
        fs.readFileSync(new URL(fileName, sandpackDirectory), 'utf8'),
      );
    const runnableSources = [
      fs.readFileSync(rawExampleSource, 'utf8'),
      ...sandpackSources,
    ].filter(source => source.includes("vest: '"));

    expect(runnableSources.length).toBeGreaterThan(0);
    runnableSources.forEach(source => {
      const dependencyRange = source.match(/vest: '([^']+)'/)?.[1];
      expect(dependencyRange).toBe('latest');
    });
  });

  it('executes the exact suite shown in the homepage run ledger', async () => {
    const isUsernameAvailable = vi.fn().mockResolvedValue(true);
    const suite = executeDefaultExport(
      heroSuiteCode,
      { vest },
      { isUsernameAvailable },
    );

    suite.only('email').run({ email: 'dev@vestjs.dev' });
    suite.only('password').run({ password: 'correct horse battery staple' });
    const usernameRun = suite.only('username').run({ username: 'evyatar' });

    expect(usernameRun.isPending('username')).toBe(true);
    expect(usernameRun.isValid('email')).toBe(true);
    expect(usernameRun.isValid('password')).toBe(true);

    await usernameRun;

    expect(suite.isValid()).toBe(true);
    expect(isUsernameAvailable).toHaveBeenCalledWith(
      'evyatar',
      expect.any(AbortSignal),
    );
  });

  it('reads async completion state from the suite', () => {
    const source = fs.readFileSync(asyncTestsSource, 'utf8');

    expect(source).toContain('.afterEach(() => setRes(suite.get()))');
    expect(source).not.toMatch(/\.afterEach\(\([^)]+\) => setRes\(/);
  });

  it('proves Enforce can parse a boundary used by a stateless suite', () => {
    const schema = vest.enforce.shape({
      age: vest.enforce.isNumeric().toNumber(),
      email: vest.enforce.isString().trim(),
    });
    const suite = vest.create(data => {
      vest.test('age', 'Must be an adult', () => {
        vest.enforce(data.age).greaterThanOrEquals(18);
      });
    }, schema);

    expect(schema.parse({ age: '36', email: '  ada@vestjs.dev  ' })).toEqual({
      age: 36,
      email: 'ada@vestjs.dev',
    });

    const result = suite.runStatic({
      age: '36',
      email: '  ada@vestjs.dev  ',
    });
    expect(result.isValid()).toBe(true);
    expect(result.value).toEqual({ age: 36, email: 'ada@vestjs.dev' });
  });

  it('executes the exact async API shown in the main playground', async () => {
    vi.useFakeTimers();
    const checkUsername = executeNamedFunction(
      rawExampleApiCode,
      'checkUsername',
    );

    const available = checkUsername('ada');
    await vi.advanceTimersByTimeAsync(1000);
    await expect(available).resolves.toEqual({ available: true });

    const taken = checkUsername('taken-user');
    await vi.advanceTimersByTimeAsync(1000);
    await expect(taken).resolves.toEqual({ available: false });
  });

  it('aborts the main playground API immediately for an expired signal', async () => {
    vi.useFakeTimers();
    const checkUsername = executeNamedFunction(
      rawExampleApiCode,
      'checkUsername',
    );
    const controller = new AbortController();
    controller.abort();

    await expect(
      checkUsername('ada', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('executes the exact memoized async suite shown in the main playground', async () => {
    vi.useFakeTimers();
    const checkUsername = vi.fn(async username => ({
      available: !username.includes('taken'),
    }));
    const suite = executeDefaultExport(rawExampleSuiteCode, {
      './api': { checkUsername },
      vest,
      'vest/memo': { memo },
    });

    const first = await suite.run({ username: 'ada' });
    expect(first.isValid('username')).toBe(true);
    const repeated = await suite.run({ username: 'ada' });
    expect(repeated.isValid('username')).toBe(true);
    expect(checkUsername).toHaveBeenCalledOnce();

    const invalid = await suite.run({ username: 'taken-user' });
    expect(invalid.getErrors('username')).toContain('Username already taken');
  });

  it('executes the exact schema relationships Sandpack suite', async () => {
    const suiteCode = readTemplateLiteral(
      schemaRelationshipsSource,
      'SuiteCode',
    );
    const suite = executeDefaultExport(suiteCode, {
      vest,
      'vest/relationships': relationships,
    });
    const fields = ['password', 'confirm', 'country', 'region'];
    const touched = new Set();
    const change = (name, form) => {
      touched.add(name);
      const untouched = fields.filter(field => !touched.has(field));
      return suite.changed(name).focus({ skip: untouched }).run(form);
    };
    const form = { password: '', confirm: '', country: '', region: '' };

    const typedPassword = change('password', { ...form, password: 'abcdefgh' });
    expect(typedPassword.run.focus).toEqual({
      only: ['password'],
      skip: ['confirm', 'country', 'region'],
    });
    expect(typedPassword.run.mode).toBe('changed');
    expect(typedPassword.run.parseCoverage).toBe('partial');
    expect(typedPassword.hasErrors('confirm')).toBe(false);

    change('confirm', { ...form, password: 'abcdefgh', confirm: 'abcdefgh' });
    const changedPassword = change('password', {
      ...form,
      password: 'abcdefgX',
      confirm: 'abcdefgh',
    });
    expect(changedPassword.run.focus.only).toEqual(['password', 'confirm']);
    expect(changedPassword.getError('confirm')).toBe('Passwords do not match');

    const shortPassword = change('password', {
      ...form,
      password: 'abc',
      confirm: 'abcdefgh',
    });
    expect(shortPassword.getError('password')).toBe(
      'Password must be at least 8 characters',
    );
    expect(shortPassword.run.blocked).toEqual(['confirm']);

    const filled = {
      password: 'abcdefgh',
      confirm: 'abcdefgh',
      country: 'US',
      region: 'CA',
    };
    change('country', filled);
    change('region', filled);
    const switchedCountry = change('country', { ...filled, country: 'CA' });
    expect(switchedCountry.run.focus.only).toEqual(['country', 'region']);
    expect(switchedCountry.getError('region')).toBe(
      'Choose a region in the selected country',
    );
    expect(switchedCountry.valid).toBe(false);
    expect(suite.get().valid).toBe(false);

    const submitted = await suite.runStatic({ ...filled });
    expect(submitted.valid).toBe(true);
    expect(submitted.run.mode).toBe('full');
    expect(submitted.run.parseCoverage).toBe('complete');
    expect(submitted.run.blocked).toEqual([]);
    expect(
      relationships.describeSchema(
        executeDefaultExport(
          suiteCode.replace('export default suite;', 'return schema;'),
          { vest, 'vest/relationships': relationships },
        ),
      ),
    ).toMatchObject({
      version: 1,
      relationships: [
        { source: ['password'], target: ['confirm'] },
        { source: ['country'], target: ['region'] },
      ],
    });
  });

  it('keeps submit errors after the next keystroke', async () => {
    const modules = { vest, 'vest/relationships': relationships };
    const suite = executeDefaultExport(
      readTemplateLiteral(schemaRelationshipsSource, 'SuiteCode'),
      modules,
    );
    const formCode = readTemplateLiteral(
      schemaRelationshipsSource,
      'FormCode',
    ).replace(/^export function /gm, 'function ');
    const { onChange, onSubmit } = executeDefaultExport(
      `${formCode}\nreturn { onChange, onSubmit };`,
      {},
      { suite },
    );
    const form = { password: 'abc', confirm: 'abd', country: '', region: '' };
    const touched = {
      password: true,
      confirm: true,
      country: true,
      region: true,
    };

    const { shown, saved } = onSubmit(form);
    expect(await saved).toBe(false);
    expect(shown.getError('country')).toBe('Choose a country');

    const typed = onChange(
      'password',
      { ...form, password: 'abcdefgh' },
      touched,
    );
    expect(typed.getError('country')).toBe('Choose a country');
    expect(typed.getError('confirm')).toBe('Passwords do not match');
  });

  it('does not report "Saved!" for a form edited after submit', async () => {
    const suite = executeDefaultExport(
      readTemplateLiteral(schemaRelationshipsSource, 'SuiteCode'),
      { vest, 'vest/relationships': relationships },
    );
    const formCode = readTemplateLiteral(
      schemaRelationshipsSource,
      'FormCode',
    ).replace(/^export function /gm, 'function ');
    const { onChange, onSubmit } = executeDefaultExport(
      `${formCode}\nreturn { onChange, onSubmit };`,
      {},
      { suite },
    );
    const form = {
      password: 'abcdefgh',
      confirm: 'abcdefgh',
      country: 'US',
      region: 'CA',
    };

    expect(await onSubmit(form).saved).toBe(true);

    const { saved } = onSubmit(form);
    onChange('region', { ...form, region: 'NY' }, {});
    expect(await saved).toBe(false);
  });

  it('shows the exact App wiring for the schema relationships Sandpack', () => {
    const appCode = readTemplateLiteral(schemaRelationshipsSource, 'AppCode');
    expect(appCode).toContain(
      'setResult(onChange(name, nextForm, nextTouched));',
    );
    expect(appCode).toContain('const { shown, saved } = onSubmit(form);');
    expect(appCode).toContain('setSaved(await saved);');
    expect(appCode).toContain('setResult(shown);');
  });
});
