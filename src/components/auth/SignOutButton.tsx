'use client';

import { useState } from 'react';
import { signOutOfThisBrowser } from './sign-out';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** Signs this browser out (POST /api/auth/signout, which revokes its session row) and returns to sign-in; the local draft buffer is cleared first (5.H-b, D37). */
export function SignOutButton({ variant = 'primary', id = 'signout-submit' }: { variant?: 'primary' | 'secondary'; id?: string }) {
    const t = useTranslations('auth.signout');
    const [pending, setPending] = useState(false);
    return (
        <Button
            type="button"
            variant={variant}
            className="w-full"
            id={id}
            loading={pending}
            onClick={() => {
                setPending(true);
                void signOutOfThisBrowser();
            }}
            text={t('submit')}
        />
    );
}
