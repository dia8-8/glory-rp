// Accept / refuse / under-18 messages for interviews. Server only.
// Admins edit them on the staff dashboard; stored in site_settings under 'interview_messages'.
import { db } from './db';
import { decisionMessage, dmText } from './messages';

export type InterviewMessages = { accept: string; reject: string; under18: string };

const standard = (status: 'accepted' | 'rejected' | 'under18') => dmText(decisionMessage({ kind: 'interview', category: 'interview' }, status));

/** Used until an admin saves their own. */
export const DEFAULT_INTERVIEW_MESSAGES: InterviewMessages = {
  accept: standard('accepted'),
  reject: standard('rejected'),
  under18: standard('under18'),
};

export async function getInterviewMessages(): Promise<InterviewMessages> {
  const client = db();
  if (!client) return DEFAULT_INTERVIEW_MESSAGES;
  const { data } = await client.from('site_settings').select('value').eq('key', 'interview_messages').maybeSingle();
  const saved = (data?.value ?? {}) as Partial<InterviewMessages>;
  return {
    accept: saved.accept || DEFAULT_INTERVIEW_MESSAGES.accept,
    reject: saved.reject || DEFAULT_INTERVIEW_MESSAGES.reject,
    under18: saved.under18 || DEFAULT_INTERVIEW_MESSAGES.under18,
  };
}
