import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  verifySessionToken,
} from "@/lib/auth";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Optional HTTP Basic Auth Gate (ทำงานเมื่อตั้งค่า APP_AUTH_PASSWORD ใน .env)
  const requiredPassword = process.env.APP_AUTH_PASSWORD;
  if (requiredPassword) {
    const requiredUser = process.env.APP_AUTH_USER || "savelogistics";
    const authHeader = req.headers.get("authorization");
    const apiKey = req.headers.get("x-api-key");

    // อนุญาตหากมี x-api-key ที่ตรงกับ AUTH_SESSION_SECRET (สำหรับ n8n webhook)
    const isApiKeyValid =
      Boolean(apiKey) &&
      Boolean(process.env.AUTH_SESSION_SECRET) &&
      apiKey === process.env.AUTH_SESSION_SECRET;

    if (!isApiKeyValid) {
      let basicValid = false;
      if (authHeader?.startsWith("Basic ")) {
        try {
          const decoded = Buffer.from(authHeader.slice(6), "base64").toString("utf-8");
          const sepIdx = decoded.indexOf(":");
          if (sepIdx !== -1) {
            const user = decoded.slice(0, sepIdx);
            const pass = decoded.slice(sepIdx + 1);
            basicValid = user === requiredUser && pass === requiredPassword;
          }
        } catch {
          basicValid = false;
        }
      }

      if (!basicValid) {
        return new NextResponse("Authentication Required", {
          status: 401,
          headers: {
            "WWW-Authenticate": 'Basic realm="Save Logistics Operations Hub"',
          },
        });
      }
    }
  }

  const res = NextResponse.next();

  // ออก Signed Session Cookie อัตโนมัติเมื่อผู้ใช้เปิดหน้าเว็บหลัก (Page Navigation)
  // เพื่อใช้ยืนยันสิทธิ์เวลาหน้าเว็บยิง PATCH /api/jobs/[jobNo] หรือ POST /api/uploads
  if (!pathname.startsWith("/api/") && !pathname.startsWith("/_next/")) {
    const existingToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!(await verifySessionToken(existingToken))) {
      const token = await createSessionToken("ops");
      res.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: token,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 24 * 60 * 60,
      });
    }
  }

  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|assets/|fonts/).*)"],
};
