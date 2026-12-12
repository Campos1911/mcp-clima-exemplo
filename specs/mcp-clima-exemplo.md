---
title: "MCP Server de Clima — Exemplo Funcional e Conectável"
status: approved
created_at: "2026-12-11"
type: "prd-spec"
tags: ["mcp", "typescript", "weather", "stdio", "streamable-http", "exemplo"]
github_repo: "Campos1911/mcp-clima-exemplo"
github_epic: "https://github.com/Campos1911/mcp-clima-exemplo/issues/1"
---

# MCP Server de Clima — Exemplo Funcional e Conectável

## 1. Resumo Executivo e Problema

Este projeto entrega um **servidor MCP (Model Context Protocol) de exemplo, funcional e publicável**, que expõe consulta de clima (condições atuais e previsão) via **Tools**, **Resources** e **Prompts**. O servidor roda em **stdio** (para harnesses locais como Claude Desktop, Cursor e VS Code) e em **HTTP Streamable** (para agentes remotos em rede local), sem autenticação no MVP.

O problema: quem quer integrar MCP a agentes frequentemente encontra exemplos incompletos — só uma tool, sem resources, sem prompts, sem configuração de harness ou sem transporte HTTP. Isso gera retrabalho de descoberta do protocolo. Este projeto elimina essa lacuna com um exemplo **mínimo, porém completo nas três capacidades do protocolo**, documentado e testável de ponta a ponta.

**Resultado esperado em uma frase:** um agente externo consegue se conectar ao servidor (stdio ou HTTP), listar suas capacidades e obter clima atual/previsão de uma cidade em menos de 10 minutos seguindo o README.

## 2. Objetivos e Não-Objetivos (Limites de Escopo)

### Objetivos mensuráveis
- **O1.** Publicar servidor MCP que implementa as três primitivas: `tools`, `resources` e `prompts`, com `tools/list`, `resources/list` e `prompts/list` retornando ao menos 3 tools, 1 resource template e 1 prompt.
- **O2.** Suportar `stdio` e `StreamableHTTP` a partir do **mesmo binário/entrypoint**, selecionável por flag ou variável de ambiente.
- **O3.** Ter config de exemplo pronta para **Claude Desktop** (`claude_desktop_config.json`), **Cursor** (`.cursor/mcp.json`) e **VS Code** (`.vscode/mcp.json`), validada manualmente e documentada no README.
- **O4.** Cobertura de testes automatizados ≥ 80% nas camadas `weather-provider` e `handlers` (medida por `vitest --coverage`).
- **O5.** Tempo de resposta p95 < 2 s para tools com cache quente e < 6 s com cache frio (dependência externa: Open-Meteo).

### Não-objetivos (fora deste ciclo)
- **N1.** Sem autenticação, autorização, rate limit distribuído ou multiusuário no HTTP.
- **N2.** Sem banco de dados — cache em memória por processo.
- **N3.** Sem UI/web app; consumo é exclusivamente por clientes MCP.
- **N4.** Sem dados históricos, alertas severos ou mapas.
- **N5.** Sem deploy em nuvem, Docker obrigatório ou CI/CD de publicação no registry MCP (apenas scripts locais).
- **N6.** Sem internacionalização além de pt-BR/en para textos de saída.

## 3. Atores / Personas e Fluxos Principais

### Atores
- **A1. Desenvolvedor(a) de agentes** — quer plugar um MCP real no seu harness e inspecionar o comportamento de tools/resources/prompts.
- **A2. Agente LLM (cliente MCP)** — Claude Desktop, Cursor, VS Code Copilot ou cliente customizado que descobre e chama capacidades.
- **A3. Provedor externo de clima** — Open-Meteo (geocoding + forecast), sem API key.

### Fluxo F1 — Conexão via stdio (caminho feliz)
1. A1 adiciona o servidor ao config do harness (`command: node`, `args: ["dist/index.js", "--stdio"]`).
2. Harness inicia o processo e envia `initialize`.
3. Servidor responde com `serverInfo`, `capabilities` (tools, resources, prompts).
4. Harness envia `tools/list` e exibe as tools ao agente.
5. A2 chama `get_current_weather` com `{ "location": "São Paulo" }`.
6. Servidor geocodifica, busca o clima, retorna `content` textual + `structuredContent` e o registro `_meta` com fonte e horário.

