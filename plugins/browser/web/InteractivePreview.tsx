'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, RotateCw } from 'lucide-react'
import { createContextAttachment } from '@/lib/composerContext'
import type { SendAttachment } from '@/lib/types'
import type { Action } from '@/lib/browser/preview'
import styles from './preview.module.css'

type Point = { x: number; y: number }
type Region = Point & { width: number; height: number; selector?: string; text?: string }
type Reply = { id?: string; prompt?: string; element?: Region; image?: string; url?: string; last?: string }
async function request(action: Action, id?: string): Promise<Reply> {
  const response = await fetch('/api/browser', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...action, id }),
    keepalive: action.op === 'close',
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Preview unavailable')
  return result
}

export function InteractivePreview({ url, exit, attach }: { url: string; exit: () => void; attach?: (attachment: SendAttachment) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const inputQueue = useRef(Promise.resolve())
  const start = useRef<Point | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const [recording, setRecording] = useState(false)
  const [id, setId] = useState('')
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'Browse' | 'Pick' | 'Mark'>('Browse')
  const [region, setRegion] = useState<Region>()
  const [note, setNote] = useState('')
  const [address, setAddress] = useState(url)
  const [shared, setShared] = useState(false)
  const [last, setLast] = useState('')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState('Starting Chrome…')

  useEffect(() => {
    let disposed = false
    let handle = ''
    const close = () => {
      disposed = true
      if (recorder.current?.state === 'recording') recorder.current.stop()
      if (handle) void request({ op: 'close' }, handle).catch(() => {})
    }
    window.addEventListener('pagehide', close)
    request({ op: 'open', url })
      .then((result) => {
        handle = result.id!
        if (disposed) close()
        else setId(handle)
      })
      .catch((e) => {
        if (!disposed) setError(String(e))
      })
    return () => {
      window.removeEventListener('pagehide', close)
      close()
    }
  }, [url])

  useEffect(() => {
    if (!id) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const frame = await request({ op: 'frame' }, id)
        if (!disposed && mode === 'Browse') {
          const image = new Image()
          image.src = 'data:image/jpeg;base64,' + frame.image
          await image.decode()
          if (disposed) return
          canvas.current?.getContext('2d')?.drawImage(image, 0, 0)
          setAddress(frame.url!)
          setLast(frame.last || '')
          setReady(true)
          setError((current) => (current.includes('screenshot') ? '' : current))
        }
      } catch (e) {
        if (!disposed) setError(String(e))
        if (String(e).includes('expired')) return
      }
      if (!disposed) timer = setTimeout(refresh, document.hidden || mode !== 'Browse' ? 5000 : recording ? 100 : 350)
    }
    void refresh()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [id, mode, recording])

  async function send(action: Action) {
    setError('')
    try {
      return await request(action, id)
    } catch (e) {
      setError(String(e))
    }
  }

  // Preserve input order even if concurrent HTTP requests would arrive out of order.
  function drive(action: Action) {
    inputQueue.current = inputQueue.current.then(async () => {
      await send(action)
    })
  }

  async function toggleControl() {
    setBusy(true)
    try {
      if (shared) {
        if (await send({ op: 'take' })) setShared(false)
      } else {
        await inputQueue.current
        const result = await send({ op: 'share' })
        if (!result?.prompt) return
        setShared(true)
        if (attach) attach(createContextAttachment('browser', 'Browser control', result.prompt, address))
        else await navigator.clipboard.writeText(result.prompt)
        setStatus(attach ? 'Control added to draft' : 'Control copied')
      }
    } catch (e) {
      await send({ op: 'take' })
      setShared(false)
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  function select(next: typeof mode) {
    setMode(next)
    setRegion(undefined)
    start.current = null
    setNote('')
  }
  function position(e: React.PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: Math.floor((1080 * (e.clientX - box.left)) / box.width), y: Math.floor((720 * (e.clientY - box.top)) / box.height) }
  }
  function capture() {
    const copy = document.createElement('canvas')
    copy.width = 1080
    copy.height = 720
    const ctx = copy.getContext('2d')!
    ctx.drawImage(canvas.current!, 0, 0)
    if (region) {
      ctx.strokeStyle = '#ff4161'
      ctx.lineWidth = 4
      ctx.strokeRect(region.x, region.y, region.width, region.height)
    }
    const context = [address, region && JSON.stringify(region), note].filter(Boolean).join('\n')
    if (attach) {
      attach({
        ...createContextAttachment('image', 'Preview.jpg', context),
        type: 'blob',
        data: copy.toDataURL('image/jpeg', 0.9).split(',')[1],
        mimeType: 'image/jpeg',
      })
    } else {
      const link = document.createElement('a')
      link.download = 'preview.png'
      link.href = copy.toDataURL()
      link.click()
    }
    select('Browse')
  }
  function record() {
    if (recorder.current) {
      recorder.current.stop()
      return
    }
    try {
      const stream = canvas.current!.captureStream(10)
      const instance = new MediaRecorder(stream)
      const chunks: Blob[] = []
      instance.ondataavailable = (event) => chunks.push(event.data)
      const timeout = setTimeout(() => {
        if (instance.state === 'recording') instance.stop()
      }, 60000)
      instance.onstop = () => {
        clearTimeout(timeout)
        stream.getTracks().forEach((track) => track.stop())
        recorder.current = null
        setRecording(false)
        const link = document.createElement('a')
        link.href = URL.createObjectURL(new Blob(chunks, { type: instance.mimeType }))
        link.download = instance.mimeType.includes('mp4') ? 'preview.mp4' : 'preview.webm'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 10000)
      }
      instance.start()
      recorder.current = instance
      setRecording(true)
    } catch (e) {
      setError(String(e))
    }
  }

  const driving = ready && !shared && !busy && mode === 'Browse'
  return (
    <div className={styles.preview}>
      <div className={styles.row}>
        {(
          [
            ['back', ArrowLeft],
            ['forward', ArrowRight],
            ['reload', RotateCw],
          ] as const
        ).map(([op, Icon]) => (
          <button key={op} aria-label={op} title={op} disabled={!driving} onClick={() => void send({ op })}>
            <Icon size={14} />
          </button>
        ))}
        <form
          key={address}
          onSubmit={(e) => {
            e.preventDefault()
            void send({ op: 'goto', url: String(new FormData(e.currentTarget).get('url')) })
          }}
        >
          <input name="url" aria-label="Preview address" defaultValue={address} disabled={!driving} />
        </form>
        <button onClick={exit}>Exit preview</button>
      </div>
      <div className={styles.row}>
        {(['Browse', 'Pick', 'Mark'] as const).map((item) => (
          <button key={item} aria-pressed={mode === item} disabled={!ready || shared || busy} onClick={() => select(item)}>
            {item}
          </button>
        ))}
        <button disabled={!ready} aria-pressed={recording} onClick={record}>
          {recording ? 'Stop & save' : 'Record'}
        </button>
        <button
          disabled={!ready || busy || mode !== 'Browse'}
          onClick={toggleControl}
          title="Grant access to this tab until takeover or exit. The draft contains a temporary access key."
        >
          {shared ? 'Take control' : attach ? 'Share with agent' : 'Copy agent controls'}
        </button>
      </div>
      <div className={styles.hint} role="status">
        {error ||
          (!ready
            ? status
            : shared
              ? 'Agent control · ' + (last || status)
              : mode === 'Pick'
                ? 'Click an element to inspect it'
                : mode === 'Mark'
                  ? 'Drag a rectangle around the issue'
                  : recording
                    ? 'Recording up to 60 seconds'
                    : 'You control this tab · Click to focus and type')}
      </div>
      <div className={styles.stage}>
        <div style={{ position: 'relative' }}>
          <canvas
            ref={canvas}
            width={1080}
            height={720}
            aria-label="Interactive browser"
            tabIndex={0}
            style={{ cursor: shared ? 'default' : driving ? 'pointer' : 'crosshair' }}
            onPointerDown={(e) => {
              if (!ready || shared || busy || e.button !== 0) return
              e.currentTarget.focus()
              const p = position(e)
              if (driving) drive({ op: 'click', ...p })
              else if (mode === 'Pick') void send({ op: 'pick', ...p }).then((r) => setRegion(r?.element))
              else {
                start.current = p
                e.currentTarget.setPointerCapture(e.pointerId)
                setRegion(undefined)
              }
            }}
            onPointerMove={(e) => {
              const from = start.current
              if (!from) return
              const p = position(e)
              setRegion({ x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), width: Math.abs(p.x - from.x), height: Math.abs(p.y - from.y) })
            }}
            onLostPointerCapture={() => {
              start.current = null
            }}
            onWheel={(e) => {
              if (driving) void send({ op: 'scroll', x: e.deltaX, y: e.deltaY })
            }}
            onPaste={(e) => {
              if (driving) drive({ op: 'type', text: e.clipboardData.getData('text') })
            }}
            onKeyDown={(e) => {
              if (!driving || e.metaKey || e.ctrlKey || e.key === 'Tab' || e.altKey || ['Shift', 'Escape'].includes(e.key)) return
              e.preventDefault()
              e.stopPropagation()
              drive(e.key.length === 1 ? { op: 'type', text: e.key } : { op: 'key', text: e.key })
            }}
          />
          {region && (
            <div
              className={styles.region}
              style={{ left: region.x / 10.8 + '%', top: region.y / 7.2 + '%', width: region.width / 10.8 + '%', height: region.height / 7.2 + '%' }}
            />
          )}
        </div>
      </div>
      {region?.selector && (
        <code className={styles.hint}>
          {region.selector} {region.text}
        </code>
      )}
      {ready && !shared && (
        <div className={styles.row}>
          {attach && <input placeholder="Add a note to the screenshot" aria-label="Screenshot note" value={note} onChange={(e) => setNote(e.target.value)} />}
          <button onClick={capture}>{attach ? 'Attach screenshot' : 'Save screenshot'}</button>
        </div>
      )}
    </div>
  )
}
