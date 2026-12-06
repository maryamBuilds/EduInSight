-- ============================================================================
-- EduInSight — DEMO DATA: Computer Science teachers and feedback
-- File: supabase/seed/demo_cs_teachers_seed.sql
-- ============================================================================
-- SYNTHETIC DEMONSTRATION DATA. Not real people, not real feedback.
-- Every account uses the @demo.eduinsight.test domain and every feedback
-- reference starts with DEMO-, so it is easy to recognise and remove
-- (see demo_cs_teachers_cleanup.sql).
--
-- Requires migration 022 (teacher invitations). Run once in the Supabase
-- SQL Editor. It adds, in the pilot institution's Computer Science
-- department:
--   * 12 teacher accounts (invited, then activated), each with sections
--     for Fall 2026
--   * 36 student accounts enrolled in those sections
--   * 150 feedback submissions in English, Urdu, Roman Urdu and mixed
--     text over the last 60 days, with completed analysis rows, grouped
--     into issue clusters. 7 of them are restricted (concerns about a
--     teacher and serious concerns): the database restricts them on insert,
--     so teachers never see them and they never count in teacher trends.
--   * 9 teaching actions in different states.
--
-- Demo sign-in (change or delete these accounts before any real use):
--   Teachers:  <name>@demo.eduinsight.test   password: EduDemo-Teacher-2026
--   Students:  student01..36@demo.eduinsight.test   password: EduDemo-Student-2026
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users WHERE email LIKE '%@demo.eduinsight.test') THEN
    RAISE EXCEPTION 'Demo CS teacher data is already loaded. Run demo_cs_teachers_cleanup.sql first to load it again.';
  END IF;
  IF to_regclass('public.teacher_invites') IS NULL THEN
    RAISE EXCEPTION 'Apply migration 022_teacher_accounts_and_performance.sql first.';
  END IF;
END $$;

-- Pilot institution (first created) and its Computer Science department.
CREATE TEMP TABLE demo_ctx ON COMMIT DROP AS
SELECT i.id AS institution_id, d.id AS department_id
FROM (SELECT id FROM public.institutions ORDER BY created_at, id LIMIT 1) i
JOIN public.departments d ON d.institution_id = i.id AND d.name = 'Computer Science';

DO $$
BEGIN
  IF (SELECT count(*) FROM demo_ctx) <> 1 THEN
    RAISE EXCEPTION 'Computer Science department not found in the pilot institution.';
  END IF;
END $$;

CREATE TEMP TABLE demo_teacher (key text PRIMARY KEY, full_name text, email text, user_id uuid DEFAULT gen_random_uuid()) ON COMMIT DROP;
INSERT INTO demo_teacher (key, full_name, email) VALUES
  ('ayesha', 'Dr. Ayesha Siddiqui', 'ayesha.siddiqui@demo.eduinsight.test'),
  ('bilal', 'Mr. Bilal Ahmed', 'bilal.ahmed@demo.eduinsight.test'),
  ('hira', 'Ms. Hira Khan', 'hira.khan@demo.eduinsight.test'),
  ('usman', 'Dr. Usman Tariq', 'usman.tariq@demo.eduinsight.test'),
  ('sana', 'Ms. Sana Javed', 'sana.javed@demo.eduinsight.test'),
  ('hamza', 'Mr. Hamza Qureshi', 'hamza.qureshi@demo.eduinsight.test'),
  ('farah', 'Dr. Farah Naz', 'farah.naz@demo.eduinsight.test'),
  ('ali', 'Mr. Ali Raza', 'ali.raza@demo.eduinsight.test'),
  ('zainab', 'Ms. Zainab Malik', 'zainab.malik@demo.eduinsight.test'),
  ('imran', 'Mr. Imran Shah', 'imran.shah@demo.eduinsight.test'),
  ('nadia', 'Dr. Nadia Hussain', 'nadia.hussain@demo.eduinsight.test'),
  ('kashif', 'Mr. Kashif Mehmood', 'kashif.mehmood@demo.eduinsight.test');

CREATE TEMP TABLE demo_section (key text PRIMARY KEY, teacher_key text, course_name text, typical_stage text, section_name text, course_id uuid, section_id uuid) ON COMMIT DROP;
INSERT INTO demo_section (key, teacher_key, course_name, typical_stage, section_name) VALUES
  ('ayesha_A', 'ayesha', 'Programming Fundamentals', 'Semester 1', 'A'),
  ('ayesha_B', 'ayesha', 'Programming Fundamentals', 'Semester 1', 'B'),
  ('bilal_A', 'bilal', 'Object-Oriented Programming', 'Semester 2', 'A'),
  ('hira_A', 'hira', 'Database Systems', 'Semester 2', 'A'),
  ('hira_B', 'hira', 'Database Systems', 'Semester 2', 'B'),
  ('usman_A', 'usman', 'Data Structures and Algorithms', 'Semester 3', 'A'),
  ('sana_A', 'sana', 'Discrete Structures', 'Semester 1', 'A'),
  ('hamza_A', 'hamza', 'Computer Networks', 'Semester 4', 'A'),
  ('farah_A', 'farah', 'Artificial Intelligence', 'Semester 3', 'A'),
  ('ali_A', 'ali', 'Operating Systems', 'Semester 5', 'A'),
  ('zainab_A', 'zainab', 'Software Engineering', 'Semester 5', 'A'),
  ('imran_A', 'imran', 'Theory of Automata', 'Semester 5', 'A'),
  ('nadia_A', 'nadia', 'Information Security', 'Semester 3', 'A'),
  ('kashif_A', 'kashif', 'Compiler Construction', 'Semester 6', 'A');

-- Courses: reuse the catalogue course, add it only if missing.
INSERT INTO public.courses (name, department_id, typical_stage, is_active)
SELECT DISTINCT ds.course_name, ctx.department_id, ds.typical_stage, true
FROM demo_section ds CROSS JOIN demo_ctx ctx
WHERE NOT EXISTS (
  SELECT 1 FROM public.courses c
  WHERE c.department_id = ctx.department_id AND c.name = ds.course_name
);

UPDATE demo_section ds
SET course_id = (
  SELECT c.id FROM public.courses c, demo_ctx ctx
  WHERE c.department_id = ctx.department_id AND c.name = ds.course_name
  ORDER BY c.created_at LIMIT 1
);

-- Sections for Fall 2026 (reused if they already exist).
INSERT INTO public.course_sections (course_id, section_name, semester)
SELECT ds.course_id, ds.section_name, 'Fall 2026'
FROM demo_section ds
WHERE NOT EXISTS (
  SELECT 1 FROM public.course_sections cs
  WHERE cs.course_id = ds.course_id AND cs.section_name = ds.section_name AND cs.semester = 'Fall 2026'
);

UPDATE demo_section ds
SET section_id = (
  SELECT cs.id FROM public.course_sections cs
  WHERE cs.course_id = ds.course_id AND cs.section_name = ds.section_name AND cs.semester = 'Fall 2026'
  ORDER BY cs.created_at LIMIT 1
);

-- Teacher invitations, then the accounts. The signup trigger (migration
-- 022) turns each invited email into a teacher with its sections.
INSERT INTO public.teacher_invites (institution_id, department_id, email, full_name, section_ids)
SELECT ctx.institution_id, ctx.department_id, dt.email, dt.full_name,
  (SELECT array_agg(ds.section_id) FROM demo_section ds WHERE ds.teacher_key = dt.key)
FROM demo_teacher dt CROSS JOIN demo_ctx ctx;

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
SELECT
  '00000000-0000-0000-0000-000000000000', dt.user_id, 'authenticated', 'authenticated', dt.email,
  extensions.crypt('EduDemo-Teacher-2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', dt.full_name, 'account_type', 'teacher_invite', 'demo_data', true),
  now(), now(), '', '', '', '', '', '', '', ''
FROM demo_teacher dt;

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
SELECT dt.user_id::text, dt.user_id,
  jsonb_build_object('sub', dt.user_id::text, 'email', dt.email, 'email_verified', true),
  'email', now(), now(), now()
FROM demo_teacher dt;

