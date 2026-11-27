/**
 * ============================================================================
 * SAVE LOGISTICS DASHBOARD — AUTHENTICATION & AUTHORIZATION GUARD
 * ============================================================================
 * กลไกป้องกันการยิง API โดยไม่ได้รับอนุญาต (Write Protection) และการปลอมแปลงสิทธิ์ (Header Spoofing):
 * 1. สร้างและตรวจสอบ Signed Session Token (HMAC-SHA256) ด้วย AUTH_SESSION_SECRET
 *    ผ่าน HttpOnly Cookie (`sl_session`) ที่ออกโดย Server / Middleware เท่านั้น
 *    (ใช้ Web Crypto API เพื่อรองรับทั้ง Edge Runtime และ Node.js Runtime)
 * 2. รองรับ External Automation (เช่น n8n) ผ่าน Header `x-api-key` ที่เทียบแบบ
 *    Constant-Time กับ `AUTH_SESSION_SECRET` หรือ `WEBHOOK_HMAC_SECRET`
 * 3. ห้ามเชื่อถือ `x-user-role` หรือ `body.role` ดิบๆ จาก Client:
 *    สิทธิ์ `admin` จะได้รับเฉพาะเมื่อ:
 *    - Session Token ที่ถูก Sign ด้วย `AUTH_SESSION_SECRET` ระบุ role === "admin", หรือ
 *    - แนบ `x-admin-secret` / `x-api-key` ที่ตรงกับ `ADMIN_API_SECRET` หรือ `AUTH_SESSION_SECRET`
 * ============================================================================
 */
import { NextRequest, NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "sl_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 ชั่วโมง

export type UserRole = "ops" | "admin";

interface SessionPayload {
  role: UserRole;
  iat: number;
  exp: number;
}

function getAuthSecret(): string {
  return (
    process.env.AUTH_SESSION_SECRET ||
    process.env.WEBHOOK_HMAC_SECRET ||
    "save-logistics-default-dev-secret-change-in-prod"
  );
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function signHmacSha256Hex(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function safeCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

/**
 * สร้าง Signed Session Token รูปแบบ `<base64url_payload>.<hmac_sha256_hex>`
 */
export async function createSessionToken(role: UserRole = "ops"): Promise<string> {
  const now = Date.now();
  const payload: SessionPayload = {
    role,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const signature = await signHmacSha256Hex(encoded, getAuthSecret());
  return `${encoded}.${signature}`;
}

/**
 * ตรวจสอบความถูกต้องของ Signed Session Token และวันหมดอายุ
 */
export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionPayload | null> {
  if (!token || !token.includes(".")) return null;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;

  const expectedSig = await signHmacSha256Hex(encoded, getAuthSecret());

  if (!safeCompare(signature, expectedSig)) return null;

  try {
    const raw = fromBase64Url(encoded);
    const parsed = JSON.parse(raw) as SessionPayload;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    const role: UserRole = parsed.role === "admin" ? "admin" : "ops";
    return { ...parsed, role };
  } catch {
    return null;
  }
}

/**
 * ตรวจสอบสิทธิ์จาก NextRequest สำหรับ Write API (`PATCH /api/jobs/[jobNo]`, `POST /api/uploads`)
 * คืนค่า `{ authorized: true, role: "ops" | "admin" }` หรือ `{ authorized: false, response: NextResponse }`
 */
export async function verifyWriteRequest(
  req: NextRequest
): Promise<
  | { authorized: true; role: UserRole }
  | { authorized: false; response: NextResponse }
> {
  const secret = getAuthSecret();
  const adminSecret = process.env.ADMIN_API_SECRET || secret;

  // 1. ตรวจสอบ API Key / Admin Secret สำหรับระบบอัตโนมัติ (n8n / Admin CLI)
  const apiKey =
    req.headers.get("x-api-key") ||
    req.headers.get("x-admin-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";

  if (apiKey) {
    if (safeCompare(apiKey, adminSecret)) {
      return { authorized: true, role: "admin" };
    }
    if (safeCompare(apiKey, secret)) {
      return { authorized: true, role: "ops" };
    }
    return {
      authorized: false,
      response: NextResponse.json(
        { ok: false, error: "รหัสยืนยันสิทธิ์ (API Key / Admin Secret) ไม่ถูกต้อง" },
        { status: 401 }
      ),
    };
  }

  // 2. ตรวจสอบ HttpOnly Signed Session Cookie (`sl_session`) หรือ `x-session-token`
  const cookieToken =
    req.cookies.get(SESSION_COOKIE_NAME)?.value ||
    req.headers.get("x-session-token");

  const session = await verifySessionToken(cookieToken);
  if (session) {
    return { authorized: true, role: session.role };
  }

  // 3. ปฏิเสธคำขอที่ไม่มีทั้ง Signed Session Cookie และ API Key
  return {
    authorized: false,
    response: NextResponse.json(
      {
        ok: false,
        error:
          "ปฏิเสธการเข้าถึง (Unauthorized): กรุณาใช้งานผ่านหน้าเว็บแดชบอร์ด หรือแนบ Header x-api-key ที่ถูกต้อง",
      },
      { status: 401 }
    ),
  };
}
