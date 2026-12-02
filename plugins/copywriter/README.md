# copywriter

**Version:** 1.1.0

Write customer-facing copy that reads like the business wrote it. Generated copy
sounds generated because the model has no facts or voice to work from, so this plugin
fixes the inputs before it drafts:

1. names the situation each section is in ("explain a group of companies") and reads
   what good real-world copy does there, researching and storing a new entry when the
   library has none,
2. builds a fact sheet from the repo and asks once for what's missing,
3. uses a voice sample (call transcript, owner's emails) when there is one,
4. drafts with `[PLACEHOLDERS]` instead of filler, then reads the page aloud,
5. checks title, meta and H1 against the ad or search intent,
6. hands the draft to a fresh-context `copy-reviewer`, which flags AI tells, empty lines
   and unsupported claims without writing replacement lines.

## Install

```
/plugin marketplace add bakerwebsolutions/auxilia
/plugin install copywriter@auxilia
```

## Use

```
/copywriter rewrite the copy on pages/service-areas/missouri.vue
```

Or run the reviewer alone on existing copy by asking for the `copy-reviewer` agent.

The procedure lives in [`skills/copywriter/SKILL.md`](skills/copywriter/SKILL.md); the
pattern list both halves share is
[`skills/copywriter/references/ai-tells.md`](skills/copywriter/references/ai-tells.md).

The situation library is
[`skills/copywriter/references/situations/`](skills/copywriter/references/situations/README.md).
It grows as the skill is used: add an entry by pull request when the research step
writes one.
