import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, it } from 'vitest';

import config from '../integration.config';

// The website playground installs the published vest package, which has no
// 'vest/relationships' entry until it ships. Its files must not need it.
it('keeps the website playground free of the relationships entry', () => {
  const { files } = config.documentation.example;
  expect(files).toContain('DemoApp.tsx');
  for (const file of files) {
    const source = readFileSync(resolve(__dirname, file), 'utf8');
    expect(source, file).not.toMatch(/vest\/relationships/);
    expect(source, file).not.toMatch(
      /PasswordRelationshipDemo|relationshipAdapter/,
    );
  }
});
