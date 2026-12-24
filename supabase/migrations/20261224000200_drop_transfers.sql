-- Tracker: removes "Send with a code" (one-time encrypted transfers between devices).
--
-- Sync keeps a person's devices equal, and plans go to friends as links or files, so codes had no use left.
--
-- Run it after the app without codes is online. Whatever is still waiting for its code (at most
-- 24 hours old) is deleted for good.

drop function put_transfer(text, text, int);
drop function take_transfer(text, boolean);
drop table transfers;
drop table transfer_puts;
