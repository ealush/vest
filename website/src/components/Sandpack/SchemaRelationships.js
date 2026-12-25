import React from 'react';
import Sandpack from './index';
import commonStyles from '../RawExample.module.css';

const SuiteCode = `import { enforce, test } from 'vest';
import { create } from 'vest/relationships';

export const REGIONS = {
  US: ['CA', 'NY', 'TX'],
  CA: ['BC', 'ON', 'QC'],
};

// The schema validates each value and declares which values
// each field's result depends on.
export const schema = enforce
  .shape({
    password: enforce
      .isString()
      .longerThanOrEquals(8)
      .message('Password must be at least 8 characters'),
    confirm: enforce.isString(),
    country: enforce.isString().isNotBlank().message('Choose a country'),
    region: enforce.isString(),
  })
  .dependencies($ => {
    $.confirm.dependsOn($.password);
    $.region.dependsOn($.country);
  });

// The suite says HOW the related fields are compared: ordinary tests,
// named after the field they check. In run() and changed(), a test runs only
// when the values it depends on pass the schema; otherwise it is blocked.
const suite = create(data => {
  test('confirm', 'Passwords do not match', () => {
    enforce(data.confirm).equals(data.password);
  });

  test('region', 'Choose a region in the selected country', () => {
    enforce(REGIONS[data.country ?? ''] ?? []).includes(data.region);
  });
}, schema);

export default suite;
`;

const FormCode = `import suite from './suite';

export const FIELDS = ['password', 'confirm', 'country', 'region'];

// Counts edits, so a slow verdict can't report on a form that changed since.
let edits = 0;

// Check the changed field and its dependents,
// but leave fields the user has not reached yet alone.
export function onChange(name, form, touched) {
  edits++;
  const untouched = FIELDS.filter(field => !touched[field]);
  return suite.changed(name).focus({ skip: untouched }).run(form);
}

export function onSubmit(form) {
  const submitted = edits;
  // An isolated run over a copy.
  const verdict = Promise.resolve(suite.runStatic(structuredClone(form)));

  return {
    // Show this one: it records every error in the suite, so the next
    // keystroke keeps them.
    shown: suite.run(form),
    // Save only if the submitted copy passes. Resolves to false if the form
    // was edited in the meantime, so don't show "Saved!" for it.
    saved: verdict.then(result => result.valid && edits === submitted),
  };
}
`;

const AppCode = `import React, { useState } from 'react';
import { describeSchema } from 'vest/relationships';
import suite, { REGIONS, schema } from './suite';
import { FIELDS, onChange, onSubmit } from './form';
import './styles.css';

const EMPTY = { password: '', confirm: '', country: '', region: '' };

export default function App() {
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState({});
  const [result, setResult] = useState(() => suite.get());
  const [saved, setSaved] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    const nextForm = { ...form, [name]: value };
    const nextTouched = { ...touched, [name]: true };
    setForm(nextForm);
    setTouched(nextTouched);

    setSaved(false);
    setResult(onChange(name, nextForm, nextTouched));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setTouched(Object.fromEntries(FIELDS.map(field => [field, true])));
    const { shown, saved } = onSubmit(form);
    setResult(shown);
    setSaved(await saved);
  }

  function errorFor(field) {
    return result.getError(field);
  }

  return (
    <form className="App" onSubmit={handleSubmit}>
      <h3>Schema relationships</h3>

      <Field label="Password" error={errorFor('password')}>
        <input name="password" type="password" value={form.password} onChange={handleChange} />
      </Field>
      <Field label="Confirm password" error={errorFor('confirm')}>
        <input name="confirm" type="password" value={form.confirm} onChange={handleChange} />
      </Field>
      <Field label="Country" error={errorFor('country')}>
        <select name="country" value={form.country} onChange={handleChange}>
          <option value="">Select…</option>
          <option value="US">United States</option>
          <option value="CA">Canada</option>
        </select>
      </Field>
      <Field label="Region" error={errorFor('region')}>
        <select name="region" value={form.region} onChange={handleChange}>
          <option value="">Select…</option>
          {Object.entries(REGIONS).map(([country, regions]) => (
            <optgroup key={country} label={country}>
              {regions.map(region => (
                <option key={region} value={region}>{region}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>

      <button type="submit">Submit</button>
      {saved && <div>Saved!</div>}

      <div className="status">
        <div><strong>run.mode:</strong> {result.run.mode}</div>
        <div><strong>Tests selected:</strong> {result.run.focus?.only?.join(', ') || 'every field'}</div>
        <div><strong>Skipped (untouched):</strong> {result.run.focus?.skip?.join(', ') || '—'}</div>
        <div><strong>Blocked (a dependency fails):</strong> {result.run.blocked.join(', ') || '—'}</div>
        <div><strong>run.parseCoverage:</strong> {result.run.parseCoverage}</div>
        <div><strong>valid:</strong> {String(result.valid)}</div>
        <details>
          <summary>describeSchema(schema)</summary>
          <pre>{JSON.stringify(describeSchema(schema), null, 2)}</pre>
        </details>
      </div>
    </form>
  );
}

function Field({ label, error, children }) {
  return (
    <div className="form-group">
      <label>{label}</label>
      {children}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
`;

const StylesCode = `body {
  font-family: sans-serif;
  background: #14161a;
  color: #fff;
}
.App { padding: 20px; }
h3 { margin-top: 0; border-bottom: 1px solid #333; padding-bottom: 15px; }
.form-group { margin-bottom: 16px; }
label { display: block; margin-bottom: 5px; font-weight: bold; font-size: 0.9rem; color: #aaa; }
input, select {
  width: 100%; box-sizing: border-box;
  padding: 8px; border-radius: 4px; border: 1px solid #444;
  background: #222; color: #fff; font-size: 1rem;
}
input:focus, select:focus { outline: none; border-color: #61dafb; }
.error { color: #ff5f56; font-size: 0.85rem; margin-top: 4px; }
button {
  background: #61dafb; border: none; padding: 10px 20px;
  border-radius: 4px; font-weight: bold; cursor: pointer; color: #14161a;
}
.status {
  margin-top: 20px; border-top: 1px solid #333; padding-top: 15px;
  color: #888; font-size: 0.85rem; font-family: monospace; line-height: 1.6;
}
.status strong { color: #fff; }
pre { color: #ccc; white-space: pre-wrap; }
`;

export default function SchemaRelationshipsSandpack() {
  return (
    <div className={commonStyles.codeWindow}>
      <Sandpack
        template="react"
        theme="dark"
        files={{
          '/suite.js': SuiteCode,
          '/form.js': FormCode,
          '/App.js': AppCode,
          '/styles.css': StylesCode,
        }}
        customSetup={{
          dependencies: {
            vest: 'latest',
          },
        }}
        options={{
          activeFile: '/suite.js',
          showCommonFiles: false,
          visibleFiles: ['/suite.js', '/form.js', '/App.js'],
          editorHeight: 600,
        }}
      />
    </div>
  );
}
