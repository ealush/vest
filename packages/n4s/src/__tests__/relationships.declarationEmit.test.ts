import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

// Emits declarations for a module that exports dependent rules, against the
// n4s sources and the repository's compiler options.
function emitDeclarations(source: string) {
  const file = fileURLToPath(
    new URL('./declaration-emit-fixture.ts', import.meta.url),
  );
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(ROOT, 'tsconfig.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  const options: ts.CompilerOptions = {
    ...config!.options,
    declaration: true,
    emitDeclarationOnly: true,
    noEmit: false,
    noUnusedLocals: false,
    outDir: path.join(ROOT, '.declaration-emit-test'),
    sourceMap: false,
    declarationMap: false,
  };
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = name => name === file || fileExists(name);
  host.readFile = name => (name === file ? source : readFile(name));
  host.getSourceFile = (name, version, ...rest) =>
    name === file
      ? ts.createSourceFile(name, source, version)
      : getSourceFile(name, version, ...rest);
  const outputs = new Map<string, string>();
  host.writeFile = (name, text) => void outputs.set(name, text);

  const program = ts.createProgram([file], options, host);
  const fixture = program.getSourceFile(file);
  const emitted = program.emit(fixture);
  const diagnostics = [
    ...ts.getPreEmitDiagnostics(program, fixture),
    ...emitted.diagnostics,
  ].map(diagnostic => ({
    code: diagnostic.code,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  }));
  const declaration = [...outputs.values()].join('\n');
  return { declaration, diagnostics };
}

it('emits declarations for exported schemas with builder declarations', () => {
  const { declaration, diagnostics } = emitDeclarations(`
    import { enforce } from '../n4s';
    import { describeSchema } from '../exports/relationships';

    const address = enforce
      .shape({ country: enforce.isString(), state: enforce.isString() })
      .dependencies($ => $.state.dependsOn($.country));

    export const schema = enforce
      .shape({
        password: enforce.isString(),
        confirm: enforce.isString(),
        rows: enforce.isArrayOf(address),
      })
      .dependencies($ => {
        $.confirm.dependsOn($.password);
        $.rows.$item.state.dependsOn($.password);
      });

    export const messaged = enforce
      .shape({ a: enforce.isString(), b: enforce.isString() })
      .message('Required')
      .dependencies($ => $.b.dependsOn($.a));

    export const description = describeSchema(schema);
  `);
  expect(diagnostics).toEqual([]);
  expect(declaration).toContain('declare const schema');
  expect(declaration).toContain('declare const messaged');
  expect(declaration).toContain('declare const description');
}, 60_000);