CREATE TEMP TABLE demo_student (n int PRIMARY KEY, full_name text, email text, user_id uuid DEFAULT gen_random_uuid()) ON COMMIT DROP;
INSERT INTO demo_student (n, full_name, email) VALUES
  (1, 'Ahmad Raza', 'student01@demo.eduinsight.test'),
  (2, 'Fatima Noor', 'student02@demo.eduinsight.test'),
  (3, 'Hassan Ali', 'student03@demo.eduinsight.test'),
  (4, 'Iqra Shahid', 'student04@demo.eduinsight.test'),
  (5, 'Muhammad Saad', 'student05@demo.eduinsight.test'),
  (6, 'Areeba Khan', 'student06@demo.eduinsight.test'),
  (7, 'Abdullah Tahir', 'student07@demo.eduinsight.test'),
  (8, 'Mahnoor Asif', 'student08@demo.eduinsight.test'),
  (9, 'Hamza Iqbal', 'student09@demo.eduinsight.test'),
  (10, 'Laiba Rehman', 'student10@demo.eduinsight.test'),
  (11, 'Usama Javed', 'student11@demo.eduinsight.test'),
  (12, 'Amna Farooq', 'student12@demo.eduinsight.test'),
  (13, 'Talha Nadeem', 'student13@demo.eduinsight.test'),
  (14, 'Rabia Anwar', 'student14@demo.eduinsight.test'),
  (15, 'Zain Abbas', 'student15@demo.eduinsight.test'),
  (16, 'Kinza Yousaf', 'student16@demo.eduinsight.test'),
  (17, 'Ali Hamza', 'student17@demo.eduinsight.test'),
  (18, 'Sidra Akram', 'student18@demo.eduinsight.test'),
  (19, 'Huzaifa Sheikh', 'student19@demo.eduinsight.test'),
  (20, 'Noor Fatima', 'student20@demo.eduinsight.test'),
  (21, 'Bilal Hussain', 'student21@demo.eduinsight.test'),
  (22, 'Hafsa Naveed', 'student22@demo.eduinsight.test'),
  (23, 'Daniyal Arif', 'student23@demo.eduinsight.test'),
  (24, 'Mehwish Saleem', 'student24@demo.eduinsight.test'),
  (25, 'Shahzaib Khalid', 'student25@demo.eduinsight.test'),
  (26, 'Eman Zahid', 'student26@demo.eduinsight.test'),
  (27, 'Faizan Mirza', 'student27@demo.eduinsight.test'),
  (28, 'Aleena Tariq', 'student28@demo.eduinsight.test'),
  (29, 'Haris Mehmood', 'student29@demo.eduinsight.test'),
  (30, 'Maham Butt', 'student30@demo.eduinsight.test'),
  (31, 'Waleed Akhtar', 'student31@demo.eduinsight.test'),
  (32, 'Anum Riaz', 'student32@demo.eduinsight.test'),
  (33, 'Saad Hashmi', 'student33@demo.eduinsight.test'),
  (34, 'Ayesha Naeem', 'student34@demo.eduinsight.test'),
  (35, 'Rehan Qadir', 'student35@demo.eduinsight.test'),
  (36, 'Zoha Imran', 'student36@demo.eduinsight.test');

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
SELECT
  '00000000-0000-0000-0000-000000000000', s.user_id, 'authenticated', 'authenticated', s.email,
  extensions.crypt('EduDemo-Student-2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', s.full_name, 'programme', 'BS Computer Science',
    'institution_id', ctx.institution_id, 'demo_data', true),
  now(), now(), '', '', '', '', '', '', '', ''
FROM demo_student s CROSS JOIN demo_ctx ctx;

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
SELECT s.user_id::text, s.user_id,
  jsonb_build_object('sub', s.user_id::text, 'email', s.email, 'email_verified', true),
  'email', now(), now(), now()
FROM demo_student s;

UPDATE public.profiles p
SET department_id = ctx.department_id, study_structure = 'semester'
FROM demo_student s CROSS JOIN demo_ctx ctx
WHERE p.id = s.user_id;

INSERT INTO public.course_enrolments (student_id, course_section_id)
SELECT s.user_id, ds.section_id
FROM (VALUES
  (2, 'ali_A'),
  (3, 'ali_A'),
  (4, 'ali_A'),
  (5, 'ali_A'),
  (7, 'ali_A'),
  (9, 'ali_A'),
  (10, 'ali_A'),
  (12, 'ali_A'),
  (14, 'ali_A'),
  (15, 'ali_A'),
  (21, 'ali_A'),
  (22, 'ali_A'),
  (24, 'ali_A'),
  (25, 'ali_A'),
  (30, 'ali_A'),
  (31, 'ali_A'),
  (32, 'ali_A'),
  (3, 'ayesha_A'),
  (4, 'ayesha_A'),
  (7, 'ayesha_A'),
  (10, 'ayesha_A'),
  (11, 'ayesha_A'),
  (14, 'ayesha_A'),
  (17, 'ayesha_A'),
  (21, 'ayesha_A'),
  (23, 'ayesha_A'),
  (27, 'ayesha_A'),
  (28, 'ayesha_A'),
  (29, 'ayesha_A'),
  (33, 'ayesha_A'),
  (35, 'ayesha_A'),
  (1, 'ayesha_B'),
  (4, 'ayesha_B'),
  (6, 'ayesha_B'),
  (8, 'ayesha_B'),
  (11, 'ayesha_B'),
  (12, 'ayesha_B'),
  (18, 'ayesha_B'),
  (19, 'ayesha_B'),
  (20, 'ayesha_B'),
  (21, 'ayesha_B'),
  (22, 'ayesha_B'),
  (26, 'ayesha_B'),
  (28, 'ayesha_B'),
  (30, 'ayesha_B'),
  (32, 'ayesha_B'),
  (7, 'bilal_A'),
  (11, 'bilal_A'),
  (12, 'bilal_A'),
  (19, 'bilal_A'),
  (20, 'bilal_A'),
  (23, 'bilal_A'),
  (24, 'bilal_A'),
  (25, 'bilal_A'),
  (26, 'bilal_A'),
  (27, 'bilal_A'),
  (30, 'bilal_A'),
  (33, 'bilal_A'),
  (35, 'bilal_A'),
  (36, 'bilal_A'),
  (1, 'farah_A'),
  (2, 'farah_A'),
  (6, 'farah_A'),
  (9, 'farah_A'),
  (10, 'farah_A'),
  (11, 'farah_A'),
  (13, 'farah_A'),
  (15, 'farah_A'),
  (16, 'farah_A'),
  (17, 'farah_A'),
  (18, 'farah_A'),
  (21, 'farah_A'),
  (23, 'farah_A'),
  (24, 'farah_A'),
  (25, 'farah_A'),
  (27, 'farah_A'),
  (29, 'farah_A'),
  (31, 'farah_A'),
  (32, 'farah_A'),
  (33, 'farah_A'),
  (35, 'farah_A'),
  (3, 'hamza_A'),
  (4, 'hamza_A'),
  (7, 'hamza_A'),
  (8, 'hamza_A'),
  (9, 'hamza_A'),
  (10, 'hamza_A'),
  (12, 'hamza_A'),
  (13, 'hamza_A'),
  (15, 'hamza_A'),
  (16, 'hamza_A'),
  (18, 'hamza_A'),
  (19, 'hamza_A'),
  (20, 'hamza_A'),
  (21, 'hamza_A'),
  (24, 'hamza_A'),
  (25, 'hamza_A'),
  (29, 'hamza_A'),
  (30, 'hamza_A'),
  (32, 'hamza_A'),
  (34, 'hamza_A'),
  (3, 'hira_A'),
  (5, 'hira_A'),
  (11, 'hira_A'),
  (12, 'hira_A'),
  (14, 'hira_A'),
  (16, 'hira_A'),
  (20, 'hira_A'),
  (22, 'hira_A'),
  (27, 'hira_A'),
  (31, 'hira_A'),
  (32, 'hira_A'),
  (33, 'hira_A'),
  (34, 'hira_A'),
  (35, 'hira_A'),
  (4, 'hira_B'),
  (5, 'hira_B'),
  (6, 'hira_B'),
  (7, 'hira_B'),
  (10, 'hira_B'),
  (13, 'hira_B'),
  (14, 'hira_B'),
  (16, 'hira_B'),
  (17, 'hira_B'),
  (18, 'hira_B'),
  (19, 'hira_B'),
  (23, 'hira_B'),
  (26, 'hira_B'),
  (29, 'hira_B'),
  (36, 'hira_B'),
  (3, 'imran_A'),
  (5, 'imran_A'),
  (6, 'imran_A'),
  (8, 'imran_A'),
  (10, 'imran_A'),
  (13, 'imran_A'),
  (14, 'imran_A'),
  (15, 'imran_A'),
  (16, 'imran_A'),
  (19, 'imran_A'),
  (22, 'imran_A'),
  (26, 'imran_A'),
  (30, 'imran_A'),
  (35, 'imran_A'),
  (36, 'imran_A'),
  (2, 'kashif_A'),
  (3, 'kashif_A'),
  (4, 'kashif_A'),
  (5, 'kashif_A'),
  (6, 'kashif_A'),
  (8, 'kashif_A'),
  (9, 'kashif_A'),
  (13, 'kashif_A'),
  (18, 'kashif_A'),
  (23, 'kashif_A'),
  (27, 'kashif_A'),
  (31, 'kashif_A'),
  (33, 'kashif_A'),
  (34, 'kashif_A'),
  (35, 'kashif_A'),
  (1, 'nadia_A'),
  (2, 'nadia_A'),
  (3, 'nadia_A'),
  (4, 'nadia_A'),
  (11, 'nadia_A'),
  (12, 'nadia_A'),
  (13, 'nadia_A'),
  (17, 'nadia_A'),
  (18, 'nadia_A'),
  (22, 'nadia_A'),
  (23, 'nadia_A'),
  (24, 'nadia_A'),
  (25, 'nadia_A'),
  (27, 'nadia_A'),
  (34, 'nadia_A'),
  (2, 'sana_A'),
  (5, 'sana_A'),
  (8, 'sana_A'),
  (9, 'sana_A'),
  (10, 'sana_A'),
  (11, 'sana_A'),
  (13, 'sana_A'),
  (14, 'sana_A'),
  (17, 'sana_A'),
  (19, 'sana_A'),
  (20, 'sana_A'),
  (26, 'sana_A'),
  (27, 'sana_A'),
  (28, 'sana_A'),
  (31, 'sana_A'),
  (36, 'sana_A'),
  (1, 'usman_A'),
  (5, 'usman_A'),
  (6, 'usman_A'),
  (8, 'usman_A'),
  (20, 'usman_A'),
  (23, 'usman_A'),
  (28, 'usman_A'),
  (29, 'usman_A'),
  (30, 'usman_A'),
  (1, 'zainab_A'),
  (6, 'zainab_A'),
  (7, 'zainab_A'),
  (8, 'zainab_A'),
  (15, 'zainab_A'),
  (16, 'zainab_A'),
  (17, 'zainab_A'),
  (24, 'zainab_A'),
  (26, 'zainab_A'),
  (28, 'zainab_A'),
  (32, 'zainab_A'),
  (33, 'zainab_A'),
  (34, 'zainab_A'),
  (35, 'zainab_A'),
  (36, 'zainab_A')
) AS e(n, section_key)
JOIN demo_student s ON s.n = e.n
JOIN demo_section ds ON ds.key = e.section_key;

