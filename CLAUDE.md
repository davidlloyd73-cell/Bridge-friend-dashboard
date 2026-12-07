# CLAUDE.md

## Git

### Git status reporting
- Before reporting whether a repo is ahead, behind or level with origin, ALWAYS run `git fetch` first. Never trust remote-tracking refs without fetching.
- Before claiming a file is untracked or unversioned, verify with `git ls-files --error-unmatch <path>`.

## Writing & Documents

### Deliverables
- Never say an artifact, download or PDF 'follows shortly'. Build it in the same turn, or say clearly that it is not built yet.
- When citing research in papers, check that the attribution matches the actual source (author and organisation) before finalising.
- For printable or PDF output, force light-mode styles with `@media print { color-scheme: light; background: white; color: black; }`.

## Deployment

### Deployment checks
- After any deploy (Netlify or Cloudflare), verify it is live with a cache-busted curl (`curl -s "$URL?cb=$(date +%s)"`) before reporting success.
- If the user says changes aren't live, check the browser cache first.
- Cloudflare static uploads: zip the build folder's *contents*, not the folder itself, because nested folders cause 404s.
- Static-only Workers/Pages sites cannot use runtime secrets. Don't suggest them.
- Before bulk-deleting sites, cross-check repo links and portfolio links, list the candidates, and ask for confirmation.

## Safety

### Bulk changes
For any bulk delete or dedup:
- List what will be removed and what depends on each item.
- Back up the relevant config first.
- Test on one item, confirm the rest still works, then stop for a go-ahead.
- If that test fails or removes something meant to stay, revert and stop.
- Never change behaviour or cost settings as part of a tidy-up without asking.

## Tools & Connectors

### MCP connectors
- At the start of any task that uses Gmail, Netlify, NotebookLM or Drive connectors, do a quick read-only health call first. If auth has failed, tell the user to re-auth via /mcp before trying anything else.
- The NotebookLM connector is unreliable since the rebrand. Fall back to Chrome automation, and confirm which menu item is targeted before any delete action (the menus depend on hover).
- When an MCP server is added or removed, update the memory file that describes it in the same task.
