export interface Rule {
  id: number;
  keyword: string;
  reply: string;
  match_mode: "word" | "contains" | "exact";
  sources: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface NormalizedEvent {
  eventId: string;
  source: "comment" | "dm";
  senderId: string;
  username?: string;
  text: string;
  commentId?: string;
}

export interface CommentReplySettingsRow {
  enabled: number;
  reply_text: string;
  updated_at: string;
}
