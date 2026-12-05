-- EduInSight — protect students who raise concerns about a teacher
-- Migration: 021_teacher_conduct_concerns.sql
--
-- Before this migration an ordinary complaint about a teacher's behaviour
-- ("sir is rude", "marks unfairly", "has favourites") was shown to that same
-- teacher through feedback_for_teacher, and in a small section the teacher
-- could often guess who wrote it. Only serious concerns (migration 019) were
-- restricted. This migration adds a separate, protected path:
--
-- 1. A new feedback area, "Concern about a teacher or staff member". It is
--    restricted the moment it is saved: it goes to administrators (the head
--    of department review path) only, never to the teacher it is about, and
--    is never clustered into the teacher's grouped issues.
-- 2. The same restriction for teacher-conduct complaints filed under an
--    ordinary area, caught in two layers like migration 019:
--      a. a keyword screen in English, Roman Urdu and Urdu that runs in the
--         BEFORE INSERT trigger, so the row is restricted before it is ever
--         visible to anyone;
--      b. the AI analysis, which can now set teacher_conduct_concern.
-- 3. A screening hold: new feedback is not shown to teachers until its AI
--    analysis has completed (and so had its chance to restrict it) or ten
--    minutes have passed. This closes the gap between saving and AI review.
-- 4. Administrator review. An administrator reviews each concern, picks an
--    anonymised theme from a fixed list and decides whether the theme may be
--    shared with the teacher. A teacher sees only the theme and a student
--    count, and only once at least 3 different students in the same section
--    have raised that theme and each concern was reviewed and approved for
--    sharing. Original text, dates and identities are never shown to them.
--
-- Restriction reuses is_sensitive, which already hides a submission from
-- feedback_for_teacher, every view joined through it, the teacher cluster
-- views and ordinary admin RLS, and detaches it from issue clusters
-- (migration 019). The original text is never changed.
--
-- Note: profiles.role has no head-of-department role yet, so "head of
-- department" review is done by administrators, who can filter the queue by
-- department.

-- ============================================================================
-- 1. Restriction reasons
-- ============================================================================

ALTER TABLE public.feedback
  DROP CONSTRAINT IF EXISTS chk_feedback_sensitive_reason;
ALTER TABLE public.feedback
  ADD CONSTRAINT chk_feedback_sensitive_reason
  CHECK (sensitive_reason IS NULL
    OR sensitive_reason IN (
      'student_selected', 'keyword_screen', 'ai_escalation',
      'teacher_concern_selected', 'teacher_conduct_keyword', 'teacher_conduct_ai'
    ));

COMMENT ON COLUMN public.feedback.sensitive_reason IS
  'Why the submission is restricted: student_selected (sensitive area chosen), keyword_screen (serious-concern keyword safety net), ai_escalation (AI flagged a serious concern), teacher_concern_selected (student chose "Concern about a teacher or staff member"), teacher_conduct_keyword (teacher-conduct keyword screen) or teacher_conduct_ai (AI flagged a teacher-conduct complaint). Escalations need human review.';

ALTER TABLE public.feedback
  ADD COLUMN IF NOT EXISTS is_teacher_concern boolean
  GENERATED ALWAYS AS (
    COALESCE(sensitive_reason IN (
      'teacher_concern_selected', 'teacher_conduct_keyword', 'teacher_conduct_ai'
    ), false)
  ) STORED;

COMMENT ON COLUMN public.feedback.is_teacher_concern IS
  'True when the submission was restricted as a concern about a teacher or staff member. Such feedback is never shown to teachers; only reviewed, anonymised themes are (teacher_concern_themes).';

CREATE INDEX IF NOT EXISTS idx_feedback_teacher_concern
  ON public.feedback (course_section_id)
  WHERE is_teacher_concern = true;

ALTER TABLE public.feedback_analysis
  ADD COLUMN IF NOT EXISTS teacher_conduct_concern boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.feedback_analysis.teacher_conduct_concern IS
  'Set by the AI when the text complains about how a teacher or staff member behaves (rudeness, insults, favouritism, unfair marking, retaliation, absence), whatever feedback area the student chose. A completed analysis with this flag restricts its feedback.';

