/*
  EduInSight — TypeScript type definitions

  These interfaces mirror the database schema defined in
  supabase/migrations/001_initial_schema.sql.
  They will be extended as each stage adds real queries.
*/

// ---------------------------------------------------------------------------
// Enums (as string literal unions for type safety)
// ---------------------------------------------------------------------------

export type UserRole = 'student' | 'teacher' | 'admin'

export type FeedbackStatus =
  | 'submitted'
  | 'analysed'
  | 'under_review'
  | 'assigned'
  | 'in_progress'
  | 'resolved'

export type ActionStatus =
  | 'planned'
  | 'assigned'
  | 'in_progress'
  | 'completed'

export type ActionType = 'teaching' | 'institutional'

export type PriorityLevel = 'high' | 'medium' | 'low'

export type TrendDirection = 'increasing' | 'stable' | 'improving'

export type Sentiment = 'negative' | 'neutral' | 'positive'

export type IssueType =
  | 'learning_difficulty'
  | 'problem'
  | 'suggestion'
  | 'positive'
  | 'support_request'

export type DetectedLanguage = 'en' | 'ur' | 'roman_ur' | 'mixed'

export type ReviewStatus = 'pending' | 'reviewed' | 'rejected'

export type AnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed'

export type AnalysisErrorCode =
  | 'ai_not_configured'
  | 'ai_timeout'
  | 'ai_provider_error'
  | 'ai_invalid_response'
  | 'analysis_storage_error'
  | 'sensitive_requires_human_review'

export type DepartmentType = 'academic' | 'administrative' | 'service'

export type StudyStructure = 'semester' | 'year'

export type ClusterStatus = 'open' | 'acknowledged' | 'action_created' | 'closed'

// ---------------------------------------------------------------------------
// Database row interfaces
// ---------------------------------------------------------------------------

