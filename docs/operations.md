# Operating Mochi

Mochi has no admin role and no admin pages. The rare things a person cannot do themselves are done by the operator, in
SQL.

## Before you start

Connect as `mochi_owner` and stop at the first error:

```shell
psql "$DATABASE_URL_MIGRATOR" -v ON_ERROR_STOP=1
```

This role is not restricted by row level security: it sees every list, including who reserved what. Look only at what the
request needs, and never tell a list owner anything about reservations or gifts.

Values are passed as `psql` variables, which quotes them safely:

```text
\set email 'someone@example.com'
```

Find the account:

```sql
SELECT id, email, display_name, created_at FROM users WHERE lower(email) = lower(:'email');
```

## Erase an account on request

For somebody who cannot sign in and do it on the account page. Anyone can forge a sender address, so write to the
address of the account yourself and act only on the answer.

No row means there is no account, but the address can still be stored: in an invitation sent to it and in an unused
sign-in link. Remove those:

```sql
BEGIN;
DELETE FROM list_shares WHERE user_id IS NULL AND lower(invited_email) = lower(:'email');
DELETE FROM verifications WHERE strpos(lower(value), '"email":"' || lower(:'email') || '"') > 0;
COMMIT;
```

For an account, always use `erase_my_account()`. Never `DELETE` from `users`: the row has to stay as "Deleted user" so
that finished gifts still make sense.

```sql
BEGIN;
SELECT set_config('app.current_user_id', id::text, true) FROM users WHERE lower(email) = lower(:'email');
SELECT erase_my_account();
COMMIT;
```

`authentication required` means no account has that address. E-mails about deleted lists are sent later, see
[Delete a list](#delete-a-list).

## Somebody lost access to their e-mail

If they have a passkey, or have signed in with Google or GitHub before and that account still works, and nobody else
can read the old mailbox, they can keep signing in that way and there is nothing to do:

```sql
SELECT a.provider_id FROM accounts a JOIN users u ON u.id = a.user_id WHERE lower(u.email) = lower(:'email')
UNION ALL
SELECT 'passkey' FROM passkeys p JOIN users u ON u.id = p.user_id WHERE lower(u.email) = lower(:'email');
```

Otherwise, move the account. Their mailbox can no longer prove who they are, and moving an account to another address
hands over all of it. Do it only when something outside the app ties the person to the account: you know them, or somebody who shares a list
with them confirms it. Their name and list titles prove nothing, everybody with the link sees those. If in doubt, don't:
they can make a new account and be invited again.

```text
\set new_email 'new@example.com'
```

```sql
WITH moved AS (
  UPDATE users SET email = lower(:'new_email'), updated_at = now() WHERE lower(email) = lower(:'email') RETURNING id
), signed_out AS (
  DELETE FROM sessions WHERE user_id IN (SELECT id FROM moved)
), unlinked AS (
  DELETE FROM accounts WHERE user_id IN (SELECT id FROM moved)
), keys AS (
  DELETE FROM passkeys WHERE user_id IN (SELECT id FROM moved)
), pending_links AS (
  DELETE FROM verifications
  WHERE strpos(lower(value), '"email":"' || lower(:'email') || '"') > 0 AND EXISTS (SELECT 1 FROM moved)
), invitations AS (
  DELETE FROM list_shares
  WHERE user_id IS NULL AND lower(invited_email) = lower(:'email') AND EXISTS (SELECT 1 FROM moved)
)
SELECT count(*) AS moved FROM moved;
```

`moved` must be 1. With 0 the old address is wrong and nothing was changed. A unique violation means the new address
already has an account; nothing is changed then either. Invitations to the old address are removed, so that whoever gets
that mailbox next cannot use them: the list owner invites the new address.

## Sign somebody out

One person, including sign-in links they have not used yet:

```sql
BEGIN;
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE lower(email) = lower(:'email'));
DELETE FROM verifications WHERE strpos(lower(value), '"email":"' || lower(:'email') || '"') > 0;
COMMIT;
```

If somebody else got into the account, they may have added a passkey, which signing out does not remove:

```sql
DELETE FROM passkeys WHERE user_id IN (SELECT id FROM users WHERE lower(email) = lower(:'email'));
```

Everybody:

```sql
BEGIN;
DELETE FROM sessions;
DELETE FROM verifications;
COMMIT;
```

## Abuse

Find the list behind a reported link. The token is the last part of `/join/<token>/`:

```text
\set token 'the-token-from-the-link'
```

```sql
SELECT l.id AS list_id, l.title, u.email AS owner_email
FROM list_shares s JOIN lists l ON l.id = s.list_id JOIN users u ON u.id = l.owner_id
WHERE s.token = :'token';
```

```text
\set list_id 'the-list-id'
```

### Revoke the links of a list

Nobody new gets in. People who already joined keep their access, and the owner can create a new link.

```sql
UPDATE list_shares SET status = 'revoked', revoked_at = now()
WHERE list_id = :'list_id' AND user_id IS NULL AND status = 'pending';
```

### Delete a list

Takes its wishes, shares and gifts with it.

```sql
DELETE FROM lists WHERE id = :'list_id';
```

Everybody who had a gift on it gets an entry in their feed. The e-mail is only queued: the app sends the queue the next
time anybody deletes a list or an account in it. An entry older than 30 days is removed when a later one is written, sent
or not.

### Remove the account

Set `email` to the `owner_email` found above, run the lookup at the top to see that it is the right account, then follow
[Erase an account on request](#erase-an-account-on-request). There is no need to write to the address first.

```text
\set email 'owner@example.com'
```

There is no ban list: the same address can sign up again.
