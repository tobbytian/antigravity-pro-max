---
name: plan-review
description: Guide structured implementation plan authoring and inline review feedback before executing multi-file or architectural changes. Use when the user asks to review, draft, or refine a plan.
---

# Plan Review Workflow

## 1. Required Plan Sections

Structure every plan into these concise sections:

1. **Goal & Scope**: One-sentence objective plus explicit in-scope and out-of-scope boundaries.
2. **File Impact Table**: Two-column table (`File` | `Planned Change`) listing every file to create or modify.
3. **Execution Steps**: Ordered, minimal steps with clear dependencies and rollback/safety notes.
4. **Verification Matrix**: Exact commands or checks to run after implementation, with expected pass criteria.

## 2. Inline Review Protocol

When reviewing an existing plan or collecting user feedback:

- Anchor each comment to a specific section or file path (e.g., `[File Impact -> main.mjs]`).
- Categorize feedback as **Blocker** (must resolve before coding), **Risk** (edge case / regression), or **Suggestion** (optional improvement).
- Summarize open decisions in a compact two-column table (`Decision` | `Options & Recommendation`) and wait for user confirmation before editing files.
