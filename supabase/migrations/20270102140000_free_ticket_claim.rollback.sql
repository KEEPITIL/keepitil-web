-- Rollback of 20270102140000_free_ticket_claim.sql. Orders already issued stay: they are people's tickets. The page then says the ticket could not be issued.
begin;
drop function if exists public.kil_claim_free_ticket(text, bigint, integer, uuid);
commit;
