import type { NextRequest } from "next/server"

export async function POST(request: NextRequest) {
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    start(controller) {
      // Forward to Flask backend and bridge SSE -> pure JSON lines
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
    const formData = await request.formData()

    // 将表单转发给 Flask 后端
    const backendResp = await fetch("http://localhost:5000/api/split-audio", {
      method: "POST",
      body: formData as any,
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

      // Split SSE by lines
      const lines = buffer.split("\n")
      buffer = lines.pop() || ""
      for (const raw of lines) {
        const line = raw.trim()
        if (!line) continue
        if (line.startsWith("data:")) {
          // Remove 'data:' prefix and forward as pure JSON line
          const payload = line.slice(5).trim()
          if (payload) {
            controller.enqueue(encoder.encode(payload + "\n"))
          }
        }
      }
    }

    // End of stream
    controller.close()
  } catch (error: any) {
    sendError(`Proxy error: ${error?.message || String(error)}`)
  }
}
