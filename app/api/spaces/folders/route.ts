import { NextRequest, NextResponse } from 'next/server'
import { completeFolder } from '@/lib/spaces/folders'
import { knownProjects } from '@/lib/spaces/projects'

/** For the "New space" form: the folders a half-typed `path` could mean, or without one the projects sessions ran in. Never for a read-only device (`routeScopes.ts`). */
export async function GET(request: NextRequest) {
  const typed = request.nextUrl.searchParams.get('path') ?? ''
  if (!typed.trim()) return NextResponse.json({ exists: false, folders: await knownProjects() })
  return NextResponse.json(await completeFolder(typed, process.cwd()))
}