### Fluxo F2 — Conexão via HTTP Streamable (caminho feliz)
1. A1 sobe o servidor: `node dist/index.js --http --port 3000`.
2. A1 configura o harness com `url: "http://localhost:3000/mcp"`.
3. Client faz `POST /mcp` com `initialize` e header `Accept: application/json, text/event-stream`.
4. Servidor devolve `Mcp-Session-Id`; chamadas seguintes reutilizam esse header.
5. Tools/resources/prompts funcionam como em F1.

### Fluxo F3 — Uso de Resource (desvio útil)
1. Agente lê `weather://current/sao-paulo` como contexto antes de responder.
2. Servidor retorna JSON do último snapshot em cache (ou busca e popula).

### Fluxo F4 — Falha do provedor externo (desvio)
1. Open-Meteo retorna timeout/5xx.
2. Servidor retorna erro estruturado `PROVIDER_UNAVAILABLE` com `isError: true` na tool, sem derrubar o processo.
3. Se houver cache válido (< 10 min), serve o cache e marca `"stale": true` no `structuredContent`.

## 4. Requisitos Funcionais

| ID | Prioridade | Requisito |
|----|-----------|-----------|
| **RF-01** | P0 | O servidor deve inicializar via `initialize` e anunciar `capabilities` contendo `tools`, `resources` e `prompts`, além de `serverInfo: { name: "weather-mcp", version }`. |
| **RF-02** | P0 | O entrypoint deve aceitar `--stdio` (default) e `--http`, iniciando o transporte correspondente; em HTTP, escutar na porta de `--port`/`PORT` (default 3000). |
| **RF-03** | P0 | Tool `get_current_weather`: recebe `{ location: string, units?: "metric" \| "imperial" }` e retorna condição atual (temperatura, sensação, umidade, vento, código e descrição). |
| **RF-04** | P0 | Tool `get_forecast`: recebe `{ location: string, days?: 1..7, units?: "metric" \| "imperial" }` e retorna previsão diária (min/max, precipitação, código). Default `days = 3`. |
| **RF-05** | P0 | Tool `search_location`: recebe `{ query: string, limit?: 1..10 }` e retorna candidatos `{ name, country, admin1, latitude, longitude, timezone }`. Default `limit = 5`. |
| **RF-06** | P0 | Resolução de local: se `location` não for coordenadas, usar Open-Meteo Geocoding; se ambíguo, escolher o primeiro resultado e incluir `resolvedLocation` com nome/país/coordenadas no retorno. |
| **RF-07** | P0 | Resource template `weather://current/{slug}` deve retornar o snapshot JSON atual (ou buscar e popular o cache) para a localização resolvida pelo slug. |
| **RF-08** | P0 | Prompt `weather_report` (argumentos: `location`, `audience` ∈ {`leigo`,`agronomo`,`viajante`}, `language` ∈ {`pt-BR`,`en`}) deve retornar mensagem de prompt pronta para gerar um resumo climático. |
| **RF-09** | P0 | Toda tool deve declarar `inputSchema` e `outputSchema` com Zod e retornar `content` (texto legível) **e** `structuredContent` (objeto tipado). |
| **RF-10** | P1 | Cache em memória com TTL de 10 min por chave `(lat,lon,units)`; ao servir cache expirado por falha do provedor, incluir `"stale": true` e `cachedAt`. |
| **RF-11** | P1 | HTTP Streamable deve manter sessão por `Mcp-Session-Id`, aceitar `GET` (stream SSE) e `DELETE` (encerrar sessão) além de `POST`. |
| **RF-12** | P1 | Logs estruturados em JSON para stderr (stdio) e stdout (http), com `level`, `event`, `durationMs`, sem vazar payloads sensíveis. |
| **RF-13** | P1 | `--health` ou `GET /healthz` deve retornar `{ status: "ok", version, uptimeSec }` em HTTP. |
| **RF-14** | P2 | Timeout configurável para o provedor (`WEATHER_TIMEOUT_MS`, default 5000) e retry único em erro 5xx/timeout. |
| **RF-15** | P2 | Modo `--offline-fixtures` que serve respostas fixas de `fixtures/` para testes sem rede. |

