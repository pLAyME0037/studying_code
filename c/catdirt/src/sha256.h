#ifndef SRC_CORE_SHA256_H_
#define SRC_CORE_SHA256_H_

#include <stddef.h>
#include <stdint.h>

/* Portable SHA-256 (FIPS 180-4).
 *
 * Extracted from auth.c (Stage D, migration 0019) so data hashes share the
 * ONE implementation: password fallback (sha256(salt || password)), import
 * batch payloads and export log rows all hash through here. Verified
 * byte-identical to OpenSSL EVP_sha256 (test vectors: sha256("abc") =
 * ba7816bf..., sha256("webc2026" || "posadmin1") = 21a55faf... - the
 * seeded staff login proves it end to end). Always compiled; OpenSSL
 * builds keep their EVP path for passwords only. */

typedef struct {
    uint32_t h[8];
    uint64_t len;
    unsigned char buf[64];
    size_t buflen;
} Sha256;

void sha256_init(Sha256 *s);
void sha256_update(Sha256 *s, const void *data, size_t n);
void sha256_final(Sha256 *s, unsigned char out[32]);

/* One-shot: writes 64 lowercase hex chars + NUL into out (65 bytes). */
void sha256_hex(const void *data, size_t n, char *out);

#endif // !SRC_CORE_SHA256_H_
