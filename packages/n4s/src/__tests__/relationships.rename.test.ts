import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { expect, it } from 'vitest';

function createService(file: string, source: string) {
  return ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => ({
      strict: true,
      types: [],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ESNext,
    }),
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    getScriptFileNames: () => [file],
    getScriptVersion: () => '1',
    getScriptSnapshot(name) {
      const content = name === file ? source : ts.sys.readFile(name);
      return content === undefined
        ? undefined
        : ts.ScriptSnapshot.fromString(content);
    },
  });
}

it('links builder references to flat, nested array item and numeric declarations for Rename Symbol', () => {
  const file = fileURLToPath(new URL('./rename-fixture.ts', import.meta.url));
  const source = `
    import { enforce } from '../n4s';
    enforce.shape({
      password: enforce.isString(),
      confirm: enforce.isString(),
      123: enforce.isNumber(),
      rows: enforce.isArrayOf(enforce.shape({
        country: enforce.isString(),
        state: enforce.isString(),
      })),
    }).dependencies($ => {
      $.confirm.dependsOn([$.password, $[123]]);
      $.rows.$item.state.dependsOn($.rows.$item.country);
    });
  `;
  const service = createService(file, source);
  try {
    for (const key of ['password', 'confirm', 'country', 'state', '123']) {
      const declaration = source.indexOf(key);
      const usage = source.lastIndexOf(key);
      const locations = service.findRenameLocations(
        file,
        declaration,
        false,
        false,
      );
      expect(locations?.map(loc => loc.textSpan.start)).toEqual(
        expect.arrayContaining([declaration, usage]),
      );
    }
  } finally {
    service.dispose();
  }
});

it('offers field and $item completions inside .dependencies($ => ...)', () => {
  const file = fileURLToPath(
    new URL('./completions-fixture.ts', import.meta.url),
  );
  const source = `
    import { enforce } from '../n4s';
    enforce.shape({
      password: enforce.isString(),
      confirm: enforce.isString(),
      rows: enforce.isArrayOf(enforce.shape({
        country: enforce.isString(),
        state: enforce.isString(),
      })),
    }).dependencies($ => {
      $.;
      $.rows.;
      $.rows.$item.;
    });
  `;
  const service = createService(file, source);
  try {
    const namesAt = (marker: string, offset: number) => {
      const pos = source.indexOf(marker) + offset;
      const completions = service.getCompletionsAtPosition(file, pos, {});
      return completions?.entries.map(entry => entry.name) ?? [];
    };
    expect(namesAt('$.;', 2)).toEqual(
      expect.arrayContaining(['password', 'confirm', 'rows']),
    );
    expect(namesAt('$.rows.;', 7)).toEqual(expect.arrayContaining(['$item']));
    expect(namesAt('$.rows.$item.;', 13)).toEqual(
      expect.arrayContaining(['country', 'state']),
    );
  } finally {
    service.dispose();
  }
});
