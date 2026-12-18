import { bindingKey } from './session-router.js';
/** Minimum prefix length before a non-exact query is even considered. */
export const MIN_BIND_QUERY_LENGTH = 4;
/** Resolve one `/bind` query against persisted sessions without mutating. */
export async function resolveBindTarget(gateway, bindingStore, agent, query) {
    const currentBinding = await requireCurrentBinding(bindingStore, agent);
    const ids = await gateway.listPersistedSessionIds();
    let matches = ids.filter((id) => id === query);
    if (matches.length === 0 && query.length >= MIN_BIND_QUERY_LENGTH) {
        matches = ids.filter((id) => id.startsWith(query));
    }
    if (matches.length === 0)
        return { kind: 'missing' };
    if (matches.length > 1)
        return { kind: 'ambiguous', candidates: matches.slice(0, 6) };
    const target = matches[0];
    const boundElsewhere = await isBoundElsewhere(bindingStore, currentBinding, target);
    const preset = await gateway.persistedPresetOf(target);
    const routePreset = currentBinding.route.preset;
    const conflict = preset !== undefined && routePreset !== undefined && routePreset !== preset;
    return { kind: 'resolved', sessionId: target, preset, boundElsewhere, conflict };
}
/** Re-resolve and re-point the current conversation's binding at `sessionId`. */
export async function confirmBindTarget(gateway, bindingStore, agent, sessionId) {
    const currentBinding = await requireCurrentBinding(bindingStore, agent);
    if (sessionId === String(agent.id)) {
        throw new Error('this conversation is already bound to that session');
    }
    // Race guard: the full resolution re-runs at confirm time; any changed
    // condition fails the rebind instead of producing a broken binding.
    const resolution = await resolveBindTarget(gateway, bindingStore, agent, sessionId);
    if (resolution.kind !== 'resolved' || resolution.sessionId !== sessionId) {
        throw new Error('bind target is no longer uniquely resolvable; refused');
    }
    if (resolution.boundElsewhere) {
        throw new Error('target session is bound to another conversation; refused');
    }
    // A hand-picked session may use a different preset than the seat. Keep that
    // session and remember the divergence so a later seat-preset change does not
    // mint a replacement. /new creates a fresh binding and drops this flag.
    const against = currentBinding.manualAgainst ?? currentBinding.route?.preset;
    await bindingStore.put(applyManualBind(currentBinding, {
        sessionId,
        preset: resolution.preset,
        against,
    }));
}
/**
 * Point a conversation at an existing session.
 * When the session preset differs from `against` (the seat / current route preset),
 * mark the binding manual and keep that session preset.
 * Matching presets clear the manual flag so a later seat change can mint again.
 */
export function applyManualBind(binding, { sessionId, preset, against } = {}) {
    const targetPreset = preset === undefined || preset === null ? '' : String(preset);
    const anchor = against === undefined || against === null ? '' : String(against);
    const manual = targetPreset !== anchor;
    const next = {
        ...binding,
        ...(sessionId ? { sessionId } : {}),
        route: { ...(binding?.route || {}) },
        updatedAt: Date.now(),
    };
    if (targetPreset) next.route.preset = targetPreset;
    else delete next.route.preset;
    if (manual) {
        next.manualPreset = true;
        next.manualAgainst = anchor;
    }
    else {
        delete next.manualPreset;
        delete next.manualAgainst;
    }
    return next;
}
/**
 * A manually pinned chat keeps its session when the live seat preset drifts.
 * Provider and model still follow the seat. Returns null when this is an ordinary
 * binding, or when the preset did not change (the caller updates the route in place).
 */
export function keepManualSession(binding, route) {
    if (!binding || binding.manualPreset !== true)
        return null;
    const presetChanged = (binding.route?.preset ?? null) !== (route?.preset ?? null);
    if (!presetChanged)
        return null;
    const next = {
        ...binding,
        route: { ...(route || {}) },
        manualPreset: true,
        ...(binding.manualAgainst != null ? { manualAgainst: binding.manualAgainst } : {}),
    };
    if (binding.route?.preset) next.route.preset = binding.route.preset;
    else delete next.route.preset;
    return next;
}
async function requireCurrentBinding(bindingStore, agent) {
    const binding = await bindingStore.findBySessionId(String(agent.id));
    if (!binding) {
        throw new Error(`no session binding for '${String(agent.id)}'`);
    }
    return binding;
}
async function isBoundElsewhere(bindingStore, currentBinding, targetSessionId) {
    const existing = await bindingStore.findBySessionId(targetSessionId);
    return !!existing && bindingKey(existing) !== bindingKey(currentBinding);
}
//# sourceMappingURL=bind-support.js.map