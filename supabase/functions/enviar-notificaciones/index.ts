// =====================================================================
//  SUPABASE EDGE FUNCTION · enviar-notificaciones
//  Envía cada día de diciembre, a las 09:00 de España, una notificación
//  Web Push al iPhone con el aviso del regalo del día.
//
//  La llama automáticamente pg_cron (Supabase) y, como respaldo, GitHub
//  Actions. Nunca envía dos veces el mismo día a la misma persona.
//
//  Secretos necesarios (Supabase → Edge Functions → Secrets):
//    VAPID_PUBLIC_KEY   · clave pública VAPID (la misma que en web/js/config.js)
//    VAPID_PRIVATE_KEY  · clave privada VAPID (¡secreta!)
//    VAPID_SUBJECT      · mailto:tu-correo@ejemplo.com
//    CRON_SECRET        · contraseña larga inventada por ti
//  (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.)
//
//  Sin dependencias externas: el cifrado (RFC 8291) y la firma VAPID
//  (RFC 8292) se hacen con WebCrypto.
// =====================================================================

// ✏️ TEXTOS DE LAS NOTIFICACIONES — uno por día (posición 1 = día 1)
export const MENSAJES: string[] = [
  "Buenos días, mi amor. Empieza nuestro diciembre: tienes una sorpresa esperándote ❤️", // 1
  "Tu regalito de hoy ya está disponible 🎁",                                          // 2
  "Hay algo que quiero enseñarte hoy. Entra a descubrirlo ✨",                          // 3
  "Buenos días, guapo. Hoy toca carta 💌",                                              // 4
  "Abre la app: tu regalo del día 5 te está esperando ❤️",                              // 5
  "Hoy hay un vale con tu nombre. Entra a verlo 🎟️",                                    // 6
  "Hoy te traigo un recuerdo muy nuestro 🥹",                                           // 7
  "Buenos días, mi amor. Tienes una sorpresa esperándote ❤️",                           // 8
  "Esta noche tiene plan… abre tu regalo y lo descubres 🍿",                            // 9
  "Te he escrito algo. Entra cuando tengas un ratito 💌",                               // 10
  "Tu regalito de hoy ya está disponible ❄️",                                           // 11
  "Día 12: hay algo que quiero enseñarte hoy ❤️",                                       // 12
  "Hoy vienen fotos nuestras. Entra a verlas 📸",                                       // 13
  "Ponte guapo (más): hoy hay vale de cena 🍷",                                         // 14
  "Buenos días, mi amor. Tienes una sorpresa esperándote ❤️",                           // 15
  "Hoy te traigo un recuerdo bonito ✨",                                                 // 16
  "Tu regalito de hoy ya está disponible 🎁",                                           // 17
  "Hoy hay una carta para los días difíciles 💌",                                       // 18
  "¿Preparado para una escapada? Abre tu regalo 🏔️",                                   // 19
  "Hay algo que quiero enseñarte hoy. Entra a descubrirlo ⭐",                          // 20
  "Buenos días, mi amor. Hoy te regalo flores (a mi manera) 💐",                        // 21
  "Hoy suena nuestra canción. Entra a verlo 🎶",                                        // 22
  "Vale de mimos disponible. Úsalo con cabeza 😌",                                      // 23
  "Feliz Nochebuena, mi amor. Hoy hay carta 🎄",                                        // 24
  "¡Feliz Navidad! Tu regalo de hoy te está esperando 🎄❤️",                             // 25
  "Domingo lento… y regalito nuevo ☕",                                                 // 26
  "Lo mejor está por llegar. Entra a ver tu regalo ✨",                                  // 27
  "Hoy quería darte las gracias. Abre tu regalo ❤️",                                    // 28
  "Hay una aventura pendiente esperándote 🎟️",                                          // 29
  "Penúltimo regalo… entra a descubrirlo 🥹",                                           // 30
  "Último día de diciembre: el regalo más especial te espera ❤️🎆",                     // 31
];
export const TITULO = "Calendario de diciembre ❤️"; // ✏️ título de la notificación

// =====================================================================
//  A partir de aquí no hace falta tocar nada
// =====================================================================
declare const Deno: any;
const te = new TextEncoder();

export function b64urlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function b64urlEncode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

