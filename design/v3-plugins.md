# Valtio v3 Plugins — Design Proposal

**Status: designed; no question is open, and the next step is [p1](#delivery-plan).** Decided: enhancers are given to each proxy as an array, `proxy(obj, { unstable_enhancers: [a, b] })`, and `proxyMap` and `proxySet` take the same option. There is no global enhancer for now; it can be added later. An enhancer wraps everything, like Zustand's middleware or Jotai's building blocks, and stays with its proxy, so `snapshot` and `useSnapshot` take none. Every function that Valtio exports for the plugin system, and the option, keeps the `unstable_` prefix, and every type the `Unstable_` prefix; names reached only through the option, such as the blocks' keys, don't need it ([requirements](#the-maintainers-requirements)). An enhancer is [shape A](#the-shape-of-an-enhancer), `(buildingBlocks) => buildingBlocks`: it returns the full building blocks, which are an object, and the creation of a proxy is one of them. Its keys are full names, read directly. The option is named `unstable_enhancers`, and its first entry runs first: `[a, b]` is applied as `a(b(blocks))`. Every block is fully replaceable, so none depends on closure variables, and state shared by every proxy isn't a block: it reaches an enhancer as its second argument, `(buildingBlocks, globalState) => buildingBlocks`, which holds only state and no functions, and `unstable_getInternalStates` goes. The blocks are named `buildingBlocks`, as in Jotai, and the [sixteen blocks](#blocks-without-closures) are the list, [checked with a prototype](#checking-the-list). Running the pending subscriptions isn't a block, since they are global: Valtio runs them in its own step around `notifyUpdate`, so a write's key listeners and its walk come before them. Each block states what a replacement keeps, an enhancer returns new blocks rather than changing the ones it gets, which Valtio freezes, and an object keeps the proxy of its first creation. `unstable_deepProxy` takes the option in an options object, `unstable_deepProxy(obj, { isRef, unstable_enhancers })`. `deepClone` takes the same object, `deepClone(obj, { isRef })`. The set operations of a `proxySet` give the new set the building blocks of the set that they are called on, as a nested proxy gets its parent's. Nothing is implemented, and no implementation PR is open. This document replaces `unstable_replaceInternalFunction`, as [discussion #1177](https://github.com/pmndrs/valtio/discussions/1177) asks, and reconsiders `unstable_getInternalStates`. It follows the [O(1) subscription design](https://github.com/daishikato/valtio/blob/v3-o1-subscription-wip/design/v3-o1-subscription.md), which kept both functions as they were and left this work to a follow-up (its question 7).

**How to read it.** Start with the [design policy](#design-policy), the [requirements](#the-maintainers-requirements), [Design choices](#design-choices) and [Attaching an enhancer](#attaching-an-enhancer). The table in [Ideas](#ideas) compares all thirteen ideas. [Today](#today) shows who uses the two functions and what goes wrong with them. Each idea has its own section after the table. Idea 6's detail and the appendix hold the evidence that the ideas rely on.

## Design policy

Simple and predictable. The implementation follows clear contracts, and the docs state them.

- When an edge case has a reasonable workaround on the user's side, the code doesn't handle it. The docs state the limit and the workaround.
- Code that works in v2 doesn't fail silently in v3. It keeps working, or it throws or at least warns, naming the fix.
- No development warning that can fire for correct code.
- Outside reviewers don't know this policy. Each review finding is checked against it first, and a finding that doesn't match the design is declined with the reason.
- v2 (`main`) doesn't change. The goal is a v3 alpha release soon, so the scope stays small.

## The maintainer's requirements

- **The philosophy of Zustand's middleware.** A store is customized with a creator function, and the core has no code for it. Valtio can't follow that as it is, because `proxy()` and `snapshot()` are global functions, but the philosophy applies.
- **The philosophy of Jotai's building blocks.** Since Jotai v2, a store exposes its building blocks, and a new store can be built from them. Everything is exposed, and nothing is replaced.
- **Not v2's approach.** Replacing internal functions is hard to understand and unpredictable, and exposing internal state directly isn't a nice architecture. v3 differs from v2 here; the exact idea is open.
- **Primitives in Valtio.** Preferred: Valtio v3 provides very primitive things, and valtio-plugin covers more DX on top. The other way is valtio-plugin as a thin wrapper around Valtio v3.
- **At least ten different ideas**, to choose from.
- **A middleware stays with its proxy.** At first: `proxy(obj, middleware)` isn't nice, because the middleware would have to be passed everywhere, including to `snapshot` and `useSnapshot`, and a builder would be better, `const { proxy, snapshot } = unstable_createFoooo(middleware)`, though how to do it with `useSnapshot` was unclear. Then: that was a misunderstanding, as all that's needed is to attach the middleware to `proxy`, and `snapshot` and `useSnapshot` can access it anyway.
- **A global registration might be an option**: `unstable_registerFoooo(middlewareOrSomething)`.
- **Always unstable.** The plugin system is an always-unstable feature, as in Jotai and unlike Zustand, so using it keeps the `unstable_` prefix. This is almost a requirement. Refined by a later item in this list: exported names keep it, and names reached only through the option don't need it.
- **The original idea is `proxy(obj, { unstable_middleware: mw })`.** `unstable_deepProxy` should be fine. `proxySet` and `proxyMap` might be troublesome, so they take `ProxyOption = { unstable_middleware }` too. This pick isn't final: per proxy and global are both still considered.
- **A middleware wraps everything.** It should be like Zustand's middleware or Jotai's building blocks, and give 100% flexibility.
- **`(blocks) => blocks` isn't certain.** It is obviously one good option, but not yet certain to be the right abstraction.
- **An array of middlewares.** Passing an array of middlewares is preferred.
- **Per proxy, without global for now.** Start with `proxy(obj, { unstable_middleware: [a, b] })`, without a global middleware, which can be added later if it is really wanted.
- **valtio-reactive under per proxy.** It changes like this:

  ```diff
  - import { proxy } from 'valtio/vanilla';
  - import { effect } from 'valtio-reactive';
  + import { proxy, effect } from 'valtio-reactive';
  ```

- **A or B, or another shape.** Even with A, one of the blocks can listen to, or trap, the creation of a new proxy.
- **A, returning the full blocks.** Shape A is chosen. A middleware returns the full blocks, because some blocks can be `undefined`.
- **Blocks are an object.** What the blocks are isn't defined yet, and more may be added along the way, so the blocks are an object rather than an array. Jotai v2 used an array, and Jotai v3 changed to an object.
- **Other names than "middleware".** The maintainer asked for alternatives to the name.
- **Block keys are open.** To keep its production code small, Jotai v3 uses one-letter keys, such as `KEY_CREATE_PROXY = 'c'` rather than a `createProxy` key. Whether Valtio v3 follows it isn't certain. Decided in the next item.
- **Full names, read directly.** Valtio's blocks won't be too many, so the keys are full names that aren't too long, read directly. The maintainer expected full names through constants and full names read directly to be identical after minification; [they aren't](#block-keys), and the conclusion is the same.
- **`unstable_enhancers`.** The option is named `unstable_enhancers`.
- **`[a, b]` is applied as `a(b(blocks))`**, as the standard is, especially Redux's middlewares: `reduceRight` style.
- **One `handler` for the proxies of a call.** The maintainer agreed: the shared handler's traps get each proxy's state through their `target` rather than from closures.
- **The state map as a block.** The maintainer suggested that `internalStates`, the map in which the traps find each proxy's state, be a building block.
- **Exported types with `unstable_`; names inside the option without it.** Exposing the types with the `unstable_` prefix is good. `internalStates` is only reachable through the option, so it doesn't need the prefix. `internalStates` was later superseded by `ProxyState`, whose fields are reached the same way. The prefix of types later became `Unstable_`, below.
- **Blocks independent of closure variables.** Are all the blocks independent of closure variables? It was the challenge in Jotai's building blocks. Otherwise, an enhancer can't have full flexibility.
- **Fully replaceable.** Building blocks are fully replaceable by enhancers.
- **Global state isn't a block.** Some global state can't be replaceable, so it shouldn't be a building block. An enhancer might still need access to it.
- **Global state as an enhancer's argument, not `unstable_getInternalStates`.** `unstable_getInternalStates` misguides users that they can use it without using enhancers. `(blocks, internals) => blocks` or `(internals, blocks) => blocks` is better.
- **`buildingBlocks`.** Let's do `buildingBlocks`; it's minifiable anyway.
- **`states`, with no functions.** Could `internals` be `states`? It shouldn't include functions.
- **`globalState`.** How about `globalStates` instead of `states`, for clarity? If `proxyState` holds several states, `globalState` makes sense.
- **`Unstable_` for types.** Use the `Unstable_` prefix for types.
- **The list is on the designer.** The list of building blocks looks fine, but names alone can't make the maintainer confident: it's on the designer.
- **Options on `unstable_deepProxy`'s `obj`?** `unstable_deepProxy` takes `obj`, the return value of `proxy()`? Then the options could be attached to `obj`, with a `WeakMap` or a symbol.
- **An options object for `unstable_deepProxy`.** Then the enhancers have to be passed. Not a third argument: `deepProxy(obj, { isRef, unstable_enhancers })`.
- **`deepClone(obj, { isRef })`.** Yes, for consistency.
- **The set operations get the receiver's enhancers.** The new set from `union`, `intersection`, `difference` and `symmetricDifference` should get the enhancers of the set that the method is called on: I believe so.

## Questions for you

None is open. The next step is [p1](#delivery-plan), which needs no decision.

### Decided

- The [design policy](#design-policy) applies to every step, as in the O(1) subscription design.
- Scope: replace `unstable_replaceInternalFunction` with a pluggable architecture ([#1177](https://github.com/pmndrs/valtio/discussions/1177)), and reconsider `unstable_getInternalStates`. The O(1) subscription design's f1 kept both as they were for this follow-up.
- The [maintainer's requirements](#the-maintainers-requirements) above.
- Per proxy: enhancers are given to each proxy as `proxy(obj, { unstable_enhancers: [a, b] })`, the maintainer's original idea, first named `unstable_middleware`, and `proxyMap` and `proxySet` take the same `ProxyOption`. No global enhancer for now. It can be added later, on the same mechanism ([comparison](#per-proxy-or-global)). The option is named [`unstable_enhancers`](#the-options-name), and each function in it is an enhancer.
- An enhancer wraps everything, like Zustand's middleware or Jotai's building blocks, for full flexibility. Nothing is replaced. Its shape is [A](#the-shape-of-an-enhancer), `(blocks) => blocks`, with the creation of a proxy as a block that an enhancer wraps, a trap rather than a listener. B and C are not chosen.
- An enhancer returns the full blocks, not a part for Valtio to merge, because some blocks can be `undefined`. Jotai 3.1.0 has one: its blocks are built with `[KEY_enhanceBuildingBlocks]: undefined`, and a merge that skips `undefined` would drop it.
- The blocks are an object, not an array, since what they are isn't defined yet and more may be added. Jotai v2 used an array, and Jotai v3 changed to an object.
- The blocks' [keys](#block-keys) are full names that aren't too long, read directly, such as `buildingBlocks.createProxy`, since Valtio's blocks won't be many. No key is a constant to export.
- Enhancers are passed as an array, such as `{ unstable_enhancers: [logger, validate] }`. The [first entry runs first](#the-order-of-the-array): `[a, b]` is applied as `a(b(blocks))`, with `reduceRight`, the order of Redux's `compose` for `applyMiddleware`.
- The proxies of a `proxy()` call share one `handler`. The enhancers run once for the call, and the traps find each proxy's state from their `target` in the global map rather than from closures ([blocks without closures](#blocks-without-closures)).
- Every block is fully replaceable: none depends on closure variables, as in Jotai. State that every proxy shares, whichever call made it, can't be replaced for some proxies, so it isn't a block ([blocks without closures](#blocks-without-closures)).
- The global state reaches an enhancer as its second argument, `(buildingBlocks, globalState) => buildingBlocks`, and `unstable_getInternalStates` is removed, since it would suggest that the state is for use without enhancers. The blocks come first, as in Jotai's `(buildingBlocks, store) => buildingBlocks`, so an enhancer that doesn't need the global state stays `(buildingBlocks) => buildingBlocks`, as shape A was decided. `globalState` holds only state, and no functions: a function is a block, or Valtio's own. It is named as `proxyState` is: each is one object that holds several states.
- `unstable_deepProxy` takes the option in an [options object](#which-functions-take-the-option), its second argument: `unstable_deepProxy(obj, { isRef, unstable_enhancers })`, as the maintainer preferred to a third argument. It passes `unstable_enhancers` to each `proxy`, `proxyMap` and `proxySet` call that it makes. Its second argument was a function, `isRef`, and `getRefSet` in v2, so a function given there throws, naming the object, and v2 code doesn't fail silently.
- `union`, `intersection`, `difference` and `symmetricDifference` of a `proxySet` give the new set the building blocks of the set that the method is called on, which Valtio finds in its `ProxyState`, as a plain object assigned into a proxy gets its parent's. The methods follow the standard `Set` methods, which take no options. The blocks are those already composed, so the enhancers aren't called again: state that an enhancer keeps in its closure is shared with the new set, as with a nested proxy, and a change to the array after the receiver was created doesn't reach it. The other collection is looked up by each member's id, as a `proxySet` looks up its own, and no proxy is made for it: a plain object that ends up in the new set gets its proxy from the new set, and one that is only checked gets none. A temporary `proxySet`, as today, would make proxies without the enhancers, which the new set would keep, and would leave them cached for those objects, as an external review of 267334d found. On a snapshot, whose new set is a plain set, a value of the other collection that matches no member is kept by its identity, as a `Set` keeps it, and only a value that matches one is looked up by id: two snapshots of one object from different versions are both kept, as in `v3` today, where looking every value up by id kept one in the prototype. On a proxy, the new set is a `proxySet`, which keeps one value for each id, as today. The owner's review of 9ee3dab found it.
- `deepClone` takes the same object, `deepClone(obj, { isRef })`, for consistency, without `unstable_enhancers`, since it makes no proxies. A function given there throws too, so a v2 `getRefSet`, which today keeps every object by reference, fails with an error instead.
- The [sixteen blocks](#blocks-without-closures) are the list. The maintainer left it to the designer, and a [prototype](#checking-the-list) of them passes Valtio's tests and covers each use in the ecosystem. It had seventeen: running the pending subscriptions, `flushSubscriptions`, was a block until the external review of 267334d showed that it can't be per proxy. The pending subscriptions are global, so one proxy's flush runs those of every proxy, and `batch()` runs them with no blocks. It is Valtio's own, and so is the step that runs it: after composing, Valtio adds one step around `notifyUpdate`, outermost, which runs it inside a batch and then the pending subscriptions, and reports their errors in a microtask; it was around `pushVersion` until the review of 38efe47 (below). So `notifyUpdate` and `pushVersion`, default or replaced in full, only run key listeners and give versions, as the second external review, of 677977b, asked: a replacement in full would otherwise redo the batch, the delivery and the reporting, which no function reaches, and `batch()` throws the errors instead of reporting them. An enhancer still sees each write of its proxies through `pushVersion`.
- Every block has a [contract](#blocks-without-closures), what a replacement keeps so that the rest of Valtio still works, as the review of 677977b asked: full replacement doesn't mean that a block has no rules. A wrapper that calls the block it wraps keeps it. Valtio doesn't check it, in development either; the documentation states it.
- An enhancer returns new blocks and doesn't change the ones it gets. `Unstable_BuildingBlocks` is `Readonly`, its `handler` too, and Valtio freezes its default blocks and their `handler`, which every proxy without the option shares. An enhancer that assigns `blocks.handler.set` would otherwise change the traps of every proxy, those created before included, which undoes what per proxy gives. Freezing costs nothing for each proxy, and a module's strict mode makes the assignment throw, so it doesn't fail silently. The third external review, of 1cfd0e9, found it. The same holds for the global state, which every proxy uses: `Unstable_GlobalState` is `Readonly` and Valtio freezes it, so an enhancer can't replace `targetStates` or `batch` for every proxy, while it still reads and writes their entries; `batch`'s own fields stay writable, as Valtio writes them. In the prototype, with the freeze, the suite passed and an assignment to `targetStates` threw. The external review of 02043f5 found it. Per proxy scopes an enhancer's blocks to its proxies; it isn't isolation, since an enhancer still reaches the global state's entries and can change other proxies through them on purpose, as the review of a952dae noted.
- `visit` moves a proxy's version only forward. A `visit` wrapper, a `pushVersion` replaced in full or a subtree listener added through `addListener` runs code during the walk that gives versions. No code outside Valtio ran there before, since a subscription runs after the walk. A write made there gives a newer version, and the walk, when it resumes, would give the older one back to a proxy that both reach, which makes an older cached snapshot current again: in the prototype, `snapshot(state)` missed the newer write. The default `visit` sets a version only when it is newer, as versions only grow, so the resumed walk stops there. A write is still better made in a subscription, which runs after the walk. The review of 1cfd0e9 found it.
- Code that runs during the walk takes no snapshot: a `visit` wrapper, a `pushVersion` replaced in full, or a subtree listener added through `addListener`. A proxy that the walk reaches early already has the new version, while a proxy reached later that holds the same child doesn't. A snapshot made then mixes new and old values and is cached at the new version, so every snapshot until the next write returns it, in a subscription too. In the prototype, with one leaf under `direct` and under `branch`, it was `{ direct: { count: 1 }, branch: { leaf: { count: 0 } } }`. A key listener runs in `notifyUpdate`, before the walk of its own write, so a snapshot there still has the previous version and caches no mix, unless another walk is running: the limit holds while any walk runs, so a key listener of a write made during a walk, by a subtree listener for example, takes no snapshot either. A snapshot is taken in a subscription, which runs after the walk. This is documented, not handled, as the [design policy](#design-policy) asks: a warning would also fire for a snapshot of a proxy that the walk doesn't reach, which is correct code. The review of 3e4b06c found it.
- A listener added through `addListener` and a `visit` wrapper don't throw. A key listener that throws stops `notifyUpdate` before `pushVersion`, so the object has changed but no version moves. A subtree listener that throws stops the walk after `visit` gave its own proxy the new version, so the proxies above keep older versions. Either way, `snapshot()` returns old values until the next write, of the proxy itself or of those above it: in the prototype, a child's subtree listener that threw left `snapshot(state).child.n` at 0 while `snapshot(child).n` and the state held 1. Code there catches its own errors. Before, only Valtio's own listeners ran there, which only queue a subscription. A `subscribe` callback's errors are handled as before: a write reports them in a microtask, and `batch()` throws them. This is documented, not handled, as the [design policy](#design-policy) asks. The fourth external review, of 38efe47, found it.
- `createSnapshot`, and a wrapper of it, doesn't throw or write. A snapshot is cached before its children are read, for cycles, so when a nested proxy's `createSnapshot` throws, each snapshot above it stays cached half made at that version, and later snapshots return it until the next write: in the prototype, the second `snapshot(state)` had no `child`. A write made while a snapshot is made runs subscriptions inside `snapshot()`, and the snapshot returned can pair values from before the write with values from after it: in the prototype, a wrapper that set `a.v` and then `x` to 1 got `{ a: { v: 0 }, x: 1 }`. The write gives newer versions, so the next snapshot is made afresh. A wrapper catches its own errors. Removing a half-made snapshot, with the cycles that reach it, isn't worth its cost, so this is documented, not handled. The review of 38efe47 found it.
- A snapshot holds the object's own values. `useSnapshot` subscribes, on the live proxy, to each key that a render reads, and checks the value it read against the live one, so a `createSnapshot` that computes a value from other keys, such as `count` from `source`, gives a render that a write to `source` doesn't update. A computed value goes in a getter on the object, which the snapshot copies and runs on the snapshot, where `useSnapshot` tracks its reads. This is documented, not handled, as the [design policy](#design-policy) asks. The review of c1aad88 found it.
- A read trap answers as the object does. `useSnapshot` checks a render's reads on the snapshot against the live proxy, through its `getOwnPropertyDescriptor`, `has` and `ownKeys`, so a trap that makes up a key, such as a `has` that answers true for `'virtual'`, finds every render stale: in the prototype, `'virtual' in state` was true and `'virtual' in snapshot(state)` false. A value that only the proxy shows goes on the object, as a getter if it is computed. This is documented, not handled. The review of da22df2 found it.
- A `defineProperty` trap of its own skips its bookkeeping only for the call that Valtio's `set` makes. `set` writes with `Reflect.set` and the proxy as the receiver, so JavaScript calls the proxy's `defineProperty` too, and a trap that links and notifies there notifies twice for one assignment: in the prototype, a subscription ran twice. The trap tells the two apart with a mark for the target and the key. A `set` wrapper sets it and puts back the outer mark when it returns; the first `defineProperty` of that key on that target takes it; and a `notifyUpdate` wrapper clears it before the block, so it never lasts into delivery. Every other definition is its own: the trap stores what `proxyChild` returns, keeps `children` through `removeChild` and `addChild`, and notifies once. A prototype test does it, with one notification for each, a defined child linked, and a definition made by a subscriber during delivery linking its child, notifying its key and replacing a cached snapshot. A mark for the whole target, as a359b16 described, took that definition for part of the write: the child stayed a plain object, its key wasn't notified, and the cached snapshot was kept. The limit: a definition of the same key on the same target after `set` starts and before its `notifyUpdate`, such as one by a setter that `Reflect.set` runs or by a `createProxy` wrapper during `proxyChild`, is taken for the call that `set` makes, so its value isn't linked. The workaround is to make it after the assignment returns. A definition that leaves the key non-configurable and read-only, such as `Object.defineProperty(state, 'child', { value: raw })` for a new key, keeps the value it is given: a Proxy throws a `TypeError` when such a key holds a value other than the one defined, and it throws after the object has changed. The trap tells this from the descriptor and the current one, before the change, and defines the value as it is, as `proxy()` leaves read-only keys; it links and notifies only after `Reflect.defineProperty` succeeds. In the prototype, the trap that stored what `proxyChild` returned threw after the key was defined and the subscription had run, and the test now defines such a key, which keeps its value, with one notification. A definition that adds the key, or changes whether it is enumerable, also notifies `globalState.ownKeysKey`, as `set` and `deleteProperty` do for a key added or deleted, so own-keys subscriptions, such as the one `useSnapshot` makes for `Object.keys`, run. A definition that changes only attributes, with no `value`, `get` or `set`, keeps the child; the prototype test found the trap unlinking it. On an array, a definition can change `length`: an index past the end makes the array longer, and a shorter `length` removes indices without `deleteProperty`, and can fail at an index that can't be deleted after removing those above it. The trap reconciles what changed whether the definition succeeded or not: before the change it gets the indices that `findRemovedIndices` gives for the new length, and after it, it removes the children of those that are gone, notifies them, `length` and `globalState.ownKeysKey`, and returns what `Reflect.defineProperty` returned. In the reviewer's probe, a shrink that failed partway left the cached snapshot at the old length, ran no subscription and kept the removed child linked; the prototype test now covers an index past the end, a change of attributes alone and that shrink. The first draft noted the same interaction ([limits](#limits)). This is documented, not handled. The review of da22df2 found it, the owner's review of a359b16 found the definition made by a subscriber, the owner's review of fb353fd the read-only definition, the owner's review of 9ee3dab the own keys, and the owner's review of c6bafc4 the arrays.
- Valtio's `deleteProperty` unlinks a child only after the key is deleted. It unlinked it first, so deleting a key that can't be deleted, which returns `false`, left the child in place but unlinked, and a later write to it left the parent's snapshot stale and ran no subscription. It happens in `v3` today without an enhancer, for an object given to `proxy()` with a non-configurable key that holds an object: `snapshot(state).child.n` stayed 0 after `state.child.n++`, with no subscription run. p2 fixes it in the default `deleteProperty`, which it rewrites to call the blocks anyway, and the prototype test defines such a key through a `defineProperty` trap. The owner's review of c6bafc4 found it.
- Valtio's `set` links what the object holds under the key after the write, and returns what the write returned. It linked the value it was given before writing, and returned `true`, so its links could disagree with what the object held:
  - A proxy that wraps another one, which `v3` supports and tests (`proxy(existingProxy)`), passes a value that its `canProxy` refuses as it is, and the inner proxy, whose `canProxy` takes it, stores its own proxy of it. The outer proxy wasn't linked to that proxy: in the prototype, with `proxy(inner, { unstable_enhancers: [veto] })`, the outer snapshot stayed at 0 and its subscription didn't run after a write to the child. The other way round, an outer proxy whose `canProxy` takes the value made its proxy first, and the inner proxy kept that proxy even when its own `canProxy` refused the value. So a proxy whose object is itself a proxy forwards a written value as it is, without `proxyChild`: only the innermost proxy, which stores the value, decides whether it gets a proxy, and the proxies around it link what it stored. A child written through `proxy(enhancedProxy)` also gets the inner proxy's enhancers, where it got the default blocks. The outer proxy's `canProxy` and `proxyChild` aren't called for such a write, and a value marked with `ref()` stays as it is in every layer. The owner's review of 1dc720e found the inner veto.
  - A write that fails, such as to a read-only key, unlinked the child kept there.
  - A shorter `length` that fails at an index that can't be deleted unlinked every index that it listed before the write, also those that stayed: a later write to a surviving child left the snapshot stale and ran no subscription.

  Now, after `Reflect.set`, it links the value that the key holds as a data property, or, for a key with a setter, the value written, as before. It notifies the key only when the write succeeded. For `length`, it unlinks and notifies only the indices that are gone, with `length` and the own keys, also when the write failed. It returns the result of `Reflect.set`, so a failed write throws in strict mode, as on a plain object, where `v3` returned `true`; the migration guide says so. A write of the value already stored, or of the object whose proxy is stored, still returns `true` before `Reflect.set`, as in v2 and `v3`, also to a read-only key, where a plain object returns `false`: the shortcut is part of Valtio's contract, so this is an exception, stated in the `handler` row and the migration guide. The owner's review of 1dc720e found it. The last two cases happen in `v3` today without an enhancer, and p2 fixes them in the default `set`, which it rewrites to call the blocks anyway. In the prototype, the whole suite passes; the two tests of a collection's tag, which expected `Reflect.set` to throw through the Proxy's invariant, now see it return `false` and assign the tag to see the `TypeError`. Three new tests cover the three cases, the first with the veto on either proxy. The owner's review of b05bb6f found it.

- `useSnapshot` checks whether each own key that a render read is enumerable, not only whether it is there. `Object.keys`, a spread and `JSON.stringify` of a snapshot read each key's descriptor, and the list of own keys that `useSnapshot` checks includes the keys that aren't enumerable. So a change of enumerability alone, which a `defineProperty` trap of an enhancer can make and notify, left a mounted component with the old keys while the vanilla snapshot had the new ones: in the prototype, `keys: a,b` stayed after `b` was made non-enumerable. The own-key read now records the key's `enumerable`, `undefined` for a key that isn't there, and the check compares it with the live proxy's descriptor; a React test toggles a key both ways. This is handled, not documented: a render has no reasonable way around it, and the check reads one descriptor where it called `hasOwnProperty`. It changes `src/react.ts`, in p2. The owner's review of 9ee3dab found it.
- Each step updates the docs for what it removes. p1 drops the `unstable_getInternalStates` section of the Hacks page and adds the removal to the v3 migration guide, with what to use instead from the table in [`unstable_getInternalStates`](#unstable_getinternalstates), so no merged step documents an import that fails. p2 replaces the `unstable_replaceInternalFunction` section with the enhancers. The owner's review of 9ee3dab found it.
- Valtio's step wraps `notifyUpdate`, the whole write, not `pushVersion`. `notifyUpdate` runs the key listeners first, so with the step around `pushVersion`, a write made by a key listener ran its own step, which ran every pending subscription before the walk of the write that ran the listener. A key subscription of that write then took a snapshot still cached at the old version, saw the old value, and wasn't run again: in the prototype, it saw `0` while the state ended at `1`. Around `notifyUpdate`, the batch starts before the key listeners, so that write is delivered with the rest, after the walk, and the same test sees `1`. It costs the same, and the prototype passes the whole suite with it. Only `notifyUpdate` calls `pushVersion`, so every write keeps its delivery; subscriptions queued by a `pushVersion` that an enhancer calls itself, outside a write, run at the next write, so its contract says that it is called through `notifyUpdate`. The other way, documenting that a key listener doesn't write, would have added a limit where the move removes the case. The review of 38efe47 found it, and the review of 02043f5 recommended the move too.
- `proxyMap` and `proxySet` hide their internals, `data`, `lookup`, `size` and `toJSON`, from the keys of their object, and make the tag read-only, before they call `proxy()`, and only seal the proxy after it. Today they do it all after `proxy()` returns, and changing a key's enumerability gives no new version, so a snapshot taken in a `createProxy` wrapper, which sees the proxy initialized, stayed cached with the internals among its keys until the next write: in the prototype, `Object.keys(snapshot(set))` listed `data` and `lookup`. Initialization keeps each key's enumerability, so hiding first gives the same collection, and the proxy that `createProxy` returns is final, as the creation block promises. Valtio's whole suite passes with it. The external review of a952dae found it.
- An enhancer given to `proxyMap` or `proxySet` also wraps the objects inside the collection, `data` and `lookup`, so it keeps their bookkeeping: a `set` trap that changes or vetoes a write to them breaks the collection. A member's id is computed from the value before it is written, so a trap that trims strings stores `'hello'` under the id of `' hello '`: in the prototype, the set held `['hello']`, `has(' hello ')` was true, and `has('hello')` and `delete('hello')` were false. A trap that transforms values leaves a collection's internal objects alone; that trap, which trims every string written into an array, doesn't, since `data` is an array. The same holds for what gets a proxy: with a `canProxy` that skips arrays, `data` stays a plain array that every snapshot shares, and in the prototype an older snapshot of a set changed from `[1, 2]` to `[2, 3]`. Such an enhancer isn't given to a collection, nor to `unstable_deepProxy` with collections, since it passes the option to them; or it checks the parent in `proxyChild`, which gets the parent's state, with `isProxySet(parent.proxy)` or `isProxyMap(parent.proxy)`, which kept the older snapshot at `[1, 2]`. The review of c1aad88 found this second case. This is documented, not handled, as the [design policy](#design-policy) asks. The review of a952dae found it.
- The default `set` trap skips a write of the value already stored, or of the object whose proxy is stored, before `proxyChild`. So an object marked with `ref()` after it got a proxy, written back where its proxy is stored, leaves the proxy there: in the prototype, `state.child = raw` after `ref(raw)` kept the old proxy. `proxyChild`'s contract still holds for every write that reaches it. The workaround is to delete the key first, or to store a new object marked with `ref()`. v2 and `v3` behave the same today, so no code that works fails silently, and this is documented, not handled, as the [design policy](#design-policy) asks. The review of a952dae found it.
- `createProxy` returns its own proxy initialized, not the whole object. In a cycle, the parent that holds the proxy is still being initialized. `unstable_deepProxy` makes each proxy first and then sets, after `proxy()`, the keys that point back up a cycle, the read-only keys that hold objects, and the entries of its collections; a `proxyMap` or `proxySet` is sealed after it, which changes no key. Code that needs the whole object reads it after the outer `proxy()`, `proxyMap`, `proxySet` or `unstable_deepProxy` call returns. In the prototype, a map that `unstable_deepProxy` made had no entries in a `createProxy` wrapper, and its entries afterwards. The review of 6bdd3ee found it.
- A snapshot taken while `unstable_deepProxy` runs, as in a `createProxy` wrapper, can keep the copy of an object, rather than its proxy, in a read-only key until the next write. `proxy()` leaves read-only keys as they are, so `unstable_deepProxy` defines each one that holds an object after `proxy()`, on the object, and that gives no new version. In the prototype, with a read-only `self` pointing at the object, `snapshot(state).self` was the copy, a mutable object, not the snapshot. Keys back up a cycle that are writable, and the entries of collections, are set through the proxies, so they give new versions, and the next snapshot has them. A read-only key also stays unlinked after `unstable_deepProxy` returns: `addChild` runs only for a key that a trap writes, so a later write to that child doesn't reach its parent's snapshots. In the prototype and in `v3` today, `snapshot(state).child.count` stayed 0 after `state.child.count++` on a read-only `child`. That bug predates this design, so it is [out of scope](#out-of-scope), for its own fix; the review of d4c97ff found it. A wrapper that needs a snapshot of the whole object takes it only after `unstable_deepProxy` returns, and none during it, since one taken during it stays cached and a later `snapshot()` returns it. Handling it would make `unstable_deepProxy` notify through the internals for each such key, for keys that are rare, so this is documented, not handled, as the [design policy](#design-policy) asks. The review of 6bdd3ee found it.
- `isRef` of `unstable_deepProxy` decides what it copies, not what gets a proxy. It returns a value that `isRef` selects as it is, but `proxy()` of the copy that holds the value still passes it to `proxyChild`, and `canProxy` knows only the `ref()` marks. So in `v3` today a plain object that a custom `isRef` selects gets a proxy: `cloned.kept` wasn't `kept`, in the live state or in a snapshot. The test of a custom `isRef` passes because it uses a date and an `ArrayBuffer`, which the default `canProxy` refuses. With `unstable_enhancers`, an enhancer whose `canProxy` takes dates gives a proxy to a date that `isRef` selects too. To keep a value by reference whatever `canProxy` does, mark it with `ref()`, which the default `isRef` reads; an enhancer's `canProxy` can also refuse the values that the caller keeps. Making `isRef` refuse a proxy would put it in the blocks of each proxy that `unstable_deepProxy` makes, for later writes too, so this is documented, not handled. The plain object gets a proxy without any enhancer, against the JSDoc's "returned as-is", so that mismatch predates this design and is [out of scope](#out-of-scope), for its own fix. The owner's review of fb353fd found it.
- One case is an exception to "code that works in v2 doesn't fail silently in v3": once valtio-reactive or valtio-observe migrates to per proxy, an effect over a proxy created without its enhancer, such as with Valtio's own `proxy`, records no reads and never runs again, without an error. It comes from a library that used the unstable functions moving to per proxy, not from Valtio's own API, and Valtio can't warn: an effect with no reads can be correct. Each library's migration guide owns it, saying to import `proxy`, `proxyMap` and `proxySet` from the library. Per proxy was chosen with this gap shown ([migrating the ecosystem](#migrating-the-ecosystem-under-per-proxy)), and a global enhancer, which would close it, can be added later. The review of 6bdd3ee asked to record it as an exception.
- `createProxy` returns the proxy that it registered for the object it was given, the one that a later `proxy()` call of the object returns. It may change that object in place before it calls the block it wraps, but passes no other object and returns no other value: `isProxyObject`, `snapshot`, a later `proxy()` call and the parent's links know only the registered proxy, so another value isn't a proxy to them, and a child stored as one breaks its parent's subscriptions. An enhancer that wants a different Proxy wraps `newProxy`, whose result Valtio registers. The review of 677977b found it.
- `createSnapshot` returns the same snapshot while the version is unchanged, the one in `proxyState.snapshot`, which it stores before it reads the children, so that cycles and shared references resolve to it, and brands it with the object's id. A wrapper that returns a copy, such as `{ ...snap }`, breaks all three: `useSnapshot` would see a new snapshot each time. So a wrapper returns the snapshot of the block it wraps. This matters more than in v2, since the block runs for each nested proxy too. The review of 677977b found it.
- An object keeps the proxy of its first creation. `proxy(obj, options)` for an object that already has a proxy returns that proxy, and the option given is ignored, as for an existing proxy assigned in. It doesn't warn, since a second call can be correct code.
- A `createProxy` wrapper doesn't throw after it calls the block it wraps. By then the proxy is registered and initialized, so a later `proxy()` call of the object returns it without calling the enhancer: in the prototype, a wrapper that threw for an invalid object let the second call return the invalid proxy. A check that can fail looks at the object before calling the block, where a throw leaves nothing registered. This is documented, not handled, as the [design policy](#design-policy) asks. The review of d4c97ff found it.
- An `initializeProxy` wrapper doesn't throw on its own, before or after the block it wraps. Only the default marks a failure, in `initializeFailed`, so a wrapper's own throw leaves the proxy registered and unmarked, and a later `proxy()` call returns it without initializing it again: in the prototype, after a wrapper threw before the block, the second call returned a proxy whose `child` was still the plain object. A check that can fail goes in a `createProxy` wrapper, on the object, before the block; a wrapper that throws anyway sets `initializeFailed` to true first. A wrapper that only records each proxy once it is ready, as the creation section suggests, calls the block and then records, and doesn't throw. Keeping the mark outside the block would make every caller of `initializeProxy` set it, so this is documented, not handled. The review of 1a656fb found it.
- An object isn't proxied again while its proxy is being created: not by an enhancer while the blocks are composed, nor by a `createProxy` wrapper before it calls the block it wraps, nor by `newProxy`. `proxy()` checks the cache once, before composing, so a proxy made then is registered first, the one being created replaces it in `targetStates`, and the shared handler, which finds each proxy's state there, gives both proxies the second one's state: in the prototype, a write through the first proxy changed the second's. Checking the cache again would cover composition only, so this is documented, not handled. The review of d4c97ff found it.
- `createProxy` runs only for an object that has no proxy yet. A proxy whose initialization threw is initialized again through its `initializeProxy` alone, when `proxy()` or a write meets its object again, so an enhancer that needs each proxy once it is ready wraps `initializeProxy`. This is documented, not handled, as the [design policy](#design-policy) asks. The external review of 267334d found it.
- The blocks are named [`buildingBlocks`](#the-blocks-name), with the type `Unstable_BuildingBlocks`, as in Jotai. A name for a parameter or a variable minifies anyway.
- Superseded by the decision that every block is fully replaceable: the map in which the traps find each proxy's state was to be a block, `internalStates`, as the maintainer suggested. Its entries are the five callbacks that `createHandler` takes today, named, and a change to one breaks an enhancer that calls it ([what goes wrong](#what-goes-wrong) #1), as Jotai accepts for its `AtomState`.
- An enhancer is [attached to proxies](#attaching-an-enhancer) and stays with each one. `snapshot`, `useSnapshot`, `useProxy` and the utils take no enhancer: they find it from the proxy, so neither a builder for hooks in `valtio/react` nor an option on `useSnapshot` is needed. The maintainer first preferred a builder to idea 1 because of these functions, and then withdrew that reason.
- Every function that Valtio exports for the plugin system, and the option, keeps the `unstable_` prefix, always, as Jotai's building blocks keep `INTERNAL_`. Every type keeps the `Unstable_` prefix, since a type's name starts with a capital: `Unstable_BuildingBlocks`, `Unstable_Enhancer`, `Unstable_GlobalState` and `Unstable_ProxyState`. The option given to `proxy` itself needs the prefix, as in `proxy(obj, { unstable_enhancers })`, since `proxy` is stable. Names reached only through `unstable_enhancers`, such as the blocks' keys and the fields of a proxy's state, don't need the prefix.
- No change to v2.
- This document is the design of record. Its PR holds only this document, and each step lands as its own PR into `v3`.

## Today

### What the two functions do

`unstable_replaceInternalFunction(name, (prev) => fn)` replaces one of five functions in `src/vanilla.ts`. The replacement applies from then on, everywhere:

| Name             | Called                                                                                                  | Default                       |
| ---------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `objectIs`       | in the `set` trap, to skip writing the value that is already there                                      | `Object.is`                   |
| `newProxy`       | once for each proxy, to create it                                                                       | `new Proxy(target, handler)`  |
| `canProxy`       | in the `set` trap, including the writes that initialize a proxy, to decide whether a value gets a proxy | a list of types that it skips |
| `createSnapshot` | by `snapshot(p)`, for `p` only. A nested snapshot uses the default directly                             | copies the object             |
| `createHandler`  | once for each proxy, with five internal callbacks, to build its handler                                 | Valtio's traps                |

`unstable_getInternalStates()` returns the module's state: `proxyStateMap`, `refSet`, `snapCache`, `versionHolder` and `proxyCache`, as in v2, and since v3 `batchAsWrite`, `snapshotBrand` and `getObjectId`.

### Who uses them

The npm packages that depend on Valtio were searched for both names. Downloads are for the week before 2026-12-07; Valtio had about 3.2 million.

| User                                                                                                         | What it uses                                                                                                                                                                                                                                         | In the first draft                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Valtio's utils: `proxyMap` and `proxySet` (through `collection.ts`), `devtools`, `deepClone`, `applyChanges` | `batchAsWrite`, `snapshotBrand`, `getObjectId`, `proxyStateMap`, `refSet`, `snapCache`                                                                                                                                                               | the internal module                                                                                                                |
| Valtio's tests                                                                                               | `createSnapshot`, to count snapshots, in `tests/perf/leafWrite.test.tsx` and `tests/react/subscriptions.test.tsx`; `proxyStateMap`, to count listeners and read parent links; `tests/vanilla/unstable.test.ts`                                       | a mock of `valtio/vanilla` that counts `snapshot()` calls; the internal module                                                     |
| valtio-reactive 0.2.0, about 2,000                                                                           | `createHandler`, to wrap `get`; `proxyStateMap.has`                                                                                                                                                                                                  | a `get` trap; `isProxyObject`                                                                                                      |
| valtio-kit 0.1.35, about 150                                                                                 | `proxyStateMap.has`; `proxyStateMap.get(p)[0]` and `proxyCache`, to go between a proxy and its object                                                                                                                                                | `isProxyObject`; a plugin, whose factory gets the proxy and whose traps get the object                                             |
| valtio-plugin 1.11.4, about 60                                                                               | `newProxy`, to record each proxy; `canProxy`, for each plugin's veto; `createHandler`, to wrap `get`, `set` and `deleteProperty`, with a veto and transforms; `proxyStateMap.get(p)[0]`                                                              | trap factories; for the `canProxy` veto, `ref()` or `proxy()` in a `set` trap for later writes, and nothing for the initial values |
| valtio-observe 1.4.1, about 20                                                                               | `createHandler`, to wrap `get`, `has`, `ownKeys`, `set` and `deleteProperty`; `proxyCache.get(target)`, in the traps that get no receiver; `proxyStateMap.has`, `refSet.has`, and the default `canProxy` to decide what its own copy function copies | trap factories, which get the proxy; `isProxyObject`; `unstable_isRef`; its own copy of the list of types that Valtio skips        |

All four need a new release for v3 anyway. valtio-reactive and valtio-observe import `getVersion`, which v3 removed, and pass `true` as `notifyInSync` to `subscribe`, which throws in v3. valtio-kit's `index.js` imports `getVersion` too, and its debug mode patches Valtio's source where v2 calls `notifyUpdate` with an op. valtio-plugin's types import `INTERNAL_Op`, which v3 removed.

### What goes wrong

1. **Internal signatures leak into plugins.** `createHandler` gets five positional callbacks whose meaning is internal, and v3 already changed them: `notifyUpdate` takes keys instead of an op, and a fifth callback lists the indices that a shorter `length` removes. valtio-plugin forwards the four arguments of v2. With it loaded on v3, every `pop()` and every shorter `length` throws `findRemovedIndices is not a function` ([appendix](#a-v2-plugin-on-v3)). The next internal change would break plugins in the same way.
2. **No undo.** A replacement is undone only by replacing again with the function captured before, which also drops each replacement made after it. Valtio's tests undo theirs in reverse order for this reason.
3. **`createSnapshot` covers only the top call.** Nested snapshots use the default directly, as in v2. So it counts `snapshot()` calls, which is how the tests use it, but it isn't a hook into each snapshot that Valtio creates.
4. **`objectIs` has no user** outside Valtio's tests.
5. **`unstable_getInternalStates` exposes mutable state.** Any code can change a registry and break Valtio. Valtio's own utils depend on it, so each internal change shows to every library that reads it. v3 already changed the entries of `proxyStateMap` and added three states.

## Design choices

Per proxy or global is one of several choices. Each idea answers them in its own way:

| Choice                               | Options                                                                                                                                                                                                                                             | Decided                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Scope: which proxies get an enhancer | each proxy, and the plain objects assigned in it (1, 2); each type (5); every proxy created while a function runs, inherited the same way; every proxy created while it is registered, inherited the same way (6); a proxy that already exists (12) | each proxy; global can be added later                                                                      |
| Unit: what an enhancer wraps         | the Proxy handler, `(handler) => handler`; Valtio's building blocks for that proxy, such as its handler, `canProxy` and its snapshot step, `(blocks) => blocks`; operations that Valtio names, such as `set` and `delete`, with Valtio's meaning    | everything, as `(blocks) => blocks` (shape A), returning the full blocks, an object                        |
| Power: what an enhancer can do       | change or skip an operation; only observe (7, 8, 13)                                                                                                                                                                                                | change, as in 1                                                                                            |
| Composition                          | functions, composed by the code that creates the state; a list that Valtio orders                                                                                                                                                                   | an array, given by the code that creates the state; the first entry runs first, applied with `reduceRight` |
| Split                                | how much is in Valtio, and how much in valtio-plugin                                                                                                                                                                                                | primitives in Valtio ([requirements](#the-maintainers-requirements))                                       |

- Scope during a call is a third way between per proxy and global: `unstable_withMiddleware(mw, () => unstable_deepProxy(obj))`. Each proxy created inside, by any function, gets the enhancer, and objects assigned later inherit it from their parent. `proxyMap`, `proxySet` and `unstable_deepProxy` need no option. It is global only while the function runs, so importing a library changes nothing. The catch: it covers only the proxies created synchronously inside, not one created after an `await`.
- What an enhancer wraps is decided: everything. A handler alone would already stand in for `canProxy`, since it sees the initial writes, but `snapshot()` never calls the handler, so a snapshot step needs a block of its own. `(blocks) => blocks`, [shape A](#the-shape-of-an-enhancer), is the chosen shape, over named building blocks, as in Jotai. Shape B, not chosen, is the one that wraps a creator, as in Zustand.

## Attaching an enhancer

An enhancer is attached to a proxy when the proxy is created, and Valtio keeps it in the proxy's state.

- Valtio's `set` makes the proxy of an assigned plain object with the same enhancer, so nested objects get it. A value that is already a proxy keeps its own.
- `snapshot`, `useSnapshot`, `useProxy` and the utils take no enhancer. A snapshot copies the proxy's object directly, not through its traps, so an enhancer that changes only traps doesn't reach snapshots. An enhancer changes how snapshots are made through the `createSnapshot` block, which Valtio's `snapshot(p)` finds in the state of `p` and of each proxy nested in it. That also fixes [what goes wrong](#what-goes-wrong) #3.
- Nothing is replaced. A proxy created without an enhancer has Valtio's own handler, at today's cost.

### The shape of an enhancer

Decided: A. An enhancer wraps everything that Valtio does for a proxy. These shapes do, and differ in what an enhancer gets; the comparison is kept as the record. The blocks are what Valtio uses for one proxy today, named and passed rather than replaced: its handler, `canProxy`, `objectIs`, the step that creates the Proxy, the step that makes a child's proxy, and its snapshot step, plus, in A, the creation of a proxy as a whole. Their list is a later question, and so are their [keys](#block-keys). The handler is Valtio's built handler, rather than `createHandler`, whose positional callbacks broke a plugin ([what goes wrong](#what-goes-wrong) #1). Valtio's own blocks call each other through the final blocks, the ones that reach Valtio after every enhancer, as Jotai's building blocks read each other from the blocks they are given. So an enhancer that replaces only `canProxy` changes what the handler's `set` proxies, which a handler built against an earlier copy of the blocks would not. Today `set` reads the module's `canProxy` and `objectIs` when it runs, and `unstable_replaceInternalFunction` reassigns them for every proxy.

**A. Blocks in, blocks out (chosen, with a block for creation).**

```js
const logger = (blocks) => ({
  ...blocks,
  handler: {
    ...blocks.handler,
    set: (...args) => (console.log(args[1]), blocks.handler.set(...args)),
  },
})
```

```js
const registry = (blocks) => ({
  ...blocks,
  createProxy: (buildingBlocks, object) => {
    const proxyObject = blocks.createProxy(buildingBlocks, object)
    record(proxyObject) // registered and initialized
    return proxyObject
  },
})
```

- One shape for everything, as Jotai's building blocks are one object. The array composes as functions.
- An enhancer returns the full blocks, as with `...blocks` above, not only what it changes. Some blocks can be `undefined`, so Valtio merges nothing and uses the blocks that the outermost enhancer returns, the one composed last.
- The creation of a proxy is a block too, as the maintainer pointed out: what `proxy()` does for an object that has no proxy yet. An enhancer that wraps it sees the object before creation and the proxy after it is registered and initialized, so it can subscribe to the proxy or read its initial state, as above; the proxy of a `proxyMap` or `proxySet` has its final keys there too. Initialized means that proxy, not the whole object: in a cycle its parent is still being initialized, and `unstable_deepProxy` sets some keys and the entries of collections after `proxy()`, so code that needs the whole object reads it after the outer call returns ([decided](#decided)). It doesn't see a proxy whose initialization threw and that a later `proxy()` call or write initializes again through `initializeProxy` alone, so an enhancer that must see every proxy once it is ready wraps `initializeProxy` ([decided](#decided)). It can change the object in place first, but returns the proxy that the block it wraps registered, as B's enhancer returns the one from `next` ([decided](#decided)). So A covers what B does before and after creation: B's enhancer is A's wrapper around `createProxy`. B can also pass other blocks into one creation. In A, a change to the blocks applies to every proxy that shares them, so a change for some objects only is a block that checks the object it is given, as every block but `objectIs` is.
- Wrapping, a trap, rather than a listener such as `onCreate(proxyObject)`: a wrapper can do what a listener does, and also change the object or what is returned. valtio-plugin can offer a listener on top.
- Decided, with the shared `handler`: the blocks are composed once, when `proxy()` is called with the option. `proxy()` creates the root with the composed `createProxy`, and the child step calls the same `createProxy`, so a wrapper sees the root and every child. The parent keeps the blocks, so a plain object assigned later, such as `state.extra = { b: 2 }`, goes through them too. An existing proxy assigned in keeps its own blocks, and a `proxy()` call made elsewhere with the option, such as `state.x = proxy(obj, options)` or one inside `unstable_deepProxy`, composes its own.
- Without a block for creation, an enhancer sees the object and its proxy only by wrapping the step that creates the Proxy, which runs before the proxy is registered and initialized. It can record the pair there, as valtio-kit's debug mode needs in place of `proxyCache`, but it can't subscribe to the new proxy or read its initial state.
- The catch: each enhancer spreads `...blocks`, and one that wraps part of a block, as `logger` wraps the handler's `set`, keeps the rest of that block by hand.

**B. A wrapper around creation (not chosen).**

```js
const logger = (next) => (baseObject, blocks) => {
  const proxyObject = next(baseObject, {
    ...blocks,
    handler: wrap(blocks.handler),
  })
  return proxyObject
}
```

- As Zustand's middleware wraps a store creator, it wraps the creation of one proxy. It gets the object and the blocks, passes them on, possibly changed, and gets back the proxy once it is registered and initialized.
- Before and after creation, it is A with only the creation wrapped: the same enhancer in A wraps `createProxy`. B can also pass other blocks into one creation. The difference is what comes first. In B, creation is the entry and the blocks are passed along. In A, every step, creation included, is a block. Without a block for creation in A, only B runs code after creation returns.
- The array would compose as Redux's middlewares do: the first one gets the call and calls the next one. In A, the first entry runs first, as [decided](#the-order-of-the-array).
- The catch: one more level of functions. An enhancer returns the proxy that `next` returns. One that doesn't returns no proxy, and `snapshot` and `subscribe` throw on what it returns instead, so Valtio doesn't check, and the documentation states the rule.

**C. An object of wrappers, one for each block (not chosen).**

```js
const logger = {
  handler: (handler) => ({
    ...handler,
    set: (...args) => (console.log(args[1]), handler.set(...args)),
  }),
}
```

- A small enhancer names only what it changes.
- The catch: it reads like v2's `unstable_replaceInternalFunction`, one function at a time, though for one proxy and composed rather than replaced. An enhancer that needs two blocks to agree keeps its state in a closure. Like A, it sees the registered proxy only through a block for creation. The maintainer's reply names A or B, or another shape, not C.

Not shapes for this, since they don't wrap everything: trap factories, as in [idea 6](#idea-6-in-detail-the-first-draft), which don't reach snapshots, and hooks for operations that Valtio names, such as valtio-plugin's `beforeChange` and `afterChange`, which valtio-plugin can build on any of A, B or C.

### Block keys

The blocks are an object, since what they are isn't defined yet and more may be added. Jotai v2 used an array. Jotai v3 changed to an object with one-letter keys, exported as constants such as `INTERNAL_KEY_readAtomState`, whose value is `'r'`. Decided: Valtio's keys are full names that aren't too long, read directly, since its blocks won't be many.

```js
// full names
const logger = (blocks) => ({
  ...blocks,
  createProxy: wrap(blocks.createProxy),
})

// one-letter keys, as in Jotai v3
import { unstable_KEY_CREATE_PROXY as KEY_CREATE_PROXY } from 'valtio/vanilla'
const logger = (blocks) => ({
  ...blocks,
  [KEY_CREATE_PROXY]: wrap(blocks[KEY_CREATE_PROXY]),
})
```

Measured on Jotai 3.1.0's `dist/vanilla/internals.js`, which has 30 keys, set in the one object that builds the blocks and read in 85 places, minified with terser 5.48.0 (`--module -c passes=2 -m`) and gzipped with `gzip -9n`, which leaves out the file's name, in bytes. For full names, each `KEY_x = '<letter>'` becomes `'x'`. To read them directly, the object is built with `x:` and read as `.x`:

| Keys                                               | Minified        | Gzipped     |
| -------------------------------------------------- | --------------- | ----------- |
| one-letter, through constants, as Jotai ships them | 8,704           | 3,554       |
| full names, through constants                      | 9,103 (+399)    | 3,608 (+54) |
| full names, read directly, `blocks.readAtomState`  | 10,468 (+1,764) | 3,571 (+17) |

A minifier doesn't shorten property names, so full names read directly add about 20% minified. Gzip compresses the repeated names, so the cost after gzip is 17 bytes, 0.5%. Valtio would have sixteen blocks, about half of Jotai's 30, so its cost would be smaller.

Full names through constants and full names read directly don't minify to the same code. A minifier puts a constant's value in place of the constant only where that is shorter. Terser does it for a one-letter key, writing `o.r` for `o[KEY_readAtomState]`, but keeps a full name in one variable and reads it as `o[t]`. That is smaller minified and, in these measurements, larger gzipped. It holds with the key exports left out, as in an app that doesn't import them:

| Keys, without their exports   | Minified       | Gzipped      |
| ----------------------------- | -------------- | ------------ |
| one-letter, through constants | 7,706          | 3,283        |
| full names, through constants | 8,115 (+409)   | 3,409 (+126) |
| full names, read directly     | 8,887 (+1,181) | 3,310 (+27)  |

- **Full names, read directly (chosen).** An enhancer reads `blocks.createProxy` with no import, TypeScript lists the names, and a logged object shows them. No key is a constant to export with the `unstable_` prefix. The catch: it differs from Jotai v3, and the minified size before gzip grows.
- **One-letter keys with constants (not chosen).** As in Jotai v3, the smallest minified. The catch: an enhancer imports a constant for each block that it touches, such as `unstable_KEY_CREATE_PROXY`, and a logged object shows `c` and the other letters.

### The option's name

Decided: `unstable_enhancers`. `unstable_middleware` was the working name, and the maintainer asked for others. The option holds an array of `(blocks) => blocks` functions, and each one is an enhancer.

| Name                          | For                                                                                                                                                                                                                                                                         | Against                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `unstable_enhancers` (chosen) | Jotai v3 calls its blocks-in, blocks-out function `enhanceBuildingBlocks`, `(buildingBlocks, store) => buildingBlocks`. Jotai's runs each time the blocks are read and also gets the store, while Valtio's runs once, before the proxy exists. A plural noun suits an array | Less familiar to those who know only Zustand. Redux's store enhancer wraps `createStore`, which is closer to shape B |
| `unstable_middleware`         | The maintainer's first name for it. Zustand's middleware wraps a store creator                                                                                                                                                                                              | In Redux, a middleware wraps `dispatch`. A mass noun reads oddly for an array                                        |
| `unstable_plugins`            | Familiar, and [#1177](https://github.com/pmndrs/valtio/discussions/1177) asks for a pluggable architecture                                                                                                                                                                  | valtio-plugin's plugins are objects of hooks built on top of this, so a plugin would be made of plugins              |
| `unstable_extensions`         | Neutral                                                                                                                                                                                                                                                                     | Doesn't say that it wraps                                                                                            |
| `unstable_wrappers`           | Says what it does                                                                                                                                                                                                                                                           | Generic                                                                                                              |

Avoided: `hooks`, which are React's; `decorators`, which are JavaScript's; `interceptors`, which are callbacks before and after an operation, as in axios and valtio-plugin's `beforeChange`; `traps`, which are only the handler's; and `blocks`, since the array holds functions over the blocks, not the blocks.

### The blocks' name

Decided: `buildingBlocks`, with the type `Unstable_BuildingBlocks`, as the maintainer chose: it minifies anyway. The maintainer asked whether to call them "blocks", and for other ideas; the comparison is kept as the record. No name at run time depends on it: the option is `unstable_enhancers`, and the keys are each block's own name. The name shows in the exported type, in the docs, and in the parameter name of examples, which a user can name freely. The table is the record of the names compared, with the lowercase prefix that types had then.

| Name                                                      | For                                                                                                                           | Against                                                                                                                                                  |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `blocks`, type `unstable_Blocks`                          | Short: `(blocks, internals) => blocks`, `blocks.notifyUpdate(blocks, state, keys)`                                            | A shortening of Jotai's term, so less recognizable on its own                                                                                            |
| `buildingBlocks`, type `unstable_BuildingBlocks` (chosen) | Jotai's own term, `buildingBlocks` and `INTERNAL_BuildingBlocks`, for the same design, so one concept across pmndrs libraries | Long in each call: `blocks.notifyUpdate` becomes `buildingBlocks.notifyUpdate(buildingBlocks, state, keys)`, unless examples name the parameter `blocks` |
| `parts`                                                   | Plain                                                                                                                         | Says nothing about being replaceable                                                                                                                     |
| `core`                                                    | The core that an enhancer wraps: `(core, internals) => core`                                                                  | Reads as one thing rather than a set of functions                                                                                                        |
| `impl`                                                    | The implementation that an enhancer replaces piece by piece                                                                   | An abbreviation                                                                                                                                          |
| `primitives`                                              | The maintainer's "primitives in Valtio"                                                                                       | That phrase means what Valtio offers, as against valtio-plugin's DX; this would blur the two                                                             |
| `ops`                                                     | Operations                                                                                                                    | `handler` isn't one                                                                                                                                      |

Sections written before this decision use `blocks` in their code, and the doc's prose says "blocks" for short; read either as `buildingBlocks`.

### The order of the array

Decided: the first entry runs first. Valtio composes the enhancers when `proxy()` is called with the option. Each one wraps the blocks that it gets, so the one applied last is the outermost, and its wrappers run first when a block is called. Valtio applies the array with `reduceRight`, which gives the order of Redux's `compose` for `applyMiddleware`, where `compose(a, b)(x)` is `a(b(x))`. Redux 3.5 and 3.6 built it with `reduceRight`; Redux 3.7 and later build the same order with `reduce` over wrapper functions:

```js
const buildingBlocks = unstable_enhancers.reduceRight(
  (buildingBlocks, enhance) => enhance(buildingBlocks, globalState),
  defaultBuildingBlocks,
)
```

- **The first entry runs first (chosen).** Valtio applies the array from the end: `[a, b]` is `a(b(blocks))`, so a call to a block enters `a`'s wrapper first, and `a`'s `createProxy` sees the object first and the proxy last. This is the order of Redux's `applyMiddleware(a, b)`, of Koa's and Express's `use(a)` then `use(b)`, and of valtio-plugin's `proxy.use(a).use(b)`, which runs `a`'s hooks first, so a migration from valtio-plugin keeps its order. `[a, b]` reads as `a(b(...))` written out.
- **The last entry runs first (not chosen).** Valtio applies the array from the start, as a plain `reduce`: `[a, b]` is `b(a(blocks))`, and each later entry overrides the earlier ones, as later spreads do. The catch: `[a, b]` runs `b` first, the reverse of Redux and of valtio-plugin's `use(a).use(b)`.

### The list of blocks

Superseded by [blocks without closures](#blocks-without-closures), since these blocks used each proxy's state in closures. Kept as the record, with decisions that carry over. Proposed: eight blocks, the ones that Valtio uses for a proxy today, plus the creation of a proxy as a whole and the map in which the traps find each proxy's state. Each default calls the others through the final blocks.

```ts
// exported as unstable_Blocks and unstable_InternalState, as Jotai exports AtomState as INTERNAL_AtomState
type Blocks = {
  // what proxy() does for an object that has no proxy yet; returns the proxy, registered and initialized
  createProxy: (baseObject: object) => object
  // makes the Proxy: new Proxy(target, handler)
  newProxy: (target: object, handler: ProxyHandler<object>) => object
  // Valtio's traps: set and deleteProperty, and get and setPrototypeOf in development
  handler: ProxyHandler<object>
  // each proxy's state for the traps, by the proxy's target
  internalStates: {
    get: (target: object) => InternalState | undefined
    set: (target: object, state: InternalState) => void
  }
  // whether a value written into a proxy gets a proxy of its own
  canProxy: (value: unknown) => boolean
  // whether a write changes nothing, so it doesn't notify
  objectIs: (a: unknown, b: unknown) => boolean
  // the value to store for a value written into a proxy: its proxy, when canProxy says so
  proxyChild: (value: unknown) => unknown
  // the snapshot of a proxy's object at a version
  createSnapshot: (target: object, version: number) => object
}

// the five callbacks that createHandler takes today, named
type InternalState = {
  isInitializing: () => boolean
  addChild: (key: string | symbol, value: unknown) => void
  removeChild: (key: string | symbol) => void
  notifyUpdate: (keys: readonly (string | symbol)[]) => void
  findRemovedIndices: (newLength: number) => readonly string[]
}
```

- **What stays in `proxy()`.** It checks its argument, returns the proxy that an object already has, and composes the enhancers. Then it calls `createProxy`. An object that already has a proxy keeps it, and the option given with it is ignored, as for an existing proxy assigned in.
- **One `handler` for the proxies of a call.** Decided. The blocks are composed once for each `proxy()` call, so the root and its children share one `handler`. In `proxy({ a: { b: 1 }, c: [1, 2] }, { unstable_enhancers: [logger] })`, `logger` runs once, and the three proxies, for the root, `a` and `c`, are each `new Proxy(obj, blocks.handler)` with the same `blocks.handler`. Only the enhancer itself runs once: the blocks it returns still run for each proxy, so a wrapper that `logger` puts on `createProxy` runs for the root, `a` and `c`. Today each of them gets its own handler from `createHandler`, with closures over its own state. `state.a.b = 2` calls `blocks.handler.set` with `a`'s object as `target`. Its traps find each proxy's state from their `target`, the proxy's object, through the `internalStates` block, rather than from closures. That state is what `set` and `deleteProperty` close over today and isn't in the proxy's state tuple: the flag that the proxy is initializing, its child links and its `notifyUpdate`. The default `createProxy` stores it for the target before `newProxy`, since the initial writes run through the traps, and the flag is per target, since a parent is still initializing while a child's `createProxy` runs. `get` and `setPrototypeOf` need none of it. Each write then looks up its proxy's state once, and each proxy no longer gets its own handler object and five closures. The cost of the lookup is measured in the implementation step. The alternative, not chosen, is to compose the enhancers for each proxy created, with that proxy's own handler. That costs each enhancer's work for each proxy, as in a large `unstable_deepProxy`.
- **`internalStates`.** Decided, as the maintainer suggested, with the cost below accepted, then superseded by [blocks without closures](#blocks-without-closures). It follows Jotai, whose building blocks start with its state maps, such as `atomStateMap` and `mountedMap`, typed as `WeakMapLike`. Its default is one `WeakMap` for every proxy, keyed by the proxy's target. The default `createProxy` sets the entry and the default traps get it, both through the final blocks. So an enhancer can read a proxy's state, wrap an entry such as `notifyUpdate` for the proxies of its call, or notify from a trap of its own without calling the default `set`. The entries are named and are all functions, `isInitializing` included, so an enhancer that wraps one with a spread, `{ ...state, notifyUpdate }`, keeps the others live. The type has only `get` and `set`, which are all that Valtio calls. The catch: the entries are the callbacks that `createHandler` takes today, which the first proposal kept internal because of [what goes wrong](#what-goes-wrong) #1. Since they are named and Valtio creates them, an added entry breaks no enhancer. A changed one, as `notifyUpdate` changed from an op to keys in v3, breaks an enhancer that calls it. That is the cost that Jotai accepts for its `AtomState`, under `INTERNAL_`. The type is exported as `unstable_InternalState`, and the key and the entries have no prefix, since only an enhancer reaches them. `proxyStateMap` can't be a block in the same way: `subscribe`, `snapshot` and `isProxyObject` find a proxy's state there without any blocks, so an enhancer that replaced it would hide its proxies from them.
- **`proxyChild`.** Its default is what `set` does today: a value that isn't a proxy and that `canProxy` accepts gets the proxy it already has, or one from `createProxy`. When it already has one whose initialization failed, as for a nested snapshot, the initialization is retried, as `proxy()` does today. An enhancer that wraps it can give a child other blocks, as valtio-plugin's `createInstance` would need, or store something else.
- **`createSnapshot`.** `snapshot()` calls the `createSnapshot` of the proxy's own blocks, and the default calls each nested proxy's own `createSnapshot`, since a nested proxy assigned in keeps its own blocks. This changes the default: today `createSnapshotDefault` calls itself for a nested proxy.
- **`newProxy` and `createProxy` both stay.** `createProxy` wraps the whole creation. `newProxy` is the one step that makes the Proxy, before the proxy is registered.

### Closures and hidden state

The maintainer asked whether every block is independent of closure variables, which was the challenge in Jotai's building blocks: otherwise an enhancer can't have full flexibility.

Jotai 3.1.0's are. Every piece of a store's state is a block, such as `atomStateMap`, `mountedMap` and `storeEpochHolder`, and `buildStore` creates them for each store. Each atom's state is plain data, `AtomState` and `Mounted`. Each function block, such as `readAtomState`, gets the blocks and the store as its first arguments. So any block can be replaced, not only wrapped. The state at the module is `buildingBlockMap`, from a store to its blocks, and a set that only development reads, to warn about a write during a read.

The eight proposed blocks aren't. They don't close over each other: each default reads the others from the final blocks, as Jotai's get them as an argument, so that closure is the composition rather than hidden state. But their defaults use state that no block exposes:

| Block                  | State that its default uses and no block exposes                                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `newProxy`, `objectIs` | none                                                                                                                                                                                                                                                                                                                                                                                        |
| `canProxy`             | `refSet`, which `unstable_isRef` reads                                                                                                                                                                                                                                                                                                                                                      |
| `handler`              | `proxyCache`, in `set`'s check for the proxy of the object written; in development, the state of `get`'s warning for getters                                                                                                                                                                                                                                                                |
| `internalStates`       | its entries are closures over the variables that `proxy()` creates for each proxy: whether it is initializing or linked, its children, listeners, key listeners, version and parent links. `addChild` also reads `refSet` and `proxyStateMap` to tell whether a value is a child proxy, and `notifyUpdate` takes the next version from `versionHolder` and delivers through the batch state |
| `createProxy`          | creates those closures, and `addListener`, which holds the proxy in `subscribedProxies` while it has listeners; registers the proxy in `proxyCache` and `proxyStateMap`, and stores a retry in `uninitialized` when its initialization throws                                                                                                                                               |
| `proxyChild`           | `proxyStateMap`, `proxyCache` and `uninitialized`; `refSet` through `canProxy`                                                                                                                                                                                                                                                                                                              |
| `createSnapshot`       | `snapCache`; `proxyStateMap`, for a nested proxy's object and `ensureVersion`; `refSet`; the brand and the object ids; in development, the state that watches getters                                                                                                                                                                                                                       |

So an enhancer can wrap each block, but can't replace some of them with its own code. A replacement `createProxy` can't register its proxy, so `subscribe`, `snapshot` and `isProxyObject` don't see it. A replacement `addChild` can't tell a child proxy's state from the value, a replacement `notifyUpdate` can't reach the key listeners, and a replacement `createSnapshot` can't use the snapshot cache.

Decided: every block is fully replaceable, so none depends on closure variables. Global state that can't be replaced isn't a block, though an enhancer may need to reach it. [Blocks without closures](#blocks-without-closures) proposes the design.

### Blocks without closures

Decided, following Jotai:

- **Each block that is a function gets the blocks as its first argument**, as Jotai's do: `buildingBlocks.notifyUpdate(buildingBlocks, proxyState, keys)`. The defaults are functions of the module, with no closures. `proxy()` without the option uses the default blocks with Valtio's own step around `notifyUpdate`, added once, and composes nothing.
- **Each proxy's state is data**, a `ProxyState`, as Jotai's `AtomState` is. `createProxy` creates it, and each block that works on a proxy gets it, so a replacement can read and change all of it. It holds the blocks that the proxy was made with. So a version that reaches a parent made by another call runs that parent's own blocks, and the traps, `subscribe` and `snapshot`, which start with no blocks, find them.
- **Global state isn't a block.** Some state is shared by every proxy, whichever call made it, so it can't be replaced for some proxies only: the maps from a proxy and from its object to its state, `ref()`'s marks, the version counter, the batch state, the proxies held while they have listeners, the ids that brand snapshots, and, in development, the state of the warnings for getters. The key under which own-keys listeners are kept is a constant of the module, which a replacement trap notifies under. `proxy()`, `subscribe`, `snapshot`, `batch`, `ref`, `isProxyObject` and the traps read it with no blocks, as Jotai's `getBuildingBlocks` reads `buildingBlockMap`. It reaches an enhancer as its second argument, `globalState`, and no function exports it. `globalState` holds only state, and no functions: the batch state is data, and the delivery that runs it is Valtio's own, not a block, and runs in a step that Valtio adds around `notifyUpdate`: Jotai's `flushCallbacks` is a block of a store, which owns its queue, but Valtio's pending subscriptions are global, so a replacement for some proxies would run those of every proxy; an object's id is in `objectIds`, where a replacement looks it up or adds it. It leaves out the development state of the warnings for getters, so a replacement `createSnapshot` or `handler` doesn't warn about getters. A block that an enhancer returns reaches `globalState` from the enhancer's scope: it is the same object for every proxy and isn't replaceable, so that closure hides nothing.
- **`internalStates` is superseded.** The map in which the traps find each proxy's state is global, since `proxy()` and the traps read it before they have any blocks. Each entry is a `ProxyState`, whose fields every block can read and change, rather than five callbacks.

```ts
// exported as Unstable_ProxyState
type ProxyState = {
  readonly target: object
  readonly buildingBlocks: BuildingBlocks // the building blocks that the proxy was made with
  proxy: object
  version: number
  linked: boolean // whether its children are linked, once something needed its version
  initializing: boolean
  initializeFailed: boolean // the next proxy() call of its object initializes it again
  readonly listeners: Set<() => void>
  readonly keyListeners: Map<string | symbol, Set<() => void>>
  readonly parentLinks: Set<ParentLink> // [parent: WeakRef<ProxyState>, key]
  readonly children: Map<
    string | symbol,
    readonly [ProxyState, ParentLink | undefined]
  >
  sweepAt: number // the number of parent links at which dead ones are dropped next
  weakRef?: WeakRef<ProxyState> // what its children's links to it hold
  snapshot?: readonly [version: number, snap: object] // replaces snapCache
}

// exported as Unstable_GlobalState: what an enhancer gets as its second argument; frozen
type GlobalState = Readonly<{
  proxyStates: WeakMap<object, ProxyState> // by proxy: subscribe, snapshot and isProxyObject start here
  targetStates: WeakMap<object, ProxyState> // by object: proxy() and the traps start here
  refSet: WeakSet<object> // ref()'s marks
  versionHolder: [number] // the version counter
  batch: {
    depth: number // how many batch() calls and writes are running
    delivering: boolean // whether subscriptions are being run
    pending: Set<Subscription> // the subscriptions to run
  }
  subscribedProxies: Set<object> // the proxies held while they have listeners
  objectIds: WeakMap<object, symbol> // the id that brands a snapshot of the object
  snapshotBrand: symbol // a constant: the key of a snapshot's brand
  ownKeysKey: symbol // a constant: the key under which own-keys listeners are kept
}>

type Subscription = { callback: () => void; active: boolean }

// exported as Unstable_BuildingBlocks; Valtio's defaults and their handler are frozen
type BuildingBlocks = Readonly<{
  createProxy: (buildingBlocks: BuildingBlocks, object: object) => object
  newProxy: (
    buildingBlocks: BuildingBlocks,
    target: object,
    handler: ProxyHandler<object>,
  ) => object
  initializeProxy: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
  ) => void
  handler: Readonly<ProxyHandler<object>>
  canProxy: (buildingBlocks: BuildingBlocks, value: unknown) => boolean
  objectIs: (buildingBlocks: BuildingBlocks, a: unknown, b: unknown) => boolean
  proxyChild: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    value: unknown,
  ) => unknown
  addChild: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    key: string | symbol,
    value: unknown,
  ) => void
  removeChild: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    key: string | symbol,
  ) => void
  findRemovedIndices: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    newLength: number,
  ) => readonly string[]
  notifyUpdate: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    keys: readonly (string | symbol)[],
  ) => void
  pushVersion: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    version: number,
  ) => void
  visit: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    version: number,
  ) => Set<ParentLink> | undefined
  ensureVersion: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
  ) => number
  addListener: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    listener: () => void,
    keys?: readonly (string | symbol)[],
  ) => () => void
  createSnapshot: (
    buildingBlocks: BuildingBlocks,
    proxyState: ProxyState,
    version: number,
  ) => object
}>
```

Each block has a contract: what a replacement keeps so that the rest of Valtio still works, in the last column. A wrapper that calls the block it wraps keeps it, unless it throws on its own, as `createProxy` and `initializeProxy` say; a replacement in full keeps it itself. Every block calls the others through its first argument, the building blocks that Valtio passes, and passes them on, so a wrapper calls the block it wraps with them, as in `blocks.createProxy(buildingBlocks, object)`. Valtio doesn't check a contract, in development either: the documentation states it, as the [design policy](#design-policy) asks. An enhancer returns new blocks, by spreading, and doesn't change the blocks that it gets. The type is `Readonly`, and Valtio freezes its default blocks and their `handler`, which every proxy without the option shares, and the global state, so a change to them throws in a module's strict mode rather than changing every proxy. Code that runs during the walk that gives versions, in a `visit` wrapper, a `pushVersion` replaced in full or a subtree listener added through `addListener`, takes no snapshot, and a write is better made in a subscription, which runs after the walk; the limit holds while any walk runs. A listener added through `addListener`, a `visit` wrapper and a `createSnapshot` wrapper don't throw, and `createSnapshot` doesn't write ([decided](#decided)).

| Block                     | Its default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | A replacement keeps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createProxy`             | throws for a snapshot, as `proxy()` does today, so that a snapshot written into a proxy still throws; creates the state, makes the Proxy with `newProxy` and `buildingBlocks.handler`, stores the state in the global maps, and calls `initializeProxy`; returns the proxy                                                                                                                                                                                                                                                                                                                                                                 | throws for a snapshot, as the default does, so that a snapshot still gets no proxy; returns the proxy that it registered for the object it was given, in both maps of `globalState` and initialized through `initializeProxy`: the one that a later `proxy()` call of the object returns. Initialized is that proxy, not the objects around it ([decided](#decided)). It may change that object in place before it calls the block it wraps, but passes no other object and returns no other value. A different Proxy comes from `newProxy`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `newProxy`                | `new Proxy(target, handler)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | returns a Proxy whose traps reach `handler` with `target` as their target, since the traps find the state from it. Valtio registers what it returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `initializeProxy`         | writes the object's values through the proxy. If one throws, the state is marked, and the next `proxy()` call of the object runs it again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | clears `initializeFailed` before it writes, so that a retry that meets a cycle of failed proxies doesn't retry them again without end; writes each value through the proxy, so that the children get their proxies and links; sets `initializing` to false when it is done, or `initializeFailed` to true again and rethrows. A wrapper that throws on its own, before or after the block, sets `initializeFailed` to true first ([decided](#decided))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `handler`                 | Valtio's traps. Each finds its state from the target in the global map and calls that state's blocks. It is one object, shared by every proxy whose blocks keep it. Its `set` skips a write of the value stored, or of the object whose proxy is stored, before `proxyChild`, returning `true` also for a read-only key; its `deleteProperty` unlinks a child only after the key is deleted; and its `set` forwards a value as it is when its object is a proxy, links what the object holds under the key after the write, unlinks only the indices that a shorter `length` removed, and returns the write's result ([decided](#decided)) | each trap finds the state from its target. A trap that changes the object stores what `proxyChild` returns, or, when the object is itself a proxy, forwards the value as it is, keeps `children` through `addChild` and `removeChild` for what the object then holds, and notifies through `notifyUpdate`. A `defineProperty` trap of its own skips that only for the call that `set` makes through `Reflect.set`, marked by target and key until `notifyUpdate` starts, so a subscriber's definition is its own; keeps the value given in a key that it leaves non-configurable and read-only, as a Proxy requires; links and notifies after the definition succeeds, with `globalState.ownKeysKey` for a key that it adds or whose enumerability it changes, and keeps the child for a change of attributes alone; and on an array, reconciles a change of `length` and the indices it removes, also when the definition fails, and returns what the definition returned. A read trap answers as the object does, for `useSnapshot` ([decided](#decided)) |
| `canProxy`                | whether a written value gets a proxy of its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | returns `false` for a value marked with `ref()`, so that it is stored as it is, also in a replacement that opts other values in. It isn't called for a write to a proxy that wraps another one, which forwards the value as it is: the inner proxy, which stores it, decides, and the outer one links what it stored ([decided](#decided))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `objectIs`                | whether a write changes nothing, so that it doesn't notify                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | only decides whether a write is skipped: `true` skips the write and its notification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `proxyChild`              | the value to store for a written value: the proxy that it already has, initialized again if that failed, or one from `createProxy`, when `canProxy` says so                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | returns the value as it is when `canProxy` returns false for it, even one that already has a proxy, which covers a value marked with `ref()`. A proxy whose object is a proxy doesn't call it, and forwards the value; otherwise the value as it is, or a registered proxy: the one that the value already has, initialized again first if its initialization failed, or one from `createProxy`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `addChild`, `removeChild` | keep the proxy's children, and link a child to the proxy once the proxy's version is needed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `children` holds each key under which the proxy holds another proxy that isn't marked with `ref()`, with a link in that child's `parentLinks` while the proxy is linked; `removeChild` takes the link away                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `findRemovedIndices`      | the own indices that a shorter `length` removes, when the proxy has a child or a key listener                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | every own index that the shorter `length` removes, whenever the proxy has a child or a key listener, own keys included, so that the trap removes those children, notifies those indices and, when it lists any, its own keys. With neither, it may return none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `notifyUpdate`            | runs the key listeners, and calls `pushVersion` with a new version, inside Valtio's own step, which then runs the subscriptions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | runs the key listeners of the keys, then calls `pushVersion` through its first argument with a new version from `globalState.versionHolder`. It doesn't run the subscriptions; Valtio's own step around it does, after both, also when it is replaced in full                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `pushVersion`             | gives the version to the proxy and to each linked ancestor, nearest first, each through its own blocks' `visit`. It runs no subscriptions: Valtio's own step around `notifyUpdate` does                                                                                                                                                                                                                                                                                                                                                                                                                                                    | gives the version to the written proxy and to each linked ancestor, each through its own `visit`, nearest first: the written proxy, then its parents, then theirs, as `queues nearer ancestors first` in `parent-links.test.ts` expects. The subscriptions run in the order of the visits. It doesn't run them; Valtio's own step around `notifyUpdate` does, also when it is replaced in full. It is called through `notifyUpdate`: the subscriptions that a call outside a write queues run at the next write                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `visit`                   | sets a proxy's version and runs its listeners; returns its parent links, or nothing if it had that version or a newer one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | moves the version only forward: sets it and runs the listeners only when the version is newer than the proxy's, and returns the parent links only then, so that a walk stops at a proxy that has it or a newer one. A walk that resumes after a write made during it, by a `visit` wrapper or a listener, then doesn't give an older version back, which would make an older cached snapshot current again. The code that it runs takes no snapshot ([decided](#decided))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ensureVersion`           | links the subtree the first time, drops dead parent links, and returns the version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | returns the version that the proxy's snapshot is made at, having linked its children, so that later writes under it reach it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `addListener`             | adds a listener for the subtree or for keys, and holds the proxy while it has listeners; returns the removal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | links the subtree first through the proxy's own `ensureVersion` for a listener of the subtree, so that writes under it reach it; a listener of keys needs no link. Returns a function that removes the listener, and holds the proxy in `subscribedProxies` while it has listeners, so that the weak links to it from its children stay alive, and takes it out after its last listener is removed, so that it can be collected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `createSnapshot`          | the snapshot at a version, cached in the state; a nested proxy's comes from its own blocks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | returns the same object while the version is unchanged, the one in `proxyState.snapshot`, which it stores before it reads the children, so that cycles and shared references resolve to it; brands it with the object's id under `snapshotBrand`; gets each nested proxy's snapshot from that proxy's own blocks. A snapshot that a replacement builds itself has the shape of the default's, as `snapshot.test.ts` covers: the object's prototype; for an array, its length and its holes; each data property not writable but configurable, and the snapshot not frozen; each getter copied, not run, so that it runs with the snapshot as `this`; a value marked with `ref()` as it is. A wrapper returns the snapshot of the block that it wraps, not a copy. It doesn't throw or write, and keeps the object's own values, which `useSnapshot` checks against the live ones ([decided](#decided))                                                                                                                                                      |

`proxy()` keeps its checks, except the one for a snapshot, the cache hit in the global map, which initializes a failed proxy again through its state's `initializeProxy`, not `createProxy`, and the composition; then it calls `buildingBlocks.createProxy(buildingBlocks, object)`. `subscribe` calls the state's `addListener`, and `snapshot` its `ensureVersion` and `createSnapshot`. Valtio adds its own step around `notifyUpdate` once, outermost, after composing: it runs `notifyUpdate`, so the key listeners and the walk, inside a batch, and then the pending subscriptions, when no batch and no delivery is running, in rounds, skipping one whose `active` is false, as `subscribe`'s return cancels a queued callback; a write reports their errors in a microtask, and `batch()` throws them. Enhancers get the blocks without the step, and the blocks that each call passes as its first argument have it, so a block that calls `notifyUpdate` through its first argument gets the delivery, and a `notifyUpdate` or `pushVersion` replaced in full only runs key listeners and gives versions. These carry over from [the first list](#the-list-of-blocks): one `handler` for the proxies of a call, `proxyChild`'s retry, and each nested proxy's own `createSnapshot`.

The cost: sixteen blocks, about half as many as Jotai's 30; `proxy()`'s closures from the O(1) subscription design become data and functions; each trap looks up its proxy's state once, and each block call passes the blocks. The [prototype](#checking-the-list) measured both.

### Checking the list

Decided by the designer, as the maintainer left the list to them: names alone don't show that it is right. So the blocks, `ProxyState` and `GlobalState` were built in a scratch copy of `v3` at 151d71d, which isn't pushed, first with seventeen blocks, then with sixteen for the external review of 267334d, then with Valtio's own step around `pushVersion` for the review of 677977b, moved to `notifyUpdate` for the review of 38efe47, with the collections hiding their internals before `proxy()` for the review of a952dae, then with a `visit` that moves only forward and frozen defaults for the review of 1cfd0e9, and with one more test for the review of 3e4b06c: the defaults are module functions with no closures, `proxy()` composes the option, `subscribe`, `snapshot` and `batch` use the global state, and the utils read it through an internal export, as p1 plans.

- **Today's behaviour.** Valtio's whole suite passes. Every test that doesn't read the internals passes unchanged, except the two tests of a collection's tag, which assign it now that `Reflect.set` returns `false` for a write that fails ([decided](#decided)). The 20 that read them or list the exports were ported: the parent links and the listener counts read a `ProxyState`'s fields, the counts of snapshots wrap `createSnapshot` with an enhancer, the entry points list the new exports, and the cases of `tests/vanilla/unstable.test.ts` for the two removed functions were replaced by the tests below. An enhancer also counts nested snapshots, so one count goes from 2 to 3: the root, the array nested in it, and the array that `useSnapshot` checks. Mocking `snapshot()`, as [planned](#tests), keeps today's counts.
- **Each use in the ecosystem and the contracts.** Twenty-nine new tests, each with an enhancer:
  - `objectIs` for the proxies of a call, nested ones too, and not for others;
  - recording each proxy with `newProxy`, and with `createProxy`, which returns after initializing, so children come first;
  - `canProxy` opting `Date` in and vetoing another value, as valtio-plugin does;
  - `createSnapshot` for a root and the proxies nested in it;
  - `handler` wrapping `get`, `has` and `set`, as valtio-reactive and valtio-observe do, with the proxy of a target from `globalState.targetStates`;
  - a `defineProperty` trap of its own, notifying through `notifyUpdate` once for a definition and once for an assignment, which reaches it through `set`, keeping a defined child linked, taking a definition made by a subscriber during delivery as its own: the child linked, its key notified, and the cached snapshot replaced; keeping, without a throw, the value of a new key defined with the defaults, non-configurable and read-only; notifying the own keys for a new key and for a change of enumerability alone; keeping the child for a change of attributes alone; on an array, the length after an index past the end, and a shorter length that fails at an index that can't be deleted, with the indices it removed unlinked and notified; and a child under a key that can't be deleted staying linked when deleting it fails;
  - `[a, b]` running `a` outermost;
  - a child made by one call under a parent made by another, each running its own `visit`;
  - `pushVersion` seeing each write of its proxies;
  - `ref` under an enhancer;
  - `proxyMap` taking the option;
  - a failed initialization retried through `initializeProxy` alone, which a `createProxy` wrapper doesn't see;
  - the new set of each set operation made with the receiver's blocks, with no new call of the enhancer, a plain object from the other collection getting the enhancer in `union` and `symmetricDifference`, and no proxy cached for an object that is only checked;
  - a change to the array after creation reaching neither the proxy nor its children;
  - the subscriptions of an enhanced proxy, `proxyMap` and `proxySet` delivered with those of another proxy, after `batch()` and after a write;
  - `pushVersion` replaced in full, with a walk of its own, still delivering the subscriptions, nearest first, and reporting a subscriber's error in a microtask;
  - `notifyUpdate` replaced in full, with no key listeners, still delivering the subscriptions;
  - a snapshot taken in a `createProxy` wrapper of a `proxySet` and a `proxyMap` without their internals among its keys, which fails when they hide them after `proxy()`;
  - a write made by a key listener delivered after the walk of the write that ran it, so a key subscription of that write, with a snapshot cached before it, sees the new value, which fails with the step around `pushVersion`;
  - an object keeping the proxy of its first creation, with a later option ignored and its enhancer not called;
  - `canProxy` keeping as it is an object that already has a proxy, as valtio-plugin's veto needs;
  - cycles and shared references kept in snapshots under a `createSnapshot` wrapper, and one snapshot for an unchanged version;
  - the set operations of a snapshot returning plain sets, which keep two snapshots of one object that match no member, as a `Set` does;
  - a snapshot staying fresh after a `visit` wrapper writes to a child shared under two keys during the walk;
  - a snapshot in a subscription consistent after a write to a leaf held at two depths, where the walk reaches the root before the branch that holds the leaf;
  - an enhancer that changes the blocks or the `handler` that it gets throwing a `TypeError`, with a proxy made without the option unchanged;
  - an enhancer getting all sixteen keys, without `flushSubscriptions`;
  - a stack of two proxies with the veto on either: with it on the outer one, the outer one linked to the proxy that the inner one stored, its snapshot and subscription following a write to the child; with it on the inner one, the object stored as it is in both;
  - in `tests/react/enhancers.test.tsx`, a component rendering `Object.keys` of its snapshot again after a change of enumerability alone, both ways, which fails when `useSnapshot` checks only whether each key is there.
- **Cost.** In a microbenchmark of eight runs each, with the seventeen blocks, writes, reads and a snapshot of 1,000 items stay within the machine's noise, which was up to 50% from run to run. Creating a proxy is 20 to 35% faster in every run, since it no longer creates its own closures and handler. The implementation step measures again.

What it showed that the list didn't:

- **Helpers that aren't blocks.** `addChild` and `ensureVersion` link a child through one helper, and `createSnapshot` gets an object's id through another, which reads and fills `objectIds`. As Jotai's helpers, such as `addPendingPromiseToDependency`, they aren't blocks. Each reads only its arguments and the global state. So a replacement of `addChild` or `ensureVersion` links a child itself: it adds a link that holds the parent's `weakRef` to the child's `parentLinks`, keeps the link in `children`, and calls the child's own `ensureVersion`, which links the child's subtree. A replacement of `createSnapshot` uses `objectIds`.
- **The writes that initialize a proxy go through the blocks**, as they go through a replaced `createHandler` today. Before `createProxy` returns, the blocks that a write calls see them, except `objectIs`, which a write skips while the proxy is initializing. `proxyState.initializing` tells them apart. Two of the new tests first failed on it. It is documented, not handled.
- **`proxyMap` and `proxySet`** take the option as their second argument and pass it to their `proxy()` call.
- **The order of delivery follows the walk.** A `pushVersion` replaced in full that visits nearest first, as the default does, runs a child's subscription before its parent's, as today, since a subscription is queued when its proxy is visited. The contract of `pushVersion` says so.
- **A write during the walk.** With a `visit` that checked only that a version was equal, a write made by a `visit` wrapper to a child shared under two keys left `snapshot(state).left.count` at 1 while the state held 2. With a `visit` that moves only forward, it is 2, and the whole suite still passes.
- **A snapshot during the walk.** A `visit` wrapper that took a snapshot when the root was visited, before the branch that holds the same leaf, left every later snapshot at `{ direct: { count: 1 }, branch: { leaf: { count: 0 } } }` until the next write, in a subscription too. Without it, the snapshot in the subscription is consistent. It is documented, not handled ([decided](#decided)).
- **Errors in code that Valtio runs.** A child's subtree listener that threw left `snapshot(state).child.n` at 0 while `snapshot(child).n` and the state held 1, and a nested `createSnapshot` that threw left a snapshot without `child` cached. Both are documented, not handled ([decided](#decided)).
- **Breaking a contract shows late.** Under a `createProxy` that returns its own Proxy around the registered one, `isProxyObject` and `snapshot` reject what `proxy()` returned, and subscribing to a parent and then writing to such a child throws a `TypeError` from the traps. Under a `createSnapshot` that copies, two snapshots at one version differ and a cycle doesn't close. Both are what the contracts rule out.
- **The set operations**, decided after the prototype was first built, run in it now. A temporary `proxySet` for the other collection, as the external review found, would make proxies without the enhancers. The prototype looks up the other collection by id instead, and makes the new set with the receiver's blocks through an internal function that takes blocks already composed. On a snapshot, it keeps by identity a value that matches no member, as a `Set` does.

### What the blocks cover

Each use of the two functions today, from [What the two functions do](#what-the-two-functions-do) and [Who uses them](#who-uses-them), and what takes its place:

| Today                                                                                                                                                                                                                                                                                                                                                                 | With the blocks                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unstable_replaceInternalFunction('objectIs', …)`                                                                                                                                                                                                                                                                                                                     | the `objectIs` block                                                                                                                                                                                                                                                                       |
| `'newProxy'`, also to record each proxy, as valtio-plugin does                                                                                                                                                                                                                                                                                                        | the `newProxy` block; to record each proxy once it is registered and initialized, `createProxy`, or `initializeProxy`, which also sees a proxy initialized again after it threw                                                                                                            |
| `'canProxy'`, as valtio-plugin's veto                                                                                                                                                                                                                                                                                                                                 | the `canProxy` block, which also runs for the initial values, as today                                                                                                                                                                                                                     |
| `'createSnapshot'`, as Valtio's tests count snapshots                                                                                                                                                                                                                                                                                                                 | the `createSnapshot` block, now also for nested proxies; the tests mock `snapshot()` instead, as [planned](#delivery-plan)                                                                                                                                                                 |
| `'createHandler'`, to wrap or add traps, as valtio-reactive, valtio-observe and valtio-plugin do                                                                                                                                                                                                                                                                      | the `handler` block: an enhancer wraps Valtio's traps or adds its own. The blocks that its traps call, such as `notifyUpdate` and `addChild`, take each proxy's state as data, so a trap of its own can notify; [the catch](#the-list-of-blocks) is [what goes wrong](#what-goes-wrong) #1 |
| `proxyStateMap.has(p)`                                                                                                                                                                                                                                                                                                                                                | `isProxyObject(p)`, which v3 has                                                                                                                                                                                                                                                           |
| `proxyStateMap.get(p)[0]` and `proxyCache.get(obj)`, between a proxy and its object, as valtio-kit, valtio-plugin and valtio-observe do                                                                                                                                                                                                                               | each proxy's state holds its proxy and its object; for other proxies, the global maps in `globalState`                                                                                                                                                                                     |
| `refSet.has(x)`                                                                                                                                                                                                                                                                                                                                                       | `unstable_isRef(x)`, which v3 has                                                                                                                                                                                                                                                          |
| the default `canProxy`, as valtio-observe's copy function uses                                                                                                                                                                                                                                                                                                        | `blocks.canProxy`, inside an enhancer                                                                                                                                                                                                                                                      |
| `batchAsWrite`, `snapshotBrand`, `getObjectId`, `proxyStateMap`, `refSet` and `snapCache` for Valtio's own utils; for Valtio's tests, `proxyStateMap`'s parent links at index 3 (`parent-links`, `key-subscriptions`, `subscribeKey`) and its `addListener`, replaced to count listeners (`subscriptions`), and `proxyCache` and `versionHolder` (`unstable.test.ts`) | an internal module that they import, which isn't public                                                                                                                                                                                                                                    |
| `snapCache` and `versionHolder` outside Valtio's own code and tests                                                                                                                                                                                                                                                                                                   | no user found; an enhancer reads them as `proxyState.snapshot` and `globalState.versionHolder`                                                                                                                                                                                             |

What the blocks don't cover, by design:

- **Reach.** A replacement applies to every proxy. A block applies to the proxies made with the option, as [decided](#decided). valtio-reactive and valtio-observe export their own `proxy`.
- **Internal state from outside.** Each proxy's state, with its listeners, parent links and version, is data that the blocks get, so an enhancer reads it for the proxies made with it. Other proxies' states are in the global maps, which an enhancer gets in `globalState`, so `unstable_getInternalStates` goes. Valtio's own code reads them through the internal module: the tests read listener counts and parent links, and `applyChanges` reads a proxy's version and compares it with its cached snapshot.

### Which functions take the option

Enhancers are given to each proxy, so each function that creates proxies takes the option or passes it on.

```ts
// exported as Unstable_Enhancer
type Enhancer = (
  buildingBlocks: BuildingBlocks,
  globalState: GlobalState,
) => BuildingBlocks // more building blocks may be added later
type ProxyOption = { unstable_enhancers?: Enhancer[] }

proxy(obj, { unstable_enhancers: [logger] })
proxyMap(entries, { unstable_enhancers: [logger] })
proxySet(values, { unstable_enhancers: [logger] })
unstable_deepProxy(obj, { isRef, unstable_enhancers: [logger] })
```

| Function                                                                        | Creates proxies                                                                                                               | With the option                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `proxy`                                                                         | its own, and through its `set`, one for each plain object assigned in it                                                      | takes it (decided)                                                                                                                                                                                                                                                                                                                      |
| `proxyMap`, `proxySet`                                                          | one, with its own `proxy()` call, whose internal objects get theirs through its `set`                                         | take it (decided). Without it, a collection assigned into a proxy that has an enhancer keeps its own proxy, so it wouldn't have the enhancer                                                                                                                                                                                            |
| `union`, `intersection`, `difference` and `symmetricDifference` of a `proxySet` | a new `proxySet`                                                                                                              | decided: the new set gets the building blocks of the set that the method is called on, already composed, which Valtio finds in its state. The other collection is looked up by member id, with no proxy made for it; on a snapshot, a value that matches no member is kept by its identity ([decided](#decided))                        |
| `unstable_deepProxy`                                                            | each nested proxy, `proxyMap` and `proxySet`, with its own call, children first, so the parent's `set` gets an existing proxy | decided: an options object as its second argument, `unstable_deepProxy(obj, { isRef, unstable_enhancers })`, which passes the option to each call. Without it, none of them gets the enhancer, and `proxy()` of the result only wraps it in a second proxy. `isRef` decides what it copies, not what gets a proxy ([decided](#decided)) |
| `deepClone`, `applyChanges`, `devtools`                                         | none of their own: `applyChanges` and `devtools` write through a proxy's `set`                                                | nothing to take. `deepClone` takes `{ isRef }`, as `unstable_deepProxy` does, without the option                                                                                                                                                                                                                                        |

Ways for `unstable_deepProxy` to get the option, as the maintainer asked:

- **An options object as the second argument (decided).** `unstable_deepProxy(obj, { isRef, unstable_enhancers })`, as the maintainer proposed. The second argument is a function today, `isRef`, and was `getRefSet` in v2, so a function given there throws, naming the object.
- **A third argument (not chosen).** `unstable_deepProxy(obj, isRef, options)`, as `proxy`, `proxyMap` and `proxySet` take it. The maintainer doesn't love it.
- **Options attached to `obj` with a symbol.** `obj` is the data to copy, such as `{ myMap: new Map() }` in the docs, not a proxy, and the result is a new proxy. The caller would add a key that isn't data, and `unstable_deepProxy`, which copies own symbol keys, would have to skip it.
- **Options attached to `obj` with a `WeakMap`.** A new function would register them, and its map would be global, the reach that per proxy keeps out for now. An object given to several calls gets one entry.
- **The enhancers of a proxy given as `obj`.** No `WeakMap` or symbol is needed: its `ProxyState` holds its building blocks. But `unstable_deepProxy` copies its input, and the copy would get enhancers that the call doesn't name. Most inputs are plain data, which have none, such as the initial object of the [reset how-to](https://github.com/pmndrs/valtio/blob/v3/docs/how-tos/how-to-reset-state.mdx), which suggests `unstable_deepProxy` for a tree with a `proxyMap` or a `proxySet`. Written into a state made with enhancers, its copy keeps its own proxies, so the call needs the option.

`deepClone` takes the same second argument today, a function, `isRef`. Decided, for consistency, as the maintainer chose: the same object, `deepClone(obj, { isRef })`, without `unstable_enhancers`, since `deepClone` makes no proxies. A function given there throws too. Today, a v2 `getRefSet` passed unchanged returns a `WeakSet`, which is truthy, so every object is kept by reference, as the migration guide says; with the object, it throws instead.

### Per proxy or global

Decided: per proxy, with no global enhancer for now. The comparison is kept as the record, and for when global is reconsidered.

```js
// per proxy: the maintainer's original idea
const state = proxy(obj, { unstable_enhancers: [logger, validate] })

// global; the name is open
const unregister = unstable_registerFoooo((blocks, baseObject) => ({
  ...blocks,
}))
```

Either way, the enhancer wraps every building block of a proxy. As [shape A](#the-shape-of-an-enhancer) proposes, Valtio calls the enhancers once, when `proxy()` is called with the option, before the root is created, and the proxies keep the blocks that the enhancers return. Those blocks, such as `set` and `canProxy`, run for the initial writes. A plain object assigned later gets its proxy from the parent's `createProxy`, so the plain objects assigned under a proxy have its enhancer. The enhancers don't run again for a child; `createProxy` does. An existing proxy assigned in keeps its own. Under global, that is the list registered when the first proxy of the subtree was created: the registry isn't read again for a child. Jotai has both forms: building blocks for a store that the app creates, and `INTERNAL_overrideCreateStore(fn)`, which wraps the creation of every store created after it.

**Per proxy**

Pros:

- Local and predictable. What a proxy does is decided where it is created, and importing a library changes nothing else. It is Zustand's model, where a middleware wraps the creation of one store.
- The code that creates the state composes the enhancers, so their order shows there.
- An enhancer never reaches state that it wasn't given, such as another library's internal proxies or another app on the page.
- Tests need no cleanup, and a server can create each request's state on its own.
- Nothing is global, which is the furthest from v2's approach.

Cons:

- Only proxies created with the option get the enhancer. Each function that creates proxies takes it: `proxy`, `proxyMap`, `proxySet`, `unstable_deepProxy`, and each library function that calls `proxy()`, which has to forward it ([which functions take it](#which-functions-take-the-option)). The set operations of `proxySet` take the receiver's. A proxy created without it and then assigned into the state keeps its own blocks, without a warning.
- valtio-reactive, valtio-observe and valtio-plugin act on all state today. Their users would create every proxy with the option, or with the library's own `proxy`.
- An unstable option is in the signatures of the stable `proxy`, `proxyMap` and `proxySet`.
- A library can't build global on it, since it can't reach the proxies that other code creates.

**Global**

Pros:

- Every proxy created while it is registered gets it, including those of `proxyMap`, `proxySet`, `unstable_deepProxy` and libraries, with no option anywhere. A new plain child of an earlier proxy is the exception: it inherits from its parent.
- valtio-reactive, valtio-observe and valtio-plugin register once, where they replace functions today, and valtio-kit's debug mode can replace its source patch.
- An app-wide concern, such as logging, devtools or read tracking, is one line.
- The plugin system is one `unstable_` function. No stable signature changes.
- A library can build per proxy on it. Because an enhancer wraps everything, including the step that makes a child's proxy, valtio-plugin can apply an enhancer to the proxies that it creates and to their children, and return the blocks unchanged for the rest, as its `createInstance` scopes its plugins today. Its child step has to pass the instance on, such as by marking the child in a `WeakSet` before Valtio creates it, not with an own key, which a snapshot would copy: the global enhancer runs again for each child, and would give an unmarked one the unchanged blocks.

Cons:

- What `proxy()` does depends on what was imported and registered before, and in which order. That is closest to v2's approach: a change that applies everywhere, though composed and removable rather than replaced.
- An enhancer reaches every library's internal state, and the enhancers of two libraries wrap each other without either one choosing the order. The one registered last runs first.
- State created before the registration, such as an exported `proxy()` in a module that is imported first, doesn't get it, and neither do plain objects assigned into that state later. `unregister` changes only later proxies, so those created meanwhile, and plain objects assigned into them later, keep it. An existing proxy assigned in keeps its own blocks either way.
- Tests, and requests on one server, share the registration. Tests unregister in teardown.
- Each enhancer is called for each proxy created, also for one that it leaves alone.

Global is the more general primitive: per proxy can be built on it, and not the other way round. Per proxy is the more predictable API. Valtio could also have both, as Jotai does, with two APIs to keep unstable.

### Migrating the ecosystem under per proxy

The npm packages that depend on Valtio were read again for the proxies that they create and the state that they act on. Under per proxy, nothing breaks for a library that doesn't use the old functions: `proxy()` without the option works as today. The question is whether a library's feature needs the state that other code creates.

| Library                                                                                                                    | What it needs                                                                                                                                                                     | Under per proxy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| valtio-reactive 0.2.0, about 2,000 a week                                                                                  | `effect`, `computed` and `watch` track the reads of any proxy. Its users create their state with Valtio's `proxy`                                                                 | Migrates as the maintainer proposes: it exports its own `proxy`, which passes its enhancer, and its users import `proxy` and `effect` from it, not `proxy` from `valtio/vanilla`. What is left: an effect over a proxy created without its enhancer, such as with Valtio's `proxy`, `proxyMap` or `proxySet`, or by another library, records no reads and never runs again, without an error, an exception to the design policy ([decided](#decided)). It can export `proxyMap` and `proxySet` too, and its migration guide says to change the import. valtio-define, which builds on it, creates its own stores and can pass the enhancer |
| valtio-observe 1.4.1, about 20 a week                                                                                      | `observe` tracks an expression over any proxies, created with Valtio's `proxy` in its README                                                                                      | Migrates the same way as valtio-reactive, with the same gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| valtio-plugin 1.11.4, about 60 a week                                                                                      | `proxy.use()` is documented to affect all proxies, and it does, also those of Valtio's `proxy`, as in its method-chaining example. `createInstance` scopes plugins to an instance | A behavior change. Its global plugins reach only the proxies that its own `proxy` creates, which passes them as an array. `[a, b]` keeps the order of `proxy.use(a).use(b)`: the first entry runs first, and its `use()` appends each plugin and calls them in that order. Its instances map to per proxy directly                                                                                                                                                                                                                                                                                                                         |
| valtio-kit 0.1.35, about 150 a week                                                                                        | Its compiler emits `V.proxy(...)`, `V.proxyMap` and `V.proxySet`, so it creates its proxies itself. Its debug mode patches Valtio's source for every proxy                        | Fine. It passes its enhancer where it creates proxies, and its debug mode becomes an enhancer. It can keep the map from an object to its proxy that it reads from `proxyCache` today                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| valtio-history, valtio-persist, valtio-fsm, valtio-zod, valtio-y's undo state, jotai-valtio's `mutableAtom`, valtio-define | create proxies with Valtio's `proxy`, and valtio-persist also `proxyMap` and `proxySet`                                                                                           | Fine, unchanged. Their proxies don't get an app's enhancer unless they forward the option                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| derive-valtio                                                                                                              | creates a proxy, or takes one as its `proxy` option                                                                                                                               | Fine. An app passes a proxy that has its enhancer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| use-valtio, valtio-signal, valtio-yjs, jotai-valtio's `atomWithProxy`, proxy-memoize                                       | read or subscribe to proxies that they are given                                                                                                                                  | Unaffected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Under global, each of the first four registers once, and the libraries in the rows after them need no change for an app's enhancer to reach their proxies. Under per proxy, valtio-reactive and valtio-observe would be helped by a primitive that sees reads on every proxy without an enhancer, such as [idea 8](#8-read-tracking).

## Ideas

The maintainer chose idea 1, as `proxy(obj, { unstable_enhancers: [a, b] })`, with no global enhancer for now ([Decided](#decided)). The ideas stay listed, since others, such as 8 or 13, can be added next to it.

Every idea removes `unstable_replaceInternalFunction`. Unless an idea says otherwise, `unstable_getInternalStates` goes too, as in the [first draft](#unstable_getinternalstates), and libraries use `isProxyObject` and `unstable_isRef` instead. In the table, "Reaches" says which proxies a plugin applies to, "Can" says whether it only observes or can also change or skip an operation, and "In Valtio" says what Valtio adds for it.

A wrapper around `proxy` alone doesn't reach nested objects, because Valtio's `set` makes the proxy of an assigned object itself. So each idea passes something down to child proxies, works on every proxy, decides for each object on its own, as 5 does, or adds no code to Valtio and asks the app to wrap nested objects.

| #   | Idea                                                                                                   | Reaches                                                              | Can            | In Valtio                                                                  | Closest to           |
| --- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------- | -------------------- |
| 1   | [A middleware argument](#1-a-middleware-argument): `proxy(obj, { unstable_enhancers: [...] })`, chosen | proxies made with it, and plain objects assigned under them          | change         | a function passed down to child proxies                                    | Zustand              |
| 2   | [Custom `proxy` functions](#2-custom-proxy-functions): `unstable_createProxy(mw)`                      | proxies made by that function, and plain objects assigned under them | change         | a function passed down to child proxies                                    | Zustand              |
| 3   | [Building blocks](#3-building-blocks): `unstable_buildProxy(blocks)`                                   | proxies made by the built function                                   | change         | its internals as named, versioned blocks                                   | Jotai                |
| 4   | [Separate instances](#4-separate-instances): `unstable_createValtio()`                                 | proxies of that instance                                             | change         | registries for each instance                                               | Jotai's stores       |
| 5   | [Middleware on the object](#5-middleware-on-the-object): a symbol key                                  | objects that carry the key, or whose class does                      | change         | one symbol, and a lookup in `proxy()`                                      | Zustand, per type    |
| 6   | [Global trap plugins](#6-global-trap-plugins-the-first-draft): `unstable_addPlugin()`                  | every proxy created while the plugin is added                        | change         | a registry                                                                 | neither              |
| 7   | [Global observers](#7-global-observers): `unstable_observe()`                                          | every proxy                                                          | observe        | a listener list in each trap, and read traps on a shared handler prototype | a primitive          |
| 8   | [Read tracking](#8-read-tracking): `unstable_trackReads(fn)`                                           | every proxy, while `fn` runs                                         | observe reads  | read traps on a shared handler prototype                                   | a primitive          |
| 9   | [Valtio's parts for your own Proxy](#9-valtios-parts-for-your-own-proxy)                               | proxies that the library builds                                      | change         | `proxy()` split into two exported steps                                    | Jotai, a primitive   |
| 10  | [An outer layer](#10-an-outer-layer-with-no-code-in-valtio), with no code in Valtio                    | reads and writes made through the library's objects                  | change         | nothing                                                                    | Zustand: no code     |
| 11  | [An under layer](#11-an-under-layer-with-no-code-in-valtio), with no code in Valtio                    | objects that the library wraps                                       | observe writes | nothing                                                                    | Zustand: no code     |
| 12  | [Middleware on an existing proxy](#12-middleware-on-an-existing-proxy): `unstable_use()`               | that proxy, and plain objects assigned under it later                | change         | each proxy's handler and middleware kept in its state                      | Zustand, at run time |
| 13  | [A global write listener](#13-a-global-write-listener): `unstable_onWrite()`                           | every proxy                                                          | observe writes | a listener list where a write notifies                                     | a primitive          |

The ideas combine. For example, Valtio could export only the primitive of 9, and valtio-plugin could build 1, 2 or 12 on it, for the proxies that it makes. A plugin for every proxy, as in 6 or 7, needs Valtio's own code, since a library can only add traps to the proxies that it makes. Valtio could export 8 next to 9, since read tracking of all state is what valtio-reactive needs, and 13 for libraries that only log writes.

### 1. A middleware argument

```js
const logger = (handler) => ({
  ...handler,
  set(target, key, value, receiver) {
    console.log(key, value)
    return handler.set(target, key, value, receiver)
  },
})
const state = proxy({ count: 0 }, { unstable_middleware: [logger] })
```

- Chosen, with the option named `unstable_enhancers`, an array of enhancers, and an enhancer of [shape A](#the-shape-of-an-enhancer), `(blocks) => blocks`, over named blocks as in idea 3, rather than the handler alone. The example and the bullets below are the idea as first written, with the handler ([Decided](#decided)).
- A middleware takes Valtio's handler and returns the handler to use, as Zustand's middleware wraps a store creator. Middlewares are passed as an array: `proxy(obj, { unstable_middleware: [logger, validate] })`. Valtio's handler has no `get` in production, so a middleware falls back to `Reflect.get`.
- An object assigned into the proxy gets a proxy with the same middleware: Valtio's `set`, which the middleware calls as `handler.set`, makes it with `proxy(value, middleware)`, so the middleware doesn't. A value that is already a proxy keeps its own.
- Valtio keeps no global state for it and replaces nothing.
- The catch: only state made with the middleware has it. valtio-reactive tracks reads of any state today, so an app would create its state with valtio-reactive's middleware. The proxies that `proxyMap`, `proxySet` and `unstable_deepProxy` make don't get it unless they take it as an argument, which `proxyMap` and `proxySet` do ([which functions take it](#which-functions-take-the-option)).

### 2. Custom `proxy` functions

```js
// in a library
export const proxy = unstable_createProxy(logger)
```

- Valtio's own `proxy` is `unstable_createProxy()` without a middleware. A library exports its own `proxy`, as valtio-plugin and valtio-kit already do, and an object assigned under its proxies gets a proxy from the same function.
- They compose as in 1: `unstable_createProxy((h) => logger(validate(h)))`.
- The catch is that of 1. The choice moves to which `proxy` an app imports, rather than what each call passes.

### 3. Building blocks

```js
const blocks = unstable_getBuildingBlocksRev1()
const myProxy = unstable_buildProxyRev1({
  ...blocks,
  canProxy: (x) => x instanceof MyList || blocks.canProxy(x),
})
```

- As in Jotai, Valtio exposes its building blocks by name: the registries, `canProxy`, `createHandler`, `createSnapshot`, `objectIs` and so on. A built `proxy`, or `snapshot`, uses the blocks that it is given. The global functions never change.
- Built proxies share the registries, so `snapshot`, `subscribe`, `useSnapshot` and the utils work with them.
- A block's signature changes only under a new revision name, as Jotai's do: its current exports are `INTERNAL_getBuildingBlocksRev4` and `INTERNAL_buildStoreRev4`, and an old revision is removed, so a library built on it breaks when it imports, not while it runs.
- A custom block runs only inside the built function. The global `snapshot` and `useSnapshot` keep using Valtio's own `createSnapshot`, and a custom `canProxy` or `set` reaches child proxies only if the built `set` makes them with the built function.
- The catch: the blocks are Valtio's internals, so the surface is large and each revision is a public API. It is v2's exposure, made stable by versioning, without the replacement.

### 4. Separate instances

```js
const valtio = unstable_createValtio({ middleware: logger })
const state = valtio.proxy({ count: 0 })
valtio.subscribe(state, callback)
```

- Each instance has its own registries and its own `proxy`, `snapshot`, `subscribe`, `batch` and `ref`, like a Jotai store. Valtio's exports are one instance.
- The catch: Valtio's own `snapshot` and `useSnapshot` find no state for another instance's proxy, so they would throw unless they found the instance of each proxy. A proxy of one instance assigned into another's isn't in that instance's registry, so it would be proxied again, and a write inside it wouldn't notify the new parent. It is the most code, for an isolation that nothing in [Who uses them](#who-uses-them) asks for. valtio-plugin's `createInstance` shares Valtio's registries.

### 5. Middleware on the object

```js
class Todo {
  get [unstable_middleware]() {
    return logger
  }
}
```

- When Valtio proxies an object, it reads this symbol key on the object or its prototype, and uses that middleware for the object's proxy. A class customizes the proxies of all its instances, and a plain object can carry its own.
- Valtio exports one symbol and no function, and `proxy()` looks the key up.
- A nested plain object doesn't inherit the middleware of the object that it is assigned into.
- The catch: customization is per type, which doesn't suit a plugin for all state, such as valtio-reactive. An own key is copied into snapshots, so the key belongs on a prototype.

### 6. Global trap plugins (the first draft)

```js
const removePlugin = unstable_addPlugin({
  get: (next, proxyObject) => (target, key, receiver) =>
    next(target, key, receiver),
})
```

- A plugin's entries are trap factories. Valtio calls them once for each proxy created while the plugin is added, after the proxy is initialized ([detail](#idea-6-in-detail-the-first-draft)).
- It replaces nothing, and the function that it returns undoes it.
- The catch: it is a global registry, and a plugin added after state is created doesn't see that state.

### 7. Global observers

```js
const stop = unstable_observe({
  onRead(proxyObject, key) {},
  onWrite(proxyObject, key) {},
})
```

- Valtio calls observers for every proxy, including those created before. In production, every handler's prototype is one shared object, which gets the read traps (`get`, `has`, `ownKeys` and `getOwnPropertyDescriptor`) only while an observer is registered. In development, Valtio's own `get` trap shadows the prototype's, so it calls the observers itself. `set` and `deleteProperty` are Valtio's own traps, so they call `onWrite` from inside and check the list even when it is empty. `onWrite` is called for the writes that notify, as in 13: not for an assignment of the current value, and for the writes that initialize a proxy.
- With no observer, the shared prototype still costs about 1 ns per read through a proxy, about 9% ([appendix](#trap-cost)).
- An observer can't change an operation, so it can't break Valtio's bookkeeping. One that writes to a proxy runs `set` again, and can loop.
- The catch: `onRead(proxyObject, key)` is enough for valtio-reactive. `onWrite(proxyObject, key)` doesn't pass the previous value, which valtio-observe reports. valtio-plugin's veto and transforms have no replacement.

### 8. Read tracking

```js
const [result, reads] = unstable_trackReads(() => compute())
// reads: for each proxy, the keys read, and whether `in` or the key list was read
// then: subscribe(p, rerun, { keys: [...keys], ownKeys: listed })
```

- Reactive libraries can't do two things with v3's public API: find what a function reads, and change an operation on every proxy. This idea gives the first. With the `keys` and `ownKeys` options of `subscribe`, which v3 has, valtio-reactive needs nothing else.
- The read traps are on the shared handler prototype, as in 7, only while a tracked function runs, and Valtio's development `get` records reads itself. The idle cost is that of 7.
- The catch: it intercepts no write, so it covers valtio-reactive and the reads of valtio-observe, and nothing of valtio-plugin's.

### 9. Valtio's parts for your own Proxy

```js
const [handler, register] = unstable_createProxyParts(obj, childProxy)
const p = new Proxy(obj, { ...handler, get: myGet })
register(p) // initializes p; isProxyObject, snapshot and subscribe work with it
```

- `proxy()` is these three steps. Valtio exports the first and the last, and the library owns the Proxy and its handler. `childProxy` is the function that makes the proxy of an assigned object.
- `register` puts the proxy in the same registries as `proxy()`, so a later `proxy(obj)`, or an assignment of `obj` into any proxy, finds it rather than proxying `obj` again.
- The library's handler is on the proxy before `register` initializes it, so it sees the initial writes. That is where it can stand in for `canProxy`.
- Nothing is replaced, and the exposed surface is two functions rather than the internals. It is the primitive under 1, 2 and 12, which valtio-plugin could build on it.
- The catch: a library that gets the steps wrong, such as by writing without calling Valtio's `set`, leaves Valtio's state wrong.

### 10. An outer layer, with no code in Valtio

- The library wraps Valtio's proxy in its own Proxy. It wraps nested values as they are read, and unwraps values that are written. It exports a `proxy`, a `snapshot` and a `subscribe` that unwrap. It works on v3 ([appendix](#layers-with-no-code-in-valtio)).
- The catch: `isProxyObject` is false for the wrapper, so Valtio's functions need the inner proxy. The library keeps one wrapper for each inner proxy, or `state.nested === state.nested` is false; the check in the appendix didn't. Reads and writes made without the wrapper aren't seen. Each object has two proxies.

### 11. An under layer, with no code in Valtio

```js
const state = proxy(observe({ count: 0, nested: observe({ n: 0 }) }))
```

- The library's Proxy is the object that Valtio proxies. Valtio has no `get` trap in production, so reads go to it, and Valtio's `set` writes through it after its own bookkeeping. Reads, writes, notifications and snapshots work on v3 ([appendix](#layers-with-no-code-in-valtio)).
- The catch: the app has to wrap each nested object, in the initial state as the example does and in later assignments, or Valtio proxies it without the layer. Valtio's own reads, such as its check for an unchanged value, reach the library too. Skipping or changing a write there would leave Valtio's links and notifications wrong, so the library can only observe writes. A `get` can still return another value. Each object has two proxies.

### 12. Middleware on an existing proxy

```js
const detach = unstable_use(state, logger)
```

- A middleware, as in 1, is added to a proxy that already exists. Valtio installs its traps on that proxy's own handler, which JavaScript reads on each operation, so no other proxy pays for it, and restores the saved traps on removal. Valtio keeps each proxy's handler and middleware in its state, which it doesn't today.
- An object assigned under the proxy later gets the middleware because Valtio's `set` makes the child's proxy with the middleware that the parent has then. A middleware that wraps `set` alone can't change the `proxy(value)` call inside Valtio's `set`.
- Unlike 1, 2 and 6, it works on state that already exists, and it can be removed.
- The catch: the proxies already under it don't get it unless Valtio walks the subtree, and a proxy under two parents has one handler, so it can't take two parents' middlewares.

### 13. A global write listener

```js
const stop = unstable_onWrite((proxyObject, keys, keyListChanged) => {
  console.log(proxyObject, keys, keyListChanged)
})
```

- Every write that notifies already goes through one place in each proxy, with the keys that it changed. Valtio calls the listeners there, for every proxy, including those created before. Cursor's review suggested it.
- When: on each write that notifies, after the version is bumped, so `snapshot()` in a listener has the write, and before Valtio delivers it. Inside `batch()`, it still runs on each write, with that write's keys, and subscribers' callbacks wait until the batch ends. Valtio catches a listener's error and handles it as a subscriber's: inside `batch()`, `batch()` throws it with the others in its `AggregateError`, and otherwise, also in a method of `proxyMap` or `proxySet`, it is thrown in a microtask. The write is delivered either way. An assignment of the current value doesn't notify, so it isn't reported. The writes that initialize a proxy are, so a listener registered at import sees them.
- `keys` are the keys whose values changed: with a shorter `length`, the removed indices too, and with an index past the end, `length`. A key that is added or deleted also changes the key list, which Valtio reports with an internal symbol today, so the listener gets that as `keyListChanged`.
- Reads keep the path that they have today, and no handler gets a prototype, so with no listener, only a write checks an empty list.
- It suits a library that logs or syncs which keys changed.
- The catch: it observes writes only, with keys and not values, so it covers neither valtio-reactive's reads nor valtio-plugin's veto and transforms. valtio-kit's debug log, which patches Valtio's source today, wants the operation and the previous value, which are gone by then. A listener that writes runs another notification, and can loop.

## Idea 6 in detail: the first draft

This is the proposal of the first draft, kept as the detail of idea 6. Its open questions were what a plugin can do, which proxies it applies to, whether `canProxy` stays a hook, whether `unstable_getInternalStates` goes, and the name. They are on hold until an idea is chosen. What `next` does applies to the middleware ideas too: only `set` and `deleteProperty` link and notify. When a plugin starts doesn't. In 1, 2, 5 and 9, the handler is chosen before `new Proxy`, so it sees the initial writes, which is where it can stand in for `canProxy`, unless Valtio installs it after them as idea 6 does.

```ts
type Traps = Required<ProxyHandler<object>>

export function unstable_addPlugin(plugin: {
  [K in keyof Traps]?: (next: Traps[K], proxyObject: object) => Traps[K]
}): () => void
```

### Contract

- **Trap factories.** Each entry of a plugin is named after a [proxy trap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/Proxy#handler_functions). When a proxy is created, Valtio calls each entry once, with `next` and the proxy, and installs the trap that it returns on that proxy's handler.
- **`next`** is the trap that the plugin wraps. It is the trap of the plugin added before it, or else Valtio's own trap, or else the `Reflect` function of the same name. Valtio has its own `set` and `deleteProperty`, and in development also `get` and `setPrototypeOf`. So the plugin added last runs first, and Valtio's trap runs last. A trap calls `next` with the arguments that it got.
- **What a trap can do.** In a `set` or `deleteProperty` trap, calling `next` does the operation with everything that Valtio does for it: an assigned object gets its proxy and is linked, and versions and notifications follow. In any other trap, `next` is Valtio's development check or the `Reflect` function, so the operation is plain JavaScript. A `set` trap can pass `next` another value, or return `true` without calling `next`, which skips the write and notifies nobody. Returning `false` makes the assignment throw in strict mode, as with any proxy. A `get` trap can return another value than `next` returns. Valtio doesn't check what a trap does. A trap that changes the object without `next`, or calls `next` with another object, leaves Valtio's state wrong.
- **When.** A plugin applies to the proxies created while it is added. Its factories run once `proxy()` has written the initial values, so no plugin sees those writes, including the writes that initialize a nested proxy, and the proxy can be read in a factory. A proxy whose initialization throws, such as for a nested snapshot, gets its plugins when a later `proxy()` call of the same object initializes it.
- **Removal.** The function that `unstable_addPlugin` returns removes the plugin. Its traps then call `next` directly, on each proxy that has them, and later proxies don't get them. A proxy that got the plugin keeps the wrapper that checks for removal, so it still pays one call for each operation that the plugin trapped. Valtio keeps no list of the proxies, which would keep them in memory.
- **Errors.** A trap that throws makes the operation throw, as with any proxy. Valtio doesn't catch it.
- **Reach.** A plugin applies to every proxy, including those that `proxyMap`, `proxySet` and `unstable_deepProxy` create, and to what Valtio's utils do through a proxy. `snapshot()` reads the object behind a proxy, and `subscribe()` doesn't use the proxy, so neither runs a trap. A snapshot isn't a proxy, so reading a snapshot or `useSnapshot`'s result runs no trap. But `useSnapshot` checks whether what a component read is stale on the proxy itself, through `getOwnPropertyDescriptor`, `has` and `ownKeys`, so those traps also run while React checks its subscriptions. `useProxy` returns `useSnapshot`'s result during render, so a `get` trap doesn't see render reads. It sees reads after the commit, such as in event handlers, and every write.
- **Cost.** A proxy created with no plugin has the traps that it has today. In production, those are `set` and `deleteProperty`, so a read goes straight to the object. A `get` trap about doubles the cost of a read through a proxy, in a Node 22 microbenchmark ([appendix](#trap-cost)).
- **Plugins for some proxies only**, such as valtio-plugin's `createInstance`, stay in the library. Its traps check which instance a proxy belongs to, as valtio-plugin does today.

### Examples

valtio-reactive tracks reads:

```js
import { unstable_addPlugin } from 'valtio/vanilla'

unstable_addPlugin({
  get: (next) => (target, key, receiver) => {
    for (const trapper of trappersForGet) {
      trapper(target, key, receiver)
    }
    return next(target, key, receiver)
  },
})
```

The proxy is the factory's argument, so a trap that gets no receiver, such as `has`, needs no map from the object to its proxy:

```js
unstable_addPlugin({
  has: (next, proxyObject) => (target, key) => {
    onRead(proxyObject, key)
    return next(target, key)
  },
})
```

A plugin that keeps `id` as it is and trims strings:

```js
const removePlugin = unstable_addPlugin({
  set: (next) => (target, key, value, receiver) => {
    if (key === 'id') {
      return true // skips the write
    }
    return next(
      target,
      key,
      typeof value === 'string' ? value.trim() : value,
      receiver,
    )
  },
})
```

### Limits

- A plugin added after a proxy was created doesn't apply to it. Add plugins before creating the state, for example at the top of the module that creates it. This is also true of `unstable_replaceInternalFunction` in v2, and a warning could fire for proxies that the plugin isn't meant for, so there is none.
- A write is observed on `set`, and a delete on `deleteProperty`. Valtio's `set` trap writes with `Reflect.set` and the proxy as the receiver, so JavaScript also calls the proxy's `getOwnPropertyDescriptor` and `defineProperty` traps, after Valtio has linked the value and before it notifies. Their `next` doesn't link or notify, so wrapping them to observe or change a write works against the `set` trap.
- Valtio's check for an unchanged value reads the object behind the proxy, so a `get` trap doesn't see it.
- A `get` trap's result isn't what a snapshot holds. A snapshot copies the object behind the proxy.

## Removed functions, in the first draft

### `unstable_replaceInternalFunction`

| Function         | Instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createHandler`  | trap factories                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `newProxy`       | trap factories. They run once for each proxy, with the proxy, and can add any trap                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `objectIs`       | a `set` trap that returns without calling `next` when it considers the value unchanged. Valtio's own check still runs in `next`, so a plugin can skip more writes, but can't make a write of the same value notify                                                                                                                                                                                                                                                                                                              |
| `canProxy`       | `ref(obj)` stores an object as it is. `proxy(obj)` gives an object that Valtio doesn't proxy, such as an instance of an iterable class, its own proxy before it is assigned, and state stores a proxy as it is. Both work in the object passed to `proxy()` too. A plugin's `set` trap can do either for later writes, but not for the initial values. A library that decides for each value walks the object before calling `proxy()`. A library that needs Valtio's list of types, as valtio-observe does, keeps its own copy |
| `createSnapshot` | wrap `snapshot` where you call it. Valtio's tests mock `valtio/vanilla` to count `snapshot()` calls                                                                                                                                                                                                                                                                                                                                                                                                                             |

### `unstable_getInternalStates`

Proposed in the first draft: removed.

- `src/vanilla.ts` moves to `src/vanilla/internals.ts` as it is, and also exports what `unstable_getInternalStates` returns today. `src/vanilla.ts` re-exports the public API from it. The utils import the internals from it.
- The build is `tsc` without a bundler, so `dist/vanilla/internals.js` is one module that every entry shares. The package's `exports` don't list it, so Node and bundlers that follow `exports` refuse to import it. The file is still in the published `dist/`.
- Tests import it as `valtio/vanilla/internals`, which the test alias maps to the source, or to `dist` in the build test.

Instead of each state, outside Valtio:

| State                                                        | Instead                                                                                               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `proxyStateMap.has(x)`                                       | `isProxyObject(x)`                                                                                    |
| `refSet.has(x)`                                              | `unstable_isRef(x)`                                                                                   |
| `proxyStateMap.get(p)[0]` and `proxyCache`                   | in a plugin, a factory gets the proxy and each trap gets the object behind it. Outside a plugin, none |
| `snapCache`, `versionHolder`, the version in `proxyStateMap` | `subscribe` and `snapshot`, as for the removed `getVersion`                                           |
| the listeners in `proxyStateMap`                             | `subscribe`                                                                                           |
| `batchAsWrite`                                               | `batch`, which throws subscribers' errors from the call instead of rethrowing them in a microtask     |
| `snapshotBrand`, `getObjectId`                               | none. Copying a snapshot's own enumerable keys, such as with a spread, leaves the brand out           |

## Not proposed in any idea

- **A new API next to `unstable_replaceInternalFunction`.** Two ways to do one thing, and the old one keeps the leak.
- **A `unstable_replaceInternalFunction` that only throws with the fix.** v3 removed `getVersion` and `unstable_enableOp` without one. Importing a removed export fails, and the migration guide names the fix.

## Migration

- `unstable_replaceInternalFunction` is no longer exported in any idea, and `unstable_getInternalStates` isn't either: an enhancer gets the global state as its second argument. Neither is exported in the first draft. Importing either is a TypeScript error and fails when an ES module loads. With `require()`, the function is `undefined`, and calling it throws. Nothing fails silently.
- The migration guide gets a section for each, with a table like those in [Removed functions](#removed-functions-in-the-first-draft).
- `unstable_deepProxy`'s second argument becomes an options object, `{ isRef, unstable_enhancers }`, and `deepClone`'s becomes `{ isRef }`. A function given to either, as `isRef` today or v2's `getRefSet`, throws, naming the object. The migration guide's section on `isRef`, which names both functions, gets the object in its samples, such as `unstable_deepProxy(value, { isRef })`.
- In idea 6, as in v2, a plugin added after a proxy was created doesn't apply to it.

## Tests

For the first draft:

- `tests/vanilla/unstable.test.ts`: the `unstable_replaceInternalFunction` cases become `unstable_addPlugin` cases. They cover a trap that observes, one that changes a value, one that skips a write, a trap that gets no receiver and uses the proxy, the order of two plugins, removal for an existing proxy and for a later one, a factory that reads the initialized proxy, a proxy whose initialization throws and that gets the plugin when a later `proxy()` call initializes it, a nested proxy that an assignment creates, and Valtio's development `get` warning under a plugin's `get`.
- `tests/perf/leafWrite.test.tsx` and `tests/react/subscriptions.test.tsx` count `snapshot()` calls with `vi.mock(import('valtio/vanilla'), ...)`, which also reaches the calls that `valtio/react` makes ([appendix](#counting-snapshots-without-a-hook)).
- With p1, the cases that read the internal states import `valtio/vanilla/internals`: `tests/vanilla/unstable.test.ts`, `key-subscriptions.test.ts`, `parent-links.test.ts`, `tests/utils/subscribeKey.test.ts` and `tests/react/subscriptions.test.tsx`. `tests/vanilla/entrypoints.test.ts` lists the exports of each step.
- With p2, `tests/vanilla/enhancers.test.ts` covers each use in the ecosystem, as the [prototype](#checking-the-list) does, and the cases that the external review of 267334d listed: `union` and `symmetricDifference` with an object that had no proxy, no proxy cached by a membership check, an enhancer's state shared with a derived set, enhanced subscriptions delivered inside `batch()` and through `proxyMap` and `proxySet`, versions passing between proxies with different enhancers, a failed initialization followed by a retry, and a change to the array after creation; and those that the review of 677977b listed: `pushVersion` replaced in full keeping the delivery, cycles in enhanced snapshots, a shared child with another enhancer keeping its snapshot cache and versions, the same object with different options keeping its first creation, `unstable_deepProxy` with enhancers, cycles and collections, and the set operations of a snapshot returning plain sets; and those that the review of 1cfd0e9 listed: a write during the walk, to a child shared under two keys, with a snapshot cached before it, and an enhancer that changes the blocks it gets; and the one that the review of 3e4b06c found: a snapshot in a subscription after a write to a child held at two depths. The limits that the review of 38efe47 found, a listener or a `createSnapshot` that throws, are documented, not tested. The review of 02043f5 adds two: an object marked with `ref()` after it got a proxy is stored as it is, and an assignment to the global state throws. The move of Valtio's step to `notifyUpdate` adds two: a write made by a key listener delivered after the walk, and `notifyUpdate` replaced in full keeping the delivery. The review of a952dae adds one: a snapshot in a `createProxy` wrapper of a collection has its final keys. The limits that the review of 6bdd3ee found, a whole object not ready in `createProxy` and a read-only key in a snapshot taken during `unstable_deepProxy`, are documented, not tested. The review of d4c97ff adds one: `canProxy` keeps as it is an object that already has a proxy; its limits, a `createProxy` wrapper that throws after the block and an object proxied again during its creation, are documented. The limit that the review of 1a656fb found, an `initializeProxy` wrapper that throws on its own, is documented too, and so are those of c1aad88, a snapshot with values of its own and a collection's internal objects kept from their proxies. The review of da22df2 changes the test of a `defineProperty` trap to count one notification for a definition and one for an assignment, and documents read traps that answer differently from the object. The owner's review of a359b16 adds to that test a definition made by a subscriber during delivery, which links its child, notifies its key and replaces a cached snapshot; its limit, a definition of the same key made during the assignment, is documented. The owner's review of fb353fd adds to that test a new key defined with the defaults, which keeps its value; its other finding, `isRef` of `unstable_deepProxy` deciding what it copies and not what gets a proxy, is documented. The owner's review of 9ee3dab adds a test, a component rendering `Object.keys` again after a change of enumerability alone, and adds to two others: the own keys notified by a `defineProperty` trap for a new key and for a change of enumerability, and two snapshots of one object kept by the set operations of a snapshot. The owner's review of c6bafc4 adds to the test of a `defineProperty` trap an array, with an index past the end and a shorter length that fails partway, a change of attributes alone, which the test showed the trap unlinking its child, and a child under a key that can't be deleted, which Valtio's `deleteProperty` unlinked. The owner's review of b05bb6f adds a test of a proxy that wraps another under a veto, and two to `tests/vanilla/proxy.test.ts`: a shorter `length` that fails partway, keeping the links of the indices it leaves and returning `false`, and a failed write keeping the child linked. The owner's review of 1dc720e adds the veto on the inner proxy to the stack test, and its equal-value finding is documented.

## Delivery plan

Each step is its own PR into `v3`, reviewed and merged before the next one starts.

| PR  | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Needs | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| p1  | `unstable_getInternalStates` removed; the internals move to `src/vanilla/internals.ts`, and the utils and tests import them; the Hacks page drops its section, and the v3 migration guide says what to use instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | —     | Not opened. Needs no open question, so it comes first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| p2  | `unstable_enhancers` for `proxy`, `proxyMap` and `proxySet`, with the sixteen blocks, an options object for `unstable_deepProxy`, `{ isRef }` for `deepClone`, and the receiver's building blocks for the new set of each set operation of a `proxySet`, whose other collection is looked up by id, and on a snapshot keeps by identity a value that matches no member; `proxyMap` and `proxySet` hiding their internals before `proxy()`; `useSnapshot` checking the enumerability of each own key it read; Valtio's `deleteProperty` unlinking a child only after the key is deleted; Valtio's `set` forwarding a value as it is through a proxy that wraps another, linking what the object holds after the write, unlinking only the indices removed, and returning the write's result; `unstable_replaceInternalFunction` removed; the tests that count snapshots mock `snapshot` | p1    | Not opened. Follows p1. Replaces the `unstable_replaceInternalFunction` section of the Hacks docs page with one on the enhancers, which states each block's contract, that `createProxy` runs only for an object with no proxy, that code run during the walk takes no snapshot, that listeners, `visit` wrappers and `createSnapshot` don't throw, that `createSnapshot` doesn't write, that an enhancer of a collection keeps its bookkeeping and the proxies of its internal objects, that a snapshot keeps the object's own values, that a read trap answers as the object does and a `defineProperty` trap skips its bookkeeping only for the call that `set` makes, marked until `notifyUpdate` starts, which takes a definition of the same key made during the assignment for that call, keeps the value of a key that it leaves non-configurable and read-only, notifies `globalState.ownKeysKey` for a key that it adds or whose enumerability it changes, and on an array reconciles `length` and the removed indices, also when the definition fails, that an object marked with `ref()` after it got a proxy stays a proxy where that proxy is stored, that `createProxy` sees its own proxy initialized and not the whole object, that a `createProxy` wrapper doesn't throw after the block it wraps and an `initializeProxy` wrapper doesn't throw on its own, that an object isn't proxied again while its proxy is created, and that a snapshot taken during `unstable_deepProxy` can hold the copy of an object, not its snapshot, in a read-only key, that `isRef` of `unstable_deepProxy` decides what it copies and `ref()` keeps a value by reference, and that in a proxy that wraps another the inner one decides a child's proxy, and the migration guide, which also says that a write that fails, such as to a read-only key, now returns `false`, so an assignment throws in strict mode, except a write of the value already stored, which returns `true` as before |

## Out of scope

- A stable plugin API, without `unstable_`
- Releases of the libraries in [Who uses them](#who-uses-them) for v3
- A hook into every snapshot that Valtio creates, of any proxy: `createSnapshot` reaches only the proxies made with the option
- Any change to v2
- `unstable_deepProxy` leaving the proxy in a read-only key unlinked from its parent, a bug in `v3` today, for its own fix ([decided](#decided))
- `unstable_deepProxy` giving a proxy to a plain object that a custom `isRef` selects, which its JSDoc says it returns as is, a mismatch in `v3` today, for its own fix ([decided](#decided))

## Appendix

### A v2 plugin on v3

valtio-plugin 1.11.4 wraps `createHandler` with four parameters, as in v2. The same wrapper, on `v3` at 151d71d:

```ts
unstable_replaceInternalFunction(
  'createHandler',
  (orig) => (a, b, c, d) => orig(a, b, c, d),
)
const state = proxy({ items: [{ n: 1 }, { n: 2 }, { n: 3 }] })
state.items.length = 1 // throws: findRemovedIndices is not a function
state.items.pop() // throws: findRemovedIndices is not a function
```

### Trap cost

Node 22.23, 20 million reads of `obj.a`, nanoseconds per read, the second of two rounds:

| Object                                                | ns   |
| ----------------------------------------------------- | ---- |
| proxy with a `set` trap only, as Valtio in production | 13.0 |
| the same, with a handler whose prototype has no traps | 14.5 |
| proxy with its own `get` trap                         | 24.7 |
| proxy with a `get` trap on the handler's prototype    | 24.3 |

The first round gave 11.0, 11.7, 22.9 and 22.8. Measured again for the idle cost, in 8 rounds that alternate the order, each with a new proxy: today's handler had a median of 10.69 ns, and a handler whose prototype has no traps 11.64 ns. A `get` trap that the handler's prototype gets after the proxy is created is used for the next read, and deleting it restores the read without a trap.

### Layers with no code in Valtio

On `v3` at 151d71d, with Node 22's type stripping:

- **Under layer:** `proxy(under({ a: 1, nested: under({ b: 1 }) }))`, where `under` returns a Proxy that logs `get` and `set`. The library saw reads of `a`, Valtio's own read of `a` before the write, and the writes to `a` and `nested.b`. A `subscribe` callback ran for both writes, and `snapshot()` gave `{ a: 2, nested: { b: 2 } }`.
- **Outer layer:** a Proxy around `proxy({ a: 1, nested: { b: 1 } })` that wraps nested proxies as they are read and unwraps written values. A write to `nested.b` through it reached the state, and `snapshot()` of the inner proxy showed it. `isProxyObject` of the wrapper is false.

### Counting snapshots without a hook

`vi.mock(import('valtio/vanilla'), ...)` that wraps `snapshot` counted the calls that `useSnapshot` makes on a write, in a test file on `v3` at 151d71d. `src/react.ts` imports `./vanilla.js`, which resolves to the same module as `valtio/vanilla`. The build test maps both to `dist`, where `dist/react.js` imports `./vanilla.js` too; p2, with the tests that count snapshots, confirms that run.

### References

- [#1177 — Ideas for v3](https://github.com/pmndrs/valtio/discussions/1177). Its plan lists "Replace `unstable_replaceInternalFunction` with more robust/pluggable solution", and a reply names valtio-plugin as a model for libraries built on a small core.
- [O(1) subscription design](https://github.com/daishikato/valtio/blob/v3-o1-subscription-wip/design/v3-o1-subscription.md), question 7 and the f1 row
- [`docs/api/hacks/internals.mdx`](../docs/api/hacks/internals.mdx)
