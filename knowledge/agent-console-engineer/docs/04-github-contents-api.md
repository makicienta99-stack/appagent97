# GitHub REST: repository contents

Source: https://docs.github.com/en/rest/repos/contents (API version 2026-03-10, read 2026-12-08)

## Get repository content
- `GET /repos/{owner}/{repo}/contents/{path}?ref=<branch|sha>`
- Headers: `Accept: application/vnd.github+json` (or `application/vnd.github.raw+json` for raw bytes, `application/vnd.github.object` for an object), `Authorization: Bearer <token>`, `X-GitHub-Api-Version: 2026-03-10`.
- Fine-grained token permission: **Contents: read**.
- Size: ≤ 1 MB all features; **1–100 MB only `raw` or `object`** media types (`object` returns empty `content`, `encoding: "none"`); > 100 MB not supported.
- Responses: 200, 302, 304, 403, 404. The JSON includes `sha` — needed to update the file.

## Create or update file contents
- `PUT /repos/{owner}/{repo}/contents/{path}`
- Body: `message`, `content` (**base64**), `sha` (**required when updating** — the blob sha you read), `branch`, optional `committer`/`author`.
- Permission: **Contents: write** — plus **Workflows: write** if the path is under `.github/workflows/`. CleanConnect's token has no Workflows permission (D-004), so workflow edits fail by design.
- **Do not run this endpoint and "Delete a file" in parallel** — concurrent requests conflict; use them **serially**.
- Responses: 200 (updated), 201 (created), 404, **409 Conflict** (sha/branch moved), 422 (validation or spammed).

```bash
curl -L -X PUT \
  -H "Accept: application/vnd.github+json" \
  -H "Authorization: Bearer <YOUR-TOKEN>" \
  -H "X-GitHub-Api-Version: 2026-03-10" \
  https://api.github.com/repos/OWNER/REPO/contents/PATH \
  -d '{"message":"my commit message","content":"bXkgbmV3IGZpbGUgY29udGVudHM=","sha":"<current blob sha>","branch":"main"}'
```
One file = one commit. For multi-file proposals use the Git Data API (doc 05).
