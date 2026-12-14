import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { collectDeviceToken } from '@/lib/device-pairing';

/** Polled by the watch until its pairing is approved; hands out the token once. */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const { device_code: deviceCode } = body as { device_code?: unknown };
  if (typeof deviceCode !== 'string' || !deviceCode) {
    return NextResponse.json({ error: 'device_code is required' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const result = await collectDeviceToken(db, deviceCode);
    switch (result.status) {
      case 'ok':
        return NextResponse.json({ token: result.token, username: result.username });
      case 'pending':
        return NextResponse.json({ error: 'authorization_pending' }, { status: 428 });
      case 'slow_down':
        // RFC 8628: the device polled faster than `interval`; it should wait
        // 5 seconds longer from now on.
        return NextResponse.json({ error: 'slow_down' }, { status: 400 });
      case 'gone':
        return NextResponse.json({ error: 'expired_token' }, { status: 410 });
      case 'not_found':
        return NextResponse.json({ error: 'unknown_device_code' }, { status: 404 });
    }
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
