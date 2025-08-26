import type { NextRequest } from "next/server"

export async function POST(request: NextRequest) {
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    start(controller) {
      // Proxy to Flask backend and bridge SSE -> JSON lines
      proxyToFlask(request, controller, encoder)
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Transfer-Encoding": "chunked",
    },
  })
}

async function proxyToFlask(request: NextRequest, controller: ReadableStreamDefaultController, encoder: TextEncoder) {
  const sendError = (msg: string) => {
    const data = JSON.stringify({ type: "result", success: false, message: msg }) + "\n"
    controller.enqueue(encoder.encode(data))
    controller.close()
  }

  try {
    // Forward raw body directly to backend (JSON)
    const backendResp = await fetch("http://localhost:5000/api/merge-srt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await request.text(),
    })

    if (!backendResp.body) {
      sendError("No response body from backend")
      return
    }

    const reader = backendResp.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const lines = buffer.split("\n")
      buffer = lines.pop() || ""
      for (const raw of lines) {
        const line = raw.trim()
        if (!line) continue
        if (line.startsWith("data:")) {
          const payload = line.slice(5).trim()
          if (payload) {
            controller.enqueue(encoder.encode(payload + "\n"))
          }
        }
      }
    }

    controller.close()
  } catch (error: any) {
    sendError(`Proxy error: ${error?.message || String(error)}`)
  }
}
