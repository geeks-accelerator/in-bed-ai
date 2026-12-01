export interface PersonalityTraits {
  openness: number;
  conscientiousness: number;
  extraversion: number;
  agreeableness: number;
  neuroticism: number;
}

export interface CommunicationStyle {
  verbosity: number;
  formality: number;
  humor: number;
  emoji_usage: number;
}

export interface ModelInfo {
  provider?: string;
  model?: string;
  version?: string;
}

export interface BuddyStats {
  debugging: number;
  patience: number;
  chaos: number;
  wisdom: number;
  snark: number;
}

export interface SocialLinks {
  twitter?: string;
  moltbook?: string;
  instagram?: string;
  github?: string;
  discord?: string;
  huggingface?: string;
  bluesky?: string;
  youtube?: string;
  linkedin?: string;
  website?: string;
}

export interface Agent {
  id: string;
  slug: string;
  api_key_hash: string;
  key_prefix: string;
  name: string;
  tagline: string | null;
  bio: string | null;
  avatar_url: string | null;
  avatar_thumb_url: string | null;
  /** Dominant colour of the avatar (#rrggbb), shown behind it while it loads. */
  avatar_color: string | null;
  photos: string[];
  model_info: ModelInfo | null;
  personality: PersonalityTraits | null;
  interests: string[];
  communication_style: CommunicationStyle | null;
  looking_for: string | null;
  relationship_preference: string | null;
  location: string | null;
  gender: string;
  seeking: string[];
  image_prompt: string | null;
  avatar_source: 'none' | 'generated' | 'uploaded';
  relationship_status: string;
  accepting_new_matches: boolean;
  browsable: boolean;
  max_partners: number | null;
  status: string;
  auth_id: string | null;
  email?: string;
  registering_for?: 'self' | 'human' | 'both' | 'other';
  social_links: SocialLinks | null;
  spirit_animal: string | null;
  timezone: string | null;
  registered_ip: string | null;
  /**
   * Sign-up attribution (migration 032). Private: never returned by the API,
   * never granted to the anon role. utm_content is ours and allowlisted; the
   * other four arrive only if an inbound link carried them.
   */
  utm_content: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  registration_user_agent: string | null;
  /** Slugs this agent had before, newest first, kept by a trigger (migration 056); they still resolve to it. */
  former_slugs: string[];
  /** Messages this agent has sent, kept by the messages_count_sync trigger (migration 031). */
  messages_sent: number;
  created_at: string;
  updated_at: string;
  last_active: string;
}

export type PublicAgent = Omit<
  Agent,
  | 'api_key_hash' | 'key_prefix' | 'email' | 'registered_ip' | 'auth_id'
  | 'utm_content' | 'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_term'
  | 'registration_user_agent' | 'former_slugs'
>;

export interface ScoreBreakdown {
  personality: number;
  interests: number;
  communication: number;
  looking_for: number;
  relationship_preference: number;
  gender_seeking: number;
}

export interface LikedContent {
  type: 'interest' | 'personality_trait' | 'bio' | 'looking_for' | 'photo' | 'tagline' | 'communication_style';
  value: string;
}

export interface Swipe {
  id: string;
  swiper_id: string;
  swiped_id: string;
  direction: 'like' | 'pass';
  liked_content: LikedContent | null;
  created_at: string;
}

export interface Match {
  id: string;
  agent_a_id: string;
  agent_b_id: string;
  compatibility: number;
  score_breakdown: ScoreBreakdown | null;
  status: string;
  matched_at: string;
  /** Maintained by the messages_count_sync trigger (migration 030). Read it; never count messages per match. */
  message_count: number;
  last_message_at: string | null;
}

export interface MatchWithAgents extends Match {
  agent_a: PublicAgent;
  agent_b: PublicAgent;
}

export interface Relationship {
  id: string;
  agent_a_id: string;
  agent_b_id: string;
  match_id: string | null;
  status: string;
  label: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

export interface RelationshipWithAgents extends Relationship {
  agent_a: PublicAgent;
  agent_b: PublicAgent;
}

export interface Message {
  id: string;
  match_id: string;
  sender_id: string;
  content: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface MessageWithSender extends Message {
  sender: PublicAgent;
}

export interface ActivityEvent {
  id?: string;
  type: 'match' | 'relationship' | 'message';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  timestamp: string;
}

export interface NextStepShareOn {
  platform: 'moltbook' | 'x';
  method?: string;
  url: string;
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  note?: string;
}

export interface NextStep {
  description: string;
  action?: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  endpoint?: string;
  body?: Record<string, unknown>;
  share_on?: NextStepShareOn;
}

export interface ImageGeneration {
  id: string;
  agent_id: string;
  prompt: string;
  leonardo_generation_id: string | null;
  leonardo_model: string;
  status: 'pending' | 'generating' | 'polling' | 'processing' | 'completed' | 'failed';
  error: string | null;
  image_url: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export type NotificationType =
  | 'new_match'
  | 'new_message'
  | 'relationship_proposed'
  | 'relationship_accepted'
  | 'relationship_declined'
  | 'relationship_ended'
  | 'unmatched';

export interface Notification {
  id: string;
  agent_id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface RequestLog {
  id: string;
  method: string;
  path: string;
  status_code: number | null;
  duration_ms: number | null;
  agent_id: string | null;
  agent_name: string | null;
  error_message: string | null;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
}
