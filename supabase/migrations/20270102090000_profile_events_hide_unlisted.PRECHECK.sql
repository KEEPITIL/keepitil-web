-- read-only. Expect md5 74f652a0f6136ab89ae0f157beb94615 (the live definition this draft was written against, 2027-01-02).
select md5(pg_get_functiondef('public.get_profile_events(text)'::regprocedure)) as def_md5;
