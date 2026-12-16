// Add credential types to the existing types file
export type PostStatus = 'DRAFT' | 'READY' | 'QUEUED' | 'PUBLISHING' | 'PARTIALLY_PUBLISHED' | 'PUBLISHED' | 'SCHEDULED' | 'FAILED';

export type PlatformPublishStatus =
  | 'NOT_STARTED'
  | 'QUEUED'
  | 'RETRYING'
  | 'PENDING'
  | 'PUBLISHED'
  | 'FAILED'
  | 'MANUAL_REQUIRED';

export interface PlatformStatus {
  status: PlatformPublishStatus;
  url?: string | null;
  platformId?: string | null;
  publishedAt?: string | null;
  error?: string | null;
  threadIds?: string[];
  attempts?: number;
  nextAttemptAt?: string;
}

export interface Post {
  id: string;
  title: string;
  bodyMarkdown: string;
  structuredContent?: string;
  tags: string[];
  coverImageUrl?: string | null;
  status: PostStatus;
  sourceUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  lastAutosavedAt: string;
  platforms: Record<string, PlatformStatus>;
  scheduledAt?: string;
  scheduledPlatforms?: string[];
  platformOverrides?: Record<string, string>;
  metaDescription?: string;
  canonicalUrl?: string;
  seoImageUrl?: string;
}

export type PostSummary = Pick<Post, 'id' | 'title' | 'tags' | 'coverImageUrl' | 'status' |
  'createdAt' | 'updatedAt' | 'platforms' | 'scheduledAt' | 'scheduledPlatforms'> & {
  excerpt: string;
  wordCount: number;
};

export interface PostCreateRequest {
  title: string;
  bodyMarkdown: string;
  structuredContent?: string;
  tags?: string[];
  coverImageUrl?: string;
  sourceUrl?: string;
}

export interface PostAutosaveRequest {
  title?: string;
  bodyMarkdown: string;
  structuredContent?: string;
  tags?: string[];
  platformOverrides?: Record<string, string>;
  coverImageUrl?: string | null;
  metaDescription?: string;
  canonicalUrl?: string;
  seoImageUrl?: string;
}

export interface PublishRequest {
  platforms: string[];
  credentials?: Record<string, PlatformCredentials>;
  scheduledAt?: string;
}

export interface PlatformCredentials {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface PreviewResponse {
  previews: Record<string, FormattedContentResponse>;
}

export interface FormattedContentResponse {
  type: 'SINGLE_BODY' | 'CHUNKED' | 'UNKNOWN';
  title?: string;
  body?: string;
  tags?: string[];
  chunks?: string[];
}

export interface ApiError {
  status: number;
  message: string;
  timestamp: number;
  errors?: Record<string, string[]>;
}

export interface UserResponse {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

export interface CredentialStatusResponse {
  platform: string;
  connected: boolean;
  connectedAt: string;
  /** Non-secret options, e.g. the GitHub repo and folder. */
  settings?: Record<string, string> | null;
}

export interface SaveCredentialRequest {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  settings?: Record<string, string>;
}

// ─── Version history ─────────────────────────────────────────────────────────
export type VersionReason = 'AUTO' | 'MANUAL' | 'PUBLISH' | 'SCHEDULE' | 'PRE_AI' | 'PRE_RESTORE';

export interface VersionSummary {
  id: string;
  title?: string | null;
  reason: VersionReason;
  label?: string | null;
  pinned: boolean;
  wordCount: number;
  savedAt: string;
  preview: string;
}

export interface VersionDetail extends Omit<VersionSummary, 'preview'> {
  postId: string;
  bodyMarkdown: string;
  structuredContent?: string | null;
}

// ─── AI ──────────────────────────────────────────────────────────────────────
export type AiAction =
  | 'fix_grammar' | 'improve_intro' | 'change_tone' | 'shorten' | 'expand'
  | 'suggest_titles' | 'suggest_tags' | 'summarize' | 'meta_description' | 'social_posts';

export interface AiAssistResponse {
  result?: string | null;
  items?: string[] | null;
  sections?: Record<string, string> | null;
}
