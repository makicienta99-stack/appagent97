---
name: github-rest-api
description: "Commit approved changes to the CleanConnect repo with the GitHub REST API and a fine-grained token: Git Data API atomic commits, Contents API, conflicts. Use when building or reviewing the approve-and-commit flow."
---

# GitHub REST API for approved commits

The token is a **fine-grained personal access token** (D-004): this repository only, Contents read/write, Metadata read, **no** Workflows permission, 90-day expiry. It lives in Netlify as `GITHUB_TOKEN`.

**Atomic multi-file commit to `main` (D-002):**
1. `GET /repos/{o}/{r}/git/ref/heads/main` → `object.sha` (head)
2. `GET /repos/{o}/{r}/git/commits/{head}` → `tree.sha`
3. `POST /repos/{o}/{r}/git/trees` with `{ base_tree, tree: [{ path, mode: "100644", type: "blob", content }] }`; use `sha: null` to delete a file
4. `POST /repos/{o}/{r}/git/commits` with `{ message, tree, parents: [head] }`
5. `PATCH /repos/{o}/{r}/git/refs/heads/main` with `{ sha, force: false }`. On 422 (`main` moved), stop and ask for the proposal to be reviewed again.

**Single file:** `PUT /repos/{o}/{r}/contents/{path}` with `message`, base64 `content`, and `sha` (required when updating). Calls must be **serial**: parallel create/update/delete calls conflict.

Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version`. Never log the token, and return generic errors.
