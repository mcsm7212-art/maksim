-- Separate ratings for a company job (audit p10): the technician keeps the review of the work,
-- the company gets its own score for how the office organized the visit (calls, arrival window, replacements).
alter table public.reviews add column if not exists office_score smallint check (office_score between 1 and 5);
