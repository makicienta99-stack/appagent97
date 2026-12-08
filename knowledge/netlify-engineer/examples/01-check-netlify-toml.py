"""Proves example 01 parses as TOML and meets CleanConnect's rules. Run: python3 01-check-netlify-toml.py"""
import pathlib, re, subprocess, tempfile, tomllib

cfg = tomllib.loads(pathlib.Path(__file__).with_name("netlify.toml").read_text())
b = cfg["build"]
assert b["publish"] == "public" and b["functions"] == "netlify/functions"
assert b["ignore"].startswith("git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF --")
headers = {h["for"]: h["values"] for h in cfg["headers"]}
csp = headers["/*"]["Content-Security-Policy"]
assert "'unsafe-inline'" not in csp and "'unsafe-eval'" not in csp, "no unsafe CSP"
assert "frame-ancestors 'none'" in csp and "connect-src 'self' https://*.supabase.co" in csp
assert headers["/sw.js"]["Cache-Control"] == "no-cache"
text = pathlib.Path(__file__).with_name("netlify.toml").read_text()
assert not re.search(r"(sb_secret_|sk-ant-|github_pat_|sk_live_)", text), "no secrets in netlify.toml"

# Prove the ignore command semantics in a scratch git repo: exit 0 (skip) when only docs/ changed.
with tempfile.TemporaryDirectory() as d:
    run = lambda *a: subprocess.run(a, cwd=d, capture_output=True, text=True)
    run("git", "init", "-q"); run("git", "config", "user.email", "t@t"); run("git", "config", "user.name", "t")
    for p in ("public/index.html", "docs/a.md"):
        f = pathlib.Path(d, p); f.parent.mkdir(parents=True, exist_ok=True); f.write_text("1")
    run("git", "add", "."); run("git", "commit", "-qm", "base"); base = run("git", "rev-parse", "HEAD").stdout.strip()
    pathlib.Path(d, "docs/a.md").write_text("2"); run("git", "commit", "-qam", "docs only"); docs = run("git", "rev-parse", "HEAD").stdout.strip()
    pathlib.Path(d, "public/index.html").write_text("2"); run("git", "commit", "-qam", "site"); site = run("git", "rev-parse", "HEAD").stdout.strip()
    ignore = lambda a, c: subprocess.run(["bash", "-c", b["ignore"]], cwd=d, env={"CACHED_COMMIT_REF": a, "COMMIT_REF": c, "PATH": "/usr/bin:/bin"}).returncode
    assert ignore(base, docs) == 0, "docs-only change should skip the build"
    assert ignore(docs, site) == 1, "public/ change should build"
print("example 01: netlify.toml valid; CSP strict; ignore skips docs-only commits — passed")
