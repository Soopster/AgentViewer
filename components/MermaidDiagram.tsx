'use client'

// Apart from CodeRenderers, which every code block and diff uses: the diagram library brings a 1.5MB layout
// engine, and a page that shows no diagram should not fetch and compile it.
import { memo, useMemo } from 'react'
import { renderMermaidSVG } from 'beautiful-mermaid'
import { FencedCodeBlock } from './CodeRenderers'

export const MermaidDiagram = memo(function MermaidDiagram({ codeString }: { codeString: string }) {
  const rendered = useMemo(() => {
    try {
      return {
        svg: renderMermaidSVG(codeString, {
          bg: 'var(--surface)',
          fg: 'var(--text)',
          line: 'var(--text-3)',
          accent: 'var(--violet)',
          muted: 'var(--text-3)',
          surface: 'var(--surface-2)',
          border: 'var(--border-2)',
          font: "'IBM Plex Sans', sans-serif",
          transparent: true,
        }),
        error: '',
      }
    } catch (err) {
      return {
        svg: '',
        error: err instanceof Error ? err.message : 'Unable to render Mermaid diagram.',
      }
    }
  }, [codeString])

  if (rendered.error) {
    return (
      <div>
        <div
          style={{
            margin: '10px 0 0',
            padding: '8px 10px',
            border: '1px solid rgba(248,113,113,0.26)',
            borderRadius: '6px 6px 0 0',
            background: 'rgba(248,113,113,0.08)',
            color: 'var(--red, #f87171)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            lineHeight: 1.5,
          }}
        >
          Mermaid render failed: {rendered.error}
        </div>
        <FencedCodeBlock language="mermaid" codeString={codeString} />
      </div>
    )
  }

  return (
    <div style={{ margin: '10px 0' }}>
      <div
        style={{
          padding: 12,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: 'var(--surface)',
          overflowX: 'auto',
        }}
      >
        <div className="brumby-mermaid" style={{ minWidth: 0 }} dangerouslySetInnerHTML={{ __html: rendered.svg }} />
      </div>
      <details
        style={{
          marginTop: 6,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: 'var(--surface-2)',
        }}
      >
        <summary
          style={{
            cursor: 'pointer',
            padding: '6px 10px',
            color: 'var(--text-3)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            letterSpacing: '0.05em',
            userSelect: 'none',
          }}
        >
          Mermaid source
        </summary>
        <div style={{ borderTop: '1px solid var(--border)' }}>
          <FencedCodeBlock language="mermaid" codeString={codeString} margin={0} />
        </div>
      </details>
    </div>
  )
})
