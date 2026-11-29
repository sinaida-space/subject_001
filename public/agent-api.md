# sinaida.eu agent API

One read-only API on this site: an MCP server at `/mcp` (JSON-RPC 2.0, Streamable HTTP transport). It exposes the portfolio (bio, selected works, and contact channels) as tools, so an agent can query it directly instead of scraping the HTML.

- Server card: [/.well-known/mcp/server-card.json](/.well-known/mcp/server-card.json)
- Protocol: [modelcontextprotocol.io](https://modelcontextprotocol.io/)
- Tools: `get_bio`, `list_projects`, `get_project`, `get_contact`, `list_skills`
- MCP Apps (interactive views in clients that support them):
  - `show_works`: opens a gallery of works with video and live links
  - `portrait`: turns a few words from the conversation into a live shader portrait, also available: [/portrait/](/portrait/)
  - `starway`: one star per day for the last ninety nights, brighter on nights with more calls to this server
- Prompts: `start_a_project` (guided project brief, `core` or `full`), `think_with_sinaida` (guided creative problem-solving method)
- Resources: `https://sinaida.eu/llms.txt` and `https://sinaida.eu/agent-data.json`

No authentication: everything it returns is already public on the site.
Source: [github.com/sinaida-space/subject_001](https://github.com/sinaida-space/subject_001) → `workers/mcp`.