## 5. Critérios de Aceite Testáveis

**RF-01**
- [ ] `initialize` retorna `capabilities.tools`, `capabilities.resources` e `capabilities.prompts` não nulos.
- [ ] `serverInfo.name === "weather-mcp"` e `serverInfo.version` segue semver.

**RF-02**
- [ ] `node dist/index.js --stdio` inicia e responde a `initialize` via stdin/stdout.
- [ ] `node dist/index.js --http --port 3000` responde `POST /mcp` com `Mcp-Session-Id`.
- [ ] Sem flags, assume stdio.

**RF-03**
- Dado `{ "location": "São Paulo" }`, quando a tool é chamada, então o resultado contém `temperature`, `humidity`, `windSpeed`, `weatherCode` e `resolvedLocation.name = "São Paulo"`.
- [ ] Com `units: "imperial"`, temperatura em °F (campo `units === "imperial"`).

**RF-04**
- [ ] `days` default retorna exatamente 3 dias; `days: 7` retorna 7; `days: 8` retorna erro de validação `-32602`.

**RF-05**
- [ ] `{ "query": "Campinas" }` retorna ≥ 1 item com `latitude`/`longitude` numéricos e `timezone` IANA válido.

**RF-06**
- [ ] `location: "Curitiba"` retorna `resolvedLocation` com país `"Brazil"`.
- [ ] `location: "não-existe-xyz-123"` retorna erro `LOCATION_NOT_FOUND` com `isError: true`.

**RF-07**
- [ ] `resources/read` em `weather://current/sao-paulo` retorna `application/json` com campos do snapshot.
- [ ] Slug inexistente retorna erro `-32602` com mensagem indicando slug inválido.

**RF-08**
- [ ] `prompts/get` com `{ location: "Recife", audience: "viajante", language: "pt-BR" }` retorna `messages` com `role: "user"` e texto contendo "Recife" e instrução de resumo.
- [ ] `audience` fora do enum retorna `-32602`.

**RF-09**
- [ ] Toda tool listada em `tools/list` tem `inputSchema.type === "object"`.
- [ ] Chamadas válidas retornam `content[0].type === "text"` e `structuredContent` parseável.

**RF-10**
- [ ] Duas chamadas em < 10 min geram apenas 1 requisição ao provedor (verificável por mock/spy).
- [ ] Com provedor mockado em falha após cache válido, retorno tem `stale: true`.

**RF-11**
- [ ] `GET /mcp` com `Mcp-Session-Id` válido abre stream `text/event-stream`.
- [ ] `DELETE /mcp` encerra e chamadas posteriores com o mesmo ID retornam `404`.

**RF-12**
- [ ] Cada linha de log é JSON parseável e contém `level` e `event`.

**RF-13**
- [ ] `GET /healthz` retorna 200 com `status: "ok"` e `version`.

**RF-14**
- [ ] Com mock de latência 10 s e `WEATHER_TIMEOUT_MS=1000`, a chamada falha em ≤ ~1,2 s com `PROVIDER_TIMEOUT`.

**RF-15**
- [ ] Com `--offline-fixtures`, testes passam sem acesso de rede (validável em ambiente com rede desabilitada).

## 6. Arquitetura Sugerida, Modelo de Dados e Contratos/APIs

### Stack (Greenfield — decidida na entrevista)
- **Runtime:** Node.js ≥ 20 (LTS).
- **Linguagem:** TypeScript 5.x, ESM (`"type": "module"`).
- **SDK:** `@modelcontextprotocol/sdk` (versão fixada em `package.json`), `zod` para schemas.
- **HTTP:** `node:http` ou `express` mínimo; `StreamableHTTPServerTransport`.
- **Testes:** `vitest` + `@vitest/coverage-v8`; `msw` ou `undici` mock para Open-Meteo.
- **Build:** `tsc` (ou `tsup`) → `dist/`; bin exposto via `package.json` `bin: { "weather-mcp": "dist/index.js" }`.

