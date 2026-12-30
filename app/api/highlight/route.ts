import { NextRequest, NextResponse } from 'next/server'
import { highlightCode } from '@/lib/codeHighlight'
import { codeRuns, MAX_CODE_BLOCKS, MAX_CODE_CHARS } from '@/lib/codeRuns'

/** Colours code blocks for the phone app. Null for one in a language nobody here can colour. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { blocks?: unknown } | null
  const blocks = body?.blocks
  if (
    !Array.isArray(blocks) ||
    blocks.length > MAX_CODE_BLOCKS ||
    !blocks.every((block) => typeof block?.language === 'string' && typeof block.text === 'string' && block.text.length <= MAX_CODE_CHARS)
  ) {
    return NextResponse.json({ error: `Send up to ${MAX_CODE_BLOCKS} blocks of at most ${MAX_CODE_CHARS} characters` }, { status: 400 })
  }
  const answers = await Promise.all(
    (blocks as Array<{ language: string; text: string }>).map(async ({ language, text }) => {
      const result = await highlightCode(text, language)
      return result && codeRuns(result.lines)
    }),
  )
  return NextResponse.json({ blocks: answers }, { headers: { 'Cache-Control': 'no-store' } })
}
