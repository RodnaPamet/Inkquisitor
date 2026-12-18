# 2026-12-19 — Retire the password column and the verification table (#106 item 7, deploy 1 of 2)

## Design

Sign-in has been social only since 7.2 (D44). What password sign-in left behind
is a `User.passwordHash` column and a `VerificationToken` table. Nothing reads
either, and nothing writes the table. The column had one remaining writer: the
claim of an unproved account, which set it to NULL.

Dropping a column that the running release's Prisma client still names would
break a rollback. Under the deploy rules a rollback runs the previous images
against the migrated schema, and Prisma selects every scalar it knows. So the
retirement takes two deploys:

1. **This deploy.** Remove both from the Prisma schema. The claim no longer
   names the column. Migration `20261219160000` sets every hash to NULL and
   empties the table, which is data minimisation. The table stays in
   `GLOBAL_MODELS` because the live RLS coverage test classifies what the
   database holds, not what the client knows.
2. **The next deploy.** Drop the column and the table, and remove the
   `GLOBAL_MODELS` entry. The release before that one does not know either, so
   a rollback is safe.

## Files

| File | Role |
| --- | --- |
| `prisma/schema/auth.prisma` | `passwordHash` and `VerificationToken` removed; a comment says why they are still in the database |
| `prisma/migrations/20261219160000_retire_password_and_verification_token/` | Clears the hashes and the tokens |
| `src/app-layer/repositories/user.repository.ts` | The claim stops writing the column |
| `src/lib/db/rls-tripwire.ts` | `VerificationToken`'s entry is reworded as a retired table |
| `tests/integration/{sign-up,account-emails,app-user-user-grants}.test.ts` | Read the retired objects through raw SQL only |

## Decisions

- **Clear rather than keep the hashes until the drop.** A hash nobody can use
  is still a credential-shaped secret. The claim no longer needs to clear it,
  because nothing can put one back.
- **The claim is otherwise unchanged.** An account from before still has an
  unproved address, so the first vouched sign-in still signs out every session
  and audits ACCOUNT_CLAIMED.
