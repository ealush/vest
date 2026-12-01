import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import DemoApp from './DemoApp';
// Not part of the website playground, which installs the published vest
// package and cannot resolve 'vest/relationships' until it ships.
import { PasswordRelationshipDemo } from './PasswordRelationshipDemo';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <DemoApp />
    <PasswordRelationshipDemo />
  </StrictMode>,
);
