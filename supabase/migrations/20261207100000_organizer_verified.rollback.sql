-- ROLLBACK for 20261207100000_organizer_verified (DRAFT). Removes exactly what it added: one read function. Nothing existed before it, so nothing needs
-- restoring. The page keeps working without it: assets/js/kil-verified.js shows no badge when the call fails.
begin;
drop function if exists public.get_organizer_verified(text);
commit;
