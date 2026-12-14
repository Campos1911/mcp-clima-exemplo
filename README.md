# MCP Clima Exemplo

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D%2020-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Protocol: MCP](https://img.shields.io/badge/Protocol-MCP-6E4AFF)](https://modelcontextprotocol.io/)
[![Transport: stdio | HTTP](https://img.shields.io/badge/transport-stdio%20%7C%20HTTP-informational)](https://modelcontextprotocol.io/docs/concepts/transports)
[![Purpose: MCP study](https://img.shields.io/badge/purpose-MCP%20study-yellow)](https://modelcontextprotocol.io/)

Um **projeto de estudos** para entender, na prática, o **Model Context Protocol (MCP)** — não um produto. O objetivo é cobrir as três primitivas do protocolo (**Tools**, **Resources** e **Prompts**), o handshake de inicialização, os transportes `stdio` e HTTP Streamable, a validação de entrada e os erros JSON-RPC, em um servidor funcional e conectável a harnesses de agentes (Claude Desktop, Cursor, VS Code).

O domínio escolhido foi **clima** porque o provedor [Open-Meteo](https://open-meteo.com/) é gratuito e não exige API key — assim o foco permanece no protocolo, não em credenciais ou integrações pagas.

- **Stack:** TypeScript (ESM) + Node.js >= 20
- **Provedor de clima:** [Open-Meteo](https://open-meteo.com/) (sem API key)
- **Transportes:** `stdio` (padrão) e HTTP Streamable (`/mcp`)

> **Não é production-ready.** Este projeto não possui autenticação multi-tenant, SLA, rate limit por usuário nem persistência. É material de aprendizado e referência.

> Status de implementação: o servidor está implementado de ponta a ponta conforme a [spec](specs/mcp-clima-exemplo.md) — domínio/config/cache/provider, handlers (tools/resources/prompts), bootstrap MCP e transportes `stdio`/HTTP. Tarefas **T1–T15 concluídas e validadas** (E2E stdio/HTTP); a validação E2E ([#16](https://github.com/Campos1911/mcp-clima-exemplo/issues/16)) está fechada.

## O que este projeto demonstra

- **Tools com contrato tipado** — `inputSchema`/`outputSchema` com Zod e retorno em `content` + `structuredContent`.
- **Resource template com resolução de slug** — `weather://current/{slug}`, com slug canônico, alias curto e validação do formato `[a-z0-9-]`.
- **Prompt com enums e i18n** — `weather_report` com `audience`/`language` restritos e mensagem pronta para o modelo.
- **Handshake e capacidades** — `initialize` anunciando `tools`, `resources` e `prompts`.
- **Transportes `stdio` e HTTP Streamable** — sessão por `Mcp-Session-Id`, `POST`/`GET`/`DELETE /mcp` e `/healthz`.
- **Erros JSON-RPC** — validação retornando `-32602`, falhas de negócio com `isError: true` (ex.: `LOCATION_NOT_FOUND`) e códigos de provedor.
- **Resiliência** — cache em memória com TTL, deduplicação in-flight, timeout configurável e retry.
- **Modo offline determinístico** — `--offline-fixtures` para testar sem rede.
- **Testes E2E com o SDK oficial** — fluxos stdio/HTTP exercitados com `@modelcontextprotocol/sdk`.

### Roteiro rápido de estudo

1. **Tools** — comece por `src/handlers/tools.ts` e observe schema, `structuredContent` e `isError`.
2. **Resource** — siga `src/handlers/resources.ts` para ver o template e a resolução de slug.
3. **Prompt** — veja `src/handlers/prompts.ts` para enums, i18n e montagem da mensagem.
4. **Transportes** — compare `src/transports/stdio.ts` e `src/transports/http.ts` (sessão, SSE, `/healthz`).
5. **Erros** — percorra validação, erros de domínio e mapeamento JSON-RPC nos handlers e no provider.

## O que o servidor expõe

### Tools

| Tool | Descrição | Parâmetros principais |
|------|-----------|-----------------------|
| `get_current_weather` | Clima atual de uma localização | `location` (string, obrigatório), `units` (`metric` \| `imperial`, padrão `metric`) |
| `get_forecast` | Previsão diária | `location` (string, obrigatório), `days` (1..7, padrão `3`), `units` (`metric` \| `imperial`) |
| `search_location` | Busca/geocodifica localidades | `query` (string, obrigatório), `limit` (1..10, padrão `5`) |

Cada tool retorna:
- `content`: texto legível (ex.: `"São Paulo: 24 °C, parcialmente nublado..."`);
- `structuredContent`: objeto tipado com os campos do resultado;
- `isError: true` em falhas de negócio/provedor (ex.: `LOCATION_NOT_FOUND`, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`).

### Resource

- **Template:** `weather://current/{slug}`
- **MIME:** `application/json`
- **Leitura:** `resources/read` retorna um snapshot JSON do clima atual para o slug informado. O slug canônico retornado pelas tools (ex.: `weather://current/sao-paulo-sao-paulo-brasil`) resolve diretamente, e slugs curtos (ex.: `weather://current/sao-paulo`) são aceitos como alias quando o geocoding encontra a localidade. Slug inválido ou inexistente retorna erro `-32602`.

### Prompt

- **Nome:** `weather_report`
- **Argumentos:** `location` (obrigatório), `audience` (`leigo` \| `agronomo` \| `viajante`, opcional), `language` (`pt-BR` \| `en`, opcional)
- **Retorno:** mensagem `role: "user"` pronta para gerar um resumo climático.

## Pré-requisitos

- Node.js **>= 20** (LTS)
- npm

Verifique:

```bash
node --version
```

## Instalação

```bash
git clone https://github.com/Campos1911/mcp-clima-exemplo.git
cd mcp-clima-exemplo
npm install
```

## Build

```bash
npm run build
```

Gera `dist/` (entrypoint: `dist/index.js`, bin: `weather-mcp`).

## Testes

```bash
npm test
```

Os testes usam Vitest e não dependem de rede quando executados com fixtures/mocks.

## Execução (quickstart)

O entrypoint aceita seleção de transporte por flag (padrão: `stdio`).

### Modo stdio (padrão)

```bash
node dist/index.js --stdio
```

Sem flags, o servidor assume `stdio`:

```bash
node dist/index.js
```

Use este modo para integração local com harnesses que iniciam o processo MCP via comando.

### Modo HTTP (Streamable)

```bash
node dist/index.js --http --port 3000
```

- Endpoint MCP: `http://127.0.0.1:3000/mcp`
- Health check: `http://127.0.0.1:3000/healthz` (retorna `{ "status": "ok", "version", "uptimeSec" }`)

Comportamento esperado do transporte HTTP (conforme spec):
- `POST /mcp` — mensagens JSON-RPC; retorna `Mcp-Session-Id`.
- `GET /mcp` — stream SSE da sessão (requer `Mcp-Session-Id`).
- `DELETE /mcp` — encerra a sessão.
- Códigos relevantes: `400` (sessão ausente/inválida ou JSON inválido), `404` (sessão inexistente), `405` (método não suportado), `413` (body > 64 KB), `415` (`Content-Type` diferente de `application/json`).

### Flags e variáveis de ambiente

| Flag / Env | Padrão | Descrição |
|------------|--------|-----------|
| `--stdio` | padrão | Usa transporte stdio |
| `--http` | — | Usa transporte HTTP Streamable (`--stdio` e `--http` são mutuamente exclusivos) |
| `--port <n>` | `3000` | Porta do HTTP (também via `PORT`) |
| `--host <host>` | `127.0.0.1` | Endereço de bind do HTTP |
| `--offline-fixtures` | desligado | Serve respostas fixas de `fixtures/` (sem rede) |
| `WEATHER_TIMEOUT_MS` | `5000` | Timeout das chamadas ao provedor Open-Meteo (ms) |

Exemplo com variáveis:

```bash
PORT=3000 WEATHER_TIMEOUT_MS=5000 node dist/index.js --http
```

## Configuração nos harnesses

Os arquivos de exemplo prontos estão neste repositório:

- Claude Desktop: [`examples/claude_desktop_config.json`](examples/claude_desktop_config.json)
- VS Code: [`.vscode/mcp.json`](.vscode/mcp.json)
- Cursor: [`.cursor/mcp.json`](.cursor/mcp.json)

> Ajuste o caminho de `dist/index.js` para o caminho real do projeto na sua máquina. Em stdio, prefira caminho absoluto no Claude Desktop/Cursor.

### Claude Desktop

Arquivo (macOS/Linux): `~/Library/Application Support/Claude/claude_desktop_config.json` (ajuste conforme seu SO). Conteúdo de exemplo:

```json
{
  "mcpServers": {
    "weather": {
      "command": "node",
      "args": ["/caminho/absoluto/para/mcp-clima-exemplo/dist/index.js", "--stdio"]
    }
  }
}
```

### VS Code

Arquivo: `.vscode/mcp.json` no workspace (ou configuração equivalente do MCP no VS Code):

```json
{
  "servers": {
    "weather": {
      "command": "node",
      "args": ["./dist/index.js", "--stdio"]
    }
  }
}
```

### Cursor

Arquivo: `.cursor/mcp.json` (ou configuração global de MCP do Cursor):

```json
{
  "mcpServers": {
    "weather": {
      "command": "node",
      "args": ["/caminho/absoluto/para/mcp-clima-exemplo/dist/index.js", "--stdio"]
    }
  }
}
```

### Cliente HTTP (harness com URL)

Para um harness que conecte por URL (modo HTTP), suba o servidor com `--http` e aponte para o endpoint MCP:

```json
{
  "mcpServers": {
    "weather": {
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

## Exemplos de chamada

Os exemplos abaixo mostram os argumentos esperados pelas capacidades MCP (nomes/formatos conforme a spec).

### Tool: `get_current_weather`

Entrada:

```json
{
  "location": "São Paulo",
  "units": "metric"
}
```

Exemplo de `structuredContent` (campos esperados):

```json
{
  "location": {
    "name": "São Paulo",
    "country": "Brasil",
    "admin1": "São Paulo",
    "latitude": -23.55,
    "longitude": -46.63,
    "timezone": "America/Sao_Paulo",
    "slug": "sao-paulo-sao-paulo-brasil"
  },
  "units": "metric",
  "temperature": 24.0,
  "apparentTemperature": 25.0,
  "humidity": 70,
  "windSpeed": 12.0,
  "windDirection": 180,
  "weatherCode": 2,
  "description": "Parcialmente nublado",
  "observedAt": "2026-12-11T12:00",
  "source": "open-meteo"
}
```

Notas:
- `location` também aceita coordenadas `"lat,lon"` (ex.: `"-23.55,-46.63"`).
- `units: "imperial"` retorna temperatura em °F e vento em mph.
- `country` segue o locale do provedor: o Open-Meteo é consultado com `language=pt`, então localidades brasileiras retornam `"Brasil"` (não há normalização de país no servidor). O `slug` é derivado de `nome-admin1-país` normalizado, por isso `sao-paulo-sao-paulo-brasil`.

### Tool: `get_forecast`

Entrada:

```json
{
  "location": "Curitiba",
  "days": 3,
  "units": "metric"
}
```

Retorna `structuredContent` com `location`, `units`, `days[]` (cada dia com `date`, `tempMin`, `tempMax`, `precipitationMm`, `weatherCode`, `description`) e `source`. `days` aceita de 1 a 7 (padrão 3).

### Tool: `search_location`

Entrada:

```json
{
  "query": "Campinas",
  "limit": 5
}
```

Retorna `structuredContent` com `results[]` contendo `name`, `country`, `admin1`, `latitude`, `longitude`, `timezone`, `slug`.

### Resource: `weather://current/{slug}`

Leitura via `resources/read`:

```json
{
  "uri": "weather://current/sao-paulo-sao-paulo-brasil"
}
```

Retorna conteúdo JSON (`mimeType: application/json`) com o snapshot do clima atual da localização resolvida pelo slug. O slug curto `weather://current/sao-paulo` também é aceito como alias.

### Prompt: `weather_report`

Entrada (`prompts/get`):

```json
{
  "name": "weather_report",
  "arguments": {
    "location": "Recife",
    "audience": "viajante",
    "language": "pt-BR"
  }
}
```

Retorna `messages[]` com uma mensagem `role: "user"` contendo instrução para gerar o resumo climático (incluindo a localização e o perfil de audiência).

## Erros e casos comuns

- Localização vazia ou inválida: erro de validação (`-32602`).
- Localização não encontrada: erro de negócio `LOCATION_NOT_FOUND` (`isError: true`).
- Provedor indisponível/timeout: `PROVIDER_UNAVAILABLE` / `PROVIDER_TIMEOUT` (`isError: true`).
- Cache: respostas podem vir do cache em memória (TTL 10 min). Em falha do provedor com cache válido expirado, o retorno pode marcar `"stale": true`.

## Limitações de segurança

- **Sem autenticação no MVP.** O transporte HTTP não possui auth/rate limit.
- **Bind local por padrão:** o HTTP escuta em `127.0.0.1`. Só use `--host 0.0.0.0` se souber o que está fazendo e **nunca exponha este servidor à internet**.
- **Limites de entrada:** parâmetros de localização/query são limitados (até 120 caracteres); body HTTP limitado (64 KB, conforme spec).
- **Slug sanitizado:** o resource aceita apenas slugs no formato `[a-z0-9-]`.
- **Privacidade:** coordenadas exatas não devem ser logadas em nível `info`.
- **Sem segredos:** o provedor Open-Meteo não requer API key; não coloque credenciais em configs.

## Estrutura do projeto

```text
.
├── src/
│   ├── index.ts             # entrypoint (flags, bootstrap e seleção de transporte)
│   ├── config.ts            # parse/validação de flags e env
│   ├── log.ts               # logger JSON (stderr no stdio, stdout no http)
│   ├── server.ts            # McpServer + registro de tools/resources/prompts
│   ├── handlers/
│   │   ├── tools.ts         # get_current_weather, get_forecast, search_location
│   │   ├── resources.ts     # weather://current/{slug}
│   │   └── prompts.ts       # weather_report
│   ├── transports/
│   │   ├── stdio.ts         # transporte stdio
│   │   └── http.ts          # HTTP Streamable (/mcp) + /healthz
│   └── weather/
│       ├── types.ts         # tipos de domínio e mapeamento weatherCode
│       ├── provider.ts      # cliente Open-Meteo (geocoding/forecast/timeout/retry) e provider offline
│       └── cache.ts         # cache TTL + LRU + deduplicação in-flight
├── tests/                   # testes (Vitest)
├── fixtures/                # respostas fixas para modo offline
├── examples/                # configs de harness
├── .vscode/mcp.json
├── .cursor/mcp.json
└── specs/mcp-clima-exemplo.md
```

## Desenvolvimento

```bash
npm run dev
```

Compila TypeScript em modo watch (`tsc --watch`).

## Referência

- Especificação: [`specs/mcp-clima-exemplo.md`](specs/mcp-clima-exemplo.md)
- Issue da tarefa: [#15 — T14 README](https://github.com/Campos1911/mcp-clima-exemplo/issues/15)

## Licença

Distribuído sob a licença **MIT**. Veja [`LICENSE`](LICENSE) para o texto completo.

Você pode usar, copiar, modificar e distribuir o código livremente, desde que preserve o aviso de copyright e a permissão acima. Se este projeto ajudar nos seus estudos, uma atribuição ao repositório é bem-vinda.