export interface Profile {
  id: string
  full_name: string
  email: string
  role: UserRole
  institution_id: string
  department_id: string | null
  programme: string | null
  study_structure: StudyStructure | null
  study_stage: string | null
  avatar_initials: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface Institution {
  id: string
  name: string
  email_domains: string[]
  is_active: boolean
  created_at: string
}

export interface Department {
  id: string
  name: string
  type: DepartmentType
  institution_id: string
  created_at: string
}

export interface Course {
  id: string
  name: string
  code: string | null
  department_id: string
  typical_stage: string | null
  is_active: boolean
  created_at: string
}

export interface CourseSection {
  id: string
  course_id: string
  section_name: string
  semester: string
  created_at: string
}

export interface TeacherAssignment {
  id: string
  teacher_id: string
  course_section_id: string
  created_at: string
}

export interface Feedback {
  id: string
  student_id: string
  institution_id: string
  department_id: string
  programme: string
  study_structure: StudyStructure
  study_stage: string
  university_service: string
  course_id: string | null
  course_section_id: string | null
  custom_course_name: string | null
  feedback_area: string
  feedback_types: string[]
  topic: string | null
  original_text: string
  language_detected: DetectedLanguage | null
  is_anonymous: boolean
  is_sensitive: boolean
  status: FeedbackStatus
  reference_number: string
  submitted_at: string
  analysed_at: string | null
}

/** A course section as the admin Teachers page lists it (admin_department_sections). */
export interface AdminSectionRow {
  section_id: string
  course_id: string
  course_name: string
  section_name: string
  semester: string
  department_id: string
  teacher_names: string[]
}

/** A section label returned inside teacher and invitation rows. */
export interface SectionLabel {
  id: string
  label: string
}

/** An open teacher invitation (admin_teacher_invites). */
export interface TeacherInviteRow {
  id: string
  email: string
  full_name: string
  department_id: string
  department_name: string | null
  sections: SectionLabel[]
  created_at: string
}

/** Most reported issue for a teacher (admin_teacher_performance.top_issues). */
export interface TeacherTopIssue {
  category: string
  count: number
}

export type TeacherTrend = 'improving' | 'steady' | 'declining'

/**
 * Feedback trends for one teacher (admin_teacher_performance).  Restricted
 * feedback is never counted.  The sentiment counts, top issues and trend are
 * null until the teacher has min_responses analysed responses.
 */
export interface TeacherPerformanceRow {
  teacher_id: string
  full_name: string
  email: string
  is_active: boolean
  department_id: string | null
  department_name: string | null
  sections: SectionLabel[]
  response_count: number
  analysed_count: number
  min_responses: number
  enough_responses: boolean
  positive_count: number | null
  neutral_count: number | null
  negative_count: number | null
  top_issues: TeacherTopIssue[] | null
  actions_total: number
  actions_completed: number
  trend: TeacherTrend | null
  last_feedback_at: string | null
}

/** A concern about a teacher or staff member, as an administrator sees it. */
export interface TeacherConcernRow {
  id: string
  /** NULL when the student chose to stay anonymous. */
  student_id: string | null
  is_anonymous: boolean
  department_id: string
  department_name: string | null
  university_service: string
  course_id: string | null
  course_name: string | null
  course_section_id: string | null
  section_name: string | null
  semester: string | null
  custom_course_name: string | null
  feedback_area: string
  topic: string | null
  original_text: string
  sensitive_reason: string | null
  /** The text also mentions a serious concern (harassment, threats…). */
  also_serious: boolean
  reference_number: string
  submitted_at: string
  section_teachers: { id: string; full_name: string }[]
  concerned_teacher_id: string | null
  theme: string | null
  share_with_teacher: boolean
  admin_note: string | null
  reviewed_at: string | null
}

/** An anonymised, thresholded theme a teacher may see about themselves. */
export interface TeacherConcernThemeRow {
  course_section_id: string
  course_name: string
  course_code: string | null
  section_name: string
  semester: string
  theme: string
  student_count: number
}

export interface ExtractedIssue {
  id: string
  feedback_id: string
  issue_type: IssueType
  problem_description: string
  topic: string | null
  sentiment: Sentiment
  semantic_tag: string
  suggested_category: string | null
  ai_confidence: number | null
  review_status: ReviewStatus
  created_at: string
}

export interface IssueCluster {
  id: string
  title: string
  summary: string
  canonical_tag: string
  course_id: string | null
  department_id: string | null
  university_service: string | null
  feedback_area: string | null
  report_count: number
  feedback_share: number | null
  sentiment_primary: Sentiment | null
  trend: TrendDirection
  priority_level: PriorityLevel
  priority_score: number | null
  priority_factors: PriorityFactors | null
  ai_suggested_response: string | null
  ai_suggested_department: string | null
  is_sensitive: boolean
  status: ClusterStatus
  created_at: string
  updated_at: string
}

export interface ClusterFeedback {
  cluster_id: string
  feedback_id: string
  extracted_issue_id: string
}

export interface ClusterTagSynonym {
  id: string
  canonical_tag: string
  synonyms: string[]
  created_at: string
}

export interface Action {
  id: string
  cluster_id: string
  action_type: ActionType
  title: string
  status: ActionStatus
  created_by: string
  responsible_department: string | null
  responsible_person: string | null
  deadline: string | null
  internal_note: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface ActionUpdate {
  id: string
  action_id: string
  student_facing_message: string
  is_published: boolean
  published_by: string | null
  published_at: string | null
  created_at: string
}

/** Student-safe row exposed by the published_action_updates view. */
export interface PublishedActionUpdate {
  id: string
  action_id: string
  student_facing_message: string
  published_at: string | null
  cluster_id: string
  action_type: ActionType
  action_title: string
  action_status: ActionStatus
  feedback_id: string
}

/** Row shape of the feedback_for_teacher security_barrier view. */
export interface TeacherFeedbackRow {
  id: string
  department_id: string
  programme: string
  study_structure: string
  study_stage: string
  university_service: string
  course_id: string | null
  course_section_id: string | null
  custom_course_name: string | null
  feedback_area: string
  feedback_types: string[]
  topic: string | null
  original_text: string
  language_detected: DetectedLanguage | null
  is_anonymous: boolean
  status: FeedbackStatus
  reference_number: string
  submitted_at: string
  analysed_at: string | null
  /** Set only when the student chose to submit with their name. */
  student_name: string | null
  /** Department the student submitted under; set only alongside student_name. */
  student_department: string | null
  /** Student's email for follow-up; set only alongside student_name. */
  student_email: string | null
}

/** Row shape of the extracted_issues_for_teacher view. */
export interface TeacherExtractedIssueRow {
  id: string
  feedback_id: string
  issue_type: IssueType
  problem_description: string
  topic: string | null
  sentiment: Sentiment
  semantic_tag: string
  suggested_category: string | null
  ai_confidence: number | null
  review_status: ReviewStatus
  created_at: string
}

/** Row shape of the clusters_for_teacher view. */
export type TeacherClusterRow = IssueCluster

/** Row returned by the teacher_read_my_actions RPC. */
export interface TeacherActionRow {
  id: string
  cluster_id: string
  action_type: string
  title: string
  status: string
  responsible_department: string | null
  responsible_person: string | null
  deadline: string | null
  created_at: string
  updated_at: string
}

/**
 * Structured AI analysis of a single feedback submission.
 * Written only by the analyze-feedback Edge Function; never stores the
 * original feedback text or any student identity.
 */
export interface FeedbackAnalysis {
  feedback_id: string
  status: AnalysisStatus
  detected_language: DetectedLanguage | null
  english_summary: string | null
  category: string | null
  sentiment: Sentiment | null
  priority: PriorityLevel | null
  responsible_area: string | null
  key_topics: string[] | null
  requires_human_review: boolean
  confidence: number | null
  error_code: AnalysisErrorCode | null
  attempts: number
  created_at: string
  updated_at: string
  completed_at: string | null
}

/** Row shape of the feedback_analysis_for_teacher security_barrier view. */
export type TeacherAnalysisRow = FeedbackAnalysis

// ---------------------------------------------------------------------------
// Priority calculation types
// ---------------------------------------------------------------------------

export interface PriorityFactorDetail {
  score: number
  weight: number
  [key: string]: unknown
}

export interface PriorityFactors {
  frequency: PriorityFactorDetail & { count: number }
  impact: PriorityFactorDetail & { area: string }
  urgency: PriorityFactorDetail & { type: string }
  trend: PriorityFactorDetail & { direction: TrendDirection }
}

export interface PriorityResult {
  level: PriorityLevel
  score: number
  factors: PriorityFactors
}

// ---------------------------------------------------------------------------
// Supabase generated database type (minimal placeholder)
// This will be replaced by supabase gen types output in a future stage.
// ---------------------------------------------------------------------------

export interface Database {
  public: {
    Tables: {
      institutions: { Row: Institution; Insert: Omit<Institution, 'id' | 'created_at'>; Update: Partial<Institution> }
      profiles: { Row: Profile; Insert: Omit<Profile, 'created_at' | 'updated_at'>; Update: Partial<Profile> }
      departments: { Row: Department; Insert: Omit<Department, 'id' | 'created_at'>; Update: Partial<Department> }
      courses: { Row: Course; Insert: Omit<Course, 'id' | 'created_at'>; Update: Partial<Course> }
      course_sections: { Row: CourseSection; Insert: Omit<CourseSection, 'id' | 'created_at'>; Update: Partial<CourseSection> }
      teacher_assignments: { Row: TeacherAssignment; Insert: Omit<TeacherAssignment, 'id' | 'created_at'>; Update: Partial<TeacherAssignment> }
      feedback: { Row: Feedback; Insert: Omit<Feedback, 'id' | 'submitted_at' | 'analysed_at'>; Update: Partial<Feedback> }
      feedback_analysis: { Row: FeedbackAnalysis; Insert: Omit<FeedbackAnalysis, 'created_at' | 'updated_at' | 'completed_at'>; Update: Partial<FeedbackAnalysis> }
      extracted_issues: { Row: ExtractedIssue; Insert: Omit<ExtractedIssue, 'id' | 'created_at'>; Update: Partial<ExtractedIssue> }
      issue_clusters: { Row: IssueCluster; Insert: Omit<IssueCluster, 'id' | 'created_at' | 'updated_at'>; Update: Partial<IssueCluster> }
      cluster_feedback: { Row: ClusterFeedback; Insert: ClusterFeedback; Update: never }
      cluster_tag_synonyms: { Row: ClusterTagSynonym; Insert: Omit<ClusterTagSynonym, 'id' | 'created_at'>; Update: Partial<ClusterTagSynonym> }
      actions: { Row: Action; Insert: Omit<Action, 'id' | 'created_at' | 'updated_at' | 'completed_at'>; Update: Partial<Action> }
      action_updates: { Row: ActionUpdate; Insert: Omit<ActionUpdate, 'id' | 'created_at'>; Update: Partial<ActionUpdate> }
    }
    Views: {
      my_feedback: { Row: Feedback }
      published_action_updates: { Row: PublishedActionUpdate }
      feedback_for_teacher: { Row: TeacherFeedbackRow }
      extracted_issues_for_teacher: { Row: TeacherExtractedIssueRow }
      clusters_for_teacher: { Row: TeacherClusterRow }
      feedback_analysis_for_teacher: { Row: TeacherAnalysisRow }
      cluster_feedback_for_teacher: { Row: { cluster_id: string; feedback_id: string } }
    }
    Functions: {
      admin_department_sections: {
        Args: { p_department_id?: string | null }
        Returns: AdminSectionRow[]
      }
      admin_invite_teacher: {
        Args: {
          p_email: string
          p_full_name: string
          p_department_id: string
          p_section_ids?: string[]
        }
        Returns: { result: 'invited' | 'updated'; invite_id: string | null; teacher_id: string | null }[]
      }
      admin_teacher_invites: {
        Args: Record<string, never>
        Returns: TeacherInviteRow[]
      }
      admin_revoke_teacher_invite: {
        Args: { p_invite_id: string }
        Returns: null
      }
      admin_set_teacher_sections: {
        Args: { p_teacher_id: string; p_section_ids: string[] }
        Returns: null
      }
      admin_set_teacher_active: {
        Args: { p_teacher_id: string; p_active: boolean }
        Returns: null
      }
      admin_teacher_performance: {
        Args: { p_department_id?: string | null }
        Returns: TeacherPerformanceRow[]
      }
      teacher_concerns_for_admin: {
        Args: { p_department_id?: string | null }
        Returns: TeacherConcernRow[]
      }
      review_teacher_concern: {
        Args: {
          p_feedback_id: string
          p_theme: string | null
          p_share_with_teacher?: boolean
          p_concerned_teacher_id?: string | null
          p_admin_note?: string | null
        }
        Returns: null
      }
      teacher_concern_themes: {
        Args: Record<string, never>
        Returns: TeacherConcernThemeRow[]
      }
      submit_feedback: {
        Args: {
          p_department_id: string
          p_programme: string
          p_study_structure: string
          p_study_stage: string
          p_university_service: string
          p_course_id?: string | null
          p_course_section_id?: string | null
          p_custom_course_name?: string | null
          p_feedback_area?: string
          p_feedback_types?: string[]
          p_topic?: string | null
          p_original_text?: string
          p_is_anonymous?: boolean
        }
        Returns: { id: string; reference_number: string }[]
      }
      teacher_acknowledge_cluster: {
        Args: { p_cluster_id?: string }
        Returns: IssueCluster[]
      }
      teacher_read_my_actions: {
        Args: Record<string, never>
        Returns: TeacherActionRow[]
      }
      teacher_create_action: {
        Args: {
          p_cluster_id?: string
          p_title?: string
          p_responsible_department?: string | null
          p_responsible_person?: string | null
          p_deadline?: string | null
        }
        Returns: TeacherActionRow[]
      }
      teacher_update_my_action: {
        Args: {
          p_action_id?: string
          p_title?: string | null
          p_status?: string | null
          p_responsible_department?: string | null
          p_responsible_person?: string | null
          p_deadline?: string | null
        }
        Returns: TeacherActionRow[]
      }
      teacher_publish_update: {
        Args: {
          p_action_id?: string
          p_student_facing_message?: string
        }
        Returns: string
      }
      teacher_read_my_updates: {
        Args: Record<string, never>
        Returns: ActionUpdate[]
      }
      admin_create_action: {
        Args: {
          p_cluster_id?: string
          p_title?: string
          p_status?: string | null
          p_responsible_department?: string | null
          p_responsible_person?: string | null
          p_deadline?: string | null
          p_internal_note?: string | null
          p_student_facing_message?: string | null
        }
        Returns: string
      }
      admin_update_action: {
        Args: {
          p_action_id?: string
          p_title?: string
          p_status?: string
          p_responsible_department?: string | null
          p_responsible_person?: string | null
          p_deadline?: string | null
          p_internal_note?: string | null
        }
        Returns: string
      }
      admin_publish_action_update: {
        Args: {
          p_action_id?: string
          p_student_facing_message?: string
        }
        Returns: string
      }
    }
    Enums: Record<string, never>
  }
}
