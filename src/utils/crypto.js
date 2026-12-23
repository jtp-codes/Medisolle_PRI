// ============================================================================
// Medisolle ERP — crypto.js
// Local-first encryption + authentication helpers.
//   * SHA-256 salted password hashing (auth)
//   * AES-256 (CryptoJS OpenSSL-compatible) PII encryption at rest
// All cryptography happens on-device; nothing leaves the browser.
// ============================================================================

const C = window.CryptoJS;

/**
 * SHA-256 hex digest of an arbitrary string.
 */
export function sha256(text) {
  return C.SHA256(String(text)).toString();
}

/** Generate a random salt (hex). */
export function genSalt() {
  return C.lib.WordArray.random(16).toString();
}

/**
 * Hash a password with a salt using SHA-256.
 * Returns { salt, hash } — store both in the user record.
 */
export function hashPassword(password, salt = genSalt()) {
  return { salt, hash: sha256(salt + '::' + password) };
}

/** Verify a plaintext password against a stored { salt, hash }. */
export function verifyPassword(password, salt, hash) {
  if (!password || !salt || !hash) return false;
  return sha256(salt + '::' + password) === hash;
}

// ---------------------------------------------------------------------------
// AES-256 (CryptoJS) PII encryption
// ---------------------------------------------------------------------------

/**
 * Encrypt a UTF-8 string with a passphrase.
 * Uses CryptoJS' OpenSSL-compatible AES (random salt + PBKDF2-derived key),
 * which yields an "AES-256" ciphertext string safe to store in IndexedDB.
 */
export function encrypt(text, passphrase) {
  if (text === null || text === undefined) return text;
  return C.AES.encrypt(String(text), String(passphrase)).toString();
}

/** Decrypt an AES ciphertext back to a UTF-8 string. */
export function decrypt(ciphertext, passphrase) {
  if (!ciphertext) return ciphertext;
  try {
    const bytes = C.AES.decrypt(ciphertext, String(passphrase));
    const text = bytes.toString(C.enc.Utf8);
    return text;
  } catch (e) {
    return null; // decryption failure (wrong key)
  }
}

/** Encrypt an arbitrary JSON-serialisable object. */
export function encryptObj(obj, passphrase) {
  return encrypt(JSON.stringify(obj), passphrase);
}

/** Decrypt an object previously produced by encryptObj. */
export function decryptObj(ciphertext, passphrase) {
  const text = decrypt(ciphertext, passphrase);
  if (text === null) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}
