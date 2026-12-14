import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { revokeDevice } from '@/lib/devices';
import { withAuth } from '@/lib/middleware';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Revoke one of the caller's devices: its token gets 401 from the next
 * request on. Web session only (403 with a device token). 404 for an
 * unknown id and for another user's device alike.
 */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  return withAuth(req, async (_req, user) => {
    if (user.device) {
      return NextResponse.json({ error: 'Manage devices from a web session' }, { status: 403 });
    }
    const { id } = await ctx.params;
    try {
      const db = await getDb();
      if (!(await revokeDevice(db, user.userId, id))) {
        return NextResponse.json({ error: 'Device not found' }, { status: 404 });
      }
      return NextResponse.json({ message: 'Device revoked', id });
    } catch (error) {
      console.error(error);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
  });
}
