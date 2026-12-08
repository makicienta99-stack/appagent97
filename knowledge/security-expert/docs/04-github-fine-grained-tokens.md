# GitHub fine-grained personal access tokens (D-004)

Source: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens (read 2026-12-08)

## Facts from the docs
- GitHub **recommends fine-grained tokens over classic** whenever possible.
- Fine-grained advantages: limited to **one resource owner**; can be limited to **specific repositories**; **fine-grained permissions** instead of broad scopes; org owners can **require approval**.
- Classic tokens grant access to **all repositories** you can reach — never use one for CleanConnect.
- Creation: *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*; set name, **Expiration**, resource owner, **Repository access: Only select repositories**, then the **minimal permissions** needed.
- Tokens always include **read-only access to all public repositories**.
- Limit: **50 fine-grained tokens** per user. Unused tokens (classic) are removed after a year; GitHub "highly recommends" an expiration.
- Limitations: no Packages, no Checks API, no multi-org access, no outside-collaborator use.
- "Personal access tokens are like passwords" — store as secrets, never in code.
- If the owner is an org requiring approval, the token stays **pending** (public read only) until approved.

## CleanConnect token spec
| Setting | Value |
|---|---|
| Repository access | Only `appagent97` |
| Contents | Read and write |
| Metadata | Read (mandatory) |
| Workflows | **None** (so agents cannot change CI) |
| Everything else | No access |
| Expiration | 90 days, calendar reminder to rotate |
| Storage | Netlify env var `GITHUB_TOKEN`, Functions scope only |

## Review checks
- No token string patterns (`github_pat_`, `ghp_`) in the repo, logs or responses.
- The approve Function only calls `/repos/<owner>/appagent97/...` — hard-code owner/repo server-side, never take them from the request.
