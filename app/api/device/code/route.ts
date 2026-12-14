import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { clientIp } from '@/lib/client-ip';
import { createPairing } from '@/lib/device-pairing';

/** Start pairing a watch: no auth, rate-limited per IPv4 address or IPv6 /64 (site-wide without an IP). */
export async function POST(req: NextRequest) {
  try {
    const db = await getDb();
    const result = await createPairing(db, clientIp(req));
    if (!result.ok) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(result.retryAfter) } }
      );
    }
    return NextResponse.json(result.pairing);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
