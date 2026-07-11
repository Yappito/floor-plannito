import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { Blob as NodeBlob } from 'node:buffer';

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
if (typeof Blob.prototype.arrayBuffer !== 'function') Object.defineProperty(globalThis, 'Blob', { value: NodeBlob });