-- ============================================================================
-- 2. Teacher-conduct keyword screen
-- ============================================================================
-- Mirrored in supabase/functions/analyze-feedback/analysis-core.ts
-- (mentionsTeacherConductConcern). Keep the two lists in step.
--
-- Strong terms describe a person's conduct on their own (rude, insult,
-- favouritism, retaliation…). Weaker terms (absent, comes late, unfair
-- marking, shouting…) only count when the text also refers to a teacher, so
-- "the bus comes late" or "the exam felt unfair" still reach teachers as
-- ordinary feedback. English and Roman Urdu use word boundaries; Urdu script
-- is matched as a substring.

CREATE OR REPLACE FUNCTION private.text_mentions_teacher_conduct(p_text text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    -- Strong conduct terms
    COALESCE(p_text, '') ~* (
      '\m('
      -- English
      || 'rude(ly|ness)?|insult\w*|humiliat\w*|disrespect\w*|belittl\w*'
      || '|mock(s|ed|ing)? (me|us|students?)|makes? fun of|favou?ritism|favou?rite students?'
      || '|retaliat\w*|revenge|victimi[sz]\w*|picks? on (me|us)|grudge against'
      -- Roman Urdu
      || '|bad ?tameez\w*|batameez\w*|be ?izzat\w*|beizzat\w*|zaleel|zalil'
      || '|pasandida (students?|bachon|bacho|larkon|larkiyon)|apni pasand ke|apne pasand ke'
      || '|badla le\w*|intiqam'
      || ')\M'
      -- Urdu script
      || '|بدتمیز|بے عزت|بےعزت|توہین|ذلیل|جانبدار|طرفداری|انتقام|بدلہ لے|پسندیدہ طلب'
    )
    OR (
      -- Weaker conduct terms…
      COALESCE(p_text, '') ~* (
        '\m('
        -- English
        || 'unfair(ly)? (mark|grad)\w*|(mark|grad)\w* unfair(ly)?|biased|partial(ity)?|absent'
        || '|never (comes|shows up|takes (the )?class(es)?)'
        || '|does ?n[o''’]?t (come|show up|take (the )?class(es)?)'
        || '|skips? (the )?(class|classes|lectures?)|cancel\w* (the )?(class|classes|lectures?)'
        || '|late (to|for) (class|lectures?)|comes? late|shout\w*|yell\w*|scold\w*|angry'
        || '|(cut|cuts|cutting|deduct\w*) (my |our )?marks'
        -- Roman Urdu
        || '|(number|numbers|nambar|marks?) kaat\w*|ghair ?haa?zir|class (nahi|nahin|nai) (le|aa|parha)\w*'
        || '|late aa\w*|chill?a(ta|te|ti|tay|ny|ne)|daa?nt\w*|gh?ussa|naraz|na ?insafi|be ?insafi'
        || ')\M'
        -- Urdu script
        || '|نمبر کاٹ|غیر حاضر|کلاس نہیں|ناانصافی|نا انصافی|بے انصافی|ڈانٹ|چلات|غصہ'
      )
      -- …only when the text is about a teacher
      AND COALESCE(p_text, '') ~* (
        '\m('
        || 'teachers?|sir|ma[''’]?am|mam|madam|miss|professors?|prof|lecturers?|instructors?'
        || '|tutors?|faculty|ustaa?d|ustaa?ni|sahab|sahib'
        || ')\M'
        || '|استاد|اُستاد|استانی|ٹیچر|میڈم|پروفیسر|لیکچرر'
      )
    );
$$;

REVOKE ALL ON FUNCTION private.text_mentions_teacher_conduct(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.text_mentions_teacher_conduct(text) FROM anon;
REVOKE ALL ON FUNCTION private.text_mentions_teacher_conduct(text) FROM authenticated;

-- ============================================================================
-- 3. Routing trigger (replaces the 019 version)
-- ============================================================================
-- Runs BEFORE INSERT, so a concern is restricted in the same statement that
-- saves it. Only ever escalates; it never clears is_sensitive, and a row
-- that already has a reason keeps it. Serious concerns are checked before
-- teacher conduct so harassment or threats keep the serious-concern reason.

CREATE OR REPLACE FUNCTION private.route_sensitive_feedback()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.feedback_area = 'Sensitive or serious concern' THEN
    NEW.is_sensitive := true;
    NEW.sensitive_reason := COALESCE(NEW.sensitive_reason, 'student_selected');
  ELSIF NEW.feedback_area = 'Concern about a teacher or staff member' THEN
    NEW.is_sensitive := true;
    NEW.sensitive_reason := COALESCE(NEW.sensitive_reason, 'teacher_concern_selected');
  ELSIF NEW.sensitive_reason IS NULL
    AND private.text_mentions_serious_concern(NEW.original_text) THEN
    NEW.is_sensitive := true;
    NEW.sensitive_reason := 'keyword_screen';
  ELSIF NEW.sensitive_reason IS NULL
    AND private.text_mentions_teacher_conduct(NEW.original_text) THEN
    NEW.is_sensitive := true;
    NEW.sensitive_reason := 'teacher_conduct_keyword';
  END IF;

  IF NEW.is_sensitive AND NEW.sensitive_flagged_at IS NULL THEN
    NEW.sensitive_flagged_at := pg_catalog.now();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.route_sensitive_feedback() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.route_sensitive_feedback() FROM anon;
REVOKE ALL ON FUNCTION private.route_sensitive_feedback() FROM authenticated;

-- The trigger itself (trg_feedback_route_sensitive, migration 019) already
-- fires BEFORE INSERT OR UPDATE OF feedback_area, original_text,
-- is_sensitive and calls this function by name.

-- ============================================================================
-- 4. AI escalation (replaces the 019 version)
-- ============================================================================

CREATE OR REPLACE FUNCTION private.escalate_serious_analysis()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason text;
BEGIN
  IF NEW.serious_concern OR NEW.category = 'Sensitive or serious concern' THEN
    v_reason := 'ai_escalation';
  ELSE
    v_reason := 'teacher_conduct_ai';
  END IF;

  UPDATE public.feedback feedback
  SET
    is_sensitive = true,
    sensitive_reason = COALESCE(feedback.sensitive_reason, v_reason)
  WHERE feedback.id = NEW.feedback_id
    AND feedback.is_sensitive = false;

  -- Feedback that was already restricted is not updated above.
  UPDATE public.feedback_analysis analysis
  SET requires_human_review = true
  WHERE analysis.feedback_id = NEW.feedback_id
    AND analysis.requires_human_review = false;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.escalate_serious_analysis() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.escalate_serious_analysis() FROM anon;
REVOKE ALL ON FUNCTION private.escalate_serious_analysis() FROM authenticated;

DROP TRIGGER IF EXISTS trg_feedback_analysis_escalate ON public.feedback_analysis;
CREATE TRIGGER trg_feedback_analysis_escalate
  AFTER INSERT OR UPDATE ON public.feedback_analysis
  FOR EACH ROW
  WHEN (NEW.status = 'completed'
    AND (NEW.serious_concern
      OR NEW.teacher_conduct_concern
      OR NEW.category IN ('Sensitive or serious concern', 'Concern about a teacher or staff member')))
  EXECUTE FUNCTION private.escalate_serious_analysis();

-- ============================================================================
-- 5. Teacher view: screening hold (replaces the 017 version)
-- ============================================================================
-- Same columns and rules as migration 017, plus: a submission appears only
-- once its AI analysis has completed (the escalation trigger restricts it in
-- the same statement if needed) or ten minutes after it was saved, whichever
-- comes first. The ten-minute fallback keeps feedback flowing when the AI is
-- not configured or fails. extracted_issues_for_teacher,
-- feedback_analysis_for_teacher and cluster_feedback_for_teacher join
-- through this view and inherit the hold.

CREATE OR REPLACE VIEW public.feedback_for_teacher
WITH (security_barrier = true)
AS
SELECT
  f.id,
  f.department_id,
  f.programme,
  f.study_structure,
  f.study_stage,
  f.university_service,
  f.course_id,
  f.course_section_id,
  f.custom_course_name,
  f.feedback_area,
  f.feedback_types,
  f.topic,
  f.original_text,
  f.language_detected,
  f.is_anonymous,
  f.status,
  f.reference_number,
  f.submitted_at,
  f.analysed_at,
  CASE
    WHEN f.is_anonymous THEN NULL
    ELSE (SELECT p.full_name FROM public.profiles p WHERE p.id = f.student_id)
  END AS student_name,
  CASE
    WHEN f.is_anonymous THEN NULL
    ELSE (SELECT d.name FROM public.departments d WHERE d.id = f.department_id)
  END AS student_department,
  CASE
    WHEN f.is_anonymous THEN NULL
    ELSE (SELECT p.email FROM public.profiles p WHERE p.id = f.student_id)
  END AS student_email
FROM public.feedback f
WHERE private.get_user_role() = 'teacher'
  AND f.is_sensitive = false
  AND f.course_section_id IS NOT NULL
  AND (
    f.submitted_at <= pg_catalog.now() - interval '10 minutes'
    OR EXISTS (
      SELECT 1
      FROM public.feedback_analysis fa
      WHERE fa.feedback_id = f.id
        AND fa.status = 'completed'
    )
  )
  AND EXISTS (
    SELECT 1
    FROM public.teacher_assignments ta
    WHERE ta.teacher_id = auth.uid()
      AND ta.course_section_id = f.course_section_id
  );

COMMENT ON VIEW public.feedback_for_teacher IS
  'Teacher-safe feedback view. Excludes student_id, sensitive feedback and concerns about teachers or staff. New feedback is held back until its AI analysis completes or 10 minutes pass. student_name, student_department and student_email are set only when the student chose to submit with their name. Restricted to the current teacher''s assigned sections.';

GRANT SELECT ON public.feedback_for_teacher TO authenticated;

-- ============================================================================
-- 6. Administrator review of teacher concerns
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.teacher_concern_reviews (
  feedback_id uuid PRIMARY KEY REFERENCES public.feedback(id) ON DELETE CASCADE,
  concerned_teacher_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  theme text,
  share_with_teacher boolean NOT NULL DEFAULT false,
  admin_note text,
  reviewed_by uuid NOT NULL REFERENCES public.profiles(id),
  reviewed_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_teacher_concern_theme CHECK (theme IS NULL OR theme IN (
    'Respectful communication',
    'Fairness and consistency in marking',
    'Favouritism or unequal treatment',
    'Fear of retaliation',
    'Class attendance and punctuality',
    'Availability and responsiveness',
    'Other professional conduct'
  )),
  CONSTRAINT chk_teacher_concern_share_needs_theme
    CHECK (NOT share_with_teacher OR (theme IS NOT NULL AND concerned_teacher_id IS NOT NULL)),
  CONSTRAINT chk_teacher_concern_note_length
    CHECK (admin_note IS NULL OR pg_catalog.char_length(admin_note) <= 2000)
);

COMMENT ON TABLE public.teacher_concern_reviews IS
  'Administrator review of a concern about a teacher or staff member. theme is chosen from a fixed anonymised list. Never readable by teachers or students directly; access only through admin RPCs and the thresholded teacher_concern_themes RPC.';

CREATE INDEX IF NOT EXISTS idx_teacher_concern_reviews_teacher
  ON public.teacher_concern_reviews (concerned_teacher_id)
  WHERE share_with_teacher = true;

ALTER TABLE public.teacher_concern_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_concern_reviews FROM anon;
REVOKE ALL ON public.teacher_concern_reviews FROM authenticated;
-- No policies: browser roles read and write only through the RPCs below.

-- Minimum number of different students in one section before a theme is
-- shown to the teacher.
CREATE OR REPLACE FUNCTION private.teacher_concern_theme_threshold()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT 3 $$;

REVOKE ALL ON FUNCTION private.teacher_concern_theme_threshold() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.teacher_concern_theme_threshold() FROM anon;
REVOKE ALL ON FUNCTION private.teacher_concern_theme_threshold() FROM authenticated;

-- --------------------------------------------------------------------------
-- 6a. Admin queue
-- --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.teacher_concerns_for_admin(
  p_department_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  student_id uuid,
  is_anonymous boolean,
  department_id uuid,
  department_name text,
  university_service text,
  course_id uuid,
  course_name text,
  course_section_id uuid,
  section_name text,
  semester text,
  custom_course_name text,
  feedback_area text,
  topic text,
  original_text text,
  sensitive_reason text,
  also_serious boolean,
  reference_number text,
  submitted_at timestamptz,
  section_teachers jsonb,
  concerned_teacher_id uuid,
  theme text,
  share_with_teacher boolean,
  admin_note text,
  reviewed_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF private.get_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  -- student_id is masked (NULL) when the student chose anonymity.
  RETURN QUERY
  SELECT
    f.id,
    CASE WHEN f.is_anonymous THEN NULL ELSE f.student_id END,
    f.is_anonymous,
    f.department_id,
    d.name,
    f.university_service,
    f.course_id,
    c.name,
    f.course_section_id,
    cs.section_name,
    cs.semester,
    f.custom_course_name,
    f.feedback_area,
    f.topic,
    f.original_text,
    f.sensitive_reason,
    private.text_mentions_serious_concern(f.original_text),
    f.reference_number,
    f.submitted_at,
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('id', p.id, 'full_name', p.full_name)
        ORDER BY p.full_name)
      FROM public.teacher_assignments ta
      INNER JOIN public.profiles p ON p.id = ta.teacher_id
      WHERE ta.course_section_id = f.course_section_id
    ), '[]'::jsonb),
    r.concerned_teacher_id,
    r.theme,
    COALESCE(r.share_with_teacher, false),
    r.admin_note,
    r.reviewed_at
  FROM public.feedback f
  LEFT JOIN public.departments d ON d.id = f.department_id
  LEFT JOIN public.courses c ON c.id = f.course_id
  LEFT JOIN public.course_sections cs ON cs.id = f.course_section_id
  LEFT JOIN public.teacher_concern_reviews r ON r.feedback_id = f.id
  WHERE f.is_teacher_concern = true
    AND f.institution_id = (
      SELECT p.institution_id FROM public.profiles p WHERE p.id = auth.uid()
    )
    AND (p_department_id IS NULL OR f.department_id = p_department_id)
  ORDER BY (r.reviewed_at IS NULL) DESC, f.submitted_at DESC;
