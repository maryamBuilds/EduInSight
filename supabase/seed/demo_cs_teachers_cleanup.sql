-- ============================================================================
-- EduInSight — remove the DEMO Computer Science teachers and feedback
-- File: supabase/seed/demo_cs_teachers_cleanup.sql
-- ============================================================================
-- Removes only what demo_cs_teachers_seed.sql created: accounts on the
-- @demo.eduinsight.test domain, feedback whose reference starts with DEMO-,
-- the actions those demo teachers created and clusters that only held demo
-- feedback. Real accounts, real feedback and the course sections themselves
-- are kept. Run in the Supabase SQL Editor.

BEGIN;

CREATE TEMP TABLE demo_users ON COMMIT DROP AS
SELECT id FROM auth.users WHERE email LIKE '%@demo.eduinsight.test';

CREATE TEMP TABLE demo_fb ON COMMIT DROP AS
SELECT id FROM public.feedback WHERE reference_number LIKE 'DEMO-%';

-- Actions created by demo teachers (their updates are removed with them).
DELETE FROM public.actions a USING demo_users u WHERE a.created_by = u.id;
UPDATE public.action_updates au SET published_by = NULL
FROM demo_users u WHERE au.published_by = u.id;

-- Clusters that hold only demo feedback.
DELETE FROM public.issue_clusters ic
WHERE EXISTS (SELECT 1 FROM public.cluster_feedback l WHERE l.cluster_id = ic.id)
  AND NOT EXISTS (
    SELECT 1 FROM public.cluster_feedback l
    WHERE l.cluster_id = ic.id
      AND l.feedback_id NOT IN (SELECT id FROM demo_fb)
  );

-- Mixed clusters keep their real feedback; recount after removing demo links.
CREATE TEMP TABLE touched_clusters ON COMMIT DROP AS
SELECT DISTINCT l.cluster_id FROM public.cluster_feedback l JOIN demo_fb d ON d.id = l.feedback_id;

DELETE FROM public.feedback f USING demo_fb d WHERE f.id = d.id;

UPDATE public.issue_clusters ic
SET report_count = (SELECT count(DISTINCT l.feedback_id) FROM public.cluster_feedback l WHERE l.cluster_id = ic.id)
FROM touched_clusters t WHERE ic.id = t.cluster_id;

DELETE FROM public.teacher_invites WHERE email LIKE '%@demo.eduinsight.test';

-- Deleting the auth users removes their profiles, section assignments and
-- enrolments.
DELETE FROM auth.users u USING demo_users d WHERE u.id = d.id;

SELECT
  (SELECT count(*) FROM auth.users WHERE email LIKE '%@demo.eduinsight.test') AS demo_accounts_left,
  (SELECT count(*) FROM public.feedback WHERE reference_number LIKE 'DEMO-%') AS demo_feedback_left;

COMMIT;
