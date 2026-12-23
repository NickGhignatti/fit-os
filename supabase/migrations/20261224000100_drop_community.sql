-- Tracker: removes the community (public plans, reports and public profiles).
--
-- The app is for single people and groups of friends, who send each other plans as links or files.
-- A public library needs moderation and more room than the free tier gives. Accounts stay, for Sync.
--
-- Run it after the app without the community is online. It deletes every published plan, report,
-- handle and display name for good.

drop trigger on_auth_user_created on auth.users;   -- first: signing up would fail without profiles
drop function handle_new_user();

drop table plan_reports;
drop table public_plans;
drop table profiles;
drop function plan_reports_after_insert();
drop function public_plans_guard();
