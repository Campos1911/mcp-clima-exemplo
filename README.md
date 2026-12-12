# MCP Clima Exemplo

Servidor MCP de exemplo, funcional e conectável a harnesses de agentes (Claude Desktop, Cursor, VS Code), com consulta de clima via **Tools**, **Resources** e **Prompts**, em `stdio` e `HTTP Streamable`.

## Status

Em especificação. A especificação técnica e de produto está em [`specs/mcp-clima-exemplo.md`](specs/mcp-clima-exemplo.md).

## Escopo resumido

- **Tools:** `get_current_weather`, `get_forecast`, `search_location`
- **Resource:** `weather://current/{slug}`
- **Prompt:** `weather_report`
- **Stack:** TypeScript + `@modelcontextprotocol/sdk`
- **Provedor:** Open-Meteo (sem API key)

## Segurança

O modo HTTP não possui autenticação no MVP e escuta em `127.0.0.1` por padrão. Não exponha o servidor à internet.
