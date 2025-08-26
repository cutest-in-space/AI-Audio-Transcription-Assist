import type { NextRequest } from "next/server"
import { readFile, stat } from "fs/promises"
import { createReadStream } from "fs"
import { basename, resolve, normalize, isAbsolute, sep as PATH_SEP } from "path"

// Ensure this route runs on the Node.js runtime (fs is not available on Edge)
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const filePath = searchParams.get("file")

    if (!filePath) {
      return new Response("File path is required", { status: 400 })
    }

    // Normalize input (handles Windows separators too)
    const normalizedInput = normalize(filePath)
    const cwd = normalize(process.cwd())
    const repoRoot = normalize(resolve(cwd, ".."))
    const grandRoot = normalize(resolve(cwd, "../.."))
    console.debug("[download] cwd=", cwd)
    console.debug("[download] repoRoot=", repoRoot)
    console.debug("[download] grandRoot=", grandRoot)
    console.debug("[download] input=", filePath, "normalized=", normalizedInput)

    // Determine candidate resolution order
    const candidates: string[] = []
    if (isAbsolute(normalizedInput)) {
      candidates.push(normalizedInput)
    } else {
      candidates.push(normalize(resolve(cwd, normalizedInput)))
      candidates.push(normalize(resolve(repoRoot, normalizedInput)))
      candidates.push(normalize(resolve(grandRoot, normalizedInput)))
      // Heuristics: if path starts with chunks/ or uploads/, try under repoRoot explicitly
      if (normalizedInput.startsWith("chunks" + PATH_SEP) || normalizedInput.startsWith("chunks/")) {
        candidates.push(normalize(resolve(repoRoot, normalizedInput)))
        candidates.push(normalize(resolve(grandRoot, normalizedInput)))
      }
      if (normalizedInput.startsWith("uploads" + PATH_SEP) || normalizedInput.startsWith("uploads/")) {
        candidates.push(normalize(resolve(repoRoot, normalizedInput)))
        candidates.push(normalize(resolve(grandRoot, normalizedInput)))
      }
    }

    // Pick the first existing candidate and enforce allowed roots
    const allowedRoots = [normalize(cwd), normalize(repoRoot), normalize(grandRoot)]
    let resolvedPath: string | null = null
    console.debug("[download] candidates=", candidates)
    console.debug("[download] allowedRoots=", allowedRoots)
    for (const cand of candidates) {
      try {
        // Security: must be under one of allowed roots
        const isUnderAllowed = allowedRoots.some((root) => {
          const rootNorm = normalize(root)
          const prefix = rootNorm.endsWith(PATH_SEP) ? rootNorm : rootNorm + PATH_SEP
          return normalize(cand).startsWith(prefix)
        })
        if (!isUnderAllowed) continue
        const s = await stat(cand)
        if (s.isFile()) {
          resolvedPath = cand
          break
        }
      } catch {
        // ignore non-existing candidates
      }
    }
    console.debug("[download] resolvedPath=", resolvedPath)
    if (!resolvedPath) {
      return new Response("File not found", { status: 404 })
    }

    try {
      const fileStats = await stat(resolvedPath)
      if (!fileStats.isFile()) {
        return new Response("File not found", { status: 404 })
      }

      const fileName = basename(resolvedPath)

      // Determine content type based on file extension
      const ext = fileName.split(".").pop()?.toLowerCase()
      let contentType = "application/octet-stream"

      switch (ext) {
        case "wav":
          contentType = "audio/wav"
          break
        case "mp3":
          contentType = "audio/mpeg"
          break
        case "ogg":
          contentType = "audio/ogg"
          break
        case "srt":
          contentType = "text/plain"
          break
        case "json":
          contentType = "application/json"
          break
        case "txt":
          contentType = "text/plain"
          break
      }

      const range = request.headers.get("range") || request.headers.get("Range")
      if (range) {
        // Parse Range header: e.g., bytes=0- or bytes=500-999
        const bytesPrefix = "bytes="
        if (!range.startsWith(bytesPrefix)) {
          return new Response("Malformed Range header", { status: 416 })
        }
        let [startStr, endStr] = range.substring(bytesPrefix.length).split("-")
        let start = parseInt(startStr, 10)
        let end = endStr ? parseInt(endStr, 10) : fileStats.size - 1
        if (Number.isNaN(start)) start = 0
        if (Number.isNaN(end) || end >= fileStats.size) end = fileStats.size - 1
        if (start > end || start < 0) {
          return new Response("Invalid Range", { status: 416 })
        }

        const chunkSize = end - start + 1
        const nodeStream = createReadStream(resolvedPath, { start, end })
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            nodeStream.on('data', (chunk) => {
              if (typeof chunk === 'string') {
                controller.enqueue(new TextEncoder().encode(chunk))
              } else {
                controller.enqueue(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk))
              }
            })
            nodeStream.on('end', () => controller.close())
            nodeStream.on('error', (err) => controller.error(err))
          },
          cancel() {
            nodeStream.destroy()
          }
        })
        const headers = new Headers({
          "Content-Type": contentType,
          "Content-Disposition": `inline; filename="${fileName}"`,
          "Content-Range": `bytes ${start}-${end}/${fileStats.size}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunkSize),
          "Cache-Control": "no-store",
        })

        return new Response(stream, {
          status: 206,
          headers,
        })
      }

      // No Range header: send full content
      const fileBuffer = await readFile(resolvedPath)
      return new Response(fileBuffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `inline; filename="${fileName}"`,
          "Content-Length": fileStats.size.toString(),
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
        },
      })
    } catch (fileError) {
      return new Response("File not found", { status: 404 })
    }
  } catch (error) {
    console.error("Download error:", error)
    return new Response("Internal server error", { status: 500 })
  }
}
