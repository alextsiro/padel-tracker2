import { NextRequest, NextResponse } from 'next/server';
import { corsHeaders, parseAllowedOrigins, type CorsContext } from './lib/cors';

// Only origins in ALLOWED_ORIGINS (comma-separated) and the app's own origin
// get CORS headers. Read per request so tests and runtime env changes apply.
export function middleware(req: NextRequest) {
  const origin = req.headers.get('origin');
  const ctx: CorsContext = {
    allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
    selfOrigin: req.nextUrl.origin,
    host: req.headers.get('host'),
  };
  const headers = corsHeaders(origin, ctx);

  if (req.method === 'OPTIONS') {
    // Preflight: 204 either way, but without Access-Control-* headers the
    // browser blocks the real request from a disallowed origin.
    return new NextResponse(null, { status: 204, headers });
  }

  const res = NextResponse.next();
  for (const [key, value] of Object.entries(headers)) {
    res.headers.set(key, value);
  }
  return res;
}

export const config = {
  matcher: '/api/:path*',
};
