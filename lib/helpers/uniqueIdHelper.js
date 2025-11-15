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
}
let uniqueIdHelper = new UniqueIdHelper();
export default uniqueIdHelper;