// What two browsers of a shared session say to each other through the server, sealed with the key
// that is in the share link after its "#" (apps/web collab/relay.ts, J19): the server passes on
// what it cannot read. What is sealed, and in which order it is read, is the core's (src/room);
// the ciphers and the chance of a nonce are the browser's.

const base64url = (bytes: Uint8Array) => {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
const bytesOf = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0))

/** Bytes that are never the same twice, said with every piece: the same words never look the same. */
const NONCE = 12

export interface Seal {
  seal(text: string): Promise<string>
  /** Throws for what was not sealed with this key, or was changed on its way. */
  unseal(data: string): Promise<string>
}

/** The key of a link. Throws when it is none. */
export async function sealOf(linkKey: string): Promise<Seal> {
  const key = await crypto.subtle.importKey('raw', bytesOf(linkKey), 'AES-GCM', false, ['encrypt', 'decrypt'])
  return {
    async seal(text) {
      const nonce = crypto.getRandomValues(new Uint8Array(NONCE))
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, new TextEncoder().encode(text)))
      const both = new Uint8Array(NONCE + sealed.length)
      both.set(nonce)
      both.set(sealed, NONCE)
      return base64url(both)
    },
    async unseal(data) {
      const both = bytesOf(data)
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: both.slice(0, NONCE) }, key, both.slice(NONCE)))
    },
  }
}

/** A key for a new session, as it goes into the link: 128 bits, 22 characters. */
export const newKey = (): string => base64url(crypto.getRandomValues(new Uint8Array(16)))
/** A secret for a new room: who has it is the room's host, and nobody else can be. */
export const newSecret = (): string => base64url(crypto.getRandomValues(new Uint8Array(24)))

/** The name of the room a secret opens. It goes into the link; the secret stays with the host. */
export async function roomOf(secret: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return base64url(new Uint8Array(hash).slice(0, 16))
}
