-- EduInSight — teacher accounts and teacher feedback trends
-- Migration: 022_teacher_accounts_and_performance.sql
--
-- 1. Teacher invitations. An administrator invites a teacher by email and
--    chooses the sections they teach. There is still no open teacher signup:
--    an account becomes a teacher only when its email matches an open
--    invitation from an administrator of the same institution. Supabase's
--    email confirmation proves the person owns that email address.
-- 2. The signup trigger (handle_new_user, last replaced in 020) accepts a
--    matching invitation first: it creates a teacher profile in the
--    inviting institution and department and assigns the invited sections.
--    Every other signup follows the unchanged 020 student path.
-- 3. Administrator RPCs to list sections, invite, revoke, change a
--    teacher's sections and deactivate or reactivate a teacher.
-- 4. admin_teacher_performance: per-teacher feedback trends for
--    administrators (sentiment shares, top issues, action delivery, a
--    30-day trend). Restricted feedback (is_sensitive, which includes every
--    concern about a teacher) is never counted. Shares and issues are shown
--    only once a teacher has at least 5 analysed responses, so one or two
--    students cannot define a teacher's picture.
--
-- Every RPC is SECURITY DEFINER, checks the caller is an administrator and
-- only reads or changes rows of the caller's own institution.

-- ============================================================================
-- 1. Helpers
-- ============================================================================

CREATE OR REPLACE FUNCTION private.my_institution_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT profile.institution_id
  FROM public.profiles profile
  WHERE profile.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION private.my_institution_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.my_institution_id() FROM anon;
REVOKE ALL ON FUNCTION private.my_institution_id() FROM authenticated;

-- Minimum analysed responses before a teacher's shares and issues are shown.
CREATE OR REPLACE FUNCTION private.teacher_performance_threshold()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT 5 $$;

REVOKE ALL ON FUNCTION private.teacher_performance_threshold() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.teacher_performance_threshold() FROM anon;
REVOKE ALL ON FUNCTION private.teacher_performance_threshold() FROM authenticated;

-- Raises unless the caller is an active administrator with an institution.
CREATE OR REPLACE FUNCTION private.require_admin_institution()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid;
BEGIN
  IF auth.uid() IS NULL OR private.get_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  SELECT profile.institution_id
  INTO v_institution_id
  FROM public.profiles profile
  WHERE profile.id = auth.uid()
    AND profile.is_active = true;

  IF v_institution_id IS NULL THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN v_institution_id;
END;
$$;

REVOKE ALL ON FUNCTION private.require_admin_institution() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.require_admin_institution() FROM anon;
REVOKE ALL ON FUNCTION private.require_admin_institution() FROM authenticated;

-- True when every id is a course section of the given institution.
CREATE OR REPLACE FUNCTION private.sections_belong_to_institution(
  p_section_ids uuid[],
  p_institution_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(COALESCE(p_section_ids, ARRAY[]::uuid[])) AS wanted(id)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.course_sections cs
      INNER JOIN public.courses c ON c.id = cs.course_id
      INNER JOIN public.departments d ON d.id = c.department_id
      WHERE cs.id = wanted.id
        AND d.institution_id = p_institution_id
    )
  );
$$;

