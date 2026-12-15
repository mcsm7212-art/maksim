-- Job details a pro can add to each work photo, shown to clients under the photo.
-- All optional. Text is the pro's own words (English, like the rest of the profile).
alter table public.pro_photos add column if not exists title text check (title is null or char_length(title) <= 80);         -- what was done
alter table public.pro_photos add column if not exists price integer check (price is null or price between 0 and 1000000); -- what the job cost the client, USD
alter table public.pro_photos add column if not exists city text check (city is null or char_length(city) <= 40);
alter table public.pro_photos add column if not exists done_month text check (done_month is null or done_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'); -- YYYY-MM
alter table public.pro_photos add column if not exists duration text check (duration is null or duration in ('hours', 'half_day', 'day', 'days', 'week', 'weeks'));
alter table public.pro_photos add column if not exists warranty text check (warranty is null or warranty in ('none', '30d', '90d', '1y', '2y', '5y', 'maker'));
alter table public.pro_photos add column if not exists permit boolean;                                                           -- a city permit was pulled
alter table public.pro_photos add column if not exists materials text check (materials is null or char_length(materials) <= 120);
-- The description (caption) may be longer now: up to 600 characters instead of 140.
alter table public.pro_photos drop constraint if exists pro_photos_caption_check;
alter table public.pro_photos drop constraint if exists pro_photos_caption_len;
alter table public.pro_photos add constraint pro_photos_caption_len check (caption is null or char_length(caption) <= 600);
