# Skills — LACUNA (MAL Gap Finder)

Two kinds of skills are available to this project:

## Project-scoped skills — `./.claude/skills/`

These are only active when working inside this repo. Claude Code auto-triggers a
skill when a request matches its `description`.

### brainstorming
- **When:** before any creative/build work — new features, components, behavior changes.
- **What:** turns a rough idea into a fully-formed design/spec through collaborative,
  one-question-at-a-time dialogue.
- Source: obra (openskills.space).

### canvas-design
- **When:** the user asks to create a poster, piece of art, or other static visual
  design as `.png` / `.pdf`.
- **What:** builds an original design philosophy, then expresses it visually.
- Source: Anthropic (openskills.space). See `anthropic-canvas-design/LICENSE.txt`.

### interface-design
- **When:** designing/building/reviewing product UI — dashboards, tools, settings,
  data interfaces (not marketing/landing pages).
- **What:** craft-first interface design (layout hierarchy, tokens, states,
  design-system consistency). Well-suited to LACUNA's own UI work.
- Source: github.com/Dammyjay93/interface-design.

## Global plugin skills — `~/.claude/plugins/` (managed by Claude Code)

Installed via `/plugin`, available in every project (not stored in this repo):
- **superpowers** (`superpowers@superpowers-marketplace`)
- **frontend-design** (`frontend-design@claude-plugins-official`)

Manage these with `/plugin`; their slash commands show up under `/`.

## Not yet installed

These openskills downloads hung and were not added — re-run the `curl` fetches to
add them:
- composio canvas-design
- muratcankoylan context-fundamentals
- muratcankoylan context-optimization