// ---- VAPID (RFC 8292): JWT firmado con ES256 ----
export async function vapidAuthHeader(endpoint: string, subject: string, publicKey: string, privateKey: string): Promise<string> {
  const pub = b64urlDecode(publicKey);
  if (pub.length !== 65) throw new Error("VAPID_PUBLIC_KEY no válida");
  const jwk = { kty: "EC", crv: "P-256", x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)), d: privateKey, ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64urlEncode(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(te.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject,
  })));
  const firma = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64urlEncode(firma)}, k=${publicKey}`;
}

// ---- Cifrado del mensaje (RFC 8291, aes128gcm) ----
export async function cifrar(payload: Uint8Array, p256dh: string, authSecret: string,
  fijo?: { salt: Uint8Array; claves: CryptoKeyPair }): Promise<Uint8Array> { // "fijo" solo se usa en las pruebas
  const uaPublic = b64urlDecode(p256dh);
  const auth = b64urlDecode(authSecret);
  const as = fijo?.claves ?? await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secreto = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));

  const prkKey = await hmac(auth, secreto);
  const ikm = await hmac(prkKey, concat(te.encode("WebPush: info\0"), uaPublic, asPublic, new Uint8Array([1])));
  const salt = fijo?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(te.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(te.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);

  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cifrado);
}

export type Suscripcion = { endpoint: string; p256dh: string; auth: string; user_id: string };
export type Vapid = { publicKey: string; privateKey: string; subject: string };

export async function enviarPush(s: Suscripcion, datos: unknown, vapid: Vapid, topic?: string): Promise<number> {
  const cuerpo = await cifrar(te.encode(JSON.stringify(datos)), s.p256dh, s.auth);
  const headers: Record<string, string> = {
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    "TTL": String(20 * 3600),
    "Urgency": "high",
    "Authorization": await vapidAuthHeader(s.endpoint, vapid.subject, vapid.publicKey, vapid.privateKey),
  };
  if (topic) headers["Topic"] = topic;
  const r = await fetch(s.endpoint, { method: "POST", headers, body: cuerpo });
  return r.status;
}

// ---- Fecha y hora en España ----
export function horaEspana(fecha: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(fecha).map((x) => [x.type, x.value]));
  return { anio: +p.year, mes: +p.month, dia: +p.day, hora: +p.hour };
}

// ---- Acceso a la base de datos (REST con la clave de servicio) ----
function db(url: string, clave: string) {
  const h: Record<string, string> = { apikey: clave, "Content-Type": "application/json" };
  if (!clave.startsWith("sb_")) h.Authorization = `Bearer ${clave}`;
  const base = `${url}/rest/v1`;
  return {
    async get(ruta: string) {
      const r = await fetch(`${base}/${ruta}`, { headers: h });
      if (!r.ok) throw new Error(`GET ${ruta}: ${r.status} ${await r.text()}`);
      return r.json();
    },
    async insertarSiNoExiste(tabla: string, fila: unknown): Promise<boolean> {
      const r = await fetch(`${base}/${tabla}`, {
        method: "POST", body: JSON.stringify(fila),
        headers: { ...h, Prefer: "resolution=ignore-duplicates,return=representation" },
      });
      if (!r.ok) throw new Error(`POST ${tabla}: ${r.status} ${await r.text()}`);
      return (await r.json()).length > 0;
    },
    async borrar(ruta: string) {
      await fetch(`${base}/${ruta}`, { method: "DELETE", headers: h });
    },
  };
}

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { "Content-Type": "application/json" } });

export async function manejar(req: Request, ahora = new Date()): Promise<Response> {
  const env = (k: string) => Deno.env.get(k) ?? "";
  if (!env("CRON_SECRET") || req.headers.get("x-cron-secret") !== env("CRON_SECRET")) {
    return json({ error: "No autorizado" }, 401);
  }
  const cuerpo = await req.json().catch(() => ({}));
  const prueba = cuerpo?.prueba === true;
  const vapid: Vapid = { publicKey: env("VAPID_PUBLIC_KEY"), privateKey: env("VAPID_PRIVATE_KEY"), subject: env("VAPID_SUBJECT") };
  if (!vapid.publicKey || !vapid.privateKey || !vapid.subject) return json({ error: "Faltan los secretos VAPID" }, 500);

  const base = db(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const [{ anio } = { anio: 2026 }] = await base.get("ajustes?select=anio&id=eq.1");
  const h = horaEspana(ahora);

  if (!prueba) {
    if (h.anio !== anio || h.mes !== 12) return json({ enviado: false, motivo: "Hoy no es diciembre de " + anio });
    if (h.hora < 9) return json({ enviado: false, motivo: "Todavía no son las 09:00 en España" });
  }
  const dia = prueba ? Math.min(Math.max(h.mes === 12 ? h.dia : 1, 1), 31) : h.dia;
  const datos = prueba
    ? { title: TITULO, body: "¡Notificación de prueba! Si ves esto, los avisos funcionan ❤️", url: `?dia=${dia}#calendario`, dia }
    : { title: TITULO, body: MENSAJES[dia - 1] ?? "Tu regalito de hoy ya está disponible ❤️", url: `?dia=${dia}#calendario`, dia };

  const subs: Suscripcion[] = await base.get("suscripciones_push?select=endpoint,p256dh,auth,user_id");
  const porUsuario = new Map<string, Suscripcion[]>();
  for (const s of subs) porUsuario.set(s.user_id, [...(porUsuario.get(s.user_id) ?? []), s]);

  const informe: unknown[] = [];
  for (const [userId, lista] of porUsuario) {
    // Reservamos el envío ANTES de mandar: si dos ejecuciones coinciden, solo una envía.
    if (!prueba && !(await base.insertarSiNoExiste("notificaciones_enviadas", { user_id: userId, anio, dia }))) {
      informe.push({ usuario: userId, omitido: "ya se envió hoy" });
      continue;
    }
    let algunoOk = false;
    for (const s of lista) {
      let estado = 0;
      try { estado = await enviarPush(s, datos, vapid, `regalo-${dia}`); } catch (e) { console.error(e); }
      if (estado >= 200 && estado < 300) algunoOk = true;
      if (estado === 404 || estado === 410) await base.borrar(`suscripciones_push?endpoint=eq.${encodeURIComponent(s.endpoint)}`);
      informe.push({ usuario: userId, dispositivo: new URL(s.endpoint).host, estado });
    }
    // Si no llegó a ningún dispositivo, liberamos la reserva para que el respaldo lo reintente.
    if (!prueba && !algunoOk) {
      await base.borrar(`notificaciones_enviadas?user_id=eq.${userId}&anio=eq.${anio}&dia=eq.${dia}`);
    }
  }
  return json({ dia, prueba, suscripciones: subs.length, informe });
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") Deno.serve((req: Request) => manejar(req));
