'use client';

import { Suspense, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { withNext } from '@/lib/redirect';

type Props = { href: string; className?: string; children: ReactNode };

function LinkWithNext({ href, className, children }: Props) {
  const next = useSearchParams().get('next');
  return (
    <Link href={withNext(href, next)} className={className}>
      {children}
    </Link>
  );
}

/**
 * A link that carries the current page's `?next=` along (only when it is a
 * safe path), so switching between login and register keeps the visitor's
 * destination. Until the search params are known (static prerender) it
 * renders the plain link.
 */
export default function KeepNextLink(props: Props) {
  return (
    <Suspense
      fallback={
        <Link href={props.href} className={props.className}>
          {props.children}
        </Link>
      }
    >
      <LinkWithNext {...props} />
    </Suspense>
  );
}