CREATE TEMP TABLE demo_feedback (
  ref text PRIMARY KEY, section_key text, student_n int, stage text, area text, service text,
  types text[], topic text, original_text text, lang text, anon boolean, days_ago numeric,
  sentiment text, category text, summary text, priority text, feedback_id uuid DEFAULT gen_random_uuid()
) ON COMMIT DROP;
INSERT INTO demo_feedback (ref, section_key, student_n, stage, area, service, types, topic, original_text, lang, anon, days_ago, sentiment, category, summary, priority) VALUES
  ('DEMO-0001', 'ayesha_A', 7, 'Semester 1', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'arrays', 'arrays bohat tez parhaya ja raha hai, notes likhne ka bhi time nahi milta.', 'roman_ur', true, 45.924, 'negative', 'Teaching pace or explanation', 'arrays is taught too fast; no time even to take notes.', 'medium'),
  ('DEMO-0002', 'ayesha_B', 12, 'Semester 1', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'loops', 'It would help to have a short recap of the previous lecture at the start of each class.', 'en', true, 14.682, 'neutral', 'Suggestion for improvement', 'Suggests a short recap of the previous lecture at the start of class.', 'low'),
  ('DEMO-0003', 'ayesha_A', 35, 'Semester 1', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'pointers', 'pointers کا لیکچر بہت تیز ہے، سوال پوچھنے کا وقت نہیں ملتا۔', 'ur', true, 43.448, 'negative', 'Teaching pace or explanation', 'pointers lecture is very fast; no time to ask questions.', 'medium'),
  ('DEMO-0004', 'ayesha_B', 18, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'arrays', 'arrays کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 0.64, 'positive', 'Positive experience', 'The arrays lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0005', 'ayesha_A', 35, 'Semester 1', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'arrays', 'The lectures on arrays move too fast. We cover three topics in one class and there is no time to ask questions.', 'en', true, 54.34, 'negative', 'Teaching pace or explanation', 'Lectures on arrays are too fast with no time for questions.', 'medium'),
  ('DEMO-0006', 'ayesha_B', 4, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'loops', 'اس کورس کے نوٹس اور سلائیڈز بہت اچھی ہیں، شکریہ۔', 'ur', true, 16.517, 'positive', 'Positive experience', 'The course notes and slides are very good.', 'low'),
  ('DEMO-0007', 'ayesha_A', 27, 'Semester 1', 'Course content or organisation', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'arrays', 'Lab tasks don''t match what is taught in lectures. We do arrays in lab before it is covered in class.', 'en', true, 38.853, 'negative', 'Course content or organisation', 'Lab tasks are out of sync with lectures; arrays done in lab before class.', 'medium'),
  ('DEMO-0008', 'ayesha_B', 18, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'pointers', 'pointers wala topic bohat acha samjhaya, examples se sab clear ho gaya. Shukriya!', 'roman_ur', true, 16.338, 'positive', 'Positive experience', 'Topic pointers was explained very well; examples made everything clear.', 'low'),
  ('DEMO-0009', 'ayesha_A', 23, 'Semester 1', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'pointers', 'Pace thora slow kar dein please, pointers ke concepts abhi clear nahi hue aur next topic start ho gaya.', 'mixed', true, 50.167, 'negative', 'Teaching pace or explanation', 'Student asks for slower pace; pointers concepts not clear before moving on.', 'medium'),
  ('DEMO-0010', 'ayesha_B', 11, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'loops', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', true, 17.261, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0011', 'ayesha_A', 3, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'functions', 'functions کا تصور سمجھ نہیں آیا، مزید مثالیں دی جائیں۔', 'ur', true, 31.388, 'negative', 'Difficulty understanding a concept', 'functions concept not understood; more examples requested.', 'medium'),
  ('DEMO-0012', 'ayesha_B', 12, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'arrays', 'Really enjoyed this week''s lab on arrays. The step-by-step handout was very helpful.', 'en', false, 7.204, 'positive', 'Positive experience', 'Student found the arrays lab and step-by-step handout very helpful.', 'low'),
  ('DEMO-0013', 'ayesha_A', 27, 'Semester 1', 'Difficulty applying knowledge', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'arrays', 'Theory is clear but I can''t apply arrays when writing actual code. More practice problems would help.', 'en', true, 48.003, 'negative', 'Difficulty applying knowledge', 'Student understands theory but cannot apply arrays in code; wants practice problems.', 'medium'),
  ('DEMO-0014', 'ayesha_B', 18, 'Semester 1', 'Assignment instructions', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'arrays', 'Assignment 2 instructions were unclear. Half the class submitted the wrong format.', 'en', true, 13.686, 'negative', 'Assignment instructions', 'Assignment 2 instructions unclear; many submitted the wrong format.', 'medium'),
  ('DEMO-0015', 'ayesha_A', 3, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'functions', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 53.871, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0016', 'ayesha_B', 28, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'arrays', 'Most of the course is fine but arrays needs more worked examples.', 'en', true, 9.921, 'neutral', 'Difficulty understanding a concept', 'Course is mostly fine but arrays needs more worked examples.', 'low'),
  ('DEMO-0017', 'ayesha_A', 23, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'loops', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', true, 47.397, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0018', 'ayesha_B', 1, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'pointers', 'Really enjoyed this week''s lab on pointers. The step-by-step handout was very helpful.', 'en', true, 28.918, 'positive', 'Positive experience', 'Student found the pointers lab and step-by-step handout very helpful.', 'low'),
  ('DEMO-0019', 'ayesha_A', 27, 'Semester 1', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'functions', 'The lectures on functions move too fast. We cover three topics in one class and there is no time to ask questions.', 'en', true, 40.913, 'negative', 'Teaching pace or explanation', 'Lectures on functions are too fast with no time for questions.', 'medium'),
  ('DEMO-0020', 'ayesha_B', 22, 'Semester 1', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'functions', 'Course acha hai, bas agar functions pe ek mini project ho jaye to aur maza aaye ga.', 'mixed', true, 12.336, 'positive', 'Suggestion for improvement', 'Course is good; suggests a mini project on functions.', 'low'),
  ('DEMO-0021', 'bilal_A', 26, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'constructors', 'Assignment feedback detailed thi, mujhe pata chal gaya meri mistakes kahan thin. Great job.', 'mixed', true, 34.506, 'positive', 'Positive experience', 'Detailed assignment feedback showed the student their mistakes.', 'low'),
  ('DEMO-0022', 'bilal_A', 20, 'Semester 2', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'inheritance', 'Most of the course is fine but inheritance needs more worked examples.', 'en', true, 11.81, 'neutral', 'Difficulty understanding a concept', 'Course is mostly fine but inheritance needs more worked examples.', 'low'),
  ('DEMO-0023', 'bilal_A', 26, 'Semester 2', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'inheritance', 'Slides are read out without explanation, so inheritance is hard to follow.', 'en', true, 42.701, 'negative', 'Teaching pace or explanation', 'Slides are read without explanation; inheritance is hard to follow.', 'medium'),
  ('DEMO-0024', 'bilal_A', 26, 'Semester 2', 'Difficulty applying knowledge', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'constructors', 'Class mein samajh aata hai lekin jab khud constructors implement karte hain to stuck ho jaate hain.', 'mixed', false, 25.185, 'negative', 'Difficulty applying knowledge', 'Students understand in class but get stuck implementing constructors themselves.', 'medium'),
  ('DEMO-0025', 'bilal_A', 7, 'Semester 2', 'Learning materials and resources', 'Courses and Teaching', ARRAY['Request for support']::text[], 'polymorphism', 'Reference book ka koi soft copy available ho to share kar dein, library mein sirf 2 copies hain.', 'mixed', false, 39.89, 'neutral', 'Learning materials and resources', 'Student requests a soft copy of the reference book; library has only two copies.', 'low'),
  ('DEMO-0026', 'bilal_A', 23, 'Semester 2', 'Assignment instructions', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'constructors', 'Assignment ka deadline aur submission format clear nahi tha, LMS pe bhi kuch nahi likha.', 'roman_ur', false, 19.856, 'negative', 'Assignment instructions', 'Assignment deadline and submission format were unclear and missing from the LMS.', 'medium'),
  ('DEMO-0027', 'bilal_A', 23, 'Semester 2', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'polymorphism', 'Lecture mein examples kam hain, sirf theory hoti hai. polymorphism samajh nahi aa raha.', 'roman_ur', true, 37.51, 'negative', 'Teaching pace or explanation', 'Lectures have few examples, only theory; polymorphism is not understood.', 'medium'),
  ('DEMO-0028', 'bilal_A', 19, 'Semester 2', 'Course content or organisation', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'polymorphism', 'Lab tasks don''t match what is taught in lectures. We do polymorphism in lab before it is covered in class.', 'en', true, 13.54, 'negative', 'Course content or organisation', 'Lab tasks are out of sync with lectures; polymorphism done in lab before class.', 'medium'),
  ('DEMO-0029', 'bilal_A', 36, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'polymorphism', 'The way polymorphism was explained with live coding examples made it finally click for me. Please keep doing this.', 'en', false, 42.495, 'positive', 'Positive experience', 'Live coding examples made polymorphism easy to understand; student asks to continue.', 'low'),
  ('DEMO-0030', 'bilal_A', 20, 'Semester 2', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'inheritance', 'inheritance bohat tez parhaya ja raha hai, notes likhne ka bhi time nahi milta.', 'roman_ur', true, 15.412, 'negative', 'Teaching pace or explanation', 'inheritance is taught too fast; no time even to take notes.', 'medium'),
  ('DEMO-0031', 'bilal_A', 7, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'inheritance', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 51.468, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0032', 'bilal_A', 24, 'Semester 2', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'polymorphism', 'The lectures on polymorphism move too fast. We cover three topics in one class and there is no time to ask questions.', 'en', true, 24.72, 'negative', 'Teaching pace or explanation', 'Lectures on polymorphism are too fast with no time for questions.', 'medium'),
  ('DEMO-0033', 'bilal_A', 11, 'Semester 2', 'Grading clarity', 'Assessments and Examinations', ARRAY['Problem or complaint']::text[], 'inheritance', 'We didn''t get a rubric for the mid-term project, so nobody knows how marks were given.', 'en', true, 58.19, 'negative', 'Grading clarity', 'No rubric for the mid-term project; marking criteria unclear.', 'medium'),
  ('DEMO-0034', 'bilal_A', 20, 'Semester 2', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'inheritance', 'Lecture mein examples kam hain, sirf theory hoti hai. inheritance samajh nahi aa raha.', 'roman_ur', true, 11.593, 'negative', 'Teaching pace or explanation', 'Lectures have few examples, only theory; inheritance is not understood.', 'medium'),
  ('DEMO-0035', 'hira_A', 33, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'normalization', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 38.996, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0036', 'hira_B', 26, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL joins', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', false, 24.648, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0037', 'hira_A', 16, 'Semester 2', 'Grading clarity', 'Assessments and Examinations', ARRAY['Problem or complaint']::text[], 'normalization', 'We didn''t get a rubric for the mid-term project, so nobody knows how marks were given.', 'en', true, 52.741, 'negative', 'Grading clarity', 'No rubric for the mid-term project; marking criteria unclear.', 'medium'),
  ('DEMO-0038', 'hira_B', 26, 'Semester 2', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'transactions', 'Agar har topic ke baad ek chota sa quiz ho to revision behtar ho jaye gi.', 'roman_ur', true, 5.172, 'neutral', 'Suggestion for improvement', 'Suggests a short quiz after every topic to improve revision.', 'low'),
  ('DEMO-0039', 'hira_A', 11, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'transactions', 'Office hours were very useful. I got my doubts about transactions cleared in ten minutes.', 'en', true, 41.488, 'positive', 'Positive experience', 'Office hours helped clear doubts about transactions quickly.', 'low'),
  ('DEMO-0040', 'hira_B', 5, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL joins', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', false, 7.572, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0041', 'hira_A', 32, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL joins', 'Lab sessions bohat helpful hain, especially jab SQL joins ko practically implement karwaya.', 'mixed', true, 51.345, 'positive', 'Positive experience', 'Lab sessions are very helpful, especially the practical implementation of SQL joins.', 'low'),
  ('DEMO-0042', 'hira_B', 7, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'transactions', 'اس کورس کے نوٹس اور سلائیڈز بہت اچھی ہیں، شکریہ۔', 'ur', false, 14.02, 'positive', 'Positive experience', 'The course notes and slides are very good.', 'low'),
  ('DEMO-0043', 'hira_A', 5, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL joins', 'Lab sessions bohat helpful hain, especially jab SQL joins ko practically implement karwaya.', 'mixed', true, 50.139, 'positive', 'Positive experience', 'Lab sessions are very helpful, especially the practical implementation of SQL joins.', 'low'),
  ('DEMO-0044', 'hira_B', 7, 'Semester 2', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'transactions', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', true, 28.3, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0045', 'hira_A', 32, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'transactions', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', false, 43.113, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0046', 'hira_B', 7, 'Semester 2', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'SQL joins', 'Course acha hai, bas agar SQL joins pe ek mini project ho jaye to aur maza aaye ga.', 'mixed', false, 11.987, 'positive', 'Suggestion for improvement', 'Course is good; suggests a mini project on SQL joins.', 'low'),
  ('DEMO-0047', 'hira_A', 20, 'Semester 2', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'transactions', 'ہر لیکچر کی ریکارڈنگ ایل ایم ایس پر ڈال دی جائے تو بہت فائدہ ہوگا۔', 'ur', true, 56.753, 'neutral', 'Suggestion for improvement', 'Suggests uploading lecture recordings to the LMS.', 'low'),
  ('DEMO-0048', 'hira_B', 14, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'normalization', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 13.088, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0049', 'hira_A', 11, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL joins', 'SQL joins کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 54.398, 'positive', 'Positive experience', 'The SQL joins lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0050', 'hira_B', 26, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'transactions', 'Quizzes are returned quickly with comments, so I know exactly what to improve.', 'en', true, 8.143, 'positive', 'Positive experience', 'Quick quiz feedback with comments helps the student improve.', 'low'),
  ('DEMO-0051', 'hira_A', 3, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL joins', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 39.217, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0052', 'hira_B', 26, 'Semester 2', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'transactions', 'Really enjoyed this week''s lab on transactions. The step-by-step handout was very helpful.', 'en', false, 9.881, 'positive', 'Positive experience', 'Student found the transactions lab and step-by-step handout very helpful.', 'low'),
  ('DEMO-0053', 'usman_A', 28, 'Semester 3', 'Grading clarity', 'Assessments and Examinations', ARRAY['Problem or complaint']::text[], 'recursion', 'Quiz ke marks kis basis pe diye gaye, ye clear nahi hai. Rubric share kar dein.', 'roman_ur', true, 56.439, 'negative', 'Grading clarity', 'Basis for quiz marks is unclear; students request a rubric.', 'medium'),
  ('DEMO-0054', 'usman_A', 30, 'Semester 3', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'binary trees', 'The lectures on binary trees move too fast. We cover three topics in one class and there is no time to ask questions.', 'en', true, 9.918, 'negative', 'Teaching pace or explanation', 'Lectures on binary trees are too fast with no time for questions.', 'medium'),
  ('DEMO-0055', 'usman_A', 29, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'graphs', 'ہر لیکچر کی ریکارڈنگ ایل ایم ایس پر ڈال دی جائے تو بہت فائدہ ہوگا۔', 'ur', true, 34.657, 'neutral', 'Suggestion for improvement', 'Suggests uploading lecture recordings to the LMS.', 'low'),
  ('DEMO-0056', 'usman_A', 23, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'binary trees', 'Really enjoyed this week''s lab on binary trees. The step-by-step handout was very helpful.', 'en', true, 1.569, 'positive', 'Positive experience', 'Student found the binary trees lab and step-by-step handout very helpful.', 'low'),
  ('DEMO-0057', 'usman_A', 30, 'Semester 3', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'linked lists', 'Most of the course is fine but linked lists needs more worked examples.', 'en', true, 36.858, 'neutral', 'Difficulty understanding a concept', 'Course is mostly fine but linked lists needs more worked examples.', 'low'),
  ('DEMO-0058', 'usman_A', 23, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'recursion', 'Really enjoyed this week''s lab on recursion. The step-by-step handout was very helpful.', 'en', false, 15.86, 'positive', 'Positive experience', 'Student found the recursion lab and step-by-step handout very helpful.', 'low'),
  ('DEMO-0059', 'usman_A', 20, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'recursion', 'Assignment feedback detailed thi, mujhe pata chal gaya meri mistakes kahan thin. Great job.', 'mixed', true, 57.406, 'positive', 'Positive experience', 'Detailed assignment feedback showed the student their mistakes.', 'low'),
  ('DEMO-0060', 'usman_A', 1, 'Semester 3', 'Learning materials and resources', 'Courses and Teaching', ARRAY['Request for support']::text[], 'linked lists', 'Reference book ka koi soft copy available ho to share kar dein, library mein sirf 2 copies hain.', 'mixed', true, 12.386, 'neutral', 'Learning materials and resources', 'Student requests a soft copy of the reference book; library has only two copies.', 'low'),
  ('DEMO-0061', 'usman_A', 29, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'recursion', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 42.747, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0062', 'usman_A', 20, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'graphs', 'Lab sessions bohat helpful hain, especially jab graphs ko practically implement karwaya.', 'mixed', true, 10.226, 'positive', 'Positive experience', 'Lab sessions are very helpful, especially the practical implementation of graphs.', 'low'),
  ('DEMO-0063', 'usman_A', 6, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'graphs', 'Assignment feedback detailed thi, mujhe pata chal gaya meri mistakes kahan thin. Great job.', 'mixed', true, 40.157, 'positive', 'Positive experience', 'Detailed assignment feedback showed the student their mistakes.', 'low'),
  ('DEMO-0064', 'usman_A', 8, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'graphs', 'Course acha hai, bas agar graphs pe ek mini project ho jaye to aur maza aaye ga.', 'mixed', true, 23.555, 'positive', 'Suggestion for improvement', 'Course is good; suggests a mini project on graphs.', 'low'),
  ('DEMO-0065', 'usman_A', 28, 'Semester 3', 'Difficulty applying knowledge', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'linked lists', 'Class mein samajh aata hai lekin jab khud linked lists implement karte hain to stuck ho jaate hain.', 'mixed', false, 45.344, 'negative', 'Difficulty applying knowledge', 'Students understand in class but get stuck implementing linked lists themselves.', 'medium'),
  ('DEMO-0066', 'usman_A', 29, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'binary trees', 'Please share past papers or practice questions for binary trees before the final exam.', 'en', true, 21.188, 'neutral', 'Suggestion for improvement', 'Requests past papers or practice questions for binary trees before the final.', 'low'),
  ('DEMO-0067', 'usman_A', 23, 'Semester 3', 'Difficulty applying knowledge', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'binary trees', 'Theory is clear but I can''t apply binary trees when writing actual code. More practice problems would help.', 'en', true, 54.885, 'negative', 'Difficulty applying knowledge', 'Student understands theory but cannot apply binary trees in code; wants practice problems.', 'medium'),
  ('DEMO-0068', 'sana_A', 27, 'Semester 1', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'sets and relations', 'ہر لیکچر کی ریکارڈنگ ایل ایم ایس پر ڈال دی جائے تو بہت فائدہ ہوگا۔', 'ur', true, 33.186, 'neutral', 'Suggestion for improvement', 'Suggests uploading lecture recordings to the LMS.', 'low'),
  ('DEMO-0069', 'sana_A', 28, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'proof by induction', 'I still don''t understand proof by induction. Could we get one extra session or a recorded explanation?', 'en', true, 26.877, 'negative', 'Difficulty understanding a concept', 'Student does not understand proof by induction; asks for an extra or recorded session.', 'medium'),
  ('DEMO-0070', 'sana_A', 36, 'Semester 1', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'graph theory', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', true, 45.744, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0071', 'sana_A', 13, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'sets and relations', 'sets and relations کا تصور سمجھ نہیں آیا، مزید مثالیں دی جائیں۔', 'ur', true, 19.837, 'negative', 'Difficulty understanding a concept', 'sets and relations concept not understood; more examples requested.', 'medium'),
  ('DEMO-0072', 'sana_A', 5, 'Semester 1', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'graph theory', 'graph theory کا لیکچر بہت تیز ہے، سوال پوچھنے کا وقت نہیں ملتا۔', 'ur', false, 46.437, 'negative', 'Teaching pace or explanation', 'graph theory lecture is very fast; no time to ask questions.', 'medium'),
  ('DEMO-0073', 'sana_A', 10, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'proof by induction', 'proof by induction wala topic bohat acha samjhaya, examples se sab clear ho gaya. Shukriya!', 'roman_ur', true, 25.164, 'positive', 'Positive experience', 'Topic proof by induction was explained very well; examples made everything clear.', 'low'),
  ('DEMO-0074', 'sana_A', 11, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'proof by induction', 'proof by induction کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 46.129, 'positive', 'Positive experience', 'The proof by induction lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0075', 'sana_A', 2, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'graph theory', 'Most of the course is fine but graph theory needs more worked examples.', 'en', true, 21.914, 'neutral', 'Difficulty understanding a concept', 'Course is mostly fine but graph theory needs more worked examples.', 'low'),
  ('DEMO-0076', 'sana_A', 28, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'graph theory', 'graph theory کا تصور سمجھ نہیں آیا، مزید مثالیں دی جائیں۔', 'ur', true, 45.408, 'negative', 'Difficulty understanding a concept', 'graph theory concept not understood; more examples requested.', 'medium'),
  ('DEMO-0077', 'sana_A', 9, 'Semester 1', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'proof by induction', 'Most of the course is fine but proof by induction needs more worked examples.', 'en', true, 9.748, 'neutral', 'Difficulty understanding a concept', 'Course is mostly fine but proof by induction needs more worked examples.', 'low'),
  ('DEMO-0078', 'sana_A', 11, 'Semester 1', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'proof by induction', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', true, 54.627, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0079', 'sana_A', 13, 'Semester 1', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'sets and relations', 'Assignment feedback detailed thi, mujhe pata chal gaya meri mistakes kahan thin. Great job.', 'mixed', false, 25.269, 'positive', 'Positive experience', 'Detailed assignment feedback showed the student their mistakes.', 'low'),
  ('DEMO-0080', 'hamza_A', 19, 'Semester 4', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'subnetting', 'subnetting کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 35.779, 'positive', 'Positive experience', 'The subnetting lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0081', 'hamza_A', 19, 'Semester 4', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'the TCP handshake', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 28.768, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0082', 'hamza_A', 12, 'Semester 4', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'subnetting', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', true, 58.116, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0083', 'hamza_A', 34, 'Semester 4', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'routing', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 3.802, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0084', 'hamza_A', 21, 'Semester 4', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'subnetting', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 34.224, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0085', 'hamza_A', 16, 'Semester 4', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'the TCP handshake', 'ہر لیکچر کی ریکارڈنگ ایل ایم ایس پر ڈال دی جائے تو بہت فائدہ ہوگا۔', 'ur', true, 28.173, 'neutral', 'Suggestion for improvement', 'Suggests uploading lecture recordings to the LMS.', 'low'),
  ('DEMO-0086', 'hamza_A', 25, 'Semester 4', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'the TCP handshake', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', false, 42.152, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0087', 'hamza_A', 24, 'Semester 4', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'the TCP handshake', 'Office hours were very useful. I got my doubts about the TCP handshake cleared in ten minutes.', 'en', true, 3.563, 'positive', 'Positive experience', 'Office hours helped clear doubts about the TCP handshake quickly.', 'low'),
  ('DEMO-0088', 'hamza_A', 30, 'Semester 4', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'routing', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 48.725, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0089', 'hamza_A', 29, 'Semester 4', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'routing', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', false, 7.763, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0090', 'hamza_A', 4, 'Semester 4', 'Course content or organisation', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'routing', 'Lab tasks don''t match what is taught in lectures. We do routing in lab before it is covered in class.', 'en', true, 57.499, 'negative', 'Course content or organisation', 'Lab tasks are out of sync with lectures; routing done in lab before class.', 'medium'),
  ('DEMO-0091', 'hamza_A', 25, 'Semester 4', 'Course content or organisation', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'routing', 'Course outline mein jo topics likhe the unka order change ho gaya hai, updated outline share kar dein.', 'roman_ur', true, 26.793, 'neutral', 'Course content or organisation', 'Topic order changed from the outline; students ask for an updated outline.', 'low'),
  ('DEMO-0092', 'farah_A', 23, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'A* search', 'The way A* search was explained with live coding examples made it finally click for me. Please keep doing this.', 'en', true, 35.287, 'positive', 'Positive experience', 'Live coding examples made A* search easy to understand; student asks to continue.', 'low'),
  ('DEMO-0093', 'farah_A', 6, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'Bayesian networks', 'The way Bayesian networks was explained with live coding examples made it finally click for me. Please keep doing this.', 'en', false, 15.741, 'positive', 'Positive experience', 'Live coding examples made Bayesian networks easy to understand; student asks to continue.', 'low'),
  ('DEMO-0094', 'farah_A', 10, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'Bayesian networks', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', true, 45.583, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0095', 'farah_A', 15, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'Bayesian networks', 'Bayesian networks کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 13.917, 'positive', 'Positive experience', 'The Bayesian networks lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0096', 'farah_A', 33, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'A* search', 'ہر لیکچر کی ریکارڈنگ ایل ایم ایس پر ڈال دی جائے تو بہت فائدہ ہوگا۔', 'ur', true, 45.394, 'neutral', 'Suggestion for improvement', 'Suggests uploading lecture recordings to the LMS.', 'low'),
  ('DEMO-0097', 'farah_A', 23, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'Bayesian networks', 'Bayesian networks کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 5.875, 'positive', 'Positive experience', 'The Bayesian networks lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0098', 'farah_A', 25, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'Bayesian networks', 'It would help to have a short recap of the previous lecture at the start of each class.', 'en', false, 31.458, 'neutral', 'Suggestion for improvement', 'Suggests a short recap of the previous lecture at the start of class.', 'low'),
  ('DEMO-0099', 'farah_A', 32, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'Bayesian networks', 'ہر لیکچر کی ریکارڈنگ ایل ایم ایس پر ڈال دی جائے تو بہت فائدہ ہوگا۔', 'ur', true, 8.898, 'neutral', 'Suggestion for improvement', 'Suggests uploading lecture recordings to the LMS.', 'low'),
  ('DEMO-0100', 'farah_A', 32, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'A* search', 'اس کورس کے نوٹس اور سلائیڈز بہت اچھی ہیں، شکریہ۔', 'ur', true, 47.862, 'positive', 'Positive experience', 'The course notes and slides are very good.', 'low'),
  ('DEMO-0101', 'farah_A', 23, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'minimax', 'Quizzes are returned quickly with comments, so I know exactly what to improve.', 'en', false, 6.679, 'positive', 'Positive experience', 'Quick quiz feedback with comments helps the student improve.', 'low'),
  ('DEMO-0102', 'farah_A', 13, 'Semester 3', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'A* search', 'It would help to have a short recap of the previous lecture at the start of each class.', 'en', true, 53.449, 'neutral', 'Suggestion for improvement', 'Suggests a short recap of the previous lecture at the start of class.', 'low'),
  ('DEMO-0103', 'farah_A', 6, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'minimax', 'minimax wala topic bohat acha samjhaya, examples se sab clear ho gaya. Shukriya!', 'roman_ur', true, 21.925, 'positive', 'Positive experience', 'Topic minimax was explained very well; examples made everything clear.', 'low'),
  ('DEMO-0104', 'farah_A', 31, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'Bayesian networks', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 57.228, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0105', 'ali_A', 3, 'Semester 5', 'Learning materials and resources', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'paging', 'Slides LMS pe late upload hoti hain, quiz se pehle revise nahi kar paate.', 'roman_ur', false, 43.527, 'negative', 'Learning materials and resources', 'Slides are uploaded late, so students cannot revise before quizzes.', 'medium'),
  ('DEMO-0106', 'ali_A', 15, 'Semester 5', 'Learning materials and resources', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'process scheduling', 'Slides LMS pe late upload hoti hain, quiz se pehle revise nahi kar paate.', 'roman_ur', true, 26.211, 'negative', 'Learning materials and resources', 'Slides are uploaded late, so students cannot revise before quizzes.', 'medium'),
  ('DEMO-0107', 'ali_A', 3, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'deadlocks', 'The way deadlocks was explained with live coding examples made it finally click for me. Please keep doing this.', 'en', true, 49.252, 'positive', 'Positive experience', 'Live coding examples made deadlocks easy to understand; student asks to continue.', 'low'),
  ('DEMO-0108', 'ali_A', 32, 'Semester 5', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'paging', 'Pace thora slow kar dein please, paging ke concepts abhi clear nahi hue aur next topic start ho gaya.', 'mixed', true, 7.891, 'negative', 'Teaching pace or explanation', 'Student asks for slower pace; paging concepts not clear before moving on.', 'medium'),
  ('DEMO-0109', 'ali_A', 24, 'Semester 5', 'Learning materials and resources', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'paging', 'Lecture slides for paging are not uploaded on the LMS, so we can''t revise.', 'en', true, 37.664, 'negative', 'Learning materials and resources', 'Slides for paging are not on the LMS, so students cannot revise.', 'medium'),
  ('DEMO-0110', 'ali_A', 4, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'paging', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 7.405, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0111', 'ali_A', 10, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'paging', 'Quizzes are returned quickly with comments, so I know exactly what to improve.', 'en', true, 48.431, 'positive', 'Positive experience', 'Quick quiz feedback with comments helps the student improve.', 'low'),
  ('DEMO-0112', 'ali_A', 9, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'paging', 'Assignment feedback detailed thi, mujhe pata chal gaya meri mistakes kahan thin. Great job.', 'mixed', true, 10.107, 'positive', 'Positive experience', 'Detailed assignment feedback showed the student their mistakes.', 'low'),
  ('DEMO-0113', 'ali_A', 32, 'Semester 5', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'process scheduling', 'Course acha hai, bas agar process scheduling pe ek mini project ho jaye to aur maza aaye ga.', 'mixed', false, 31.53, 'positive', 'Suggestion for improvement', 'Course is good; suggests a mini project on process scheduling.', 'low'),
  ('DEMO-0114', 'ali_A', 9, 'Semester 5', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'deadlocks', 'Agar har topic ke baad ek chota sa quiz ho to revision behtar ho jaye gi.', 'roman_ur', true, 23.949, 'neutral', 'Suggestion for improvement', 'Suggests a short quiz after every topic to improve revision.', 'low'),
  ('DEMO-0115', 'ali_A', 31, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'process scheduling', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 34.23, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0116', 'zainab_A', 33, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'UML diagrams', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', true, 49.783, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0117', 'zainab_A', 36, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'requirements engineering', 'Really enjoyed this week''s lab on requirements engineering. The step-by-step handout was very helpful.', 'en', true, 1.099, 'positive', 'Positive experience', 'Student found the requirements engineering lab and step-by-step handout very helpful.', 'low'),
  ('DEMO-0118', 'zainab_A', 15, 'Semester 5', 'Suggestion for improvement', 'Courses and Teaching', ARRAY['Suggestion']::text[], 'UML diagrams', 'Please share past papers or practice questions for UML diagrams before the final exam.', 'en', true, 39.505, 'neutral', 'Suggestion for improvement', 'Requests past papers or practice questions for UML diagrams before the final.', 'low'),
  ('DEMO-0119', 'zainab_A', 33, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'UML diagrams', 'The project-based approach in this course is motivating. I learned more than in any other subject this semester.', 'en', true, 0.799, 'positive', 'Positive experience', 'Project-based approach is motivating; student learned a lot.', 'low'),
  ('DEMO-0120', 'zainab_A', 26, 'Semester 5', 'Learning materials and resources', 'Courses and Teaching', ARRAY['Request for support']::text[], 'agile sprints', 'Reference book ka koi soft copy available ho to share kar dein, library mein sirf 2 copies hain.', 'mixed', false, 33.718, 'neutral', 'Learning materials and resources', 'Student requests a soft copy of the reference book; library has only two copies.', 'low'),
  ('DEMO-0121', 'zainab_A', 26, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'agile sprints', 'The way agile sprints was explained with live coding examples made it finally click for me. Please keep doing this.', 'en', true, 14.126, 'positive', 'Positive experience', 'Live coding examples made agile sprints easy to understand; student asks to continue.', 'low'),
  ('DEMO-0122', 'zainab_A', 15, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'agile sprints', 'agile sprints کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', false, 42.416, 'positive', 'Positive experience', 'The agile sprints lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0123', 'zainab_A', 8, 'Semester 5', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'UML diagrams', 'Most of the course is fine but UML diagrams needs more worked examples.', 'en', false, 11.362, 'neutral', 'Difficulty understanding a concept', 'Course is mostly fine but UML diagrams needs more worked examples.', 'low'),
  ('DEMO-0124', 'zainab_A', 24, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'requirements engineering', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', false, 43.428, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0125', 'zainab_A', 17, 'Semester 5', 'Assignment instructions', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'agile sprints', 'اسائنمنٹ کی ہدایات واضح نہیں تھیں، کیا جمع کروانا ہے سمجھ نہیں آیا۔', 'ur', true, 21.246, 'negative', 'Assignment instructions', 'Assignment instructions were unclear about what to submit.', 'medium'),
  ('DEMO-0126', 'imran_A', 8, 'Semester 5', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'DFA minimisation', 'DFA minimisation کا تصور سمجھ نہیں آیا، مزید مثالیں دی جائیں۔', 'ur', true, 55.08, 'negative', 'Difficulty understanding a concept', 'DFA minimisation concept not understood; more examples requested.', 'medium'),
  ('DEMO-0127', 'imran_A', 35, 'Semester 5', 'Assignment instructions', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], 'DFA minimisation', 'Assignment ka deadline aur submission format clear nahi tha, LMS pe bhi kuch nahi likha.', 'roman_ur', true, 20.423, 'negative', 'Assignment instructions', 'Assignment deadline and submission format were unclear and missing from the LMS.', 'medium'),
  ('DEMO-0128', 'imran_A', 13, 'Semester 5', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'context-free grammars', 'I still don''t understand context-free grammars. Could we get one extra session or a recorded explanation?', 'en', true, 40.112, 'negative', 'Difficulty understanding a concept', 'Student does not understand context-free grammars; asks for an extra or recorded session.', 'medium'),
  ('DEMO-0129', 'imran_A', 14, 'Semester 5', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'context-free grammars', 'context-free grammars کا تصور سمجھ نہیں آیا، مزید مثالیں دی جائیں۔', 'ur', true, 11.746, 'negative', 'Difficulty understanding a concept', 'context-free grammars concept not understood; more examples requested.', 'medium'),
  ('DEMO-0130', 'imran_A', 3, 'Semester 5', 'Difficulty understanding a concept', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'the pumping lemma', 'the pumping lemma کا تصور سمجھ نہیں آیا، مزید مثالیں دی جائیں۔', 'ur', true, 40.734, 'negative', 'Difficulty understanding a concept', 'the pumping lemma concept not understood; more examples requested.', 'medium'),
  ('DEMO-0131', 'imran_A', 19, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'context-free grammars', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 24.006, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0132', 'imran_A', 26, 'Semester 5', 'Staff communication or availability', 'Courses and Teaching', ARRAY['Request for support']::text[], 'the pumping lemma', 'Emails about the pumping lemma doubts don''t get a reply before the quiz. A fixed office-hour slot would help.', 'en', true, 58.629, 'negative', 'Staff communication or availability', 'Emails about the pumping lemma doubts are not answered before quizzes; fixed office hours requested.', 'medium'),
  ('DEMO-0133', 'imran_A', 8, 'Semester 5', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'the pumping lemma', 'the pumping lemma wala topic bohat acha samjhaya, examples se sab clear ho gaya. Shukriya!', 'roman_ur', false, 17.504, 'positive', 'Positive experience', 'Topic the pumping lemma was explained very well; examples made everything clear.', 'low'),
  ('DEMO-0134', 'nadia_A', 25, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL injection', 'اس کورس کے نوٹس اور سلائیڈز بہت اچھی ہیں، شکریہ۔', 'ur', true, 48.624, 'positive', 'Positive experience', 'The course notes and slides are very good.', 'low'),
  ('DEMO-0135', 'nadia_A', 18, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL injection', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', true, 27.769, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0136', 'nadia_A', 27, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL injection', 'Lab sessions bohat helpful hain, especially jab SQL injection ko practically implement karwaya.', 'mixed', false, 42.796, 'positive', 'Positive experience', 'Lab sessions are very helpful, especially the practical implementation of SQL injection.', 'low'),
  ('DEMO-0137', 'nadia_A', 27, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'hashing', 'Is course ki slides aur notes bohat ache hain, exam ki tayari asaan ho gayi.', 'roman_ur', false, 7.454, 'positive', 'Positive experience', 'Slides and notes are very good and make exam preparation easier.', 'low'),
  ('DEMO-0138', 'nadia_A', 13, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'hashing', 'hashing کا لیکچر بہت واضح تھا، مثالوں سے سب سمجھ آ گیا۔', 'ur', true, 33.996, 'positive', 'Positive experience', 'The hashing lecture was very clear; examples made it understandable.', 'low'),
  ('DEMO-0139', 'nadia_A', 1, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'SQL injection', 'Office hours were very useful. I got my doubts about SQL injection cleared in ten minutes.', 'en', true, 23.701, 'positive', 'Positive experience', 'Office hours helped clear doubts about SQL injection quickly.', 'low'),
  ('DEMO-0140', 'nadia_A', 17, 'Semester 3', 'Positive experience', 'Courses and Teaching', ARRAY['Positive feedback']::text[], 'RSA encryption', 'Class interactive hoti hai, sab ko sawal poochne ka mauqa milta hai. Maza aata hai.', 'roman_ur', true, 58.491, 'positive', 'Positive experience', 'Classes are interactive and everyone gets to ask questions.', 'low'),
  ('DEMO-0141', 'kashif_A', 8, 'Semester 6', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'parsing', 'Lecture mein examples kam hain, sirf theory hoti hai. parsing samajh nahi aa raha.', 'roman_ur', true, 48.806, 'negative', 'Teaching pace or explanation', 'Lectures have few examples, only theory; parsing is not understood.', 'medium'),
  ('DEMO-0142', 'kashif_A', 27, 'Semester 6', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'lexical analysis', 'lexical analysis کا لیکچر بہت تیز ہے، سوال پوچھنے کا وقت نہیں ملتا۔', 'ur', true, 0.598, 'negative', 'Teaching pace or explanation', 'lexical analysis lecture is very fast; no time to ask questions.', 'medium'),
  ('DEMO-0143', 'kashif_A', 8, 'Semester 6', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Learning difficulty']::text[], 'lexical analysis', 'lexical analysis کا لیکچر بہت تیز ہے، سوال پوچھنے کا وقت نہیں ملتا۔', 'ur', true, 49.022, 'negative', 'Teaching pace or explanation', 'lexical analysis lecture is very fast; no time to ask questions.', 'medium'),
  ('DEMO-0144', 'bilal_A', 11, 'Semester 2', 'Concern about a teacher or staff member', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], NULL, 'The teacher makes fun of students who ask basic questions, so most of us have stopped asking anything in class.', 'en', true, 4.377, NULL, NULL, NULL, NULL),
  ('DEMO-0145', 'ali_A', 12, 'Semester 5', 'Concern about a teacher or staff member', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], NULL, 'Sir apne pasandida students ko zyada marks dete hain, baqi ki baat nahi sunte.', 'roman_ur', true, 6.827, NULL, NULL, NULL, NULL),
  ('DEMO-0146', 'bilal_A', 25, 'Semester 2', 'Concern about a teacher or staff member', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], NULL, 'استاد کلاس میں طلبہ کی توہین کرتے ہیں، ہم سوال پوچھنے سے ڈرتے ہیں۔', 'ur', true, 38.07, NULL, NULL, NULL, NULL),
  ('DEMO-0147', 'usman_A', 5, 'Semester 3', 'Teaching pace or explanation', 'Courses and Teaching', ARRAY['Problem or complaint']::text[], NULL, 'Sir is rude when we ask him to repeat something, and he insulted a student in front of everyone.', 'en', true, 36.808, NULL, NULL, NULL, NULL),
  ('DEMO-0148', NULL, 36, 'Semester 3', 'Sensitive or serious concern', 'Laboratory and Practical Facilities', ARRAY['Problem or complaint']::text[], NULL, 'Some senior students keep harassing first-year students near the computer lab in the evening. Please do something.', 'en', true, 32.031, NULL, NULL, NULL, NULL),
  ('DEMO-0149', NULL, 28, 'Semester 3', 'Sensitive or serious concern', 'Hostel and Accommodation', ARRAY['Problem or complaint']::text[], NULL, 'Hostel mein kuch larke mujhe dhamkiyan de rahe hain, main bohat pareshan hoon.', 'roman_ur', true, 30.39, NULL, NULL, NULL, NULL),
  ('DEMO-0150', 'sana_A', 10, 'Semester 1', 'Assessment design or fairness', 'Assessments and Examinations', ARRAY['Problem or complaint']::text[], NULL, 'Mid-term mein sir ne mere marks kaat diye kyun ke maine class mein sawal kiya tha, ye unfair marking hai.', 'mixed', true, 4.555, NULL, NULL, NULL, NULL);

-- Feedback rows. Database triggers set the institution and restrict
-- concerns about teachers and serious concerns on insert.
INSERT INTO public.feedback (
  id, student_id, department_id, programme, study_structure, study_stage,
  university_service, course_id, course_section_id, feedback_area, feedback_types,
  topic, original_text, language_detected, is_anonymous, status, reference_number,
  submitted_at, analysed_at
)
SELECT
  df.feedback_id, s.user_id, ctx.department_id, 'BS Computer Science', 'semester', df.stage,
  df.service, ds.course_id, ds.section_id, df.area, df.types,
  df.topic, df.original_text, df.lang, df.anon,
  CASE WHEN df.sentiment IS NULL THEN 'submitted' ELSE 'analysed' END,
  df.ref,
  now() - make_interval(secs => (df.days_ago * 86400)::double precision),
  CASE WHEN df.sentiment IS NULL THEN NULL
       ELSE now() - make_interval(secs => (df.days_ago * 86400 - 120)::double precision) END
FROM demo_feedback df
JOIN demo_student s ON s.n = df.student_n
CROSS JOIN demo_ctx ctx
LEFT JOIN demo_section ds ON ds.key = df.section_key;

-- Completed analysis for ordinary feedback (as the analyze-feedback
-- function would store it). Restricted demo items get no AI analysis.
INSERT INTO public.feedback_analysis (
  feedback_id, status, detected_language, english_summary, category, sentiment,
  priority, responsible_area, key_topics, requires_human_review, confidence,
  attempts, created_at, completed_at
)
SELECT
  df.feedback_id, 'completed', df.lang, df.summary, df.category, df.sentiment,
  df.priority, df.service, CASE WHEN df.topic IS NULL THEN '{}'::text[] ELSE ARRAY[df.topic] END,
  false, 0.86, 1,
  now() - make_interval(secs => (df.days_ago * 86400 - 60)::double precision),
  now() - make_interval(secs => (df.days_ago * 86400 - 120)::double precision)
FROM demo_feedback df
JOIN public.feedback f ON f.id = df.feedback_id
WHERE df.sentiment IS NOT NULL
  AND f.is_sensitive = false;

-- Group into course issue clusters (same function the app uses).
SELECT count(public.cluster_completed_feedback_analysis(df.feedback_id)) AS clustered
FROM demo_feedback df
JOIN public.feedback f ON f.id = df.feedback_id
WHERE f.is_sensitive = false AND df.sentiment IS NOT NULL;

CREATE TEMP TABLE demo_action (teacher_key text, course_name text, category text, title text, status text) ON COMMIT DROP;
INSERT INTO demo_action VALUES
  ('ayesha', 'Programming Fundamentals', 'Teaching pace or explanation', 'Slow down Programming Fundamentals lectures and add a 5-minute Q&A at the end of each class', 'completed'),
  ('bilal', 'Object-Oriented Programming', 'Teaching pace or explanation', 'Slow down Object-Oriented Programming lectures and add a 5-minute Q&A at the end of each class', 'in_progress'),
  ('hira', 'Database Systems', 'Grading clarity', 'Share the marking rubric for Database Systems quizzes and projects', 'completed'),
  ('usman', 'Data Structures and Algorithms', 'Difficulty applying knowledge', 'Add weekly practice problems with solutions for Data Structures and Algorithms', 'planned'),
  ('sana', 'Discrete Structures', 'Difficulty understanding a concept', 'Run an extra recap session on the hardest Discrete Structures topics', 'assigned'),
  ('hamza', 'Computer Networks', 'Course content or organisation', 'Align Computer Networks lab tasks with the lecture schedule', 'completed'),
  ('ali', 'Operating Systems', 'Learning materials and resources', 'Upload Operating Systems slides to the LMS before each lecture', 'in_progress'),
  ('zainab', 'Software Engineering', 'Assignment instructions', 'Publish a clear brief, format and deadline for every Software Engineering assignment on the LMS', 'completed'),
  ('imran', 'Theory of Automata', 'Difficulty understanding a concept', 'Run an extra recap session on the hardest Theory of Automata topics', 'planned');

-- Teaching actions on each teacher's most reported issue.
WITH target AS (
  SELECT da.*, dt.user_id, dt.full_name, ic.id AS cluster_id
  FROM demo_action da
  JOIN demo_teacher dt ON dt.key = da.teacher_key
  JOIN demo_ctx ctx ON true
  JOIN public.courses c ON c.department_id = ctx.department_id AND c.name = da.course_name
  JOIN LATERAL (
    SELECT ic.id FROM public.issue_clusters ic
    WHERE ic.institution_id = ctx.institution_id
      AND ic.course_id = c.id
      AND ic.title = da.category
      AND ic.status <> 'closed'
    ORDER BY ic.created_at LIMIT 1
  ) ic ON true
), inserted AS (
  INSERT INTO public.actions (
    cluster_id, action_type, title, status, created_by, responsible_department,
    responsible_person, deadline, internal_note, completed_at
  )
  SELECT t.cluster_id, 'teaching', t.title, t.status, t.user_id, 'Computer Science',
    t.full_name, (now() + interval '14 days')::date, 'Demo data',
    CASE WHEN t.status = 'completed' THEN now() - interval '3 days' END
  FROM target t
  RETURNING id, cluster_id, status, created_by
), published AS (
  INSERT INTO public.action_updates (action_id, student_facing_message, is_published, published_by, published_at)
  SELECT i.id, 'Thank you for your feedback. This change is now in place in your section.', true, i.created_by, now() - interval '3 days'
  FROM inserted i WHERE i.status = 'completed'
  RETURNING action_id
)
UPDATE public.issue_clusters ic
SET status = 'action_created'
FROM inserted i
WHERE ic.id = i.cluster_id;

-- Feedback behind a completed action is resolved.
UPDATE public.feedback f
SET status = 'resolved'
FROM public.cluster_feedback link
JOIN public.actions a ON a.cluster_id = link.cluster_id AND a.status = 'completed'
JOIN demo_teacher dt ON dt.user_id = a.created_by
WHERE f.id = link.feedback_id
  AND f.reference_number LIKE 'DEMO-%';

-- Summary
SELECT
  (SELECT count(*) FROM public.profiles p JOIN demo_teacher dt ON dt.user_id = p.id WHERE p.role = 'teacher') AS teachers,
  (SELECT count(*) FROM public.profiles p JOIN demo_student s ON s.user_id = p.id WHERE p.role = 'student') AS students,
  (SELECT count(*) FROM public.feedback WHERE reference_number LIKE 'DEMO-%') AS feedback,
  (SELECT count(*) FROM public.feedback WHERE reference_number LIKE 'DEMO-%' AND is_sensitive) AS restricted,
  (SELECT count(*) FROM public.actions a JOIN demo_teacher dt ON dt.user_id = a.created_by) AS actions;

COMMIT;
