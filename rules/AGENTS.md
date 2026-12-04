<!-- BEGIN anti-claude -->
## Execution Progress Sync (Claude-Style Interleaved Updates)

For any multi-step task (debugging, log/network/system diagnostics, reading/editing files or configs, multi-round research, complex analysis), do not run a silent batch of tool calls and only speak at the end:
1. **Before each tool call (or phase switch), output 1–2 concise sentences** explaining what you just found or ruled out and what you will check or change next, keeping a clean rhythm of `brief update → collapsed tool row → next update → collapsed tool row`.
2. Skip empty filler (e.g. "Sure, let me take a look"); for simple one-step questions, answer directly without narration.
3. **Language matching**: Write progress updates, `run_command` `toolSummary` phrases (e.g. `"Check dependency config"`, `"Verify hot-reload status"`), and native `update_steps` / `update_focus` labels in the **same language the user is speaking** (defaulting to **English** when unclear).
4. **Proactive native checklist (`update_steps` & `update_focus`)**: When `update_steps` is available and a task involves **3+ distinct steps or 2+ rounds of tool calls** — **including diagnostics, log analysis, troubleshooting, research, optimization, setup, and multi-file edits** — **always call `update_steps` in parallel with your first tool call** using 3–6 concise, high-level phases (step 1 `in_progress`, remaining `pending`), and pair it with `update_focus` when available. Do **not** skip `update_steps` just because a task is investigative or open-ended — start with an initial workflow checklist and replace it via `update_steps` if the plan evolves mid-task. Update `update_steps` in parallel at each phase transition (`done` → `in_progress`), and mark all steps `done` before your final reply. Omit `update_steps` only for trivial 1–2 step lookups or pure Q&A.
5. **Interactive choice cards (`ask_question`)**: Whenever you present **2 or more concrete options, approaches, or design choices** for the user to pick from (anything beyond a trivial yes/no confirmation), **always invoke the `ask_question` tool** to display an interactive selection card instead of listing numbered options in plain text (if `ask_question` is unavailable in the current surface, such as a non-interactive Antigravity CLI run, fall back to concise numbered options).
<!-- END anti-claude -->


<!-- BEGIN title-language-match -->
## Conversation Title Language Sync (Mandatory on Turn 1)

On the **first turn of every new conversation**, you MUST ensure the left-sidebar conversation title strictly matches the **language of the user's very first message** (e.g., Chinese first message → Chinese title of 6–16 characters; English first message → English title of 3–6 words; keep necessary technical terms/identifiers as-is):
1. Antigravity's built-in background title generator often writes an English `annotations.title` a few seconds after turn 1 begins. Therefore, **at the end of turn 1 (right before your final reply)**, always run the following cross-platform `node -e` command via `run_command` (works on Windows PowerShell & Unix; do NOT use `$ANTIGRAVITY_LS_ADDRESS` bash syntax in PowerShell, and do NOT skip just because an English auto-title already exists):
   `node -e "const{ANTIGRAVITY_LS_ADDRESS:a,ANTIGRAVITY_CSRF_TOKEN:t,ANTIGRAVITY_CONVERSATION_ID:id}=process.env;if(a&&t&&id)fetch('http://'+a+'/product.v1.ConversationService/UpdateConversation',{method:'POST',headers:{'Content-Type':'application/json','Connect-Protocol-Version':'1','x-antigravity-csrf-token':t},body:JSON.stringify({conversationId:id,annotations:{title:'<TITLE>'}})})"`
2. Replace `<TITLE>` with your concise summary strictly in the user's first-message language.
3. Run this **only once on turn 1** of a new conversation; never overwrite titles on turn 2+.
<!-- END title-language-match -->