### Componentes e responsabilidades
```
src/
├── index.ts              # parse de args/env, escolhe transporte
├── server.ts             # cria McpServer, registra tools/resources/prompts
├── config.ts             # env + defaults + validação
├── transports/
│   ├── stdio.ts          # StdioServerTransport
│   └── http.ts           # StreamableHTTPServerTransport + /healthz
├── weather/
│   ├── provider.ts       # chamadas Open-Meteo (geocoding + forecast)
│   ├── cache.ts          # TTL in-memory
│   └── types.ts          # tipos de domínio
├── handlers/
│   ├── tools.ts          # get_current_weather, get_forecast, search_location
│   ├── resources.ts      # weather://current/{slug}
│   └── prompts.ts        # weather_report
└── log.ts                # logger JSON
fixtures/                 # respostas Open-Meteo para --offline-fixtures
```

**Fluxo de dados:** Client → transporte → McpServer → handler → (cache hit? retorna) → provider (geocode → forecast) → normalização → `content` + `structuredContent`.

### Modelo de dados (em memória)
```ts
type Units = "metric" | "imperial";

interface ResolvedLocation {
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone: string; // IANA
  slug: string;     // kebab-case nome+cidade
}

interface CurrentWeather {
  location: ResolvedLocation;
  units: Units;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  windDirection: number;
  weatherCode: number;
  description: string;  // mapeamento pt-BR do weatherCode
  observedAt: string;   // ISO 8601
  source: "open-meteo";
  stale?: boolean;
  cachedAt?: string;
}

interface ForecastDay {
  date: string;         // YYYY-MM-DD
  tempMin: number;
  tempMax: number;
  precipitationMm: number;
  weatherCode: number;
  description: string;
}

interface Forecast {
  location: ResolvedLocation;
  units: Units;
  days: ForecastDay[];
  source: "open-meteo";
  stale?: boolean;
}

interface CacheEntry<T> { value: T; expiresAt: number; cachedAt: string; }
```

### Contratos MCP (Tools)
| Tool | Input (Zod) | Output estruturado | Erros |
|------|-------------|--------------------|-------|
| `get_current_weather` | `{ location: string (1..120), units?: enum }` | `CurrentWeather` | `LOCATION_NOT_FOUND`, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`, validação `-32602` |
| `get_forecast` | `{ location: string, days?: int 1..7, units?: enum }` | `Forecast` | idem + `-32602` se `days` fora do range |
| `search_location` | `{ query: string (1..120), limit?: int 1..10 }` | `{ results: ResolvedLocation[] }` | `LOCATION_NOT_FOUND` |

Formato de retorno (SDK):
```json
{
  "content": [{ "type": "text", "text": "São Paulo: 24°C, parcialmente nublado..." }],
  "structuredContent": { "...": "CurrentWeather" },
  "isError": false
}
```
Erro:
```json
{
  "content": [{ "type": "text", "text": "Cidade não encontrada: xyz" }],
  "isError": true,
  "structuredContent": { "code": "LOCATION_NOT_FOUND" }
}
```

### Contratos MCP (Resources)
- Template: `weather://current/{slug}`
  - `resources/list` expõe o template com `name`, `description`, `mimeType: "application/json"`.
  - `resources/read` → `{ contents: [{ uri, mimeType: "application/json", text: "<json>" }] }`.
- Erro de slug inválido: código `-32602` (Invalid params).

### Contratos MCP (Prompts)
- `weather_report(location, audience?, language?)`
  - Retorna:
    ```json
    { "description": "Resumo climático para ...",
      "messages": [{ "role": "user", "content": { "type": "text", "text": "..." } }] }
    ```

### Endpoints HTTP (transporte)
- `POST /mcp` — mensagens JSON-RPC; resposta `application/json` ou SSE; headers `Mcp-Session-Id`, `Accept`.
- `GET /mcp` — stream SSE da sessão (requer `Mcp-Session-Id`).
- `DELETE /mcp` — encerra sessão.
- `GET /healthz` — `{ status, version, uptimeSec }`.
- Códigos: `400` sessão ausente/ inválida em GET/DELETE, `404` sessão inexistente, `405` método não suportado, `500` erro interno.

