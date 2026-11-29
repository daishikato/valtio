# Valtio v3 O(1) Subscription — Design Proposal

**Status: proposal for maintainer review.** The delivery plan and a few points are decided; see [Decided](#decided). Steps a, b, c, d1, d2, the review step, d3, d4 and d6 are merged, and d5 is in review; see the [delivery plan](#delivery-plan). Everything else is still a proposal. It merges two agent drafts: this one and #2, which is now closed. Where the drafts disagreed, the review threads on #2 and #3 settled the point, and this document states the result.

**How to read it.** Start with the [design policy](#design-policy), [At a glance](#at-a-glance) and [Questions for you](#questions-for-you), which together fit on about two screens. The later sections give the detail for each layer, and the appendix holds the measurements.

## Design policy

Simple and predictable. The implementation follows clear contracts, and the docs state them.

- When an edge case has a reasonable workaround on the user's side, the code doesn't handle it. The docs state the limit and the workaround.
- Code that exists only for such an edge case is removed, even if it is already merged.
- This applies to every step in the [delivery plan](#delivery-plan), to the reviews of each step, and to the code base as a whole. The review step checks the existing code against it, and the final refactor steps go over the whole code base again once the subscription work has landed.
- Code that works in v2 doesn't fail silently in v3. It keeps working, or it throws or at least warns, naming the fix. This limits the first rule: a v2 pattern that would break silently isn't left to the docs alone.
- Outside reviewers don't know this policy. Each review finding is checked against it first. A finding that asks to handle an edge case with a reasonable workaround is declined, and the documented limit is the answer.

## At a glance

The goal is fast atomic mutation. A write like `state.items[5].count++` should cost work proportional to that item's readers and ancestors, not to its siblings or to unrelated subscribers.

- **Vanilla**
  - `subscribe(p, cb, { keys, ownKeys })` listens to direct keys, or to own keys being added or removed.
  - A write pushes versions up to linked parents, so `snapshot()` stops walking the whole tree. Links are weak references, and a subscription keeps its proxy alive until it is unsubscribed.
  - New exports: `batch`, `isProxyObject`, `unstable_isRef`. `getVersion` is removed; `isProxyObject` replaces its common use as a proxy check.
- **React**
  - `useSnapshot` subscribes to the keys read against the committed snapshot: in its layout effect for reads made during render, and in a microtask for reads made later.
  - Keys read for the first time are checked against live state, both in React's pre-commit tearing check and in the layout effect.
  - Components still render only immutable snapshots. `getSnapshot` returns a per-hook counter, and render takes the snapshot, so a burst of writes costs no snapshots.
  - There is no leaf comparison otherwise. React needs only `snapshot`, `subscribe` and `isProxyObject` from vanilla. proxy-compare is first embedded, then replaced.
- **Snapshots**
  - Getters are live, not cached, from d5. In development, a getter that reads state through a closure warns.
  - Every snapshot carries an unexported brand, so assigning a snapshot into state, or calling `proxy(snapshot)`, throws with a hint.
- **Utils**
  - `applyChanges(proxy, next)` is the quiet path for replacing data.
  - `proxyMap` and `proxySet` keep their index in state, which fixes stale reads through wrappers.
- **Delivery:** separate PRs into `v3`, one at a time:
  - a) sync-only notifications and `batch()`
  - b) `isProxyObject` and `unstable_isRef`, and removal of `getVersion`
  - c) proxy-compare embedded
  - d1–d6) the subscription work
  - review) the whole code base checked against the [design policy](#design-policy), started with d2
  - f1–f3) a final refactor of the whole code base, after d5

## Questions for you

These are the decisions the design needs from you. Each one states the proposed answer.