REVOKE ALL ON FUNCTION private.sections_belong_to_institution(uuid[], uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sections_belong_to_institution(uuid[], uuid) FROM anon;
REVOKE ALL ON FUNCTION private.sections_belong_to_institution(uuid[], uuid) FROM authenticated;

-- ============================================================================
-- 2. Teacher invitations
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.teacher_invites (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  section_ids uuid[] NOT NULL DEFAULT '{}',
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  accepted_at timestamptz,
  accepted_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  CONSTRAINT chk_teacher_invite_email
    CHECK (email = pg_catalog.lower(pg_catalog.btrim(email))
      AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT chk_teacher_invite_name
    CHECK (pg_catalog.char_length(pg_catalog.btrim(full_name)) BETWEEN 2 AND 120)
);

COMMENT ON TABLE public.teacher_invites IS
  'Administrator invitations for teacher accounts. A signup whose email matches an open invitation becomes a teacher of that institution and department, with the invited sections. No browser access: read and written only through admin RPCs and the signup trigger.';

-- One open invitation per email.
CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_invites_open_email
  ON public.teacher_invites (email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_teacher_invites_institution
  ON public.teacher_invites (institution_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_teacher_invites_updated_at ON public.teacher_invites;
CREATE TRIGGER trg_teacher_invites_updated_at
  BEFORE UPDATE ON public.teacher_invites
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.teacher_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_invites FROM anon;
REVOKE ALL ON public.teacher_invites FROM authenticated;
-- No policies: browser roles use the RPCs below.

-- Accepts the open invitation for a new auth user, if there is one.
-- Called only by the signup trigger. Returns true when a teacher profile
-- was created.
CREATE OR REPLACE FUNCTION private.accept_teacher_invite(
  p_user_id uuid,
  p_email text,
  p_meta_full_name text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite public.teacher_invites%ROWTYPE;
  v_full_name text;
BEGIN
  SELECT invite.*
  INTO v_invite
  FROM public.teacher_invites invite
  WHERE invite.email = pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')))
    AND invite.accepted_at IS NULL
    AND invite.revoked_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_full_name := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_meta_full_name, '')), ''),
    v_invite.full_name
  );

  INSERT INTO public.profiles (
    id, full_name, email, role, institution_id, department_id,
    programme, study_structure, study_stage, avatar_initials
  ) VALUES (
    p_user_id, v_full_name, p_email, 'teacher', v_invite.institution_id,
    v_invite.department_id, NULL, NULL, NULL, NULL
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    role = 'teacher',
    institution_id = EXCLUDED.institution_id,
    department_id = EXCLUDED.department_id,
    updated_at = pg_catalog.now();

  -- Only sections that still exist in the inviting institution.
  INSERT INTO public.teacher_assignments (teacher_id, course_section_id)
  SELECT p_user_id, cs.id
  FROM public.course_sections cs
  INNER JOIN public.courses c ON c.id = cs.course_id
  INNER JOIN public.departments d ON d.id = c.department_id
  WHERE cs.id = ANY (v_invite.section_ids)
    AND d.institution_id = v_invite.institution_id
  ON CONFLICT (teacher_id, course_section_id) DO NOTHING;

  UPDATE public.teacher_invites invite
  SET accepted_at = pg_catalog.now(),
      accepted_profile_id = p_user_id
  WHERE invite.id = v_invite.id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION private.accept_teacher_invite(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.accept_teacher_invite(uuid, text, text) FROM anon;
REVOKE ALL ON FUNCTION private.accept_teacher_invite(uuid, text, text) FROM authenticated;

-- ============================================================================
-- 3. Signup trigger: invited teachers first, then the 020 student path
-- ============================================================================
CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid;
  v_institution_name text;
  v_email_domain text;
  v_pilot_institution_id uuid;
  v_full_name text;
  v_programme text;
BEGIN
  -- An email with an open administrator invitation becomes a teacher of the
  -- inviting institution. The role never comes from client metadata.
  IF private.accept_teacher_invite(
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name'
  ) THEN
    RETURN NEW;
  END IF;

  -- The teacher activation page sets account_type. Without an invitation it
  -- must not fall through to a student account.
  IF NEW.raw_user_meta_data->>'account_type' = 'teacher_invite' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'No open teacher invitation was found for this email';
  END IF;

  -- Auth metadata is client supplied, so validate every required value before
  -- inserting a trusted public profile. NULLIF also handles empty strings.
  BEGIN
    v_institution_id := NULLIF(
      NEW.raw_user_meta_data->>'institution_id',
      ''
    )::uuid;
  EXCEPTION
    WHEN invalid_text_representation THEN
      v_institution_id := NULL;
  END;

  IF v_institution_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.institutions AS institution
    WHERE institution.id = v_institution_id
      AND institution.is_active = true
  ) THEN
    v_institution_id := NULL;
  END IF;

  IF v_institution_id IS NULL THEN
    v_institution_name := pg_catalog.regexp_replace(
      pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data->>'institution_name', '')),
      '\s+', ' ', 'g'
    );

    IF pg_catalog.char_length(v_institution_name) < 2
      OR pg_catalog.char_length(v_institution_name) > 150 THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'A valid educational institution name is required';
    END IF;

    SELECT institution.id
    INTO v_institution_id
    FROM public.institutions AS institution
    WHERE pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(institution.name), '\s+', ' ', 'g'))
      = pg_catalog.lower(v_institution_name)
      AND institution.is_active = true
    LIMIT 1;

    IF v_institution_id IS NULL THEN
      v_email_domain := NULLIF(pg_catalog.lower(pg_catalog.split_part(NEW.email, '@', 2)), '');

      INSERT INTO public.institutions (name, email_domains)
      VALUES (v_institution_name, ARRAY[COALESCE(v_email_domain, 'unknown')])
      ON CONFLICT (name) DO NOTHING
      RETURNING id INTO v_institution_id;

      IF v_institution_id IS NULL THEN
        -- Created by a concurrent signup, or exists but is inactive.
        SELECT institution.id
        INTO v_institution_id
        FROM public.institutions AS institution
        WHERE institution.name = v_institution_name
          AND institution.is_active = true;

        IF v_institution_id IS NULL THEN
          RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'Selected educational institution is not available';
        END IF;
      ELSE
        -- The pilot is the first institution created; its id never changes,
        -- so the pilot can be renamed safely.
        SELECT institution.id
        INTO v_pilot_institution_id
        FROM public.institutions AS institution
        ORDER BY institution.created_at, institution.id
        LIMIT 1;

        INSERT INTO public.departments (name, type, institution_id)
        SELECT department.name, department.type, v_institution_id
        FROM public.departments AS department
        WHERE department.institution_id = v_pilot_institution_id
        ON CONFLICT (institution_id, name) DO NOTHING;
      END IF;
    END IF;
  END IF;

  v_full_name := NULLIF(
    pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data->>'full_name', '')),
    ''
  );
  v_programme := NULLIF(
    pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data->>'programme', '')),
    ''
  );

  IF v_full_name IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Student full name is required';
  END IF;

  IF v_programme IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Student degree programme is required';
  END IF;

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    role,
    institution_id,
    programme,
    study_structure,
    study_stage,
    avatar_initials
  ) VALUES (
    NEW.id,
    v_full_name,
    NEW.email,
    'student',
    v_institution_id,
    v_programme,
    NULL,
    NULL,
    NULLIF(NEW.raw_user_meta_data->>'avatar_initials', '')
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    institution_id = EXCLUDED.institution_id,
    programme = EXCLUDED.programme,
    avatar_initials = EXCLUDED.avatar_initials,
    updated_at = pg_catalog.now();

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.handle_new_user() FROM anon;
REVOKE ALL ON FUNCTION private.handle_new_user() FROM authenticated;

-- The trigger on auth.users (on_auth_user_created) already calls this
-- function by name; it is not recreated here.

-- ============================================================================
-- 4. Administrator RPCs: sections, invitations, teacher access
-- ============================================================================

-- Sections of one department (or every department) in the caller's
-- institution, with the teachers currently assigned.
CREATE OR REPLACE FUNCTION public.admin_department_sections(
  p_department_id uuid DEFAULT NULL
)
RETURNS TABLE (
  section_id uuid,
  course_id uuid,
  course_name text,
  section_name text,
  semester text,
  department_id uuid,
  teacher_names text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
BEGIN
  RETURN QUERY
  SELECT
    cs.id,
    c.id,
    c.name,
    cs.section_name,
    cs.semester,
    d.id,
    COALESCE((
      SELECT pg_catalog.array_agg(p.full_name ORDER BY p.full_name)
      FROM public.teacher_assignments ta
      INNER JOIN public.profiles p ON p.id = ta.teacher_id
      WHERE ta.course_section_id = cs.id
    ), ARRAY[]::text[])
  FROM public.course_sections cs
  INNER JOIN public.courses c ON c.id = cs.course_id
  INNER JOIN public.departments d ON d.id = c.department_id
  WHERE d.institution_id = v_institution_id
    AND (p_department_id IS NULL OR d.id = p_department_id)
    AND c.is_active = true
  ORDER BY c.name, cs.semester, cs.section_name;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_department_sections(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_department_sections(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_department_sections(uuid) TO authenticated;

-- Invite a teacher, or update the sections of an existing teacher with that
-- email. Returns 'invited' (an open invitation now exists) or 'updated'
-- (the teacher already had an account; sections were added).
CREATE OR REPLACE FUNCTION public.admin_invite_teacher(
  p_email text,
  p_full_name text,
  p_department_id uuid,
  p_section_ids uuid[] DEFAULT '{}'
)
RETURNS TABLE (result text, invite_id uuid, teacher_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
  v_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_name text := pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(p_full_name, '')), '\s+', ' ', 'g');
  v_sections uuid[] := COALESCE(p_section_ids, ARRAY[]::uuid[]);
  v_profile public.profiles%ROWTYPE;
  v_invite_id uuid;
BEGIN
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.char_length(v_name) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Enter the teacher''s full name' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.departments d
    WHERE d.id = p_department_id AND d.institution_id = v_institution_id
  ) THEN
    RAISE EXCEPTION 'Choose a department of your institution' USING ERRCODE = '22023';
  END IF;

  IF NOT private.sections_belong_to_institution(v_sections, v_institution_id) THEN
    RAISE EXCEPTION 'One or more sections are not part of your institution' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles p
  WHERE pg_catalog.lower(p.email) = v_email
  LIMIT 1;

  IF FOUND THEN
    IF v_profile.institution_id IS DISTINCT FROM v_institution_id THEN
      RAISE EXCEPTION 'This email already has an account at another institution' USING ERRCODE = '22023';
    END IF;
    IF v_profile.role = 'admin' THEN
      RAISE EXCEPTION 'This email belongs to an administrator account' USING ERRCODE = '22023';
    END IF;
    IF v_profile.role = 'student' THEN
      RAISE EXCEPTION 'This email is registered as a student account. Teachers need their own account with a different email.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.profiles p
    SET department_id = p_department_id
    WHERE p.id = v_profile.id;

    INSERT INTO public.teacher_assignments (teacher_id, course_section_id)
    SELECT v_profile.id, wanted.id
    FROM pg_catalog.unnest(v_sections) AS wanted(id)
    ON CONFLICT ON CONSTRAINT uq_teacher_section DO NOTHING;

    RETURN QUERY SELECT 'updated'::text, NULL::uuid, v_profile.id;
    RETURN;
  END IF;

  SELECT invite.id INTO v_invite_id
  FROM public.teacher_invites invite
  WHERE invite.email = v_email
    AND invite.accepted_at IS NULL
    AND invite.revoked_at IS NULL
  FOR UPDATE;

  IF v_invite_id IS NOT NULL THEN
    UPDATE public.teacher_invites invite
    SET institution_id = v_institution_id,
        department_id = p_department_id,
        full_name = v_name,
        section_ids = v_sections,
        invited_by = auth.uid()
    WHERE invite.id = v_invite_id;
  ELSE
    INSERT INTO public.teacher_invites (
      institution_id, department_id, email, full_name, section_ids, invited_by
    ) VALUES (
      v_institution_id, p_department_id, v_email, v_name, v_sections, auth.uid()
    )
    RETURNING id INTO v_invite_id;
  END IF;

  RETURN QUERY SELECT 'invited'::text, v_invite_id, NULL::uuid;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_invite_teacher(text, text, uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_invite_teacher(text, text, uuid, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_invite_teacher(text, text, uuid, uuid[]) TO authenticated;

-- Open invitations of the caller's institution.
CREATE OR REPLACE FUNCTION public.admin_teacher_invites()
RETURNS TABLE (
  id uuid,
  email text,
  full_name text,
  department_id uuid,
  department_name text,
  sections jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
BEGIN
  RETURN QUERY
  SELECT
    invite.id,
    invite.email,
    invite.full_name,
    invite.department_id,
    d.name,
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', cs.id,
          'label', c.name || ' · Section ' || cs.section_name || ' · ' || cs.semester
        ) ORDER BY c.name, cs.section_name)
      FROM public.course_sections cs
      INNER JOIN public.courses c ON c.id = cs.course_id
      WHERE cs.id = ANY (invite.section_ids)
    ), '[]'::jsonb),
    invite.created_at
  FROM public.teacher_invites invite
  LEFT JOIN public.departments d ON d.id = invite.department_id
  WHERE invite.institution_id = v_institution_id
    AND invite.accepted_at IS NULL
    AND invite.revoked_at IS NULL
  ORDER BY invite.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_teacher_invites() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_teacher_invites() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_teacher_invites() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_teacher_invite(p_invite_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
BEGIN
  UPDATE public.teacher_invites invite
  SET revoked_at = pg_catalog.now()
  WHERE invite.id = p_invite_id
    AND invite.institution_id = v_institution_id
    AND invite.accepted_at IS NULL
    AND invite.revoked_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found or already used' USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_teacher_invite(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_revoke_teacher_invite(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_teacher_invite(uuid) TO authenticated;

-- Raises unless p_teacher_id is a teacher of the given institution.
CREATE OR REPLACE FUNCTION private.require_institution_teacher(
  p_teacher_id uuid,
  p_institution_id uuid
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_teacher_id
      AND p.role = 'teacher'
      AND p.institution_id = p_institution_id
  ) THEN
    RAISE EXCEPTION 'Teacher not found' USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.require_institution_teacher(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.require_institution_teacher(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION private.require_institution_teacher(uuid, uuid) FROM authenticated;

-- Replace a teacher's sections with exactly p_section_ids.
CREATE OR REPLACE FUNCTION public.admin_set_teacher_sections(
  p_teacher_id uuid,
  p_section_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
  v_sections uuid[] := COALESCE(p_section_ids, ARRAY[]::uuid[]);
BEGIN
  PERFORM private.require_institution_teacher(p_teacher_id, v_institution_id);

  IF NOT private.sections_belong_to_institution(v_sections, v_institution_id) THEN
    RAISE EXCEPTION 'One or more sections are not part of your institution' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.teacher_assignments ta
  WHERE ta.teacher_id = p_teacher_id
    AND NOT (ta.course_section_id = ANY (v_sections));

  INSERT INTO public.teacher_assignments (teacher_id, course_section_id)
  SELECT p_teacher_id, wanted.id
  FROM pg_catalog.unnest(v_sections) AS wanted(id)
  ON CONFLICT ON CONSTRAINT uq_teacher_section DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_teacher_sections(uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_set_teacher_sections(uuid, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_set_teacher_sections(uuid, uuid[]) TO authenticated;

-- Deactivate or reactivate a teacher. An inactive teacher cannot open the
-- app (ProtectedRoute checks profiles.is_active).
CREATE OR REPLACE FUNCTION public.admin_set_teacher_active(
  p_teacher_id uuid,
  p_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
BEGIN
  PERFORM private.require_institution_teacher(p_teacher_id, v_institution_id);

  UPDATE public.profiles p
  SET is_active = COALESCE(p_active, true)
  WHERE p.id = p_teacher_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_teacher_active(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_set_teacher_active(uuid, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_set_teacher_active(uuid, boolean) TO authenticated;

-- ============================================================================
-- 5. Teacher feedback trends for administrators
-- ============================================================================
-- One row per teacher of the caller's institution (optionally one
-- department), alphabetical: this is a trends view, not a ranking.
--
-- Counted: feedback in the teacher's assigned sections that is NOT
-- restricted (is_sensitive = false). Concerns about teachers and serious
-- concerns are excluded everywhere here.
--
-- Below the threshold (5 analysed responses) the sentiment shares, top
-- issues and trend are NULL, so the page shows "not enough responses yet".
-- The trend compares the last 30 days with the 30 days before, and is only
-- given when both windows reach the threshold on their own.

CREATE OR REPLACE FUNCTION public.admin_teacher_performance(
  p_department_id uuid DEFAULT NULL
)
RETURNS TABLE (
  teacher_id uuid,
  full_name text,
  email text,
  is_active boolean,
  department_id uuid,
  department_name text,
  sections jsonb,
  response_count integer,
  analysed_count integer,
  min_responses integer,
  enough_responses boolean,
  positive_count integer,
  neutral_count integer,
  negative_count integer,
  top_issues jsonb,
  actions_total integer,
  actions_completed integer,
  trend text,
  last_feedback_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_institution_id uuid := private.require_admin_institution();
  v_min integer := private.teacher_performance_threshold();
BEGIN
  RETURN QUERY
  WITH teacher AS (
    SELECT p.id, p.full_name, p.email, p.is_active, p.department_id
    FROM public.profiles p
    WHERE p.role = 'teacher'
      AND p.institution_id = v_institution_id
      AND (p_department_id IS NULL OR p.department_id = p_department_id)
  ),
  teacher_feedback AS (
    SELECT DISTINCT
      t.id AS teacher_id,
      f.id AS feedback_id,
      f.submitted_at,
      fa.sentiment,
      fa.category
    FROM teacher t
    INNER JOIN public.teacher_assignments ta ON ta.teacher_id = t.id
    INNER JOIN public.feedback f ON f.course_section_id = ta.course_section_id
    LEFT JOIN public.feedback_analysis fa
      ON fa.feedback_id = f.id AND fa.status = 'completed'
    WHERE f.is_sensitive = false
      AND f.institution_id = v_institution_id
  ),
  counts AS (
    SELECT
      tf.teacher_id,
      pg_catalog.count(*)::integer AS responses,
      pg_catalog.count(tf.sentiment)::integer AS analysed,
      pg_catalog.count(*) FILTER (WHERE tf.sentiment = 'positive')::integer AS pos,
      pg_catalog.count(*) FILTER (WHERE tf.sentiment = 'neutral')::integer AS neu,
      pg_catalog.count(*) FILTER (WHERE tf.sentiment = 'negative')::integer AS neg,
      pg_catalog.max(tf.submitted_at) AS last_at,
      -- Recent window: last 30 days. Previous window: 30 to 60 days ago.
      pg_catalog.count(tf.sentiment) FILTER (
        WHERE tf.submitted_at > pg_catalog.now() - interval '30 days') AS r_n,
      pg_catalog.count(*) FILTER (
        WHERE tf.submitted_at > pg_catalog.now() - interval '30 days' AND tf.sentiment = 'positive') AS r_pos,
      pg_catalog.count(*) FILTER (
        WHERE tf.submitted_at > pg_catalog.now() - interval '30 days' AND tf.sentiment = 'negative') AS r_neg,
      pg_catalog.count(tf.sentiment) FILTER (
        WHERE tf.submitted_at <= pg_catalog.now() - interval '30 days'
          AND tf.submitted_at > pg_catalog.now() - interval '60 days') AS p_n,
      pg_catalog.count(*) FILTER (
        WHERE tf.submitted_at <= pg_catalog.now() - interval '30 days'
          AND tf.submitted_at > pg_catalog.now() - interval '60 days' AND tf.sentiment = 'positive') AS p_pos,
      pg_catalog.count(*) FILTER (
        WHERE tf.submitted_at <= pg_catalog.now() - interval '30 days'
          AND tf.submitted_at > pg_catalog.now() - interval '60 days' AND tf.sentiment = 'negative') AS p_neg
    FROM teacher_feedback tf
    GROUP BY tf.teacher_id
  ),
  issues AS (
    SELECT ranked.teacher_id,
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('category', ranked.category, 'count', ranked.n)
        ORDER BY ranked.n DESC, ranked.category) AS top
    FROM (
      SELECT tf.teacher_id, tf.category, pg_catalog.count(*)::integer AS n,
        pg_catalog.row_number() OVER (
          PARTITION BY tf.teacher_id
          ORDER BY pg_catalog.count(*) DESC, tf.category) AS rn
      FROM teacher_feedback tf
      WHERE tf.category IS NOT NULL
        AND tf.category NOT IN ('Positive experience', 'Suggestion for improvement')
        AND tf.sentiment IN ('negative', 'neutral')
      GROUP BY tf.teacher_id, tf.category
    ) ranked
    WHERE ranked.rn <= 3
    GROUP BY ranked.teacher_id
  ),
  teacher_actions AS (
    -- Actions on clusters that hold this teacher's section feedback, plus
    -- actions the teacher created.
    SELECT t.id AS teacher_id, a.id AS action_id, a.status
    FROM teacher t
    INNER JOIN public.actions a ON a.created_by = t.id
    UNION
    SELECT tf.teacher_id, a.id, a.status
    FROM teacher_feedback tf
    INNER JOIN public.cluster_feedback link ON link.feedback_id = tf.feedback_id
    INNER JOIN public.actions a ON a.cluster_id = link.cluster_id
  ),
  action_counts AS (
    SELECT ta.teacher_id,
      pg_catalog.count(*)::integer AS total,
      pg_catalog.count(*) FILTER (WHERE ta.status = 'completed')::integer AS done
    FROM teacher_actions ta
    GROUP BY ta.teacher_id
  )
  SELECT
    t.id,
    t.full_name,
    t.email,
    t.is_active,
    t.department_id,
    d.name,
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', cs.id,
          'label', c.name || ' · Section ' || cs.section_name || ' · ' || cs.semester
        ) ORDER BY c.name, cs.section_name)
      FROM public.teacher_assignments ta
      INNER JOIN public.course_sections cs ON cs.id = ta.course_section_id
      INNER JOIN public.courses c ON c.id = cs.course_id
      WHERE ta.teacher_id = t.id
    ), '[]'::jsonb),
    COALESCE(cnt.responses, 0),
    COALESCE(cnt.analysed, 0),
    v_min,
    COALESCE(cnt.analysed, 0) >= v_min,
    CASE WHEN COALESCE(cnt.analysed, 0) >= v_min THEN cnt.pos END,
    CASE WHEN COALESCE(cnt.analysed, 0) >= v_min THEN cnt.neu END,
    CASE WHEN COALESCE(cnt.analysed, 0) >= v_min THEN cnt.neg END,
    CASE WHEN COALESCE(cnt.analysed, 0) >= v_min THEN COALESCE(iss.top, '[]'::jsonb) END,
    COALESCE(ac.total, 0),
    COALESCE(ac.done, 0),
    CASE
      WHEN cnt.r_n IS NULL OR cnt.r_n < v_min OR cnt.p_n < v_min THEN NULL
      WHEN ((cnt.r_pos - cnt.r_neg)::numeric / cnt.r_n)
         - ((cnt.p_pos - cnt.p_neg)::numeric / cnt.p_n) > 0.1 THEN 'improving'
      WHEN ((cnt.r_pos - cnt.r_neg)::numeric / cnt.r_n)
         - ((cnt.p_pos - cnt.p_neg)::numeric / cnt.p_n) < -0.1 THEN 'declining'
      ELSE 'steady'
    END,
    cnt.last_at
  FROM teacher t
  LEFT JOIN public.departments d ON d.id = t.department_id
  LEFT JOIN counts cnt ON cnt.teacher_id = t.id
  LEFT JOIN issues iss ON iss.teacher_id = t.id
  LEFT JOIN action_counts ac ON ac.teacher_id = t.id
  ORDER BY t.full_name;
END;
$$;

COMMENT ON FUNCTION public.admin_teacher_performance(uuid) IS
  'Admin-only feedback trends per teacher in the caller''s institution. Excludes restricted feedback (is_sensitive). Sentiment counts, top issues and trend are NULL below 5 analysed responses. Alphabetical, not a ranking.';

REVOKE ALL ON FUNCTION public.admin_teacher_performance(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_teacher_performance(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_teacher_performance(uuid) TO authenticated;
