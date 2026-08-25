# Web-Components-Book

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill.

Key routing rules:
- Product ideas/brainstorming → invoke /niggle
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec

## Tests

```bash
node --test 'js/**/*.test.js'
```

Node's built-in runner, no dependencies and no config. Do NOT run `node --test js/`
without the glob: it tries to execute `canvas-block.js` and friends as test files,
and they reference `HTMLElement`, which does not exist in Node.

`js/layout-trace.js` is pure data and is covered here. Anything that needs a DOM
is covered by `compare.html`, which asserts a zero-pixel diff between a
probe-measured block and a trace-fed one, and prints `VERDICT EXACT MATCH` plus
`VERDICT LOSSLESS ROUND TRIP` to the console. Serve the repo over HTTP to open it;
ES modules do not load over `file://`.

```bash
python3 -m http.server 8931   # then open http://127.0.0.1:8931/compare.html
```
