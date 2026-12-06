# EduInsight AI

**Student voice. Clear insight. Visible action.**

EduInsight AI (branded **EduInSight** in the application) is a multilingual student-feedback and institutional action-tracking MVP. It connects a student's concern to structured evidence, human review, an assigned response and visible follow-up.

**Alibaba Cloud AI Hackathon Pakistan 2026 · Project P00156 · 1st place, Education Track**  
**Now in incubation with Alibaba Cloud and Cognix**  
**Presenting at AFS Venture Spark MNSUAM 2026**  
**Team:** Sajda Maryam and Fatima Sahar  
**Institution:** MNS University of Agriculture Multan

[Live application](https://eduinsight-deployment.vercel.app/) · [Source repository](https://github.com/maryamBuilds/EduInSight)

> The application requires an account. Teacher and administrator access must be provisioned by an authorised operator; privileged credentials are not published here. Demonstration records are not evidence of real student adoption or measured educational impact.

## Why we built it

University feedback collected through English-language forms or separate LMS platforms can be difficult to connect to clear, accountable follow-up. Students need room to explain their experience; teachers need usable evidence; administrators need a way to assign and track a response.

EduInsight preserves original wording and helps organise feedback into a reviewable workflow. Its central value is connecting student voice to accountable follow-up, rather than stopping at collection or sentiment analysis.

## What the MVP does

| User | Current workflow |
| --- | --- |
| Student | Submit English, Urdu, Roman Urdu or mixed-language feedback with programme and relevant course/section or service context; view personal submissions and published updates. |
| Teacher | Review identity-restricted, non-sensitive feedback and learning bottlenecks for assigned course sections; view sentiment and priority charts for those sections and any anonymised concern themes that have passed review. |
| Administrator | Review institutional evidence, assign an action owner, deadline and status, record internal notes and publish student-facing updates; review concerns about teachers and staff; view institution-wide sentiment, priority and per-teacher reports. |

The implementation includes authentication, role-scoped data access, original-text preservation, AI analysis, automatic category-based clustering, teacher/administrator dashboards, analysis charts and tables, a protected path for concerns about teachers, action tracking and student-facing updates.

### Analysis charts and tables

The **Reports** page for administrators and teachers shows:

| Chart or table | Administrator | Teacher |
| --- | --- | --- |
| **Sentiment breakdown:** negative, neutral and positive counts and shares of AI-analysed feedback | Institution-wide | Own sections |
| **Sentiment over time:** weekly stacked bars for the last 8 weeks | Institution-wide | Own sections |
| **Issues by priority:** grouped issues by high, medium and low priority | Institution-wide | Own courses |
| **Feedback by teacher:** sections, total feedback, last 30 days, sentiment bar and % negative per teacher | Yes | No |

Each chart has a **Show table** view of the same numbers. Sentiment is an AI label and a suggestion for human review. Restricted feedback, including every concern about a teacher, is never counted, so per-teacher numbers cannot hint at who raised a concern. Feedback in a section with two teachers counts for both. The aggregation logic is in `src/lib/analytics.ts` and is unit-tested.

### Concerns about teachers and staff

Students can choose **Concern about a teacher or staff member**. It is anonymous by default, goes only to administrators (the head-of-department review path), and is never shown to the teacher it is about or added to their grouped issues. Administrators review these under **Teacher Concerns**: they read the original text, choose an anonymised theme from a fixed list, pick which section teacher it concerns and decide whether the theme may be shared. A teacher sees only the theme and a student count, in a **Themes from student concerns** panel, and only once at least 3 different students in the same section have raised it and an administrator approved each one. There is no separate head-of-department role yet; administrators can filter the queue by department.

### One feedback-to-action journey

1. A student submits a concern, such as needing slower linked-list explanations and practical examples.
2. The application stores the original feedback before requesting analysis.
3. A server-side function requests structured AI analysis and validates the response.
4. A separate database step groups eligible feedback by institution, course scope and validated category.
5. A teacher or administrator reviews the supporting evidence.
6. An administrator records an action and publishes an appropriate update for students.

Use synthetic, clearly labelled records when demonstrating this journey. An entered or completed action is not, by itself, proof that student understanding improved.

## AI's role and its limits

The analysis service produces a detected language, English summary, category, sentiment, suggested priority, responsible area, key topics, confidence and a human-review flag.

- **AI assists interpretation; people make decisions.** Analysis can be incorrect and must be checked against the original wording.
- **Clustering is a separate database operation.** The implementation groups by a validated category within institution/course scope; it is not embedding-based semantic search or a trained clustering model.
- **No custom foundation model is trained here.** The backend calls a configurable, OpenAI-compatible chat-completions API.
- **Analysis failure does not erase the submission.** Missing configuration leaves analysis pending; failures are recorded for review/retry.
- **Feedback already flagged as sensitive is excluded from external AI analysis.** This does not guarantee that every sensitive statement is automatically detected.
- **Serious concerns under an ordinary area are escalated for human review.** When analysis is requested right after submission, a keyword screen (English, Roman Urdu and Urdu) restricts obvious cases such as harassment, threats or self-harm before any AI call. If the AI analysis reports a serious concern, the submission is restricted and never clustered. Restricted feedback is hidden from teachers and reachable only through the admin-only path; the original text is never changed. Neither layer is perfect, so the keyword list is deliberately narrow and escalations need an administrator's review. Optional migration `019` moves the same screen into the database so it also covers submissions that never reach the analysis function, and records who restricted each item.
- **Concerns about a teacher never reach that teacher.** Students can choose "Concern about a teacher or staff member", which is anonymous by default and restricted the moment it is saved (migration `021`). Complaints about a teacher's conduct filed under an ordinary area (rudeness, insults, favouritism, unfair marking, retaliation, absence) are restricted the same way by a database keyword screen in English, Roman Urdu and Urdu, and by the AI analysis (`teacher_conduct_concern`). New feedback is held back from teachers until its analysis completes or 10 minutes pass. Administrators review these concerns under **Teacher Concerns**, assign an anonymised theme and decide whether it may be shared. A teacher sees only the theme and a student count, and only once at least 3 different students in a section have raised it.

### Provider disclosure

The team-confirmed live deployment uses **Qwen 3.8 27B served through the Groq API**, with model identifier **`qwen/qwen3.8-27b`**.

- **Provider/API platform:** Groq.
- **Integration:** Groq's OpenAI-compatible chat-completions API, called server-side through the Supabase `analyze-feedback` Edge Function.
- **Secret storage:** The team confirms the API key is stored only in Supabase Edge Function Secrets, not in the frontend or repository. No secret values are included in this documentation.

This deployment uses Groq, not Alibaba Cloud Model Studio. The provider adapter remains configurable for other compatible deployments; Qwen-related defaults or comments in source code should not be mistaken for the live hosting platform.

## Technology and architecture

| Layer | Technology |
| --- | --- |
| Interface | React 18, TypeScript, Vite, Tailwind CSS, React Router, Lucide React icons |
| Authentication and data | Supabase Auth, PostgreSQL, Row Level Security, database views and RPC functions |
| AI orchestration | Supabase Edge Function using Deno; Qwen 3.8 27B served through the Groq API (`qwen/qwen3.8-27b`) |
| Frontend hosting | Vercel |
| Quality checks | Vitest, ESLint, TypeScript and Vite production build |

```text
React application --> Supabase Auth / PostgreSQL
       |
       +--> analyze-feedback Edge Function --> Configured AI provider
                      |
                      +--> Validated analysis --> Database clustering
```

The Edge Function checks the caller and feedback ownership/institution server-side. It sends feedback text, feedback area and university service context to the provider without adding profile IDs, emails or authentication credentials to the model request. Free text can itself contain identifying information; excluding separate identity fields does not make it anonymous.

## Run a development instance

These instructions are for **your own development Supabase project**. Do not reset, reseed or replay migrations against the existing live project to follow this guide.

### 1. Install the frontend

Prerequisites: Git, Node.js/npm compatible with the locked dependencies, and access to a Supabase project. Node.js 22.13+ is a suitable baseline for this dependency set. Supabase CLI is needed only for the CLI deployment route.

```sh
git clone https://github.com/maryamBuilds/EduInSight.git
cd EduInSight
npm ci
```

Copy `.env.example` to `.env` using your file manager or editor, then fill in:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_SUPABASE_ANON_KEY
```

These are browser-visible settings. Use the intended public/anon client key, **never a service-role key**. Access protection depends on authentication and database policies, not on hiding the public key.

### 2. Prepare the database and accounts

1. In a new Supabase project, apply the SQL files in [`supabase/migrations/`](supabase/migrations/) in numeric order, **001 through 021**, using the SQL Editor or a properly configured migration workflow. There is no `014` file; skip that number. Check each result before continuing.
2. Migration `004` supplies a synthetic catalogue, not ready-made users or a complete feedback dataset. Later migrations add institution identity, analysis and automatic clustering (`007`–`013`), sensitive-feedback routing and cluster evidence (`015`), open institution sign-up (`016`), identified-feedback names (`017`), admin action tracking (`018`), serious-concern escalation (`019`), the pilot institution rename (`020`) and the protected path for concerns about teachers (`021`).
3. Review the active institution, departments, courses and sections for your instance. The initial institution is `Demo University`; seeded values are demonstration configuration, not a production university registry.
4. Enable email/password authentication and email confirmation. Register through the application so required profile metadata is supplied, then confirm the email.
5. An authorised database/project operator must provision teacher/admin roles and appropriate `teacher_assignments` / `course_enrolments`. Public registration creates students only. There is no public role-selection shortcut or bundled privileged login.

The repository contains ordered SQL migrations but no complete local Supabase CLI configuration. Do not assume `supabase start` or `supabase db reset` alone reproduces the hosted environment.

### 3. Configure authentication redirects

Allow the development frontend's confirmation and password-reset destinations:

- `http://localhost:5173/login?confirmed=1`
- `http://localhost:5173/reset-password`

For your deployment, configure its Site URL and corresponding HTTPS redirect destinations. If Vite uses a different port, update the allowed development URLs. See [Supabase redirect URL configuration](https://supabase.com/docs/guides/auth/redirect-urls).

### 4. Configure and deploy AI analysis

Deploy the complete [`supabase/functions/analyze-feedback/`](supabase/functions/analyze-feedback/) directory, including `index.ts`, `analysis-core.ts` and `ai-provider.ts`. Configure these **Edge Function secrets/settings** in the Supabase Dashboard, not frontend `VITE_*` variables:

| Variable | Purpose |
| --- | --- |
| `AI_PROVIDER` | Set to `groq` for the confirmed live configuration and Groq-specific request handling. The source defaults this label to `qwen` when omitted, so configure it explicitly. |
| `AI_API_KEY` | Private provider API credential. |
| `AI_BASE_URL` | Compatible API base URL; the function appends `/chat/completions`. |
| `AI_MODEL` | The confirmed live model is `qwen/qwen3.8-27b`. No model is selected by default; verify availability for your own provider account. |
| `AI_FALLBACK_MODELS` | Optional, comma-separated. Tried in order when `AI_MODEL` stays rate limited (HTTP 429). Groq limits each model separately, so a second model adds headroom. |
| `ALLOWED_ORIGINS` | Comma-separated exact frontend origins, including local development origins if needed. |

Apply migration `021` **before** deploying this version of the function: the function now saves `serious_concern` and `teacher_conduct_concern` and records why it restricted a submission, which needs the columns and reasons that migration adds.

The function also uses hosted Supabase runtime values `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep privileged values server-side. The provider must support the request's structured JSON response format and configured options.

Without `ALLOWED_ORIGINS`, the code allows only `http://localhost:5173` and `http://127.0.0.1:5173`. Setting this variable replaces those defaults. Include the exact origins for your instance, not a wildcard.

Using an installed, authenticated Supabase CLI, deploy specifically to **your development project**:

```sh
supabase functions deploy analyze-feedback --project-ref YOUR_DEV_PROJECT_REF
```

The function requires a signed-in user's session and performs its own authorisation checks. Do not remove those checks to work around setup errors. See the official [deployment guide](https://supabase.com/docs/guides/functions/deploy), [Dashboard workflow](https://supabase.com/docs/guides/functions/quickstart-dashboard) and [secret management guide](https://supabase.com/docs/guides/functions/secrets).

### 5. Start and verify

```sh
npm run dev
```

Use the URL printed by Vite. Without valid Supabase frontend settings, the app intentionally reports a configuration error. Without AI server configuration, feedback can remain saved with analysis pending.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development frontend. |
| `npm test` | Run the Vitest suite. |
| `npm run lint` | Run ESLint. |
| `npm run build` | Type-check and create production `dist/` output. |
| `npm run preview` | Preview a previously built frontend locally. |

Tests in [`src/tests/`](src/tests/) cover analysis-core and provider logic, the teacher-conduct keyword screen and the chart aggregation (sentiment, priority and per-teacher counts). [`supabase/tests/database_security.sql`](supabase/tests/database_security.sql) contains separate database assertions; review and run them only against a suitable test database. They are not part of `npm test` and do not constitute a complete security audit.

For frontend deployment, use `npm run build`, output directory `dist`, and the two public frontend variables. The repository includes `vercel.json` for client-side routing. Deploying the frontend does not deploy the database or Edge Function.

## Demo and manual verification

Use separate browser profiles for student, teacher and administrator sessions; ordinary tabs in one profile may share the same login.

- Submit labelled synthetic feedback and confirm the original text remains unchanged.
- Check its structured analysis and human-review notice.
- Submit a related sample in the same course and check the category-based cluster.
- Verify the teacher sees only assigned sections and another student cannot read the submission.
- Record and save an action, publish an update and confirm what the student actually sees.
- Check both feedback and action status. They are distinct records; changing one does not prove every related display is synchronised.
- Exercise missing/failed analysis and sensitive-feedback handling in the test environment.
- Submit a "Concern about a teacher or staff member" and a conduct complaint under an ordinary area (for example "sir is rude"). Confirm neither appears for the teacher, both appear under **Teacher Concerns**, and a theme reaches the teacher only after 3 different students' concerns are reviewed and shared.
- Open **Reports** as an administrator and as a teacher, and check the sentiment, priority and per-teacher numbers against **Show table**.

Do not use real allegations, personal records or student identifiers in a public demonstration. Obtain appropriate consent and institutional approval before a real pilot.

## Privacy, security and responsible use

- **Identity-restricted is not universally anonymous.** Teacher-facing views omit direct student identity fields and exclude sensitive feedback, while the backend retains an ownership link. Authorised administrators/operators may have broader access, and original wording may identify its author.
- Students cannot self-assign privileged roles. Database policies, views and RPC checks implement access boundaries; test their effectiveness in the deployed configuration.
- AI output is a suggestion, not a finding of fact, disciplinary decision or teacher-performance ranking. The **Feedback by teacher** table shows feedback volume and AI sentiment for context; it is not a performance score.
- Concerns about a teacher are restricted when saved and reach teachers only as reviewed, anonymised themes raised by at least 3 students. In a small section, the teacher may still be able to guess who raised a concern, so administrators should take care before sharing a theme.
- Do not publish API secrets, passwords, database exports, real student data or private authentication links. Inspect tracked files and Git history before sharing. Revoke/rotate genuinely exposed credentials; deletion alone does not remove historical exposure.
- Keep private environment files untracked. The current `.gitignore` covers `.env`, `.env.local` and `.env.*.local`, but **not every possible `.env.*` filename**. Verify new secret-file paths before staging. `.env.example` should contain placeholders only.

## How we are enhancing EduInsight

After winning the Education Track, EduInsight is now in incubation with Alibaba Cloud and Cognix. The next version focuses on proving that the product works with real students:

- **Real-student testing:** a supervised trial with real students and teachers, with consent and institutional approval, to see whether feedback leads to visible follow-up.
- **AI accuracy evaluation:** comparing the AI's language, category, sentiment and priority labels with human reviewers on multilingual feedback, using the evaluation set in `evaluation/`.
- **Pilot readiness:** stronger end-to-end, privacy and access-control testing, easier account and role provisioning, and response-time tracking, so a university can run EduInsight as a pilot.

Expanding to other sectors may come later, once the university pilot is proven.

## Current limitations and future work

This is a hackathon MVP, not a completed institutional deployment. No measured learning improvement, university-wide adoption or AI accuracy percentage is claimed.

Limitations include category-based rather than fine-grained semantic clustering, dependence on an external AI service, manual privileged-account provisioning, and the need for further end-to-end, privacy and access-control testing. Early planning documents describe a broader scope; executable code and migrations establish what is implemented.

Future work includes a supervised university pilot, evaluation against human reviewers, response-time and follow-up measurements, LMS/SSO integration, additional language evaluation and personalised learning resources. Quizzes, a personal AI tutor, predictive analytics and fully automated institutional decisions are not current MVP features.

## Repository guide

| Path | Contents |
| --- | --- |
| [`src/pages/`](src/pages/) | Student, teacher, administrator and authentication screens. |
| [`src/components/`](src/components/) | Shared components and layouts. |
| [`src/context/`](src/context/) | Authentication state and account flows. |
| [`src/lib/`](src/lib/) | Supabase client, types, RPC helpers and analysis integration. |
| [`src/tests/`](src/tests/) | Analysis, provider, keyword-screen and chart-aggregation unit tests. |
| [`supabase/functions/`](supabase/functions/) | Server-side analysis and provider adapter. |
| [`supabase/migrations/`](supabase/migrations/) | Ordered schema, access-control and workflow changes. |
| [`docs/`](docs/) | Original scope, user flows, screen plan and architecture planning. |
| [`wireframes/`](wireframes/) | Project interface wireframes. |

## Acknowledgements and authorship

Built by **Sajda Maryam and Fatima Sahar** for the **Alibaba Cloud AI Hackathon Pakistan 2026**, associated with **Alkhidmat Foundation Pakistan / Bano Qabil**.

- **AI-assisted development:** Qoder and ChatGPT/Codex assisted with development, debugging, review, documentation and presentation preparation. Before the hackathon finale, Claude was also used to make the frontend UI responsive across screens and to build a chart on the admin page. Product scope, integration choices, review and submission responsibility remain with the team.
- **Open-source components:** React, React DOM, React Router, TypeScript, Vite, Tailwind CSS, Lucide React, Supabase JavaScript client, Vitest, ESLint and supporting build/type packages. Direct dependencies appear in [`package.json`](package.json), with resolved dependencies in [`package-lock.json`](package-lock.json). Their respective licences and notices continue to apply.
- **Services and model:** Supabase provides authentication, database and Edge Function infrastructure; Vercel hosts the frontend. The live deployment uses **Qwen 3.8 27B served through the Groq API** (`qwen/qwen3.8-27b`). We acknowledge Qwen as the model family and Groq as the inference API platform; the team did not train this model. The API key is managed through Supabase Edge Function Secrets.
- **References:** Setup instructions link to official Supabase documentation. Original planning material is retained in `docs/` and `wireframes/`. Any additional borrowed code, assets or datasets introduced later must be credited with sources and applicable licences.

The repository does not currently include a project-wide licence file. Public visibility alone is not an open-source licence grant; contact the team through the repository before reuse beyond applicable permissions. Third-party components retain their own licences.
