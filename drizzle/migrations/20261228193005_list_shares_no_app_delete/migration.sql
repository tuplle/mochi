-- The app only revokes shares: the row of a removed person is what keeps every link out.
-- leave_list and erase_my_account delete rows as their owner and are not affected.
REVOKE DELETE ON list_shares FROM mochi_app;