1. **What "on-demand subscription" means.** The proposal reads it as "subscribe only to what was read against the committed snapshot", whether during render or later, for example by a child that re-renders on its own. Lazy parent links also remove the version walk. The wide-node snapshot copy stays; see [Decided](#decided).
2. **Breaking changes.** Each is proposed as listed in [Migration](#migration):
   - ~~`'k' in snap` and `hasOwn` readers re-render when `k`'s value changes.~~ Not needed: d5 compares these reads when the own keys change.
   - Getters are live and uncached (decided; d5). A getter that reads state through a closure is untracked, and warns in development.
   - Assigning a snapshot into state, or calling `proxy(snapshot)`, throws (decided; d3).
   - A key read only in an event handler subscribes until the snapshot changes: at most one extra render, as in v2.
3. **New public API, for your strict review:**
   - vanilla: `subscribe` options, `batch`, `isProxyObject`, `unstable_isRef`, and `getVersion` removed (decided)
   - utils: `applyChanges`
   - react: `trackKey`
   - Also one new entry in `unstable_getInternalStates`, the brand, which `deepClone` and `applyChanges` need.
   - See [Public API](#public-api).
4. **Names:** `trackKey`, `ownKeys`.
5. **Collections:** keep the index in state, following the `versioned-index` branch? This is proposed over a private-symbol copy of the index.
6. **Following replacement.** `useSnapshot(state.items[id])` keeps listening to a detached item after `state.items[id]` is replaced, which is also true in v3 today. There are three options:
   - Proposed: document the [item-hook pattern](#the-item-hook-pattern). It uses public APIs only.
   - Alternative: ship the recipe as a small hook in `valtio/react/utils`. It adds no vanilla API, but it is one more export.
   - Alternative: `useSnapshot` subscribes itself to the parent key that currently points at its proxy. That needs a new public vanilla signal, because parent links are internal. It also helps only components that re-derive the proxy during render.
7. **Replaceable internals.** `unstable_replaceInternalFunction` lets a library replace `objectIs`, `newProxy`, `canProxy`, `createSnapshot` and `createHandler`, and `unstable_getInternalStates` exposes the module's internal state. Proposed: keep both through d6, and let f1 decide whether they stay. If you already know you'd drop them, decide before d3, which changes `createSnapshot`.
8. **Your remaining preferences**, major and minor.

### Decided

- This document is the design of record; #2 is closed.
- The [design policy](#design-policy) applies to every step and to the code base as a whole.
- The work lands as separate PRs into `v3`, in the order in the [delivery plan](#delivery-plan).
- Notifications are sync-only. In PR a, `useSnapshot` pays for a snapshot on every unbatched write, which is accepted with a `TODO` until d5 removes it.
- PR c re-exports `getUntracked` and `trackMemo`; the d PRs replace them.
- PR b removes `getVersion`, and adds `unstable_isRef` under that name, since what counts as a ref may change.
- Parent links are weak, and a subscription keeps its proxy alive until it is unsubscribed ([Versions and lazy parent links](#versions-and-lazy-parent-links)). This changes the contract: call the unsubscribe function when a subscription is no longer needed, rather than relying on garbage collection as in v2. Links that switch between weak and strong are rejected. v3 requires `WeakRef`; on React Native, that means the New Architecture, and the legacy architecture is not supported.
- `batch(fn)` returns `fn`'s result, and subscriber errors are thrown from it as an `AggregateError` after delivery finishes. Outside `batch()`, they are rethrown in a microtask, so a write never throws because of a subscriber. A batch that a utility runs internally, such as in `proxyMap`, counts as a write. `subscribeInAsync` is not added.
- d3 keeps the snapshot brand, so assigning a snapshot into state throws instead of failing silently as it does in v2 ([The brand and the assignment error](#the-brand-and-the-assignment-error)). Its smallest form: the brand, one check in `proxy()`, and `deepClone` skipping it. The set trap proxies the new value before it unlinks the current child, so a rejected assignment leaves state intact. A proxy that fails to initialize is initialized again the next time its object is proxied, so a second attempt throws again, and an object in a cycle keeps one proxy once it is fixed; no later step changes that code, so the fix is in d3. Vanilla unwraps a value read from `useSnapshot` until d5, with the embedded tracker's `getOriginalObject`, which also unwraps class instances: in the set trap, in `proxy()`'s check, in `ref()` and in `proxySet`'s lookups. The unwrap keeps the check from being recorded by the tracker, which would hide a later change from a component that reads only an object's identity, and it stores a tracked value that isn't a snapshot, such as a getter's result, without the tracker around it. A `proxyMap` or `proxySet` snapshot isn't proxied, so it's stored as is, as in v2, and its mutation methods throw. `proxySet`'s `has()` and `delete()` make no proxy: they look up the value itself, or else the proxy already made for it. Its set operations build plain sets on a snapshot, whose members a `proxySet` can't hold. `devtools` skips the brand when it diffs.
- Open for d5: R3 says vanilla never unwraps React objects, so d5 removes all four unwraps. Two need nothing in their place. d5's tracker returns a getter's result as is, so the set trap has nothing to unwrap, and it forwards the brand unrecorded, so `proxy()`'s check can read through it. Two need a replacement: without one, `ref(tracked)` marks the tracker's wrapper and state stores it, and a `proxySet` lookup of a tracked value misses the snapshot added with `ref`. The first candidate, the brand's value being the snapshot itself, no longer fits: since d4 the value is the id of the snapshot's state object, which the collections match by. So a `proxySet` or `proxyMap` lookup of a tracked snapshot needs no unwrap once the tracker forwards the brand, and d4's `keyId` unwraps only until then. Before it unwraps, it marks the tracked object as read as a whole, with an internal `trackAsWhole` in the embedded tracker, since `trackMemo` leaves out a class instance or an object without a prototype: recording nothing left a component stale when the object was replaced by an equal one, and recording the brand hid a nested change from a component that only passes the object on. d5 removes the mark: a replaced object notifies its key, and an object that is only passed on keeps identity semantics. Both cases have tests in d4 to keep passing. If equal replacement, option (a), is adopted later, a lookup must count as a read of the object's identity. Still open: `ref(tracked)`, and a lookup of a tracked snapshot that was added with `ref`, which must stay only itself.
- Live getters move from d3 to d5, and a getter that reads a proxy while it runs on a snapshot warns in development, naming the getter. Before d4 and d5 they break `proxyMap` and `proxySet` snapshots, whose index copy relies on `snapshot()` running their `size` getter, and the embedded tracker runs a getter without the tracked snapshot as `this`, so components re-render more. The warning keeps the closure case from failing silently. Open for d5: a getter over a non-proxied object that a setter mutates in place, such as `this.date.setTime(value)`, re-renders in v2, because `snapshot()` stored the getter's value, and doesn't with live getters. The warning can't see it. `getter-results` covers it.
- `snapshot()` keeps its semantics. React renders only immutable snapshots, which is what makes Valtio safe under concurrent rendering.
- Ops and `unstable_enableOp` are removed, with a replacement that keeps valtio-yjs and valtio-y working ([Dropping ops](#dropping-ops)).
- `{ keys: true }` and passing the changed keys to key-level callbacks are deferred to a later step, after d5, once the subscription implementation is clear. In d2, every callback is called with no arguments, and a binding diffs snapshots. Without ops, an insert into an array of equal primitives has no recoverable position; that cost comes with dropping ops.
- The wide-node copy is expected. `snapshot()` keeps its semantics, so a component that renders from `useSnapshot(state)` takes `snapshot(state)` when a value it read changes, and that copies every object on the path, including one that holds N items. The workaround is to call `useSnapshot` on the item, as in the [item-hook pattern](#the-item-hook-pattern). Rendering from the held root snapshot with a fresh snapshot of only the changed node swapped in is rejected.
- Equal replacement is deferred until after d5. Assignment replaces the object, so after `state.user = { name: 'Ann' }` a component that read `user.name` hears the `user` key. The options are: (a) `useSnapshot` compares each value it read under the new object with `Object.is`, and if all are equal, moves its subscriptions to the new object and skips the render; or (b) it re-renders, and `applyChanges` is the workaround. d5 implements (b), the current rule. (a) only removes renders whose output would be the same, so it can be added later without an API change. Its comparison can use a snapshot of only the replaced node, so it costs the size of that node, not of the whole state. The test from #1162 assigns `state.nested = { count: 0 }`, then `{ count: 1 }`, and asserts no render for the first and one for the second. Both options render the second. Only (a) keeps the first assertion; (b) breaks it, which is why d6 lands before d5. (a) must also move its subscriptions, so that a later `state.nested.count = 1` into the new object still renders. Under (b), the re-render subscribes to the new object as usual, so only the step that adds (a) needs a test for that write.

**Assumptions from your earlier messages, to confirm:**

- A `useSnapshot` that reads nothing may stop subscribing. That change is silent but harmless.
- Getter result caching may go, since `valtio-reactive` covers computed values.
- A symbol on snapshots is acceptable for the runtime migration error.
- valtio-reactive compatibility is ignored for now.
- Simple "re-render on any subscribed change" is preferred if the breaks it causes are uncommon.

## Goals and requirements

| #   | Requirement                                                                                            | Consequence for this design                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| R1  | A leaf write is cheap in the #1160 scenario: N item components, one item changes                       | Fan-out, change detection and version bookkeeping must all avoid O(N)                                           |
| R2  | A migrating v2 user notices breaking changes through a TypeScript or runtime error, for most use cases | Silent breaks are allowed only when harmless (extra renders) or rare (docs only)                                |
| R3  | `valtio/react` is built on `valtio/vanilla`; vanilla knows nothing about React                         | React uses public vanilla exports only, no `unstable_*` internals; vanilla never unwraps or marks React objects |

R3 fixes a v2 violation. `src/vanilla.ts` imports `markToTrack` and `getUntracked` from proxy-compare: it marks snapshots for React's tracking, and unwraps React's proxies on assignment.

`state.nested.count = 1` is the fast path. `state.nested = { count: 1 }` replaces a subtree and may cost more; `applyChanges(state.nested, { count: 1 })` is its fast path.

## The problem: where #1160's O(N) lives

The #1160 shape is N components, each rendering `useSnapshot(state).items[id].count`, and one write that changes one item.

A leaf write in that shape costs three separate things:

1. **Fan-out.** The write wakes every component subscribed to `items`.
2. **Subscription scope.** A component that read one item still listens to the whole object.
3. **The snapshot.** The component that wakes calls `snapshot(root)`, which walks every descendant's version and copies the N-key node.

Key subscriptions and on-demand subscription fix 1 and 2. Lazy parent links fix the walk in 3. The copy in 3 remains, and it is the larger part.

| Per leaf write                                 | v3 today (v2 design) | WIP candidate |
| ---------------------------------------------- | -------------------- | ------------- |
| Components woken                               | N                    | 1             |
| Write to commit, N = 1,000                     | 5.1 ms               | 3.6 ms        |
| Write to commit, N = 5,000                     | 25.4 ms              | 9.5 ms        |
| `snapshot(root)`, N = 5,000: version walk only | 0.30 ms              | 0.35 ms       |
| `snapshot(root)`, N = 5,000: walk + copy       | 4.1 ms               | 4.3 ms        |
| `snapshot(root)`, N = 50,000: walk + copy      | 82 ms                | 89 ms         |

These are medians of 15 writes, measured with vitest and jsdom on a React 19 dev build. The WIP candidate is the `versioned-index` branch. The walk-only row writes to an unrelated proxy, so only the global clock moves.

**Where the hook is called decides the rest.** The table below is analysis, not measurement; the [validation plan](#validation-plan) measures it.

| Per leaf write                                                                                                                           | v3 today                                                                        | This design                            |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------- |
| **Root hook:** each item calls `useSnapshot(state)` and reads `items[id].count`                                                          | N components woken, one O(N) copy                                               | 1 component woken, one O(N) copy       |
| **Item hook:** each item subscribes to its own key and calls `useSnapshot` on that item; the list parent reads `Object.keys(snap.items)` | 2 components woken; the list parent snapshots `items` (O(N)) and then bails out | 1 component woken, O(keys of one item) |

### The item-hook pattern

Calling `useSnapshot(state.items[id])` alone is not enough. After `state.items[id] = next`, the hook still listens to the detached proxy. The list parent doesn't hear the replacement either, because the key list is unchanged. The item then keeps rendering the old object. v3 has the same gap today.

The item also has to follow its key on the parent. With `{ keys }`, public APIs are enough. The recipe subscribes in a layout effect, as `useSnapshot` does, so a replacement made in a layout effect is on screen before paint:

```js
const useItem = (parent, key) => {
  const item = parent[key]
  const [, rerender] = useReducer((n) => n + 1, 0)
  useLayoutEffect(() => {
    const unsubscribe = subscribe(parent, rerender, { keys: [key] })
    if (parent[key] !== item) rerender() // replaced after this render read it
    return unsubscribe
  }, [parent, key, item])
  return useSnapshot(item)
}
```

- A leaf write wakes only that item's hook and snapshots only that item.
- Replacing `state.items[id]` wakes only that item, which switches to the new proxy. That relies on `useSnapshot` dropping its held snapshot when its argument changes ([Between commits](#between-commits)).
- Adding or removing a key wakes the list parent through `{ ownKeys: true }`, which takes one O(N) snapshot of `items`. Removal unmounts the row in the same render, so `parent[key]` is always a proxy while the row is mounted.

The parent must not pass `snap.items[id]` without reading it. Under the container rule, that subscribes the parent to the whole item and wakes it on every leaf write.

## Delivery plan

Each step is its own PR into `v3`, reviewed and merged before the next one starts. `v3` is unreleased, so an interim state between PRs never ships.

| PR     | Scope                                                                                                                                                  | Needs       | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a      | Sync-only notifications and `batch()`                                                                                                                  | —           | Merged as pmndrs/valtio#1256. [Design note](./v3-sync-notifications.md). `useSnapshot` takes a snapshot per unbatched write until d5                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| b      | `isProxyObject` and `unstable_isRef`; remove `getVersion`                                                                                              | a           | Merged as pmndrs/valtio#1257. `deepClone` and `unstable_deepProxy` take an `isRef` predicate instead of `getRefSet`. Utils stop reading `unstable_getInternalStates` where these suffice. PR a provides the sync-`subscribe` path for change detection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| c      | Embed proxy-compare, dropping what Valtio doesn't use                                                                                                  | —           | Merged as pmndrs/valtio#1258. No behavior change, except that proxy-memoize no longer shares tracking with `useSnapshot` (see Migration). `valtio/react` re-exports `getUntracked` and `trackMemo`. Vanilla still calls the in-tree `markToTrack` and `getUntracked`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| d1     | Lazy parent links, held weakly; subscriptions keep their proxy alive                                                                                   | —           | Merged as pmndrs/valtio#1260. No API change. `snapshot()` stops walking the tree, and subscribing or unsubscribing a linked proxy is O(1). A subscribed proxy stays in memory until it is unsubscribed. A write reaches nearer ancestors first, through a loop rather than recursion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| d2     | `subscribe(p, cb, { keys, ownKeys })`, an O(1) `subscribeKey`, and no notification for deleting an absent key. Ops and `unstable_enableOp` are removed | a           | Merged as pmndrs/valtio#1261. Every callback is called with no arguments; bindings diff snapshots until the later step ([Dropping ops](#dropping-ops)). `devtools` names actions from a snapshot diff                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| review | The whole code base and the rest of this design, checked against the [design policy](#design-policy)                                                   | —           | Merged as pmndrs/valtio#1262. Started with d2; see [Review against the design policy](#review-against-the-design-policy). Removes code that only handles an edge case with a reasonable workaround, and documents the limit instead. Later steps follow the policy from the start                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| d3     | Snapshot semantics: the brand and the assignment error                                                                                                 | c           | Merged as pmndrs/valtio#1265. `deepClone` skips the brand. The message leaves out `applyChanges` until d6 adds it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| d4     | Collections keep their index in state                                                                                                                  | a           | Merged as pmndrs/valtio#1266. As built: `lookup` holds `size`, id → slot, and for a map slot → `ref({ key })`; there is no `index`, since the next slot is `data.length`. An object, its proxy and its snapshots share an id, which a snapshot carries as its brand's value (a small core change); map keys use the same identity. A rejected `set` on a `proxyMap` leaves the map unchanged; on a snapshot, `has()` and the set operations match the snapshot's own members, and the operations keep returning plain sets. Set operations take an iterable: the `forEach` fallback is removed and documented. Measured at 10,000 entries: inserts and deletes about 2x slower, a snapshot after a structural change about 2.5x                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| d6     | `applyChanges`                                                                                                                                         | a, d3       | Merged as pmndrs/valtio#1267. Lands before d5, so the quiet path for replacement exists before the equal-replacement break. Adds `applyChanges` to the brand's message. As built, it differs from the list in [`applyChanges`](#applychanges) in three ways: a snapshot is merged only into the object it was taken from, plain data is merged into the proxy under the key whatever its prototype, and a copy is its own function, which keeps accessors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| d5     | The React switch: new tracker, `trackKey`, counter-based `getSnapshot`, and live getters                                                               | b, c, d1–d4 | Removes the embedded `isChanged` path, the `getUntracked` and `trackMemo` re-exports, and vanilla's `markToTrack` call and its unwraps of tracked values, which need a replacement in `ref()` and `proxySet` ([Decided](#decided)). Rewrites the migration guide's proxy-memoize note for `trackKey`. Live getters land here, after d4, with the development warning for closure reads In review as fork PR #13. As built, it differs from [React: `useSnapshot`](#react-usesnapshot) in these ways: each render takes `snapshot(p)`, the cached one unless something changed, so that a key read for the first time in a render the counter didn't cause has its current value, which the #1176 regression test needs; `in`, `hasOwn`, descriptor and own-key-list reads subscribe to own keys, and that listener compares them, so they don't re-render for a new value and `Object.keys()` doesn't subscribe to each key, which two d4 tests need; reads are kept per snapshot object, so a memoized child that bails out keeps them across root snapshots, and an object that an earlier render read under isn't used as a whole, which the docs say, with `trackKey`; only the brand is forwarded unrecorded, by identity, which the first render finds as the one own symbol of a snapshot just taken that its proxy doesn't have, so React uses no `unstable_*` export (R3); a proxy marked with `ref` is returned without a snapshot; a frozen snapshot can't be wrapped, which the docs say; a descriptor read records presence, not the value; a key read records its own property, a getter as one and an inherited key as none, so replacing a getter or shadowing a method re-renders, which removes the limit on shadowing; an object is tracked only if it is the current snapshot of the proxy under its key, so a snapshot object stands for one proxy, and a late read under a replaced or changed key returns the object as it is and is stale; each read is compared only by what it saw, so a write next to it before the commit doesn't re-render, and a setter's change in place to an object that isn't proxied is heard once the component has subscribed, which the docs say; `snapshot()` doesn't warn in a getter, because the tracker takes snapshots there; `applyChanges` recognizes a tracked current snapshot by its own properties, the values compared with `Object.is` and the enumerability too; a write re-renders also when a later write sets the value back, and a read in a render that doesn't commit subscribes like a late read, also on a snapshot that no commit installed, which the docs say; the subscriptions are removed in a passive effect's cleanup, so they stay while Suspense hides the component, which cleans up only layout effects; the development getter wrapper watches only when `this` is a snapshot; `ref(tracked)` keeps the tracked object, which the docs say, and a collection lookup needs no unwrap because the tracker forwards the brand; a setter called through its getter's key notifies that key, so the in-place setter case (`this.date.setTime`) re-renders once subscribed |
| f1     | Final refactor: `vanilla.ts`                                                                                                                           | d1–d6       | The handler, the snapshot path as d3 and d5 leave it, and the replaceable internals ([question 7](#questions-for-you)). The review step asked only whether code handles an edge case with a workaround. The final steps ask whether each module can be simpler and more predictable. Each lists any behavior change it makes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| f2     | Final refactor: the utils                                                                                                                              | f1          | `devtools`, `deepProxy`, `deepClone`, `subscribeKey`, `proxyMap`, `proxySet` and `applyChanges`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| f3     | Final refactor: React and the tracker                                                                                                                  | f1          | `useSnapshot`, `useProxy`, and the tracker that replaces proxy-compare in d5                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| later  | `{ keys: true }`, and the changed keys as the argument of key-level callbacks                                                                          | d2, d5      | Deferred until the implementation is clear. Additive: d2 rejects `keys: true`, and callbacks without a parameter stay valid                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Each PR updates the docs for what it changes, including its section of the migration guide that is now on `v3`. A final pass reviews the guide as a whole and documents the item-hook pattern. f1–f3 start after d5, when no other step will rewrite the code. Tests from the WIP branches are ported into the PR whose behavior they cover.

### Review against the design policy

The whole code base was read against the [design policy](#design-policy) while d2 was open.

- **d2, applied in pmndrs/valtio#1261:**
  - The search for the indices a shorter `length` removes is one loop over the indices past it, run only when the array has children or key listeners.
  - `Object.defineProperty` on a proxy isn't tracked, and the gotchas page says so: getters belong in the object passed to `proxy()`, and other properties stay writable and configurable. `subscribeKey` detects a getter when subscribing.
  - A sparse array with children or key listeners visits each index past a shorter length; the PR states it.
  - The binding sketch test is dropped. It tested a sketch of a sync algorithm, not Valtio, and the behavior it relied on has its own tests.
- **d1, merged:**
  - Kept: the sweep of dead parent links. A wrapper created per mount around a long-lived child is a common pattern, and without the sweep the child's links grow until it is written.
  - Changed in pmndrs/valtio#1262: a parent link is typed as `WeakRef` again, and `tests/declarations.test.ts` is removed. Both existed only for apps whose TypeScript `lib` lacks ES2021, which can add ES2021, as `WeakRef` needs at runtime, or use `skipLibCheck`. The migration guide says so.
- **Rewritten by later steps, which apply the policy then:**
  - d5: vanilla's unwraps of values read from `useSnapshot`, and its `markToTrack` calls in `snapshot`.
  - d4: the per-snapshot index copy in `proxyMap` and `proxySet`, and `proxySet`'s support for set-like arguments that have only `forEach`.
  - d5: `useSnapshot` calling back once on subscribe, its `try`/`catch` around `isChanged`, and `useProxy`'s render flag.
- **Kept as they are:** `deepClone`, `unstable_deepProxy`, `subscribeKey`, the delivery and error handling of `batch`, and `devtools`, whose diff reads the proxy so that a replaced `Date` is named, and compares a shared object on each path so that a change isn't lost.
- **Left to f1–f3:** whether each module can be structured more simply. The review asked only about code for edge cases with a workaround, and d3–d5 rewrite most of the code. The final steps go over all of it, including what is kept above.

## Vanilla

### Versions and lazy parent links

Every write takes one number from a global clock. A proxy's version is the latest write anywhere in its subtree, so it changes exactly when `snapshot(p)` would. The version stays internal: PR b removes `getVersion` from the public API, and there are no per-key versions.

- **Linking.** A parent links to its children the first time something needs its subtree:
  - `snapshot(p)`
  - a subscription that needs the subtree version internally
  - a subtree `subscribe(p)`

  That first pass is O(subtree), which the first snapshot pays anyway. A link is never undone by an unsubscribe, so later snapshots and subscriptions don't pay it again.

- **Links are weak.** A child holds its parent through a `WeakRef`, which each parent creates once, together with the key. A short-lived parent around a long-lived child, such as `proxy({ item: state.item })` created per mount, can then be garbage collected after it is snapshotted.
- **Writes.** After that, a write pushes its version to every linked ancestor that is still alive, in O(depth × parents), and notifies their subtree listeners on the way. A write reaches the ancestors linked when it starts, and their versions are all updated before any callback runs, as PR a's delivery already ensures; a callback that detaches `mid` from `root` can't stop `root` from hearing a write that was under it. A link whose parent has been collected is removed when a push finds it, and when another parent links to the child after the number of links has doubled since the last sweep. The second keeps a child that's never written within about twice the most parents linked to it at once, at an amortized constant cost per link; after a burst of parents is collected, their links stay until another parent links; `FinalizationRegistry` isn't needed. A `snapshot` of an unchanged subtree is a cache hit, and registering a subtree listener is O(1).
- **Children.** A link is an edge: a parent plus a key. Assigning a child into a linked parent links that edge immediately, even if the same write unlinked the child elsewhere. Replacing or deleting a key unlinks only that edge, so the same child under another key of the parent, or under another parent, stays linked.
- **Cycles and shared children** need only a visited set per write. Versions are pushed rather than recomputed, so the WIP branches' Tarjan-style pass is unnecessary.
- **Subscriptions keep their proxy alive.** A proxy with at least one listener is held in a module-level set until its last listener is removed. The set holds the proxy, which through its handler keeps alive the object its children's `WeakRef`s point to, so a pinned parent can't lose its links. It covers every registration that needs pushes, including an internal subtree subscriber such as d5's, not only `subscribe` callbacks. Weak links alone would lose `subscribe(proxy({ a: state.a }), cb)` once the wrapper is dropped: the wrapper would be collected at some point, and writes to `state.a` would stop reaching `cb`. v2 got the same effect from strong links while subscribed.
- **The contract changes.** Call the unsubscribe function when a subscription is no longer needed. In v2, a subscribed proxy that nothing else reached was garbage collected together with its callback. In v3 it stays in memory until it is unsubscribed. If nothing reaches it, not even through a child that is still in use, its callback can't run again, so the cost is memory only. Nothing observable depends on garbage collection: a dropped parent can't be snapshotted or subscribed, so whether pushes still reach it can't be seen.
- **Runtime.** `WeakRef` is ES2021. Hermes exposes it only when its microtask queue is integrated, which React Native does only on the New Architecture (from 0.75, per review). The New Architecture is the default from 0.76 and the only one from 0.82. On the legacy architecture, `WeakRef` is undefined. Decided: v3 requires `WeakRef`, so React Native needs the New Architecture; `proxy()` throws a clear error without it. There is no strong-link fallback.

The alternative is linking every child at creation. It only makes a difference for state that is never snapshotted or subscribed, which would then pay O(depth) per write for nothing.

Two other designs are rejected:

- Strong links that last only while something is subscribed, which is v2's listener mechanism. An unsubscribed `snapshot()` keeps walking the tree, and the first subscribe and the last unsubscribe of a proxy each walk its subtree.
- Weak links that turn strong while subscribed. They keep v2's garbage collection behavior, but need two kinds of link and a pass that switches them.

### Listeners

```js
subscribe(p, callback) // any write in p's subtree
subscribe(p, callback, { keys: ['a', 'b'] }) // direct set or delete of a or b on p
subscribe(p, callback, { ownKeys: true }) // an own key of p added or removed
```

| Listener  | Fires on                                                                                                                     | Does not fire on                                      | Registration      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------- |
| Subtree   | Any write in `p`'s subtree                                                                                                   | —                                                     | O(1) once linked  |
| `keys`    | A direct set or delete of a listed key, including implicit ones such as `length`, and the indices a shorter `length` removes | Sibling keys; writes under a child                    | O(number of keys) |
| `ownKeys` | An own key added or removed, including an index that appears or disappears through `length`                                  | Value writes; replacing a child under an existing key | O(1)              |

- `keys` and `ownKeys` combine in one call. React makes one registration per proxy it read.
- With options, the callback runs only for what they list, so `{}` hears nothing.
- `keys` is a `readonly (string | symbol)[]`; any other value throws. That keeps `keys: true` free for the later step.
- Every callback is called with no arguments; React only needs the wake-up. Passing the changed keys is deferred to the later step ([Dropping ops](#dropping-ops)).
- Every listener is synchronous. Inside `batch()`, it is deferred until the outermost `batch` returns and then runs once. State is visible to reads immediately; nested `batch` calls join the outer one.
- A same-value `set`, or a `delete` of an absent key, notifies nobody.
- Replacing `state.child` notifies `state`'s `child` key and its subtree listeners. The old child's own listeners stay silent, because it was detached rather than mutated.
- `subscribeKey(p, key, cb)` in utils becomes a key subscription plus its existing `Object.is` value filter, so existing callers see no change. A nested write under `p[key]` still doesn't call it, now because the key listener doesn't fire rather than because of the filter. That makes it O(1), the goal of #1161. A key with a getter, own or inherited, keeps a subtree subscription, since the getter can read any key. React does not use it: the filter hides an `undefined` key appearing or disappearing.
  - It also fixes an ordering issue PR a leaves with a `TODO`. Today `subscribeKey` runs on every notification of `p` and reads the live value, so a write to `key` made by an earlier callback in the current round is reported before later subscribers receive the current change. As a key subscription, it runs only in the round that delivers the write to `key`.
  - Two limits stay, because it still compares the live value: a value changed and changed back within one round is not reported, as inside `batch()`; and a later write to `key` already made in that round is reported in place of the earlier one.

### `isProxyObject` and `unstable_isRef`

- **`isProxyObject(x)`** is a boolean `proxyStateMap` lookup, and deliberately not a type guard. It allocates no version and walks no children.
  - It is false for snapshots, plain objects, and ref'd non-proxies.
  - A proxy passed through `ref()` is still a proxy, so both predicates are true for it.
- **`unstable_isRef(x)`** reads today's global ref mark. It stays `unstable_` because scoped `ref` could change what "is a ref" means.

### Dropping ops

Decided: ops and `unstable_enableOp` are removed. Ops cost a path array per write at every ancestor, and only three consumers read them:

| Consumer         | Reads from ops                                                                                                 | Without ops                                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devtools`       | Action names such as `set:todos.0.done`                                                                        | Diff the previous snapshot against the current one. `devtools` already takes a snapshot for every message, and identity skips unchanged subtrees     |
| valtio-y 1.1.3   | For each container proxy, the direct keys set or deleted, including array indices and `length`                 | A snapshot diff per container for now; the changed direct keys after the later step. Values come from the proxy, and previous values from the Y type |
| valtio-yjs 0.7.0 | Nested paths from one root subscription, and array op sequences with new and previous values to detect inserts | Per-container subscriptions, as valtio-y does, plus an array diff against the `Y.Array`                                                              |

**In d2** (decided):

- Ops and `unstable_enableOp` are removed, and every callback is called with no arguments.
- A binding subscribes per container proxy, as valtio-y does today. A root `subscribe(p, cb)` cannot name the nested key that changed without walking the tree, so valtio-yjs's single root subscription becomes one subscription per bound container.
- On each notification, the binding diffs the container's snapshot against the previous one, or the proxy against its Y type. That costs O(width) of the changed container per notification.

**Later step** (decided to defer until the implementation is clear): `{ keys: true }` hears every direct key of `p`, and key-level callbacks receive the direct keys that changed since their last call, each once. That makes the map delta O(changed keys). It is additive: d2 rejects `keys: true`, and callbacks without a parameter stay valid. A binding would not need `{ ownKeys: true }`, which does not fire when an existing key's value changes. The reviewer checked changed keys against valtio-y 1.1.3 and valtio-yjs 0.7.0 and found them enough for both.

The notes below apply in both cases; where they mention changed keys, d2 gets the same answer from the diff.

**Maps.** The changed keys are the delta.

- `key in p` decides set versus delete. `p[key] === undefined` is a set of `undefined`, not a delete.
- The new value is `p[key]` at callback time. Inside `batch`, a key written several times is reported once and the proxy holds its final value, which is the last-write-wins that valtio-y's `planMapOps` already applies.
- Rollback reads previous values from the Y type, which is not yet updated when validation throws. The binding reads those entries before enqueueing, because after a successful `yMap.set` they are no longer previous.
  - A missing Y key means the proxy key was new, so rollback deletes it.
  - For a nested container, the previous value is the proxy the binding already keeps for that `Y.Map` or `Y.Array` (valtio-y's `getOrCreateValtioProxy`), not the Y value and not its `toJSON()`.
- valtio-y reads an op's previous value only for this map rollback. Its array rollback already resyncs from `yArray.toArray()`.

**Arrays.** The changed keys are only the signal to diff that array. An `unshift` changes every index, so the list is O(length) and is not an edit script.

- The binding diffs the proxy array against the `Y.Array` and computes a real edit script.
- Nested containers are matched by identity: the proxy bound to each Y item. Primitives are matched by value. Matching containers by deep equality, as valtio-yjs does today, can bind an existing Y item to a new, equal object.
- A common prefix and suffix is a fast path for one contiguous edit, such as `push`, `pop` or a single `splice`. Several edit regions in one batch, such as `sort` or two splices, need the full diff. Rewriting the middle instead gives the items new Yjs identities and drops concurrent edits to them, which is what valtio-yjs's `parseProxyOps` exists to avoid.
  - The fast path is safe only when the two middles left after the prefix and suffix share no match. A shared match means the full diff.
- Equal primitives are ambiguous. Inserting `a` into `[a, a, a]` gives `[a, a, a, a]` whether it went in at 0 or at the end, so no diff can recover the index. The local array is correct either way, but a concurrent insert can land at a different position than the original `splice` would have given. Containers matched by identity have no such ambiguity. This is the cost of dropping the op stream, in d2 and after the later step alike.

**`devtools`** names `set:` and `delete:` paths by diffing the previous snapshot against the current one, reading the proxy alongside so that a replaced value that isn't a proxy is named at its key. It keeps the previous snapshot for each message. A change undone within one burst is not reported.

**Detection (R2):** passing a callback that declares a parameter to `subscribe(p, cb)` is a TypeScript error, and importing `unstable_enableOp` fails.

Both packages need a v3 release anyway: valtio-y passes `true` as `subscribe`'s third argument, which PR a makes throw, and valtio-yjs calls `getVersion`, which PR b removes.

## Snapshots

Snapshots stay plain objects with read-only data properties and their original prototypes. `Object.preventExtensions` stays out, for Hermes (#1220).

**Live getters** (d5)

- An own getter is copied to the snapshot as an accessor, not evaluated. Each access runs it with the snapshot, or React's tracked snapshot, as `this`. The reads it makes through `this` are React's subscription, so a root `get total()` does not subscribe to the whole store.
- Results are not cached, so an object-returning getter returns a new identity on each access. Exceptions surface on access, not in `snapshot()`.
- A getter that reads `state.count` through a closure reads live state and is not tracked. In development, a snapshot getter is wrapped, and a proxy read or a `snapshot()` call while it runs warns once per getter, naming it. A getter with no dependencies reads no proxy, so it doesn't warn.
- Own setters are left out of snapshots, and a key with only a setter stays an accessor without a getter, so that it reads as one in both. Class accessors on the prototype behave as today.

**The brand and the assignment error**

- Each snapshot object carries a non-enumerable own symbol, which is not exported. Spread, `Object.assign`, JSON and `structuredClone` do not copy it.
- `proxy(x)` and the `set` trap throw when the incoming object carries it:

  `Cannot assign a Valtio snapshot into a proxy. Copy it with deepClone(), merge it with applyChanges(), or wrap it with ref() to store it as is.`

- That covers:
  - `state.x = snap`
  - `state.x = { child: snap.y }`
  - `arr.push(snap)`
  - `map.set(k, snap)`
  - `proxy(snap)`
  - `state.x = tracked.y`
- `ref(snap)` stays allowed, for storing history.
- d5's tracker forwards reads of a snapshot's non-enumerable own symbols without recording them, so the brand check never becomes a subscription. Until then, the embedded tracker records the read, which is harmless: the brand has the same value on every snapshot. User symbol keys are enumerable and stay tracked, as in v2.
- `deepClone` skips the brand. It and `applyChanges` read the symbol from `unstable_getInternalStates()`.

On v3 today, these cases already fail silently:

- after `state.b = snap.a`, the write `state.b.count = 2` leaves `count` at 1
- `proxy(snapshot(state))` drops top-level writes, and a nested write throws `Cannot assign to read only property`

Read-only uses, such as storing a snapshot for display, did work, which is why the message names `ref`.

## Collections: `proxyMap` and `proxySet`

On v3 today, two problems interact with key subscriptions:

1. **A snapshot read through a wrapper uses the live index.** The index copy is looked up in a `WeakMap` keyed by `this`, and a wrapper misses it. React's tracker is such a wrapper. After later writes, `new Proxy(snapshot(m), {}).get('first')` returns `undefined` while `size` still reports the snapshot's count.
2. **Every `has()` reader re-renders on every `set()`.** `set()` bumps `epoch` even on a value-only update, and `has()` reads `epoch`.

The proposal follows the `versioned-index` branch: the index lives in state, as a proxied lookup with one entry per key. A snapshot then carries its own lookup, and any wrapper reads it by ordinary property access. This needs no `WeakMap` keyed by `this` and no special case in `snapshot`.

- `has(k)` and a missing-key `get(k)` read that key's lookup entry. A present-key `get(k)` also reads `data[i]`.
- A value-only `set` writes only `data[i]`, so `has` readers and the list parent stay quiet.
- A call that changes nothing doesn't notify. On `v3` and after PR a, a `set` of an equal value and a `clear` of an empty collection still bump `epoch` and notify; PR a marks both with a `TODO`, and d4 removes them.
- `size` reads a size entry. Iteration walks the slots of `data` that are in use, which keep Map insertion order across a delete and a re-add; a map reads each key from its slot entry (`slot → ref({ key })`). It follows a native `Map` or `Set` while the collection changes.
- Object keys map to per-object symbols on the lookup. These are enumerable, so the tracker records them like any user key. Vanilla owns the ids (`getObjectId`, in the internal states), and a snapshot carries the id of its state object as its brand's value. So an object, its proxy and its snapshots are one key or one member, and a value read from `useSnapshot` finds its entry. An object marked with `ref` is only itself. Other values get a string that includes their type; a symbol is its own id.
- `lookup` holds `size` and `first` next to the entries.
- `lookup` and `data` are non-enumerable, so they don't appear in `Object.keys` or a spread of the collection. There is no `index`: a slot is never reused, so the next one is `data.length`, and `clear()` replaces `data` and `lookup`.
- Lookup writes go through the proxy. The branch's global `lookup.version` read is dropped, because it made every lookup subscribe to every structural change.
- From d4's outside review, left as documented limits: marking a snapshot with `ref` after it is used as a map key makes it a different key; a key is stored as given, so `keys()` can yield `-0`; `clear()` ends an iteration, also for entries added after it. For f2, before the release, as d4's reviewer asks: the set operations' types still ask for `has()`, while the runtime needs an iterable, so an array is a type error and a `has()`-only object throws. It isn't a one-line change. A `proxySet` is typed as a `Set<T>`, whose own methods take TypeScript's `ReadonlySetLike` (`size`, `has`, `keys`), which isn't iterable, so `isSupersetOf(other: Iterable<T>)` alone fails to compile. f2 decides the contract: add iterable signatures and either read a set-like through `keys()` as the standard does, or accept that the inherited signature allows an argument that throws. A `Map` argument is read as entries today, where a native `Set` reads its keys. Left as is: the brand symbol used as a key collides with the brand on a lookup's snapshot; it is reachable only through `Reflect.ownKeys` of a snapshot or the unstable internals. The lookup keeps `first`, the first slot in use, which a delete of the first entry moves forward. An iteration yields it before it lists the other slots, so reading only the first entry, as a queue or a cache that evicts its oldest entry does, doesn't depend on the size (10,000 takes: 30 ms, as on `v3`; without `first`, 8 s). Going past the first entry still lists the slots in use, so a loop that stops early costs about as much as a full one; a fully lazy iteration would need per-slot links, which slow every insert and snapshot. `isSubsetOf` and `isDisjointFrom` ask the other collection with its `has()`, as before, so a native `Set` matches only the same object; f2 settles one rule for all the set methods with their types. A key object is read to see whether it is a snapshot, so a revoked `Proxy` as a key throws. The four set operations put the set's own member in place of a value that matches one, on a proxy as on a snapshot, so an operation with a snapshot of the set works. `Symbol.iterator` as a key is stored under an internal symbol, because an object that has it isn't proxied. The id costs 2 to 9 % on an object's first snapshot, and nothing on later ones.
- Cost: after a structural change, the next snapshot copies the lookup, which is the same order as copying `data`. Measured in d4 at 10,000 entries: an insert or a delete takes about twice as long as on `v3`, and a snapshot after a new key about 2.5 times; a snapshot after a value-only `set` is unchanged.

## React: `useSnapshot`

`useSnapshot(p)` takes no options, and returns a tracking proxy over a held snapshot `S` of `p`. Reads are recorded per snapshot. The hook's layout effect turns the committed snapshot's records into subscriptions and checks the newly read ones against live state.

### What a read records

Each tracked node wraps a snapshot object `Sₙ` and is bound to the live proxy `Pₙ` it stands for; the root is bound to `p`. A child binds to the live `Pₙ[k]` when `isProxyObject` holds for it. Otherwise the child is a leaf and is returned as is. Binding follows the live path, so there is no snapshot-to-source registry, and the check below makes a stale binding harmless.

| Read on node `(Sₙ, Pₙ)`                                   | Record                                              | Subscription        | Check for a newly read record |
| --------------------------------------------------------- | --------------------------------------------------- | ------------------- | ----------------------------- |
| `t.k`, own data value, or a missing key                   | Leaf: the snapshot value seen, or `undefined`       | Key `k` on `Pₙ`     | `Object.is(seen, Pₙ[k])`      |
| `t.k`, an object bound to `C = Pₙ[k]`                     | Path to `C`                                         | Key `k` on `Pₙ`     | `Pₙ[k] === C`                 |
| `t.k`, an accessor, own or inherited                      | Nothing for `k`; the getter runs with `t` as `this` | Its reads' records  | Its reads' checks             |
| `t.k`, an inherited non-accessor, such as `map`           | Nothing                                             | —                   | —                             |
| `'k' in t`, `Object.hasOwn(t, k)`                         | Presence seen                                       | Key `k` on `Pₙ`     | Same presence on `Pₙ`         |
| `Object.keys(t)`, `for...in`                              | Own-key list seen                                   | `{ ownKeys: true }` | Same list on `Pₙ`             |
| A bound node with no reads under it, or `trackKey(t.obj)` | Container: the snapshot seen                        | Subtree on `C`      | `snapshot(C) === seen`        |
| A snapshot's non-enumerable own symbol, such as the brand | Nothing                                             | —                   | —                             |

- **Seen values.** A record holds what the render saw from the snapshot, never a read of live state at that moment. A re-render caused by a prop change reuses the held snapshot, which may already be behind live state for keys nobody has subscribed to yet.
- **Spread, `Object.entries` and `JSON.stringify`** list the own keys and then get each value, so they record the key list plus one leaf or path per value.
- **Containers.** The "no reads under it" rule gives v2's identity semantics to a node that is only passed on, such as an effect dependency, or a prop to a memoized child that never rendered against this snapshot.
- **The container check** uses snapshot identity rather than `getVersion(C)`. A version read at render time can already include a write the held snapshot doesn't show. `snapshot(C)` is a cache hit when `C` is unchanged.
- **`trackKey(t.obj)`** forces a container record for `t.obj` and returns it. It is a drop-in for proxy-compare's `trackMemo(t.obj)`, where a component reads `t.obj.x` but also depends on the identity of `t.obj`.
- **Accessor keys** are never value-compared. An object-returning getter has a new identity on each access, so comparing it would re-render forever.
- **Tracked proxies** are cached per hook by snapshot object. An unchanged subtree keeps its identity across renders, so `memo` bails out.
- **Dev builds** list the recorded keys with `useDebugValue`.
- **A render that reads nothing** subscribes to nothing.

### Records are kept per snapshot

Every tracked node belongs to one root snapshot `S`. A read from any component goes into the record set for `S`. The set grows while `S` is the held snapshot, and a new snapshot starts an empty set.

- **A re-render on the same snapshot**, from a prop change or local state, keeps the keys read earlier. That includes keys read by memoized children that bail out this time.
- **A late read** is a read into a set that is already installed. Examples:
  - a child that calls no valtio hook and re-renders on its own
  - an effect
  - an event handler
  - a render on the committed snapshot that never commits
- **A render that took a new snapshot** records into that snapshot's set, which is installed only if the render commits.

### Commit: reconcile, then check

A layout effect in the hook runs after every commit. It does two things:

1. **Reconcile.** Install the set for the committed snapshot and remove subscriptions that are not in it. This is O(changed records), and key and own-key records are grouped into one `subscribe` call per proxy.
2. **Check** the records that were not installed before this commit. If one fails, move the hook's counter and schedule a sync re-render, which React processes before paint.

Why this is enough:

- **Records installed by an earlier commit** were listening all along, so a write to them has already moved the counter.
- **Newly read records** are covered by the check. It runs after the children's layout effects, and after layout effects declared before `useSnapshot` in the same component. A write from any of those to a key read for the first time is therefore on screen before paint. Layout effects declared after `useSnapshot` write into listeners that are already installed.
- **A render that never commits** leaves nothing behind if it took a new snapshot. If it reused the committed snapshot, as Strict Mode's extra render or a suspended transition can, its reads are late reads. Every listener belongs to the mounted hook and is removed on unmount, so no finalization registry is needed.
- **A hidden `<Activity>`** drops all subscriptions. Showing it again reinstalls and checks every record, so writes made while it was hidden appear before the first paint.

After each commit, the held snapshot agrees with live state on every installed record. The check establishes this for new records, and listeners maintain it for the rest.

### Between commits

- **Listeners** move a per-hook counter and notify React. They go through `useSyncExternalStore`'s callback, or on mount, before that callback exists, through a state update.
- **`getSnapshot`** returns that counter, not a snapshot, so a notification costs O(1) and a burst of writes takes no snapshots. It works like a `getVersion` filtered to the keys this hook read.
- **Render** uses the held snapshot, or calls `snapshot(p)` once if the counter moved since the snapshot was taken. The snapshot reflects every write the counter has seen. Keys first read in this render are covered by the checks below. Components still render only immutable snapshots; the counter only changes what React compares in its tearing checks.
- **Outside render**, `getSnapshot` also runs the hook-local check on the records of a render that has not committed yet, and moves the counter if one fails.
  - A flag on the hook, set around its own `useSyncExternalStore` call, tells the two cases apart, as v3's `inRender` flag does today.
  - During render the check is off, because React calls `getSnapshot` twice there and warns, then loops, if the results differ. It runs in the store callback, React's pre-commit consistency check and the passive subscribe check.
  - A moved counter is stored before `getSnapshot` returns, so repeated calls agree.
  - React runs its pre-commit check only after a concurrent render. There, the check re-renders before commit, which is when v3's `isChanged` catches such a write today, including one made between two components' renders.
  - A sync render has no pre-commit check. The layout-effect check puts its writes, which can come only from layout effects, on screen before paint.
- An unrelated write never moves the counter, so React's consistency checks never copy the wide node.
- **A new `p` argument** drops the held snapshot and its records, and takes `snapshot(p)`. The next commit swaps the subscriptions. Without this, a hook whose proxy was replaced would keep returning the detached proxy's snapshot, because nothing moves its counter.
- **Late reads** are subscribed in a microtask, which also runs the same check on them.
  - They only add subscriptions, and never narrow a container.
  - They are dropped when the snapshot changes.
  - React offers no public way to tell a render from an event handler, so a handler's read subscribes too. It costs at most one extra render: the next write to that key replaces the snapshot, and the new set drops the key. v2 behaves the same.

### Limits

- A write that is reverted before the check is missed. That is harmless, because the rendered value equals the live value.
- Values stored with `ref()`, and other non-proxied objects, compare by identity, so in-place mutation is invisible. This is the same as v2.
- ~~An own property that later shadows an inherited one is not seen.~~ As built in d5, it is: a key read records its own property, and an inherited key as none.

### Not proposed: on-demand materialization

React could stop calling `snapshot(p)` and instead read through views over live proxies, created per node on first read.

- **Gain.** A render would cost O(keys read), even with the root-hook pattern. The copy measured above disappears: 4.3 ms at N = 5,000 and 89 ms at N = 50,000.
- **Cost.** Views are not snapshots. A tracked value read in an event handler after a later write would return the newer value, where v2 returns the render-time value. That change is silent, so it needs its own R2 decision.
- **A cheaper eager copy** only changes constants. A plain `{ ...prev }` of a 50,000-key object takes 27 ms.

This needs no vanilla API beyond this proposal's, so it can be a follow-up.

## `applyChanges`

`applyChanges(proxy, next)` in `valtio/utils` merges `next` into an existing proxy, writing only what differs, inside one internal batch. Like `proxyMap`, it uses `batchAsWrite`, so it doesn't throw because of a subscriber unless the caller wraps it in `batch()`.

- `next` can be plain data, a vanilla snapshot, or a React tracked snapshot. Plain data from another realm counts: the prototype of a plain object has none itself, and the one of a plain array has one that has none. An instance of a class that extends `Array` is a class instance, so it is assigned as it is.
- The first argument must be a proxy, so `applyChanges(snapshot(state), next)` throws. A `proxyMap` or `proxySet` as the first argument throws too: a collection is written with its methods, and it has no keys to merge. So does an array applied to a proxy of an object, or an object to a proxy of an array: a nested value of the other kind is replaced, but the proxy itself can't be.

For each own enumerable key of `next`, where `cur = proxy[k]` and `v = next[k]`:

1. Skip `v` if `Object.is(cur, v)`, or if `v` is a snapshot and it is the one that `cur` has now. The second test skips unchanged subtrees of an immutable update in O(1). It reads the snapshot cache, so it makes no snapshot and runs no getter.
2. Skip accessors, also those that a class of the proxy defines. Snapshots of state with getters carry them, and the proxy already has its own. This keeps `applyChanges(state, snapshot(state))` working.
3. Throw on a `proxyMap` or `proxySet` snapshot that has changed, and suggest building a new collection from its entries. Its methods read its own data, so it can't be merged key by key, and a copy would give its object members a new identity. A collection is told by its own `Symbol.toStringTag` property, so a snapshot of another iterable object is applied. `proxyMap` and `proxySet` hold the tag as a read-only property, where it was a getter, and `applyChanges` reads it from the descriptor, so no getter of the state runs.
4. Recurse if `cur` is a proxy that is the target's own property and isn't marked with `ref`, and `v` is plain data of the same kind, an array or not. A proxy marked with `ref` is replaced, as any object marked with `ref` is. Plain data doesn't recurse into a `proxyMap` or `proxySet`: it replaces it. A snapshot recurses only into the object that it was taken from, which its id tells. The first draft recursed for any object with the same prototype; that wrote one object's data into another where the state holds the same object in two places, as with `selected: items[0]`, and replaced a class instance with plain data.
5. Build any other plain object or array by recursion into a fresh object. Input objects are never adopted as proxy targets, so a snapshot nested at any depth never reaches the `set` trap. Example: `[...snap.todos, { title: 'new', tags: snap.template.tags }]`.
6. Assign any other snapshot as a copy, which keeps its prototype and its accessors, shares `ref` values and drops the brand. Its properties are defined, not assigned, so no setter of a class runs. It isn't `deepClone`, which runs getters and clones every object.
7. Assign everything else as a normal `set` would, so a `Date`, a `ref`, a class instance or a live `proxyMap` stays the caller's object.

Then delete own data properties that `next` doesn't have as own enumerable keys, the same keys that step 1 walks; accessors are never deleted. An array takes the length of the array in `next`, and its holes. The length is the one case that removes an accessor: an index with a getter beyond the new length goes with the others, which the docs say. A key named `__proto__` is ignored, because writing it would set the prototype of an object in the state.

As built in d6: the writes are collected while `next` is read, and made at the end. So the collection error leaves the state as it was. An error from a write itself, such as a setter that throws, can still leave earlier writes: `applyChanges` isn't a transaction. Data that refers to itself is merged or copied once. `applyChanges` doesn't restore that two places of the state hold one object, and it keeps the order of the keys that stay; the docs say both. Until d5, a value read from `useSnapshot` is unwrapped with the embedded tracker's `getOriginalObject`, which d5 removes with vanilla's other unwraps.

A tracked snapshot passed as `next` from an event handler records late reads, and so can cause one extra render. The docs recommend `snapshot(state)` there.

## Public API

**`valtio` / `valtio/vanilla`**

| Export                       | Change                                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subscribe(p, cb, options?)` | The boolean third argument throws; `{ keys, ownKeys }` replaces it. The callback receives no arguments; `keys: true` and changed keys come in a later step |
| `batch(fn)`                  | New, in PR a                                                                                                                                               |
| `isProxyObject(x)`           | New                                                                                                                                                        |
| `unstable_isRef(x)`          | New                                                                                                                                                        |
| `getVersion(p)`              | Removed in PR b. Use `isProxyObject(x)` for proxy checks, and `snapshot(p)` identity or a `subscribe` flag for change detection                            |
| `unstable_getInternalStates` | Gains the snapshot brand, for `deepClone` and `applyChanges`; other contents change                                                                        |
| `unstable_enableOp`          | Removed in d2                                                                                                                                              |

**`valtio/react`**

| Export                                | Change                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| `useSnapshot(p)`                      | The options argument throws; proxy-compare is embedded in PR c and replaced in PR d5 |
| `trackKey(node)`                      | New; replaces proxy-compare's `trackMemo(node)`                                      |
| `useProxy(p)` in `valtio/react/utils` | The `sync` option throws                                                             |

**`valtio/utils`**

| Export                      | Change                                                  |
| --------------------------- | ------------------------------------------------------- |
| `applyChanges(proxy, next)` | New                                                     |
| `subscribeInAsync`          | Not added (decided); `devtools` coalesces privately     |
| `subscribeKey(p, key, cb)`  | Built on `{ keys }`; the `notifyInSync` argument throws |

**Not added:**

- `getVersion(p, key)`
- a public snapshot symbol
- a sentinel key for own keys
- a `recursive` flag
- snapshot-to-source registries
- notifications to detached subtrees

## Migration

| v2 → v3 change                                                                        | Detection                                  | Remedy                                                                                                 |
| ------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `subscribe` callbacks run synchronously on every write, instead of once per microtask | Docs                                       | `batch()`, or coalesce in the callback ([recipe](./v3-sync-notifications.md#migration))                |
| `subscribe(p, cb, true)`, `subscribeKey(…, true)`                                     | TypeScript error; runtime error (1)        | Drop it; use `batch()` to group notifications                                                          |
| `getVersion` removed                                                                  | TypeScript error; import error             | `isProxyObject(x)` for proxy checks; `snapshot(p)` identity or a `subscribe` flag for change detection |
| Ops and `unstable_enableOp` removed                                                   | TypeScript error; import error             | Per-container subscriptions and a snapshot diff; changed keys come in a later step                     |
| `useSnapshot(p, { sync })`, `useProxy(p, { sync })`                                   | TypeScript error; runtime error (2)        | Drop it                                                                                                |
| A snapshot or tracked snapshot assigned into state, or passed to `proxy()`            | Runtime error (3)                          | `deepClone`, `applyChanges`, or `ref`                                                                  |
| An own setter called on a snapshot                                                    | Runtime `TypeError` in strict mode         | Write to the proxy                                                                                     |
| `Object.freeze` on a snapshot, then `useSnapshot`                                     | Runtime error                              | Don't freeze snapshots                                                                                 |
| A getter reads state through a closure (`state.count`)                                | Docs                                       | Read through `this`                                                                                    |
| Snapshot getters aren't cached; object results get a new identity                     | Docs                                       | `proxy-memoize` or `valtio-reactive`                                                                   |
| `trackMemo` and `getUntracked` from proxy-compare                                     | Docs                                       | `trackKey`; read the proxy in callbacks                                                                |
| proxy-memoize no longer shares tracking with `useSnapshot`                            | Silent: missed re-renders                  | `trackMemo` on a snapshot object it returns, directly or inside a new object; `trackKey` after d5      |
| Replacing a read object with equal leaves re-renders (deferred decision; see Decided) | Silent, harmless                           | `applyChanges`                                                                                         |
| A key read only in an event handler                                                   | Silent, harmless: at most one extra render | Read the proxy in callbacks                                                                            |
| `useSnapshot` with no reads no longer subscribes                                      | Silent, harmless                           | Read what you render                                                                                   |
| Deleting an absent key no longer notifies                                             | Silent, harmless                           | —                                                                                                      |
| A subscribed proxy stays in memory until it is unsubscribed                           | Silent: memory                             | Call the unsubscribe function when done                                                                |
| React Native's legacy architecture, or any runtime without `WeakRef`                  | Runtime error (4)                          | On React Native, the New Architecture (the default from 0.76); elsewhere, a runtime with `WeakRef`     |

Runtime messages:

1. `notifyInSync has been removed. subscribe() is synchronous. Use batch() to group notifications.`
2. `useSnapshot() no longer accepts an options argument. Updates are synchronous.`
3. `Cannot assign a Valtio snapshot into a proxy. Copy it with deepClone(), merge it with applyChanges(), or wrap it with ref() to store it as is.` d3 ships it without `applyChanges`, which d6 adds.
4. `Valtio requires WeakRef. On React Native, use the New Architecture.`

The closure-getter row is the riskiest, because v2's computed-properties guide itself used `state.count` inside getters. The guide has to change in the same release.

## Tests

**Existing `v3` tests that change.** This list comes from reading the suite; an implementation will confirm it.

| Test                                                                                    | Cause                                                  |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `optimization`: "should not rerender if the leaf value does not change"                 | Equal-leaf replacement re-renders                      |
| `optimization`: "should track property existence with the in operator"                  | A value-only write re-renders an `in` reader           |
| `optimization`: "should track own-property checks"                                      | A value-only write re-renders a `hasOwn` reader        |
| `optimization`: "should unwrap nested snapshots assigned outside render"                | The assignment now throws                              |
| `getter` and `getter-results` (d5): the getter tests                                    | The getter runs on every access, not once per snapshot |
| `vanilla/snapshot`: proxy-compare interop                                               | proxy-compare is removed                               |
| Tests passing `notifyInSync` or `{ sync: true }`                                        | They drop the argument (PR a)                          |
| `vanilla/proxy`: the `getVersion` tests and its `isProxy` helper; `vanilla/entrypoints` | `getVersion` is removed (PR b)                         |

**Existing tests the design relies on**, which keep passing:

- "should track property enumeration"
- "should retain keys accessed before a prop change"
- "should detect a new-key mutation before passive subscription"
- "should keep committed subscriptions during a suspended render"
- "should grow committed subscriptions during a suspended render"

### Validation plan

Each item becomes a test in the PR it covers.

- **Weak links (d1)**, run with `--expose-gc`:
  - A snapshotted wrapper around a long-lived child is collected after it is dropped, and the child's later writes still work.
  - `subscribe(proxy({ a: state.a }), cb)` with the wrapper dropped keeps calling `cb` after a collection; after unsubscribe, the wrapper is collected.
  - Nested writes, replacing and deleting a child, cycles and shared children give the same snapshots as `v3` today.
- **No `WeakRef`**: `proxy()` throws the runtime message (4).
- **#1160 benchmark**, committed this time. It covers both component patterns at N = 1,000, 5,000 and 50,000, and reports components woken, write-to-commit time, and `snapshot` calls per write.
- **Render→commit gaps.** A child's layout effect, and a later sibling's, each write a key first read in this render. Both writes are in the DOM before the passive phase.
- **Renders that never commit**: Strict Mode, an interrupted transition, and a render that suspends. A render that took a new snapshot leaves no listener behind. A render on the committed snapshot adds only late reads, which are dropped when the snapshot changes.
- **Item-hook pattern**: replacing `state.items[id]` updates that item, including from a layout effect, before paint. A leaf write wakes neither the list parent nor other items.
- **`<Activity>`**: hide, write, show. The first visible commit has the new value.
- **Memoized children.** Cover three cases, and no update may be missed in any of them:
  - reads in the same pass
  - a later render of the child alone that reads new keys
  - a parent re-render in which the child bails out
- **Event-handler reads**: at most one extra render, then the key is dropped with the snapshot.
- **Precision:**
  - A list parent stays quiet on item value writes.
  - `in` on a missing key re-renders when the key is added.
  - A getter re-renders only on its `this` reads.
  - An object-returning getter does not loop.
- **Brand**: every assignment path above throws; `ref(snap)` and `proxy(deepClone(snap))` work.
- **`applyChanges`:**
  - Equal leaves stay quiet.
  - One notification per call.
  - The identity skip works.
  - Accessors are skipped, also those of a class.
  - A changed collection snapshot throws, and nothing is written then.
  - Array holes, a key named `__proto__`, and plain data over a collection.
- **Collections**: `get`, `has` and `size` agree through a wrapper after later writes, and a value-only `set` leaves `has` readers quiet. A `set` of an equal value and a `clear` of an empty collection don't notify.
- **Key subscriptions (d2):**
  - A list fires only when a listed key is set or deleted directly, never for a nested write, and calls back with no arguments.
  - Array writes fire for the index and for `'length'` when they change.
  - `keys: true`, `keys: false` and a string throw.
- **Changed keys (later step):**
  - `{ keys: true }` reports each changed direct key once per call, including a value change of an existing key, and never a nested write.
  - A list reports only the intersection, and does not run when it is empty.
  - Array writes report indices and `'length'`.
  - A set to `undefined` stays `in p`.
- **Equal replacement, option (a) (if adopted after d5)**: `state.nested = { count: 0 }` doesn't re-render a component that read `nested.count`, and a later `state.nested.count = 1` does.
- **`subscribeKey` order (d2)**: a callback for `a` writes `b`; `subscribeKey(state, 'b', …)` runs after every subscriber has received `a`, in the round that delivers `b`.
- **Bindings (d2)**: no binding is kept in the tests. The migration guide shows the per-container diff, and the behavior it relies on, one callback per batch, key subscriptions and snapshot identity, has its own tests.
- **Tearing (d5)**: run the tearing checks from will-this-react-global-state-work-in-concurrent-rendering, since the suite covers concurrent rendering only partly.
- **Burst of writes (d5)**: the loop from the [appendix](#appendix-evidence-and-references) takes no per-write snapshot.
- **Bundle**: report minified and gzipped sizes against `v3` plus proxy-compare (6,188 / 2,985 B) and the WIP candidate (10,533 / 4,431 B).

## Out of scope

- The wide-node snapshot copy for the root-hook pattern, and any tracked value that stays live after render
- Getter result caching; computed values belong to `valtio-reactive`
- `valtio-reactive` interop
- A dev warning for closure getters
- Scoped `ref`
- A replacement for `unstable_replaceInternalFunction`
- `use(store)`
- Branded proxy types

## Appendix: evidence and references

All measurements ran in this session's container: Node 22.22.2, vitest 4.1.5 with jsdom, and a React 19.2.5 dev build. `v3` is `fb594a1`; the WIP candidate is `v3-o1-subscription-versioned-index` at `1fec378`. The benchmark code is not committed yet; the validation plan commits it.

| Finding                                                                                                      | Result                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Version checks per `snapshot(root)` over 1,000 items, after an unrelated root write                          | 1,002 on both `v3` and the candidate                                                                                                                                  |
| Key listeners registered per render by the candidate's `useSnapshot`                                         | Re-registered on every render; `v3` registers its listeners once                                                                                                      |
| v2 (`main`): `state.b = snap.a; state.b.count = 2`                                                           | `count` stays 1, no error                                                                                                                                             |
| `v3` `proxyMap`: `new Proxy(snapshot(m), {}).get('first')` after later writes                                | `undefined`, expected 1                                                                                                                                               |
| Copying a 50,000-key node                                                                                    | 89 ms full snapshot; 38 ms per-key copy loop; 27 ms plain `{ ...prev }`                                                                                               |
| Marking N items done without `batch()`, component reads only `items.length`, sync delivery (PR a's behavior) | 936 ms at N = 1,000 and 26 s at N = 5,000; 9 ms and 28 ms with today's async default                                                                                  |
| `getVersion` in published ecosystem packages                                                                 | valtio-yjs 0.7.0: proxy check only. derive-valtio 0.2.0 and valtio-reactive 0.2.0: change detection. valtio-history, valtio-persist, jotai-valtio, use-valtio: unused |
| Bundle, minified / gzipped                                                                                   | Candidate 10,533 / 4,431 B, no dependencies; `v3` 3,561 / 1,734 B plus proxy-compare 2,627 / 1,251 B                                                                  |

**Sources**

- [#1160 — useSnapshot is O(N) for a big Map](https://github.com/pmndrs/valtio/discussions/1160)
- [#1161 — O(1) subscribeKey and useSnapshot (closed PR)](https://github.com/pmndrs/valtio/pull/1161)
- [#1162](https://github.com/pmndrs/valtio/pull/1162): the optimization test. Assigning an equal object doesn't re-render, and assigning one with a different value does
- [#1177 — Ideas for v3](https://github.com/pmndrs/valtio/discussions/1177)
- [#1220 — remove `Object.preventExtensions` for Hermes](https://github.com/pmndrs/valtio/pull/1220)
- WIP branches: [baseline](https://github.com/pmndrs/valtio/tree/v3-o1-subscription-baseline), [proxied-index](https://github.com/pmndrs/valtio/tree/v3-o1-subscription-proxied-index), [versioned-index](https://github.com/pmndrs/valtio/tree/v3-o1-subscription-versioned-index)
- [jotai-valtio 0.6.0](https://www.npmjs.com/package/jotai-valtio): `src/atomWithProxy.ts` in the published package, including its `applyChanges`
- Review threads: [#3](https://github.com/daishikato/valtio/pull/3) and [#2](https://github.com/daishikato/valtio/pull/2)
