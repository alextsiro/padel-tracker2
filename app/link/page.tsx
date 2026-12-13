import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { loginUrl } from '@/lib/redirect';
import LinkWatchForm from '@/components/LinkWatchForm';

export const metadata: Metadata = {
  title: 'Link a watch',
};

/** Where a logged-in user types the pairing code their watch shows. */
export default async function LinkPage() {
  const session = await getSession();
  if (!session) redirect(loginUrl('/link'));

  return (
    <div className="flex justify-center py-6 sm:py-12">
      <div className="w-full max-w-md">
        <LinkWatchForm />
      </div>
    </div>
  );
}