### Provedor externo (Open-Meteo)
- Geocoding: `GET https://geocoding-api.open-meteo.com/v1/search?name=...&count=...&language=pt&format=json`.
- Forecast: `GET https://api.open-meteo.com/v1/forecast?latitude=...&longitude=...&current=...&daily=...&timezone=auto`.
- Sem API key; respeitar uso justo; timeout + 1 retry (RF-14).

### Config de harness (exemplos a documentar)
```jsonc
// claude_desktop_config.json
{ "mcpServers": { "weather": { "command": "node",
  "args": ["/caminho/dist/index.js", "--stdio"] } } }
```
```jsonc
// .vscode/mcp.json
{ "servers": { "weather": { "command": "node", "args": ["./dist/index.js", "--stdio"] } } }
```
```jsonc
// cliente HTTP
{ "mcpServers": { "weather": { "url": "http://localhost:3000/mcp" } } }
```

## 7. Requisitos Não-Funcionais, Segurança e Edge Cases

### Performance
- p95 de tools com cache quente < **200 ms**; cache frio < **6 s** (inclui rede).
- Handshake `initialize` < **100 ms** local.
- Memória do processo < **150 MB** em uso típico (10 sessões HTTP).
- Cache limitado a **500 entradas** com eviction LRU (evita crescimento ilimitado).

### Disponibilidade e resiliência
- Falha do provedor não derruba o processo; erros viram resultado `isError`.
- Timeout default 5 s; retry único em timeout/5xx.
- HTTP: sessões órfãs expiram após 30 min de inatividade.

### Observabilidade
- Logs JSON em stderr (stdio) / stdout (http), campos `ts`, `level`, `event`, `durationMs`, `sessionId?` (nunca payload completo de localização do usuário em nível `info`).
- Contadores em memória expostos em `/healthz` (opcional): `cacheHits`, `cacheMisses`, `providerErrors`.

### Segurança e privacidade
- HTTP escuta em `127.0.0.1` por padrão; bind em `0.0.0.0` só com `--host` explícito e aviso no log.
- Sem auth no MVP — documentar claramente que não deve ser exposto à internet.
- Validar e limitar tamanho de parâmetros (`location ≤ 120`, `query ≤ 120`; `POST` body ≤ **64 KB**).
- Sanitizar slug do resource (apenas `[a-z0-9-]`), prevenindo path/URI injection.
- Não logar coordenadas exatas em nível `info` (privacidade de localização).
- Headers: `Content-Type` estrito, sem CORS aberto (`Access-Control-Allow-Origin` só se `MCP_CORS_ORIGIN` definido).

### Acessibilidade
- Saídas textuais legíveis por leitores de tela (frases completas, unidades explícitas: "24 °C", "12 km/h").

### Edge Cases
- Location vazia/só espaços → `-32602`.
- Unicode/acentos ("São Paulo", "Brasília") → geocoding correto.
- Múltiplos resultados homônimos → primeiro + `resolvedLocation` explícito.
- Coordenadas fora de faixa (±90/±180) → `-32602`.
- `days` = 0, 8, não inteiro → `-32602`.
- Cache expirado + provedor offline → serve stale com `stale: true`.
- Duas chamadas simultâneas para mesma chave → uma requisição (deduplicação in-flight).
- `Mcp-Session-Id` ausente em `GET /mcp` → `400`.
- `POST /mcp` body > 64 KB → `413`.
- Cliente desconecta durante stream → liberar sessão sem vazar memória.
- `--port` ocupada → erro claro no stderr e exit code `1`.
- `WEATHER_TIMEOUT_MS` inválido → validação de config falha no startup com mensagem.

### Testes
- Unitários: normalização, mapeamento de weatherCode, cache TTL/LRU, validação de schemas.
- Integração: `InMemoryTransport` do SDK para tools/resources/prompts; HTTP com `supertest`/`fetch` local.
- Contrato: fixtures reais da Open-Meteo versionadas.
- Cobertura mínima 80% em `weather/` e `handlers/`.

