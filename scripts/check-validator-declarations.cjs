/** Verify that n4s ships @types/validator and emits NodeNext-safe validator declarations. */
const { readFileSync } = require('node:fs');

const manifest = JSON.parse(readFileSync('packages/n4s/package.json', 'utf8'));
if (!manifest.dependencies?.['@types/validator']) {
  throw new Error('n4s must ship @types/validator as a dependency');
}

const bareValidatorImport = /from ['"]validator['"]/;
const extensionlessSubpathImport =
  /['"]validator\/es\/lib\/(?![^'"]+\.js['"])[^'"]+['"]/;

for (const entry of ['email', 'date', 'isURL']) {
  for (const extension of ['d.cts', 'd.mts']) {
    const declaration = `packages/n4s/types/exports/${entry}.${extension}`;
    const content = readFileSync(declaration, 'utf8');
    if (extensionlessSubpathImport.test(content)) {
      throw new Error(
        `${declaration} contains an extensionless validator/es/lib import, which fails under NodeNext ESM`,
      );
    }
    if (!bareValidatorImport.test(content)) {
      throw new Error(
        `${declaration} no longer imports bare validator types; @types/validator may no longer be needed as a dependency`,
      );
    }
  }
}
