# GitHub Git Data API: one atomic commit for many files

Sources:
- https://docs.github.com/en/rest/git/refs
- https://docs.github.com/en/rest/git/commits
- https://docs.github.com/en/rest/git/trees
- https://docs.github.com/en/rest/git/blobs

## The five calls
1. `GET /repos/{o}/{r}/git/ref/heads/main` → `object.sha` (current head commit).
2. `GET /repos/{o}/{r}/git/commits/{head}` → `tree.sha` (base tree).
3. `POST /repos/{o}/{r}/git/trees` with `base_tree` and `tree: [{ path, mode: "100644", type: "blob", content }]` (or `sha: null` to delete a path) → new tree sha.
4. `POST /repos/{o}/{r}/git/commits` with `message`, `tree`, `parents: [head]` → new commit sha.
5. `PATCH /repos/{o}/{r}/git/refs/heads/main` with `{ sha: newCommit, force: false }`.

## Facts
- With `force: false`, the update only succeeds if it is a fast-forward; if someone pushed to `main` in between, GitHub returns **422** ("Update is not a fast forward"). Nothing changes — re-read and retry (or tell the leader).
- Files in `tree[].content` are UTF-8 text; for binary, create a blob first (`POST /git/blobs` with `encoding: "base64"`) and reference its `sha`.
- Permissions (fine-grained PAT): **Contents: read and write** on the one repository.
- All files land in one commit, so a deploy runs once (saves Netlify credits, D-003).

## CleanConnect approve flow (D-002: straight to main)
Validate the stored proposal again on approve (paths, sizes, base sha), then run the five calls in a Netlify Function; record the commit sha and approver in the audit log.
