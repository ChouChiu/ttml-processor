# Vocalist Attribution, Agent Typing & AMLL Duet Layout

---

## 1. AMLL DB agent typing (格式规范 §4.1)

| `type` | Use for | Recommended id |
| :--- | :--- | :--- |
| `person` | One soloist | `v1`, `v2`, `v3`… |
| `character` | In-character vocals (game/anime persona) | next `vN` |
| `organization` | A credited act rather than an individual | next `vN` |
| `group` | Unison / ensemble lines | `v1000` |
| `other` | Instruments, choir, anonymous voice | `v2000` |

- Every `<ttm:agent>` needs `xml:id` and `<ttm:name type="full">`; `id` is arbitrary but the
  numeric convention above keeps reviews predictable.
- Compound ids (`ttm:agent="v1 v2"`) describe one line sung together; declare the compound id
  as `type="group"` so the parser resolves both singers.
- The build pipeline synthesizes the compound declaration and the `<amll:vocals>` roster from
  `meta.agents`, so a soloist line never needs manual markup.

```xml
<ttm:agent type="person" xml:id="v1"><ttm:name type="full">Karina</ttm:name></ttm:agent>
<ttm:agent type="person" xml:id="v2"><ttm:name type="full">Winter</ttm:name></ttm:agent>
<ttm:agent type="group" xml:id="v1 v2"><ttm:name type="full">Karina, Winter</ttm:name></ttm:agent>
```

---

## 2. Duet layout (`isDuet`) is a player decision

AMLL derives `isDuet` from the agent types: several `person` agents that alternate lines push
the player into its split multi-column layout. That is exactly what the DB expects, so it is
not a defect.

- Keep DB typing by default.
- Pass `{ singleColumnAgents: true }` / `--single-column` when the deliverable is meant to be
  viewed in AMLL Player and the split view is unwanted: every agent is then declared
  `type="group"` and the player stays single-column while still showing per-line singer names.
- Never mix the two conventions inside one file.

---

## 3. Attribution content rules

- `artists` = the official release credit (e.g. `aespa`), not a hand-built member list; extra
  aliases and members go in repeated `artists` values only when platforms credit them.
- `<amll:vocals>` mirrors the individual singers with sequential `key` values.
- feat./vs. collaborations: add the collaborating act as an extra `artists` value and give it
  its own agent when it sings a distinct line.
- Background vocals belong to `x-bg` spans, not to a separate agent; only a genuinely
  different singer gets an agent.
