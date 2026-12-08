"""Example 03: validate CleanConnect's agents and skills — the checks agent-builder runs before handing
a change to the leader. Usage: python3 03-validate-team.py <repo root>  (exit 1 on any problem)."""
import pathlib, re, sys, yaml

KNOWN = {"name", "description", "tools", "disallowedTools", "model", "permissionMode", "mcpServers", "hooks",
         "maxTurns", "autoCompactWindow", "skills", "initialPrompt", "memory", "effort", "background",
         "omitClaudeMd", "isolation", "color", "personality"}   # color/personality: CleanConnect extras
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
problems = []

def front(path):
    text = path.read_text()
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not m:
        problems.append(f"{path}: no frontmatter"); return {}, ""
    return yaml.safe_load(m.group(1)) or {}, m.group(2)

skills = {p.parent.name for p in (root / ".claude/skills").glob("*/SKILL.md")}
for p in sorted((root / ".claude/skills").glob("*/SKILL.md")):
    fm, _ = front(p)
    if not fm.get("description"): problems.append(f"{p}: missing description")
    elif len(fm["description"]) > 1536: problems.append(f"{p}: description over 1,536 chars")
    if fm.get("disable-model-invocation"): problems.append(f"{p}: cannot be preloaded (disable-model-invocation)")

agents = sorted((root / ".claude/agents").glob("*.md"))
for p in agents:
    fm, body = front(p)
    name = fm.get("name", "")
    for f in ("name", "description"):
        if not fm.get(f): problems.append(f"{p}: missing {f}")
    for k in set(fm) - KNOWN: problems.append(f"{p}: unknown field '{k}' (ignored silently by Claude Code)")
    if ":" in name: problems.append(f"{p}: ':' not allowed in name")
    for s in fm.get("skills", []) or []:
        if s not in skills: problems.append(f"{p}: skill '{s}' does not exist")
    dis = str(fm.get("disallowedTools", ""))
    if name != "orchestrator" and "Agent" not in dis: problems.append(f"{p}: experts must disallow Agent")
    if name == "orchestrator" and "Agent(" not in str(fm.get("tools", "")): problems.append(f"{p}: orchestrator needs Agent(...)")
    if "## Before you answer" not in body: problems.append(f"{p}: missing 'Before you answer' section")
    elif f"knowledge/{name}/" not in body: problems.append(f"{p}: 'Before you answer' must point to knowledge/{name}/")
    kd = root / "knowledge" / name
    if not (kd / "docs").is_dir() or not any((kd / "docs").iterdir()): problems.append(f"{kd}/docs missing or empty")
    if not (kd / "examples").is_dir() or not any((kd / "examples").iterdir()): problems.append(f"{kd}/examples missing or empty")
    for doc in (kd / "docs").glob("*.md") if (kd / "docs").is_dir() else []:
        if "http" not in doc.read_text(): problems.append(f"{doc}: no source link")

# docs/agent-brains.md must list every agent with the same model as its file
brains = root / "docs/agent-brains.md"
if brains.exists():
    rows = {m.group(1): m.group(2) for m in re.finditer(r"^\| `([a-z-]+)` \| [^|]+ \| (opus|sonnet|haiku)", brains.read_text(), re.M)}
    for p in agents:
        fm, _ = front(p)
        if fm.get("model") not in ("opus", "sonnet", "haiku", "inherit"): problems.append(f"{p}: model must be opus, sonnet or haiku")
        if rows.get(fm.get("name")) != fm.get("model"): problems.append(f"{brains}: model for {fm.get('name')} does not match its agent file")
        if "## Who you are" not in p.read_text(): problems.append(f"{p}: missing 'Who you are' personality section")

print("\n".join(problems) or f"team valid: {len(agents)} agents, {len(skills)} skills, knowledge folders complete, brains table matches")
sys.exit(1 if problems else 0)
