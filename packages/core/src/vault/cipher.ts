/**
 * Encrypts and decrypts secrets (API keys, subscription tokens) before they
 * touch the database.
 *
 * Uses AES-256-GCM, which both hides the data and detects tampering.
 * An encrypted value is stored as four parts joined by dots:
 *
 *   v1.<iv>.<tag>.<encrypted data>
 *
 *   v1    format version, so the scheme can change later
 *   iv    12 random bytes, new for every encryption
 *   tag   proof the data wasn't changed; decrypting fails if it was
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"

const FORMAT_VERSION = "v1"
const ALGORITHM = "aes-256-gcm"

export class Cipher {
  private key: Buffer

  constructor(secretKey: string) {
    if (secretKey.length < 32) {
      throw new Error("SECRET_KEY must be at least 32 characters")
    }

    // AES-256 needs exactly 32 bytes. Hashing the secret always gives 32 bytes.
    this.key = createHash("sha256").update(secretKey).digest()
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12)
    const cipher = createCipheriv(ALGORITHM, this.key, iv)

    const encryptedStart = cipher.update(plaintext, "utf8")
    const encryptedEnd = cipher.final()
    const encrypted = Buffer.concat([encryptedStart, encryptedEnd])
    const tag = cipher.getAuthTag()

    const parts = [
      FORMAT_VERSION,
      iv.toString("base64url"),
      tag.toString("base64url"),
      encrypted.toString("base64url"),
    ]
    return parts.join(".")
  }

  decrypt(stored: string): string {
    const [version, ivText, tagText, encryptedText] = stored.split(".")
    if (version !== FORMAT_VERSION || !ivText || !tagText || !encryptedText) {
      throw new Error("This doesn't look like a value encrypted by the vault")
    }

    const iv = Buffer.from(ivText, "base64url")
    const tag = Buffer.from(tagText, "base64url")
    const encrypted = Buffer.from(encryptedText, "base64url")

    const decipher = createDecipheriv(ALGORITHM, this.key, iv)
    decipher.setAuthTag(tag)

    // final() throws if the tag doesn't match, i.e. the data was tampered with.
    const decryptedStart = decipher.update(encrypted)
    const decryptedEnd = decipher.final()
    const decrypted = Buffer.concat([decryptedStart, decryptedEnd])
    return decrypted.toString("utf8")
  }
}
