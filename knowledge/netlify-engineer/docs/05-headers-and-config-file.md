# Custom headers and netlify.toml

Sources:
- https://docs.netlify.com/manage/routing/headers/
- https://docs.netlify.com/build/configure-builds/file-based-configuration/
- https://docs.netlify.com/build/configure-builds/ignore-builds/

## Headers (facts from the docs)
- `netlify.toml`: `[[headers]]` with `for = "/path"` and `[headers.values]`. `_headers` file: path line, indented `Name: value` lines.
- **Custom headers apply only to files Netlify serves from its own store.** They are **not applied to function or edge-function responses or proxied content** — the function must set its own headers (CSP, `Cache-Control`, etc.).
- Wildcards `*` anywhere in a segment; `:placeholders` only at the start of a segment; not both in one segment.
- Multi-value headers: repeat the name in `_headers`, or a multiline string in TOML; they're joined with commas.
- Netlify ignores custom values for `Content-Length`, `Content-Encoding`, `Location` (use redirects), `Set-Cookie` (may be overridden), `Date`, `Server`, and a few others.

## Builds
- `[build] publish`, `functions`, `command`; `ignore` runs a shell command — **exit code 0 skips the build** (saves a 15-credit production deploy on Free).
- `git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- <paths>` returns 0 when none of the paths changed.

## Free plan (D-003)
300 credits/month hard limit; production deploy 15 credits; Deploy Previews free; 2 rate-limit rules per project. Batch approvals into fewer commits.