## 8. Suposições (`[SUPOSIÇÃO]`) e Pontos em Aberto (`[EM ABERTO]`)

| Tag | Item | Impacto se errado | Como resolver |
|-----|------|-------------------|---------------|
| `[SUPOSIÇÃO]` | Open-Meteo é o provedor (sem API key, uso gratuito em nível de exemplo). | Troca de provedor exige reescrever `provider.ts` e fixtures. | Abstrair `WeatherProvider` interface (já previsto na arquitetura). |
| `[SUPOSIÇÃO]` | Node.js ≥ 20 LTS disponível no ambiente do usuário. | Build/runtime falham em Node 18. | Declarar `engines` no `package.json` e checar no README. |
| `[SUPOSIÇÃO]` | Saídas em pt-BR por padrão, com opção `en` apenas em prompts. | Textos de tools em pt-BR podem não agradar clientes internacionais. | Tornar descrições de weatherCode configuráveis por `language`. |
| `[SUPOSIÇÃO]` | `Mcp-Session-Id` gerenciado manualmente com `StreamableHTTPServerTransport` por sessão. | Se o SDK mudar a API, adaptação no `http.ts`. | Fixar versão do SDK e cobrir com teste de integração. |
| `[SUPOSIÇÃO]` | Slug do resource derivado de `nome-admin1-país` normalizado. | Colisões entre cidades homônimas. | Incluir coordenadas no slug ou expor `search_location` como fallback. |
| `[SUPOSIÇÃO]` | Não haverá necessidade de streaming parcial de resultados. | Se necessário, exige progress notifications. | Deixar hook para `sendNotification` no handler. |
| `[EM ABERTO]` | Nome final do pacote/bin (`weather-mcp` é placeholder) e escopo npm se for publicar. | Renomear afeta configs de exemplo. | Confirmar antes da Fase de implementação. |
| `[EM ABERTO]` | Versão exata do `@modelcontextprotocol/sdk` a fixar. | APIs de transporte podem divergir entre versões. | `npm view` na implementação e registrar no README. |
| `[EM ABERTO]` | Suporte a Docker é desejado ou apenas execução via `node`? | Impacta escopo de entrega e tempo. | Confirmar com o usuário; hoje fora de escopo (N5). |
| `[EM ABERTO]` | Harness principal de validação (Claude Desktop vs Cursor vs VS Code). | Define qual config será testada de ponta a ponta primeiro. | Fornecer os três, mas validar um como "oficial". |

## 9. Plano de Implementação (Task Breakdown)

Ordem por dependência: fundação → domínio → handlers → transportes → testes → docs.