END;
$$;

COMMENT ON FUNCTION public.teacher_concerns_for_admin IS
  'SECURITY DEFINER RPC for admins only, scoped to the caller''s institution. Lists concerns about teachers or staff with their review state, unreviewed first. Masks student_id when is_anonymous=true.';

REVOKE ALL ON FUNCTION public.teacher_concerns_for_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.teacher_concerns_for_admin(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.teacher_concerns_for_admin(uuid) TO authenticated;

-- --------------------------------------------------------------------------
-- 6b. Admin review
-- --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.review_teacher_concern(
  p_feedback_id          uuid,
  p_theme                text,
  p_share_with_teacher   boolean DEFAULT false,
  p_concerned_teacher_id uuid DEFAULT NULL,
  p_admin_note           text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_section_id uuid;
  v_teacher_id uuid := p_concerned_teacher_id;
  v_theme text := NULLIF(pg_catalog.btrim(COALESCE(p_theme, '')), '');
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_admin_note, '')), '');
BEGIN
  IF private.get_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin access required'
      USING ERRCODE = '42501';
  END IF;

  SELECT f.course_section_id
  INTO v_section_id
  FROM public.feedback f
  WHERE f.id = p_feedback_id
    AND f.is_teacher_concern = true
    AND f.institution_id = (
      SELECT p.institution_id FROM public.profiles p WHERE p.id = auth.uid()
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concern not found'
      USING ERRCODE = 'P0002';
  END IF;

  -- When a section has exactly one teacher, that is who the concern is about.
  IF v_teacher_id IS NULL AND v_section_id IS NOT NULL THEN
    SELECT CASE WHEN pg_catalog.count(*) = 1 THEN (pg_catalog.array_agg(ta.teacher_id))[1] END
    INTO v_teacher_id
    FROM public.teacher_assignments ta
    WHERE ta.course_section_id = v_section_id;
  END IF;

  IF v_teacher_id IS NOT NULL AND (
    v_section_id IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.teacher_assignments ta
      WHERE ta.course_section_id = v_section_id
        AND ta.teacher_id = v_teacher_id
    )
  ) THEN
    RAISE EXCEPTION 'The selected teacher does not teach this section';
  END IF;

  IF COALESCE(p_share_with_teacher, false) THEN
    IF v_theme IS NULL THEN
      RAISE EXCEPTION 'Choose a theme before sharing with the teacher';
    END IF;
    IF v_teacher_id IS NULL THEN
      RAISE EXCEPTION 'Choose which teacher of this section the concern is about before sharing';
    END IF;
  END IF;

  INSERT INTO public.teacher_concern_reviews AS r (
    feedback_id, concerned_teacher_id, theme, share_with_teacher,
    admin_note, reviewed_by, reviewed_at
  ) VALUES (
    p_feedback_id, v_teacher_id, v_theme, COALESCE(p_share_with_teacher, false),
    v_note, auth.uid(), pg_catalog.now()
  )
  ON CONFLICT (feedback_id) DO UPDATE SET
    concerned_teacher_id = EXCLUDED.concerned_teacher_id,
    theme = EXCLUDED.theme,
    share_with_teacher = EXCLUDED.share_with_teacher,
    admin_note = EXCLUDED.admin_note,
    reviewed_by = EXCLUDED.reviewed_by,
    reviewed_at = EXCLUDED.reviewed_at;

  UPDATE public.feedback f
  SET status = 'under_review'
  WHERE f.id = p_feedback_id
    AND f.status IN ('submitted', 'analysed');
