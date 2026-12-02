// Prueba la función de notificaciones sin conexión:
//  1) cifra un mensaje y lo DESCIFRA como lo haría el iPhone (RFC 8291)
//  2) verifica la firma VAPID con la clave pública
//  3) simula Supabase + servidor push y comprueba horario y no-repetición
// Uso: node --experimental-strip-types pruebas/02-prueba-notificaciones.mjs
const env = {};
globalThis.Deno = { env: { get: (k) => env[k] } };
const F = await import("../supabase/functions/enviar-notificaciones/index.ts");
const { b64urlEncode, b64urlDecode } = F;
const subtle = crypto.subtle;
let fallos = 0;
const ok = (c, m) => { console.log((c ? "  ✔ " : "  ✘ ") + m); if (!c) fallos++; };
const te = new TextEncoder();
const hmac = async (k, d) => new Uint8Array(await subtle.sign("HMAC", await subtle.importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), d));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

// --- Claves VAPID y del "navegador" ---
const vk = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const vapidPub = b64urlEncode(await subtle.exportKey("raw", vk.publicKey));
const vapidPriv = (await subtle.exportKey("jwk", vk.privateKey)).d;
const ua = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPub = new Uint8Array(await subtle.exportKey("raw", ua.publicKey));
const authSecret = crypto.getRandomValues(new Uint8Array(16));

// --- Descifrado como el navegador ---
async function descifrar(body) {
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const asKey = await subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sec = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
  const prkKey = await hmac(authSecret, sec);
  const ikm = await hmac(prkKey, cat(te.encode("WebPush: info\0"), uaPub, asPub, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(te.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(te.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const pt = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce }, await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
  let end = pt.length - 1; while (pt[end] === 0) end--;
  ok(pt[end] === 2, "delimitador de último registro correcto");
  return new TextDecoder().decode(pt.slice(0, end));
}

console.log("Cifrado y firma");
const mensaje = JSON.stringify({ title: "Hola", body: "Buenos días, mi amor ❤️", url: "?dia=5" });
const body = await F.cifrar(te.encode(mensaje), b64urlEncode(uaPub), b64urlEncode(authSecret));
ok(new DataView(body.buffer).getUint32(16) === 4096, "cabecera aes128gcm (rs=4096)");
ok(await descifrar(body) === mensaje, "el mensaje se descifra igual que el original (RFC 8291)");

const auth = await F.vapidAuthHeader("https://web.push.apple.com/QWERTY", "mailto:yo@ejemplo.com", vapidPub, vapidPriv);
const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
const [h, c, s] = jwt.split(".");
const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
ok(claims.aud === "https://web.push.apple.com", "aud = origen del servidor push de Apple");
ok(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86400, "exp < 24 h");
ok(k === vapidPub, "k = clave pública VAPID");
ok(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, vk.publicKey, b64urlDecode(s), te.encode(h + "." + c)), "firma ES256 válida");

// --- Vector de prueba oficial: RFC 8291, Apéndice A ---
{
  const asPub = b64urlDecode("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  const jwk = { kty: "EC", crv: "P-256", d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", x: b64urlEncode(asPub.slice(1, 33)), y: b64urlEncode(asPub.slice(33)) };
  const claves = {
    privateKey: await subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]),
    publicKey: await subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, true, []),
  };
  const out = await F.cifrar(te.encode("When I grow up, I want to be a watermelon"),
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg",
    { salt: b64urlDecode("DGv6ra1nlYgDCS1FRnbzlw"), claves });
  ok(b64urlEncode(out) === "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    "coincide byte a byte con el vector oficial del RFC 8291");
}

// --- Simulación de Supabase y del servidor push ---
console.log("Programación y no-repetición");
Object.assign(env, { CRON_SECRET: "secreto", VAPID_PUBLIC_KEY: vapidPub, VAPID_PRIVATE_KEY: vapidPriv, VAPID_SUBJECT: "mailto:yo@ejemplo.com", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service" });
const subsDb = [
  { endpoint: "https://web.push.apple.com/ok", p256dh: b64urlEncode(uaPub), auth: b64urlEncode(authSecret), user_id: "u1" },
  { endpoint: "https://web.push.apple.com/caducada", p256dh: b64urlEncode(uaPub), auth: b64urlEncode(authSecret), user_id: "u1" },
];
const enviadas = new Set(); const pushes = []; const borradas = [];
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.includes("/rest/v1/ajustes")) return Response.json([{ anio: 2026 }]);
  if (url.includes("/rest/v1/suscripciones_push") && (o.method ?? "GET") === "GET") return Response.json(subsDb);
  if (url.includes("/rest/v1/suscripciones_push") && o.method === "DELETE") { borradas.push(url); return new Response(null, { status: 204 }); }
  if (url.includes("/rest/v1/notificaciones_enviadas") && o.method === "POST") {
    const f = JSON.parse(o.body), key = `${f.user_id}-${f.anio}-${f.dia}`;
    if (enviadas.has(key)) return Response.json([]); enviadas.add(key); return Response.json([f], { status: 201 });
  }
  if (url.startsWith("https://web.push.apple.com/")) {
    pushes.push({ url, o, texto: await descifrar(new Uint8Array(o.body)) });
    return new Response(null, { status: url.endsWith("caducada") ? 410 : 201 });
  }
  throw new Error("URL inesperada " + url);
};
const llamar = (fecha, cuerpo = {}, secreto = "secreto") => F.manejar(new Request("https://x/f", { method: "POST", headers: { "x-cron-secret": secreto }, body: JSON.stringify(cuerpo) }), new Date(fecha)).then(async (r) => ({ status: r.status, ...(await r.json()) }));

ok((await llamar("2026-12-05T08:00:00Z", {}, "malo")).status === 401, "sin el secreto correcto → 401");
ok((await llamar("2026-11-30T08:00:00Z")).enviado === false, "30 de noviembre → no envía");
ok((await llamar("2026-12-05T07:30:00Z")).enviado === false, "08:30 en España → todavía no envía");
const r1 = await llamar("2026-12-05T08:00:00Z");
ok(r1.dia === 5 && pushes.length === 2, "5 dic 09:00 España → envía el aviso del día 5");
const p = JSON.parse(pushes[0].texto);
ok(p.body === F.MENSAJES[4] && p.url === "?dia=5#calendario", "texto del día 5 y enlace al regalo");
ok(pushes[0].o.headers.Topic === "regalo-5" && pushes[0].o.headers["Content-Encoding"] === "aes128gcm", "cabeceras Web Push correctas");
ok(borradas.length === 1 && borradas[0].includes("caducada"), "borra la suscripción caducada (410)");
const r2 = await llamar("2026-12-05T08:20:00Z");
ok(pushes.length === 2 && r2.informe[0].omitido, "segunda ejecución del mismo día (respaldo) → NO repite");
await llamar("2026-12-06T08:00:00Z");
ok(pushes.length === 4, "al día siguiente vuelve a enviar");
const r3 = await llamar("2026-11-20T20:00:00Z", { prueba: true });
ok(r3.prueba && pushes.length === 6 && JSON.parse(pushes[5].texto).body.includes("prueba"), "modo prueba envía en cualquier momento");
ok(F.MENSAJES.length === 31, "hay 31 textos de notificación");

console.log(fallos ? `\n${fallos} FALLOS` : "\nTodo correcto");
process.exit(fallos ? 1 : 0);
