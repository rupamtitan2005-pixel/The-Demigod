import type { WorkspaceState } from '../types/intel';

export interface EncryptedBackupEnvelope {
  format: 'meridian-encrypted-backup';
  version: 1;
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  checksumSha256: string;
  createdAt: string;
}

export interface ReleaseManifest {
  appName: string;
  releaseVersion: string;
  generatedAt: string;
  integrityAlgorithm: 'SHA-256';
  sliceDigests: Record<string, string>;
  bundleDigest: string;
}

const PBKDF2_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function sha256Hex(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWorkspaceBackup(
  plaintextJson: string,
  passphrase: string
): Promise<EncryptedBackupEnvelope> {
  if (passphrase.trim().length < 6) {
    throw new Error('Passphrase must be at least 6 characters long.');
  }
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(plaintextJson);
  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  const checksumSha256 = await sha256Hex(plaintextJson);

  return {
    format: 'meridian-encrypted-backup',
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    checksumSha256,
    createdAt: new Date().toISOString(),
  };
}

export async function decryptWorkspaceBackup(
  envelopeJson: string,
  passphrase: string
): Promise<string> {
  const envelope = JSON.parse(envelopeJson) as Partial<EncryptedBackupEnvelope>;
  if (
    envelope.format !== 'meridian-encrypted-backup' ||
    !envelope.saltB64 ||
    !envelope.ivB64 ||
    !envelope.ciphertextB64
  ) {
    throw new Error('File is not a valid Meridian encrypted backup archive.');
  }
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const key = await deriveAesKey(passphrase, salt);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );
  } catch {
    throw new Error('Decryption failed. Check your passphrase and try again.');
  }

  const plaintext = new TextDecoder().decode(decrypted);
  if (envelope.checksumSha256) {
    const verify = await sha256Hex(plaintext);
    if (verify !== envelope.checksumSha256) {
      throw new Error('Integrity check failed: archive checksum mismatch.');
    }
  }
  return plaintext;
}

export async function buildSignedReleaseManifest(
  state: WorkspaceState,
  releaseVersion = '2.4.0'
): Promise<ReleaseManifest> {
  const slices: Array<[string, unknown]> = [
    ['cases', state.cases],
    ['countries', state.countries],
    ['researchItems', state.researchItems],
    ['pins', state.pins],
    ['humintSources', state.humintSources],
    ['timelineEvents', state.timelineEvents],
    ['auditLog', state.auditLog],
  ];

  const sliceDigests: Record<string, string> = {};
  for (const [name, value] of slices) {
    sliceDigests[name] = await sha256Hex(JSON.stringify(value));
  }

  const bundleDigest = await sha256Hex(JSON.stringify(sliceDigests));
  return {
    appName: 'Meridian Desk',
    releaseVersion,
    generatedAt: new Date().toISOString(),
    integrityAlgorithm: 'SHA-256',
    sliceDigests,
    bundleDigest,
  };
}

export interface EncryptedChatEnvelope {
  ciphertextB64: string;
  ivB64: string;
  saltB64: string;
}

export async function encryptChatPayload(
  plaintext: string,
  passphrase: string
): Promise<EncryptedChatEnvelope> {
  if (!passphrase.trim()) {
    throw new Error('E2EE passphrase cannot be empty.');
  }
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return {
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    ivB64: bytesToBase64(iv),
    saltB64: bytesToBase64(salt),
  };
}

export async function decryptChatPayload(
  envelope: EncryptedChatEnvelope,
  passphrase: string
): Promise<string> {
  if (!passphrase.trim()) {
    throw new Error('Passphrase required.');
  }
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const key = await deriveAesKey(passphrase, salt);

  try {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error('Decryption failed. Incorrect passphrase or corrupted ciphertext.');
  }
}

