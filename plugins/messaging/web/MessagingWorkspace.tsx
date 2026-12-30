import { addressableSessionKey } from '../../../lib/crossSessionMessagingTypes'
import { Bot, MessageSquare, RefreshCw, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { MessagingWorkspaceModel } from './types'

export function MessagingWorkspace({ messaging }: { messaging: MessagingWorkspaceModel }) {
  const { sessions, selectedSessionId, message, setMessage, loading, sending, feedback, refresh, selectSession, sendMessage } = messaging
  const selected = sessions.find((session) => addressableSessionKey(session) === selectedSessionId)
  const runningCount = sessions.reduce((count, session) => count + Number(session.running), 0)
  return (
    <div id="messaging-workspace" className="brumby-messaging-workspace">
      <header className="brumby-messaging-header">
        <div>
          <h1 className="text-balance">
            <MessageSquare aria-hidden="true" /> Cross-Session Messaging
          </h1>
          <p>Direct handoffs between running and recently active agent sessions.</p>
        </div>
        <div className="brumby-messaging-stats" aria-label="Messaging status">
          <span>
            <b>{sessions.length}</b> reachable
          </span>
          <span className={cn(runningCount > 0 && 'brumby-live')}>
            <b>{runningCount}</b> running
          </span>
          <span>
            <b>{new Set(sessions.map((session) => session.provider)).size}</b> providers
          </span>
          <Button
            variant="outline"
            size="sm"
            className="brumby-hover-control"
            onClick={() => {
              void refresh()
            }}
            disabled={loading}
          >
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      <div className="brumby-messaging-grid">
        <section className="brumby-messaging-panel" aria-labelledby="reachable-sessions-heading">
          <header className="brumby-messaging-panel-head">
            <div>
              <span>Destinations</span>
              <h2 id="reachable-sessions-heading">Reachable Sessions</h2>
            </div>
            <small>Last 6 hours</small>
          </header>

          <div className="brumby-messaging-session-list" role="list" aria-label="Reachable sessions">
            {loading && sessions.length === 0 ? (
              <p className="brumby-messaging-empty">Looking for sessions…</p>
            ) : sessions.length === 0 ? (
              <p className="brumby-messaging-empty">No running or recently active sessions found.</p>
            ) : (
              sessions.map((session) => (
                <div key={addressableSessionKey(session)} role="listitem">
                  <button
                    type="button"
                    className={cn('brumby-hover-control brumby-messaging-session', selectedSessionId === addressableSessionKey(session) && 'brumby-selected')}
                    onClick={() => selectSession(addressableSessionKey(session))}
                    aria-pressed={selectedSessionId === addressableSessionKey(session)}
                  >
                    <span className="brumby-messaging-session-icon">
                      <Bot aria-hidden="true" />
                    </span>
                    <span className="brumby-messaging-session-copy">
                      <strong>{session.title || session.name}</strong>
                      <code translate="no">{session.name}</code>
                    </span>
                    <span className="brumby-messaging-session-meta">
                      <em>
                        {session.provider}
                        {session.providerInstanceId && session.providerInstanceId !== session.provider ? ` · ${session.providerInstanceId}` : ''}
                      </em>
                      <i className={session.running ? 'brumby-running' : undefined}>{session.running ? 'running' : 'recent'}</i>
                    </span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="brumby-messaging-panel brumby-messaging-compose" aria-labelledby="new-message-heading">
          <header className="brumby-messaging-panel-head">
            <div>
              <span>Composer</span>
              <h2 id="new-message-heading">New Message</h2>
            </div>
            <small>{selected?.running ? 'Live steer' : 'New turn'}</small>
          </header>

          <form
            id="cross-session-message-form"
            className="brumby-messaging-form"
            onSubmit={(event) => {
              event.preventDefault()
              void sendMessage()
            }}
          >
            <div className="brumby-messaging-recipient">
              <span>To</span>
              {selected ? (
                <div>
                  <strong>{selected.title || selected.name}</strong>
                  <code translate="no">{selected.name}</code>
                </div>
              ) : (
                <em>Select a destination session</em>
              )}
            </div>

            <label htmlFor="cross-session-message">Message</label>
            <Textarea
              id="cross-session-message"
              name="message"
              autoComplete="off"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Share a finding, ask a question, or redirect the session…"
              rows={10}
              maxLength={20_000}
              disabled={!selected || sending}
              className="brumby-messaging-textarea"
            />

            <div className="brumby-messaging-form-footer">
              <div aria-live="polite">
                {feedback ? (
                  <p className={cn('brumby-messaging-feedback', feedback.kind === 'error' ? 'brumby-error' : 'brumby-success')}>{feedback.text}</p>
                ) : (
                  <p>Live sessions receive steering input; idle sessions start a new turn.</p>
                )}
              </div>
              <Button type="submit" disabled={!selected || !message.trim() || sending}>
                <Send data-icon="inline-start" aria-hidden="true" />
                {sending ? 'Sending…' : 'Send Message'}
              </Button>
            </div>
          </form>
        </section>
      </div>

      <footer className="brumby-messaging-footer">
        <span>Brumby transport</span>
        Provider SDK + HTTP · Windows, macOS, and Linux · no tmux or Unix socket required
      </footer>
    </div>
  )
}