END;
$$;

COMMENT ON FUNCTION public.review_teacher_concern IS
  'Admin-only review of a concern about a teacher or staff member: records an anonymised theme, the teacher it concerns and whether the theme may be shared with that teacher. The original text is never shared.';

REVOKE ALL ON FUNCTION public.review_teacher_concern(uuid, text, boolean, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.review_teacher_concern(uuid, text, boolean, uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.review_teacher_concern(uuid, text, boolean, uuid, text) TO authenticated;

-- --------------------------------------------------------------------------
-- 6c. Teacher: anonymised themes only, after the threshold
-- --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.teacher_concern_themes()
RETURNS TABLE (
  course_section_id uuid,
  course_name text,
  course_code text,
  section_name text,
  semester text,
  theme text,
  student_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF private.get_user_role() IS DISTINCT FROM 'teacher' THEN
    RAISE EXCEPTION 'Teacher access required'
      USING ERRCODE = '42501';
  END IF;

  -- Only the theme and a count of different students leave this function:
  -- no text, dates, reference numbers or identities.
  RETURN QUERY
  SELECT
    cs.id,
    c.name,
    c.code,
    cs.section_name,
    cs.semester,
    r.theme,
    pg_catalog.count(DISTINCT f.student_id)::integer
  FROM public.teacher_concern_reviews r
  INNER JOIN public.feedback f ON f.id = r.feedback_id
  INNER JOIN public.course_sections cs ON cs.id = f.course_section_id
  INNER JOIN public.courses c ON c.id = cs.course_id
  WHERE r.share_with_teacher = true
    AND r.concerned_teacher_id = auth.uid()
    AND f.is_teacher_concern = true
    AND EXISTS (
      SELECT 1 FROM public.teacher_assignments ta
      WHERE ta.teacher_id = auth.uid()
        AND ta.course_section_id = f.course_section_id
    )
  GROUP BY cs.id, c.name, c.code, cs.section_name, cs.semester, r.theme
  HAVING pg_catalog.count(DISTINCT f.student_id) >= private.teacher_concern_theme_threshold()
  ORDER BY c.name, cs.section_name, r.theme;
END;
$$;

COMMENT ON FUNCTION public.teacher_concern_themes IS
  'Teacher-only. Anonymised themes from concerns about the calling teacher, per section, shown only when at least 3 different students raised the theme and an admin reviewed and approved each concern for sharing.';

REVOKE ALL ON FUNCTION public.teacher_concern_themes() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.teacher_concern_themes() FROM anon;
GRANT EXECUTE ON FUNCTION public.teacher_concern_themes() TO authenticated;

-- ============================================================================
-- 7. Existing data
-- ============================================================================

-- Anything already filed under the new area (for example from a preview).
UPDATE public.feedback
SET is_sensitive = true,
    sensitive_reason = COALESCE(sensitive_reason, 'teacher_concern_selected')
WHERE feedback_area = 'Concern about a teacher or staff member'
  AND is_sensitive = false;

-- Teacher-conduct complaints filed under ordinary areas. Setting
-- is_sensitive fires the routing trigger (which records
-- teacher_conduct_keyword) and the detach trigger (which removes the
-- submission from issue clusters).
UPDATE public.feedback
SET is_sensitive = true
WHERE is_sensitive = false
  AND private.text_mentions_teacher_conduct(original_text);

-- Any restricted feedback still linked to a cluster.
DO $$
DECLARE
  v_feedback_id uuid;
BEGIN
  FOR v_feedback_id IN
    SELECT DISTINCT link.feedback_id
    FROM public.cluster_feedback link
    INNER JOIN public.feedback feedback ON feedback.id = link.feedback_id
    WHERE feedback.is_sensitive = true
  LOOP
    PERFORM private.detach_sensitive_feedback(v_feedback_id);
  END LOOP;
END;
$$;
