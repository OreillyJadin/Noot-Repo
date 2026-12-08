-- Reviews are visible to admins only (tracker: "Review Visibility").
--
-- An approved review used to be readable by every signed-in user, so a student booking a tutor
-- could read what other students wrote about them. Students and tutors should not have that
-- view of tutor performance for now.
--
-- After this, a review row can be read by an admin and by the person who wrote it (the app
-- needs that to know a session is already rated). The tutor it is about cannot read it.
-- tutor_profiles.rating_avg (the star average) is a separate column and is not touched here.
alter policy reviews_select on public.reviews
  using ((reviewer_id = (select auth.uid())) or public.is_admin());
