import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Logger } from "../log.js";

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export interface HttpTransportOptions {
  host: string;
  port: number;
  version: string;
  createServer: () => McpServer;
  logger?: Logger;
  sessionIdleTimeoutMs?: number;
}

export interface HttpTransportHandle {
  port: number;
  close(): Promise<void>;
}

interface SessionEntry {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  lastActivity: number;
}

export async function startHttpTransport(options: HttpTransportOptions): Promise<HttpTransportHandle> {
  const sessions = new Map<string, SessionEntry>();
  const sessionIdleTimeoutMs = options.sessionIdleTimeoutMs ?? DEFAULT_SESSION_IDLE_TIMEOUT_MS;
  const startedAt = Date.now();

  if (options.host === "0.0.0.0") {
    options.logger?.warn("http_bind_all_interfaces", {
      host: options.host,
      message: "HTTP escutando em 0.0.0.0; sem auth no MVP, não exponha à internet.",
    });
  }

  const httpServer = createHttpServer(async (req, res) => {
    try {
      await handleRequest(req, res);
    } catch (error) {
      options.logger?.error("http_request_error", {
        method: req.method,
        url: req.url,
        message: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) {
        writeJson(res, 500, { error: "internal_error", message: "Erro interno." });
      } else {
        res.end();
      }
    }
  });

  const cleanupTimer = setInterval(() => {
    void expireIdleSessions();
  }, Math.min(sessionIdleTimeoutMs, 60_000));
  cleanupTimer.unref();

  async function expireIdleSessions(): Promise<void> {
    const now = Date.now();
    for (const [sessionId, entry] of sessions) {
      if (now - entry.lastActivity <= sessionIdleTimeoutMs) {
        continue;
      }
      sessions.delete(sessionId);
      try {
        await entry.transport.close();
      } catch {
        // ignore close errors during expiry
      }
      try {
        await entry.server.close();
      } catch {
        // ignore
      }
      options.logger?.info("http_session_expired", { sessionId });
    }
  }

  function touch(sessionId: string): void {
    const entry = sessions.get(sessionId);
    if (entry) {
      entry.lastActivity = Date.now();
    }
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = url.pathname;

    if (pathname === "/healthz") {
      await handleHealth(req, res);
      return;
    }

    if (pathname === "/mcp") {
      await handleMcp(req, res);
      return;
    }

    writeJson(res, 404, { error: "not_found", message: "Rota não encontrada." });
  }

  async function handleHealth(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      writeJson(res, 405, { error: "method_not_allowed", message: "Método não suportado." });
      return;
    }
    const uptimeSec = Math.floor((Date.now() - startedAt) / 1000);
    writeJson(res, 200, { status: "ok", version: options.version, uptimeSec });
  }

  async function handleMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method?.toUpperCase();

    if (method !== "POST" && method !== "GET" && method !== "DELETE") {
      res.setHeader("Allow", "GET, POST, DELETE");
      writeJson(res, 405, { error: "method_not_allowed", message: "Método não suportado." });
      return;
    }

    if (method === "POST") {
      await handlePost(req, res);
      return;
    }

    if (method === "GET") {
      await handleGet(req, res);
      return;
    }

    await handleDelete(req, res);
  }

  async function handlePost(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const contentType = headerValue(req.headers["content-type"]);
    if (!isJsonContentType(contentType)) {
      writeJson(res, 415, {
        error: "unsupported_media_type",
        message: "Content-Type deve ser application/json.",
      });
      return;
    }

    const sessionId = headerValue(req.headers["mcp-session-id"]);
    if (sessionId) {
      const entry = sessions.get(sessionId);
      if (!entry) {
        writeJson(res, 404, { error: "session_not_found", message: "Sessão não encontrada." });
        return;
      }
      const body = await readJsonBody(req, res);
      if (body === undefined) {
        return;
      }
      touch(sessionId);
      await entry.transport.handleRequest(req, res, body);
      touch(sessionId);
      return;
    }

    const body = await readJsonBody(req, res);
    if (body === undefined) {
      return;
    }

    let initializedSessionId: string | undefined;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (newSessionId: string) => {
        initializedSessionId = newSessionId;
        sessions.set(newSessionId, { transport, server, lastActivity: Date.now() });
      },
    });

    const server = options.createServer();

    transport.onclose = () => {
      const sid = initializedSessionId ?? transport.sessionId;
      if (sid) {
        sessions.delete(sid);
      }
      void server.close().catch(() => undefined);
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, body);

    const sid = initializedSessionId ?? transport.sessionId;
    if (sid && sessions.has(sid)) {
      touch(sid);
    } else if (!sid) {
      // No session was initialized (e.g. invalid initialize request). Clean up.
      try {
        await transport.close();
      } catch {
        // ignore
      }
      try {
        await server.close();
      } catch {
        // ignore
      }
    }
  }

  async function handleGet(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const sessionId = headerValue(req.headers["mcp-session-id"]);
    if (!sessionId) {
      writeJson(res, 400, { error: "invalid_session", message: "Header Mcp-Session-Id é obrigatório." });
      return;
    }
    const entry = sessions.get(sessionId);
    if (!entry) {
      writeJson(res, 404, { error: "session_not_found", message: "Sessão não encontrada." });
      return;
    }
    touch(sessionId);
    await entry.transport.handleRequest(req, res);
    touch(sessionId);
  }

  async function handleDelete(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const sessionId = headerValue(req.headers["mcp-session-id"]);
    if (!sessionId) {
      writeJson(res, 400, { error: "invalid_session", message: "Header Mcp-Session-Id é obrigatório." });
      return;
    }
    const entry = sessions.get(sessionId);
    if (!entry) {
      writeJson(res, 404, { error: "session_not_found", message: "Sessão não encontrada." });
      return;
    }
    touch(sessionId);
    await entry.transport.handleRequest(req, res);
    // transport.onclose will clean up; but ensure removal in case
    sessions.delete(sessionId);
  }

  await listen(httpServer, options.host, options.port);

  const address = httpServer.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : options.port;

  return {
    port: actualPort,
    async close(): Promise<void> {
      clearInterval(cleanupTimer);
      for (const [sessionId, entry] of sessions) {
        sessions.delete(sessionId);
        try {
          await entry.transport.close();
        } catch {
          // ignore
        }
        try {
          await entry.server.close();
        } catch {
          // ignore
        }
      }
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
  };
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function isJsonContentType(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  const [mediaType] = contentType.split(";", 1);
  const normalized = (mediaType ?? "").trim().toLowerCase();
  return normalized === "application/json" || normalized.endsWith("+json");
}

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  if (!res.headersSent) {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage, res: ServerResponse): Promise<unknown | undefined> {
  const contentLengthHeader = headerValue(req.headers["content-length"]);
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      writeJson(res, 413, { error: "payload_too_large", message: "Body excede o limite de 64 KB." });
      return undefined;
    }
  }

  const chunks: Buffer[] = [];
  let total = 0;

  return await new Promise<unknown | undefined>((resolve) => {
    let settled = false;

    const finish = (value: unknown | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
      resolve(value);
    };

    const onData = (chunk: Buffer | string): void => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;
      if (total > MAX_BODY_BYTES) {
        writeJson(res, 413, { error: "payload_too_large", message: "Body excede o limite de 64 KB." });
        req.destroy();
        finish(undefined);
        return;
      }
      chunks.push(buffer);
    };

    const onEnd = (): void => {
      if (settled) {
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      if (raw.trim().length === 0) {
        writeJson(res, 400, { error: "invalid_json", message: "Body JSON inválido." });
        finish(undefined);
        return;
      }
      try {
        finish(JSON.parse(raw) as unknown);
      } catch {
        writeJson(res, 400, { error: "invalid_json", message: "Body JSON inválido." });
        finish(undefined);
      }
    };

    const onError = (): void => {
      if (!res.headersSent) {
        writeJson(res, 400, { error: "invalid_body", message: "Falha ao ler o body da requisição." });
      }
      finish(undefined);
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

async function listen(server: ReturnType<typeof createHttpServer>, host: string, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      if (error.code === "EADDRINUSE") {
        reject(new Error(`A porta ${port} já está em uso em ${host}.`));
        return;
      }
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}
