export function pollSession(query, sessionId) {
  return sessionId ? query.eq('session_id', sessionId) : query.is('session_id', null)
}
