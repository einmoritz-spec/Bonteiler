// Benachrichtigungen aufs Handy (Web Push), nur mit den eingebauten Schlüsselfunktionen:
// Absender ausweisen nach RFC 8292, Inhalt verschlüsseln nach RFC 8291. Mitlesen kann nur das Handy.
const text = s => new TextEncoder().encode(s);
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

const HOSTS = /^(fcm\.googleapis\.com|[\w.-]+\.push\.services\.mozilla\.com|[\w.-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/;
// Nur Adressen der bekannten Zusteller, sonst ließe sich der Server irgendwohin schicken
export function validPush(p) {
  try {
    const u = new URL(p.endpoint);
    return u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) && p.endpoint.length < 1000 && unb64(p.p256dh).length === 65 && unb64(p.auth).length === 16;
  } catch { return false; }
}

export async function newKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), key: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)) };
}
async function signed({ pub, key }, endpoint, subject) {
  const sign = await crypto.subtle.importKey('jwk', JSON.parse(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = o => b64(text(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  return `vapid t=${head}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sign, text(head)))}, k=${pub}`;
}
async function derive(secret, salt, info, bytes) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}
export async function sealed({ p256dh, auth }, message) {
  const theirs = unb64(p256dh), curve = { name: 'ECDH', namedCurve: 'P-256' };
  const mine = await crypto.subtle.generateKey(curve, true, ['deriveBits']), pub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, mine.privateKey, 256);
  const secret = await derive(shared, unb64(auth), join(text('WebPush: info\0'), theirs, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await derive(secret, salt, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await derive(secret, salt, text('Content-Encoding: nonce\0'), 12) }, key, join(text(message), [2]));
  return join(salt, [0, 0, 16, 0, pub.length], pub, new Uint8Array(body)); // Blockgröße 4096
}
// Liefert false, wenn es die Adresse nicht mehr gibt
export async function push(to, keys, subject, message) {
  const res = await fetch(to.endpoint, {
    method: 'POST', body: await sealed(to, JSON.stringify(message)),
    headers: { Authorization: await signed(keys, to.endpoint, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal', Topic: 'knapp' },
  });
  if (!res.ok) console.warn('Benachrichtigung abgelehnt', res.status);
  return res.status !== 404 && res.status !== 410;
}