| # | Tarefa | Objetivo | Arquivos/Áreas | Depende de | Conclusão |
|---|--------|----------|----------------|-----------|-----------|
| **T1** | Scaffold do projeto | `package.json` ESM, `tsconfig`, `vitest`, scripts `build/test/dev`, `engines>=20` | `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore` | — | `npm run build` gera `dist/`; `npm test` roda 1 teste dummy verde. |
| **T2** | Config e logger | Parse de `--stdio/--http/--port/--host/--offline-fixtures`, env `PORT/WEATHER_TIMEOUT_MS/...`, validação, logger JSON | `src/config.ts`, `src/log.ts` | T1 | Flags inválidas falham com mensagem; logger emite JSON parseável. |
| **T3** | Tipos e provider | Interface `WeatherProvider`, cliente Open-Meteo (geocode + forecast), timeout+retry, normalização e mapeamento weatherCode→descrição | `src/weather/types.ts`, `provider.ts` | T1, T2 | Testes com mock retornam `CurrentWeather`/`Forecast` normalizados. |
| **T4** | Cache | TTL 10 min, LRU 500, deduplicação in-flight, `stale` fallback | `src/weather/cache.ts` | T3 | Testes cobrem hit/miss/expiração/stale/concorrência. |
| **T5** | Tools | `get_current_weather`, `get_forecast`, `search_location` com Zod, `content`+`structuredContent`, erros mapeados | `src/handlers/tools.ts` | T3, T4 | `tools/list` lista 3 tools; testes de sucesso e erro passam. |
| **T6** | Resources | Template `weather://current/{slug}`, validação de slug, leitura via cache/provider | `src/handlers/resources.ts` | T4, T5 | `resources/list` e `resources/read` funcionam; slug inválido → `-32602`. |
| **T7** | Prompts | `weather_report` com enums e geração de mensagem pt-BR/en | `src/handlers/prompts.ts` | T3 | `prompts/get` retorna mensagem correta; enum inválido → `-32602`. |
| **T8** | Server core | `McpServer` + registro das três primitivas, `serverInfo` e `capabilities` | `src/server.ts` | T5, T6, T7 | `initialize` anuncia as 3 capabilities; `InMemoryTransport` conecta. |
| **T9** | Transporte stdio | `StdioServerTransport`, entrypoint `--stdio` default | `src/transports/stdio.ts`, `src/index.ts` | T8 | `node dist/index.js --stdio` responde `initialize`. |
| **T10** | Transporte HTTP | `StreamableHTTPServerTransport` por sessão, `POST/GET/DELETE /mcp`, `/healthz`, limites de body, bind local | `src/transports/http.ts` | T8 | `POST /mcp` retorna `Mcp-Session-Id`; GET stream e DELETE funcionam. |
| **T11** | Fixtures offline | Respostas Open-Meteo versionadas + modo `--offline-fixtures` | `fixtures/*.json`, `provider.ts` | T3 | Testes passam sem rede. |
| **T12** | Testes unitários/integração | Cobertura ≥ 80% em `weather/` e `handlers/`; integração HTTP | `tests/**` | T5–T11 | `npm test -- --coverage` verde com metas. |
| **T13** | Configs de harness | `examples/claude_desktop_config.json`, `.vscode/mcp.json`, `.cursor/mcp.json` | `examples/**` | T9, T10 | Cada config validada manualmente contra o servidor. |
| **T14** | README | Quickstart (stdio/HTTP), instalação, config de harness, exemplos de chamada, limitações de segurança | `README.md` | T13 | Um novo usuário conecta em < 10 min seguindo o README. |
| **T15** | Validação E2E | Conectar via 1 harness real, exercitar 3 tools + 1 resource + 1 prompt | manual | T14 | Checklist do README concluído sem erros. |

## 10. Publicação (GitHub)

| Item | Issue |
|---|---|
| Épico | [#1](https://github.com/Campos1911/mcp-clima-exemplo/issues/1) |
| T1 Scaffold do projeto | [#2](https://github.com/Campos1911/mcp-clima-exemplo/issues/2) |
| T2 Config e logger | [#3](https://github.com/Campos1911/mcp-clima-exemplo/issues/3) |
| T3 Tipos e provider | [#4](https://github.com/Campos1911/mcp-clima-exemplo/issues/4) |
| T4 Cache | [#5](https://github.com/Campos1911/mcp-clima-exemplo/issues/5) |
| T5 Tools | [#6](https://github.com/Campos1911/mcp-clima-exemplo/issues/6) |
| T6 Resources | [#7](https://github.com/Campos1911/mcp-clima-exemplo/issues/7) |
| T7 Prompts | [#8](https://github.com/Campos1911/mcp-clima-exemplo/issues/8) |
| T8 Server core | [#9](https://github.com/Campos1911/mcp-clima-exemplo/issues/9) |
| T9 Transporte stdio | [#10](https://github.com/Campos1911/mcp-clima-exemplo/issues/10) |
| T10 Transporte HTTP | [#11](https://github.com/Campos1911/mcp-clima-exemplo/issues/11) |
| T11 Fixtures offline | [#12](https://github.com/Campos1911/mcp-clima-exemplo/issues/12) |
| T12 Testes unitários/integração | [#13](https://github.com/Campos1911/mcp-clima-exemplo/issues/13) |
| T13 Configs de harness | [#14](https://github.com/Campos1911/mcp-clima-exemplo/issues/14) |
| T14 README | [#15](https://github.com/Campos1911/mcp-clima-exemplo/issues/15) |
| T15 Validação E2E | [#16](https://github.com/Campos1911/mcp-clima-exemplo/issues/16) |
