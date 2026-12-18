// Checks that a request really comes from Discord (Ed25519 signature). Server only.
import { createPublicKey, verify } from 'crypto';

const ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
/** Discord signs every request; anything not signed with our public key is refused. */
export function isSignedByDiscord(body: string, signature: string | null, timestamp: string | null, publicKey = process.env.DISCORD_PUBLIC_KEY) {
  const pub = publicKey?.trim();
  if (!pub || !signature || !timestamp || !/^[0-9a-f]{64}$/i.test(pub) || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([ED25519_PREFIX, Buffer.from(pub, 'hex')]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}
