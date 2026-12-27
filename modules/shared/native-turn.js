/* __AG_PLUGIN_NATIVE_TURN_START__ */
const agNativeTurn = (() => {
  const RUN = ['unspecified', 'idle', 'running', 'canceling', 'busy'];
  const STEP = ['unspecified', 'pending', 'running', 'done', 'invalid', 'cleared', 'canceled', 'error', 'generating', 'waiting', '', 'queued', 'interrupted'];
  const ACTIVE = new Set(['pending', 'running', 'generating', 'queued']);

  function statusOf(step) {
    const value = step?.status ?? step?.metadata?.status;
    return typeof value === 'number' ? STEP[value] : String(value || '').replace(/^CORTEX_STEP_STATUS_/, '').toLowerCase();
  }

  function isUser(step) {
    return step?.step?.case === 'userInput' || step?.type === 14 || step?.type === 'CORTEX_STEP_TYPE_USER_INPUT';
  }

  // The host node can still point at React's previous tree after a commit.
  function hostFiber(el) {
    if (!el) return null;
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    const fiber = key && el[key];
    if (!fiber?.alternate) return fiber;
    let root = fiber;
    while (root.return) root = root.return;
    return root.alternate && root.stateNode?.current === root.alternate ? fiber.alternate : fiber;
  }

  function findProps(el, matches) {
    for (let f = hostFiber(el); f; f = f.return) {
      const props = f.memoizedProps;
      if (props && matches(props)) return props;
    }
    return null;
  }

  // 2.43's turn component reads {status, steps, trajectoryLength} from a
  // provider above it. Ignore unrelated contexts and never read a step's
  // numeric status as a CascadeRunStatus.
  function readCascade(parent) {
    for (let f = parent; f; f = f.return) {
      const provider = f.memoizedProps?.value;
      if (typeof provider?.getState !== 'function' || typeof provider.onDidChange !== 'function') continue;
      try {
        const state = provider.getState();
        if (!Array.isArray(state?.steps) || !('trajectoryLength' in state)) continue;
        const status = typeof state.status === 'number' ? RUN[state.status]
          : String(state.status).replace(/^CASCADE_RUN_STATUS_/, '').toLowerCase();
        if (RUN.includes(status) && status !== 'unspecified') return { provider, status };
      } catch { /* A provider may already be disposed during navigation. */ }
    }
    return null;
  }

  // Same boundary as the native waiting check: skip config and stop at user input.
  function waitingForInput(steps) {
    for (let i = steps.length - 1; i >= 0; i--) {
      const step = steps[i];
      if (step?.step?.case === 'config' || step?.type === 141 || step?.type === 'CORTEX_STEP_TYPE_CONFIG') continue;
      if (statusOf(step) === 'waiting') return true;
      if (isUser(step)) break;
    }
    return false;
  }

  function legacyRunning(props, el) {
    const steps = props.container.steps;
    if (props.isRunning || steps.some(s => ACTIVE.has(statusOf(s)))) return true;
    if (!el || props.isRunning === false) return false;
    const loading = '[data-testid="agent-loading"]';
    if (el.querySelector(loading) || [...(el.parentElement?.children || [])].some(node =>
      node !== el && !node.matches('[data-testid="agent-response"]') &&
      (node.matches(loading) || node.querySelector(loading)))) return true;
    const last = steps.at(-1);
    if (last?.step?.case === 'plannerResponse' && statusOf(last) === 'done' && !last.step.value?.toolCalls?.length) return false;
    const button = [...el.querySelectorAll('button[data-testid="worked-for-collapsible"]')].at(-1);
    return findProps(button, p => typeof p.isRunning === 'boolean')?.isRunning === true;
  }

  function stateFor(props, cascade, el) {
    const { steps, isLatest } = props.container;
    if (isLatest === false) return { running: false, waiting: false, status: 'idle' };
    const status = cascade?.status ?? (legacyRunning(props, el) ? 'running' : 'idle');
    const waiting = (status === 'running' || status === 'idle') && waitingForInput(steps);
    const effective = waiting ? 'running' : status;
    return { running: effective === 'running', waiting, status: effective };
  }

  function read(el) {
    for (let f = hostFiber(el); f; f = f.return) {
      const props = f.memoizedProps;
      if (!Array.isArray(props?.container?.steps)) continue;
      const cascade = props.container.isLatest === false ? null : readCascade(f.return);
      return { container: props.container, continuesIntoNextTurn: props.continuesIntoNextTurn,
        state: stateFor(props, cascade, el), provider: cascade?.provider };
    }
    return null;
  }

  // Use the native event when available. The polling fallback only needs
  // to detect a changed snapshot, not rebuild every historical activity.
  function watch(onChange) {
    const live = new Map();
    function drop(el) {
      live.get(el)?.subscription?.dispose();
      live.delete(el);
    }
    function sync(el, props) {
      if (!props || props.container.isLatest === false) return drop(el);
      const previous = live.get(el);
      const { provider, container, state } = props;
      if (previous?.subscription && previous.provider === provider) return;
      drop(el);
      let subscription;
      if (provider) {
        try { subscription = provider.onDidChange(() => onChange(el)); }
        catch { /* Older builds can lack a usable subscription. */ }
      }
      if (subscription?.dispose) live.set(el, { provider, subscription });
      else if (state.running) live.set(el, { steps: container.steps, waiting: state.waiting, count: container.steps.length });
    }
    function poll() {
      for (const [el, item] of live) {
        if (el.isConnected === false) { drop(el); continue; }
        if (item.subscription) continue;
        const props = read(el);
        if (!props?.state.running || props.state.waiting !== item.waiting ||
            props.container.steps !== item.steps || props.container.steps.length !== item.count) onChange(el);
      }
    }
    function prune(keep) {
      for (const el of live.keys()) if (!keep?.has(el)) drop(el);
    }
    return { sync, poll, prune };
  }

  return { watch, read, findProps, statusOf, isUser, ACTIVE, stateFor };
})();
/* __AG_PLUGIN_NATIVE_TURN_END__ */
