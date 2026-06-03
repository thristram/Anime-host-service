import { randomUUID } from 'crypto';

class UniqueIdHelper {
  generateNumericIdBaseOnId(n){
    if (n < 1 || n > 999999999) {
        throw new Error("Input must be between 1 and 999,999,999");
    }

    // Prime number larger than max input
    const P = 1000000007;

    // Secret constants (co-prime with P)
    const A = 1580030173; // large odd number
    const B = 59260789;   // another large number

    // Multiply, add, then modulo prime
    let obfuscated = (BigInt(n) * BigInt(A) + BigInt(B)) % BigInt(P);

    // Ensure output > 0
    if (obfuscated === 0n) obfuscated = 1n;

    return Number(obfuscated);
  }
  reverseNumericId(obfuscated) {
    const P = 1000000007n;      // same prime modulus
    const A = 1580030173n;      // same multiplier
    const B = 59260789n;        // same offset
  
    // Compute modular inverse of A (A⁻¹ mod P)
    // Fermat’s little theorem: A^(P-2) mod P is the inverse
    const A_INV = this.modPow(A, P - 2n, P);
  
    let n = (BigInt(obfuscated) - B + P) % P;  // ensure positive before multiply
    n = (n * A_INV) % P;
  
    // Result should be between 1 and 999,999,999
    return Number(n);
  }
  
  // Fast modular exponentiation (for inverse computation)
  modPow(base, exponent, mod) {
    let result = 1n;
    base %= mod;
    while (exponent > 0) {
      if (exponent & 1n) result = (result * base) % mod;
      base = (base * base) % mod;
      exponent >>= 1n;
    }
    return result;
  }

  /**
   * Deterministically hash a string into a short, safe object key.
   * Same input always produces the same output. Handles unicode (CJK, emoji, etc.).
   *
   * @param {string} str
   * @returns {string} 13-character base36 key (e.g. "k_3z8x1a9q4b2c")
   */
  generateKeyFromString(str) {
    if (str === undefined || str === null) return 'k_0';
    const input = String(str);

    // 64-bit FNV-1a over UTF-8 bytes for good distribution and stability
    const FNV_OFFSET = 0xcbf29ce484222325n;
    const FNV_PRIME = 0x100000001b3n;
    const MASK_64 = 0xffffffffffffffffn;

    const bytes = new TextEncoder().encode(input);
    let hash = FNV_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      hash ^= BigInt(bytes[i]);
      hash = (hash * FNV_PRIME) & MASK_64;
    }

    return 'k_' + hash.toString(36);
  }

  /**
   * Generate a RFC 4122 UUID v4 with a leading "u_" prefix.
   * Looks like standard UUIDs (e.g. u_550e8400-e29b-41d4-a716-446655440000).
   * Safe as a JavaScript object key via bracket notation: obj[id].
   *
   * @returns {string}
   */
  generateUUId() {
    return `u_${randomUUID()}`;
  }
}
let uniqueIdHelper = new UniqueIdHelper();
export default uniqueIdHelper;