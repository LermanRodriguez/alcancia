// Cifrado transparente de la base de datos local.
//
// Esquema de "sobre" (envelope encryption):
//  - Una llave de datos (DEK) aleatoria de 256 bits cifra cada registro con AES-256-GCM.
//  - La DEK se guarda cifrada con una llave derivada de la contraseña (PBKDF2-SHA256, 600k iteraciones).
//  - La DEK solo vive en memoria mientras la sesión está abierta; al bloquear se borra.
//
// Se usa @noble/ciphers (AES-GCM síncrono y auditado) porque IndexedDB cierra las transacciones
// si se espera una promesa externa (como WebCrypto) en medio de ellas.
import { gcm } from '@noble/ciphers/aes.js';
import type { DBCore, DBCoreMutateRequest, Middleware } from 'dexie';
import { fromBase64, randomBytes, toBase64 } from '../lib/crypto';

/** Campos que quedan en claro porque se usan como índices; todo lo demás se cifra. */
const PLAIN_FIELDS: Record<string, string[]> = {
  goals: ['id', 'createdAt'],
  budgetItems: ['id', 'goalId', 'order'],
  movements: ['id', 'goalId'],
  challenges: ['id', 'goalId'],
};
const ENC = '__enc';

let dataKey: Uint8Array | null = null;

export function setDataKey(key: Uint8Array | null): void {
  if (dataKey) dataKey.fill(0); // limpia la llave anterior de la memoria
  dataKey = key ? new Uint8Array(key) : null;
}

export function getDataKey(): Uint8Array | null {
  return dataKey ? new Uint8Array(dataKey) : null;
}

export function newDataKey(): Uint8Array {
  return randomBytes(32);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function sealBytes(key: Uint8Array, plain: Uint8Array): string {
  const iv = randomBytes(12);
  const ct = gcm(key, iv).encrypt(plain);
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toBase64(out);
}

export function openBytes(key: Uint8Array, sealed: string): Uint8Array {
  const raw = fromBase64(sealed);
  return gcm(key, raw.subarray(0, 12)).decrypt(raw.subarray(12));
}

function requireKey(): Uint8Array {
  if (!dataKey) throw new Error('La base de datos está bloqueada');
  return dataKey;
}

function seal(table: string, value: Record<string, unknown>): Record<string, unknown> {
  const plainKeys = PLAIN_FIELDS[table];
  const plain: Record<string, unknown> = {};
  const secret: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === ENC) continue;
    (plainKeys.includes(k) ? plain : secret)[k] = v;
  }
  plain[ENC] = sealBytes(requireKey(), encoder.encode(JSON.stringify(secret)));
  return plain;
}

function open<T>(value: T): T {
  if (!value || typeof value !== 'object' || !(ENC in value)) return value;
  const { [ENC]: sealed, ...rest } = value as Record<string, unknown>;
  const secret = JSON.parse(decoder.decode(openBytes(requireKey(), sealed as string)));
  return { ...rest, ...secret } as T;
}

export const encryptionMiddleware: Middleware<DBCore> = {
  stack: 'dbcore',
  name: 'alcancia-encryption',
  create(down) {
    return {
      ...down,
      table(name) {
        const table = down.table(name);
        if (!PLAIN_FIELDS[name]) return table;
        return {
          ...table,
          mutate(req: DBCoreMutateRequest) {
            if (req.type === 'add' || req.type === 'put') {
              const values = req.values.map((v) => seal(name, v as Record<string, unknown>));
              return table.mutate({ ...req, values } as DBCoreMutateRequest);
            }
            return table.mutate(req);
          },
          get(req) {
            return table.get(req).then(open);
          },
          getMany(req) {
            return table.getMany(req).then((rows) => rows.map(open));
          },
          query(req) {
            return table.query(req).then((res) => (req.values ? { ...res, result: res.result.map(open) } : res));
          },
          openCursor(req) {
            return table.openCursor(req).then((cursor) => {
              if (!cursor || !req.values) return cursor;
              // Devuelve un proxy que descifra el valor actual del cursor.
              return new Proxy(cursor, {
                get(target, prop, receiver) {
                  if (prop === 'value') return open(target.value);
                  const v = Reflect.get(target, prop, receiver);
                  return typeof v === 'function' ? v.bind(target) : v;
                },
              });
            });
          },
        };
      },
    };
  },
};

/** ¿Hay registros todavía sin cifrar? (datos creados antes de activar el cifrado) */
export function isSealed(value: unknown): boolean {
  return !!value && typeof value === 'object' && ENC in (value as object);
}
