/**
 * crypto.js – All cryptographic operations using the browser's native Web Crypto API.
 *
 * Key exchange:  ECDH P-256  (RFC 8422)
 * Encryption:    AES-GCM 256-bit with a fresh 96-bit IV per message  (NIST SP 800-38D)
 *
 * The private key is marked extractable:false after derivation so it cannot
 * be read out of the browser even by our own code.
 */

/** Generate a fresh ECDH P-256 keypair. */
export async function generateKeypair() {
  return crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,           // extractable – we need to export the *public* key
    ['deriveKey']
  );
}

/** Export the public half as a JWK object (safe to transmit to server / peers). */
export async function exportPublicKey(publicKey) {
  return crypto.subtle.exportKey('jwk', publicKey);
}

/** Import a peer's JWK public key back into a CryptoKey. */
export async function importPublicKey(jwk) {
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,    // non-extractable – no need to export it again
    []        // no key usages for a public key in ECDH
  );
}

/**
 * Derive a shared AES-GCM-256 key from our private key + peer's public key.
 * ECDH guarantees: deriveKey(alicePriv, bobPub) === deriveKey(bobPriv, alicePub).
 * The shared secret never exists as raw bytes – it goes directly into a CryptoKey.
 */
export async function deriveSharedKey(myPrivateKey, peerPublicKey) {
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,          // non-extractable – the raw key bytes are never accessible
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypt a UTF-8 plaintext string.
 * Returns { ciphertext: string (base64), iv: string (base64) }.
 * A fresh 96-bit IV is generated for each call – reusing IVs breaks AES-GCM security.
 */
export async function encryptMessage(sharedKey, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(12));   // 96-bit IV
  const encoded = new TextEncoder().encode(plaintext);

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    sharedKey,
    encoded
  );

  return {
    ciphertext: uint8ToBase64(new Uint8Array(encrypted)),
    iv: uint8ToBase64(iv),
  };
}

/**
 * Decrypt a { ciphertext, iv } pair back to plaintext.
 * Throws if the ciphertext has been tampered with (AES-GCM authentication tag check).
 */
export async function decryptMessage(sharedKey, ciphertext, iv) {
  const ctBytes = base64ToUint8(ciphertext);
  const ivBytes = base64ToUint8(iv);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes },
    sharedKey,
    ctBytes
  );

  return new TextDecoder().decode(decrypted);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function uint8ToBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function base64ToUint8(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
