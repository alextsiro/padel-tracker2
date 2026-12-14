import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { listDevices } from '@/lib/devices';
import { withAuth } from '@/lib/middleware';

/**
 * The caller's paired devices, newest first. Web session only: a device
 * token gets 403, so a lost watch cannot see or manage the user's devices.
 */
export async function GET(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    if (user.device) {
      return NextResponse.json({ error: 'Manage devices from a web session' }, { status: 403 });
    }
    try {
      const db = await getDb();
      return NextResponse.json({ devices: await listDevices(db, user.userId) });
    } catch (error) {
      console.error(error);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
  });
}
