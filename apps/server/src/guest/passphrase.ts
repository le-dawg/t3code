// @effect-diagnostics-next-line nodeBuiltinImport:off -- Effect crypto does not expose scrypt key derivation.
import * as NodeCrypto from "node:crypto";
import type { GuestShareId } from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_BYTES = 64;
const SALT_BYTES = 16;

const PassphraseVerifier = Schema.Struct({
  v: Schema.Literal(1),
  n: Schema.Int.check(Schema.isBetween({ minimum: 16_384, maximum: 65_536 })),
  r: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 32 })),
  p: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 16 })),
  salt: Schema.String,
  hash: Schema.String,
});
const PassphraseVerifierJson = Schema.fromJsonString(PassphraseVerifier);
const encodePassphraseVerifier = Schema.encodeEffect(PassphraseVerifierJson);
const decodePassphraseVerifier = Schema.decodeUnknownEffect(PassphraseVerifierJson);

export class GuestPassphraseCryptoError extends Schema.TaggedError<GuestPassphraseCryptoError>()(
  "GuestPassphraseCryptoError",
  {
    cause: Schema.Defect(),
  },
) {}

export function guestPassphraseSecretName(shareId: GuestShareId): string {
  // Base64url guarantees no path separators or control characters reach ServerSecretStore.
  return `guest-share-passphrase-${Buffer.from(shareId, "utf8").toString("base64url")}`;
}

const scryptDerive = (
  passphrase: string,
  salt: Uint8Array,
  params: { readonly n: number; readonly r: number; readonly p: number },
): Effect.Effect<Uint8Array, GuestPassphraseCryptoError> =>
  Effect.callback<Uint8Array, GuestPassphraseCryptoError>((resume) => {
    NodeCrypto.scrypt(
      Buffer.from(passphrase, "utf8"),
      salt,
      SCRYPT_KEY_BYTES,
      { N: params.n, r: params.r, p: params.p },
      (error, derivedKey) => {
        if (error) {
          resume(Effect.fail(new GuestPassphraseCryptoError({ cause: error })));
        } else {
          resume(Effect.succeed(new Uint8Array(derivedKey)));
        }
      },
    );
  });

export const hashGuestPassphrase = Effect.fn("GuestPassphrase.hash")(function* (
  passphrase: string,
) {
  const random = yield* SecureRandom.SecureRandom;
  const salt = yield* random.randomBytes(SALT_BYTES);
  const hash = yield* scryptDerive(passphrase, salt, {
    n: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  const encoded = yield* encodePassphraseVerifier({
    v: 1,
    n: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    salt: Buffer.from(salt).toString("base64"),
    hash: Buffer.from(hash).toString("base64"),
  });
  return new TextEncoder().encode(encoded);
});

export const verifyGuestPassphrase = Effect.fn("GuestPassphrase.verify")(function* (
  passphrase: string,
  storedBytes: Uint8Array,
): Effect.fn.Return<boolean> {
  const decodedText = Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(storedBytes),
    catch: (cause) => new GuestPassphraseCryptoError({ cause }),
  });
  const verifierOption = yield* decodedText.pipe(
    Effect.flatMap((json) => decodePassphraseVerifier(json)),
    Effect.option,
  );
  if (Option.isNone(verifierOption)) return false;
  const verifier = verifierOption.value;
  const salt = Buffer.from(verifier.salt, "base64");
  const expectedHash = Buffer.from(verifier.hash, "base64");
  if (salt.byteLength === 0 || expectedHash.byteLength !== SCRYPT_KEY_BYTES) {
    return false;
  }
  const derivedOption = yield* scryptDerive(passphrase, salt, {
    n: verifier.n,
    r: verifier.r,
    p: verifier.p,
  }).pipe(Effect.option);
  if (Option.isNone(derivedOption)) return false;
  const derived = derivedOption.value;
  if (derived.byteLength !== expectedHash.byteLength) return false;
  return NodeCrypto.timingSafeEqual(derived, expectedHash);
});
