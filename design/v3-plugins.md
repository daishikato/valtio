# Valtio v3 Plugins — Design Proposal

**Status: proposed.** Only the [design policy](#design-policy) and the points under [Decided](#decided) are settled. The [questions](#questions-for-you) are open, and no implementation PR is open. This document replaces `unstable_replaceInternalFunction` with plugins, as [discussion #1177](https://github.com/pmndrs/valtio/discussions/1177) asks, and reconsiders `unstable_getInternalStates`. It follows the [O(1) subscription design](https://github.com/daishikato/valtio/blob/v3-o1-subscription-wip/design/v3-o1-subscription.md), which kept both functions as they were and left this work to a follow-up (its question 7).

**How to read it.** Start with the [design policy](#design-policy), [At a glance](#at-a-glance) and [Questions for you](#questions-for-you). [Today](#today) shows who uses the two functions and what goes wrong with them. The later sections give the detail, and the appendix holds the evidence.

## Design policy

Simple and predictable. The implementation follows clear contracts, and the docs state them.

- When an edge case has a reasonable workaround on the user's side, the code doesn't handle it. The docs state the limit and the workaround.
- Code that works in v2 doesn't fail silently in v3. It keeps working, or it throws or at least warns, naming the fix.
- No development warning that can fire for correct code.
- Outside reviewers don't know this policy. Each review finding is checked against it first, and a finding that doesn't match the design is declined with the reason.
- v2 (`main`) doesn't change. The goal is a v3 alpha release soon, so the scope stays small.

## At a glance

- `unstable_replaceInternalFunction` is removed. `unstable_addPlugin(plugin)` replaces it and returns a function that removes the plugin.
- A plugin wraps proxy traps, which it names as a `ProxyHandler` does: `get`, `set`, `deleteProperty`, `has`, `ownKeys` and so on. For each proxy, Valtio calls `plugin.get(next, proxyObject)` once and installs the trap that it returns. `next` is the trap that it wraps.
- Calling `next` does the operation, with all of Valtio's bookkeeping. A trap can observe the operation, pass `next` another value, or skip the operation.
- A plugin applies to the proxies created while it is added, once `proxy()` has written their initial values.
- A proxy created with no plugin has the same traps as today, so reads cost nothing more.
- Of the five replaceable functions, `createHandler` and `newProxy` become trap factories, and `objectIs` becomes a `set` trap. Instead of `canProxy`, state holds `ref(obj)` or `proxy(obj)`, also in the object passed to `proxy()`. Only Valtio's tests replace `createSnapshot`, and they mock `snapshot` instead.
- `unstable_getInternalStates` is removed. Valtio's utils and tests import the internals from a module that the package doesn't export. Libraries use `isProxyObject`, `unstable_isRef` and plugins instead.
- **Delivery:** two PRs into `v3`, one at a time: p1 plugins, then p2 the internal states.

## Questions for you

These are the decisions that the design needs from you. Each one states the proposed answer.

1. **What a plugin can do.** Proposed: wrap any trap, so that it can observe, change or skip an operation. That covers the three libraries that replace internal functions today ([Today](#who-uses-them)). Alternative: plugins only observe, through `onRead(proxyObject, key)` and `onWrite(proxyObject, key)`. That is simpler and can't break Valtio's bookkeeping, and it is enough for valtio-reactive and valtio-observe. But valtio-plugin's `beforeChange` veto, `transformSet` and `transformGet` would have no replacement.
2. **Which proxies a plugin applies to.** Proposed: the proxies created while it is added, as with `unstable_replaceInternalFunction` today. A plugin has to be added before the state that it should see is created, and the docs say so. Alternative: every proxy, including those created before. See [Alternatives](#alternatives).
3. **`canProxy`.** Proposed: no hook. An app keeps an object from being proxied with `ref()`, and has one proxied that Valtio wouldn't proxy by passing `proxy(obj)`, also in the object that it passes to `proxy()`. A plugin's `set` trap can do either for later writes, but not for the initial values, which are written before plugins start. A library that decides for each value, as valtio-plugin's `canProxy` does, walks the object before calling `proxy()`. Alternative: keep `canProxy` as a plugin entry, `canProxy: (next) => (value) => boolean`, which also applies to the initial values.
4. **`unstable_getInternalStates`.** Proposed: remove it. Valtio's utils and tests import the internals from `src/vanilla/internals.ts`, which isn't in the package's `exports`. Alternatives: keep it, documented as being for Valtio's own utils only; or keep it as it is.
5. **Name:** `unstable_addPlugin`. It stays `unstable_` in v3.
6. **Your remaining preferences**, major and minor.

### Decided

- The [design policy](#design-policy) applies to every step, as in the O(1) subscription design.
- Scope: replace `unstable_replaceInternalFunction` with a pluggable architecture ([#1177](https://github.com/pmndrs/valtio/discussions/1177)), and reconsider `unstable_getInternalStates`. The O(1) subscription design's f1 kept both as they were for this follow-up.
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

| User                                                                                                         | What it uses                                                                                                                                                                                                                                         | Under this proposal                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valtio's utils: `proxyMap` and `proxySet` (through `collection.ts`), `devtools`, `deepClone`, `applyChanges` | `batchAsWrite`, `snapshotBrand`, `getObjectId`, `proxyStateMap`, `refSet`, `snapCache`                                                                                                                                                               | the internal module                                                                                                                                                   |
| Valtio's tests                                                                                               | `createSnapshot`, to count snapshots, in `tests/perf/leafWrite.test.tsx` and `tests/react/subscriptions.test.tsx`; `proxyStateMap`, to count listeners and read parent links; `tests/vanilla/unstable.test.ts`                                       | a mock of `valtio/vanilla` that counts `snapshot()` calls; the internal module                                                                                        |
| valtio-reactive 0.2.0, about 2,000                                                                           | `createHandler`, to wrap `get`; `proxyStateMap.has`                                                                                                                                                                                                  | a `get` trap; `isProxyObject`                                                                                                                                         |
| valtio-kit 0.1.35, about 150                                                                                 | `proxyStateMap.has`; `proxyStateMap.get(p)[0]` and `proxyCache`, to go between a proxy and its object                                                                                                                                                | `isProxyObject`; a plugin, whose factory gets the proxy and whose traps get the object                                                                                |
| valtio-plugin 1.11.4, about 60                                                                               | `newProxy`, to record each proxy; `canProxy`, for each plugin's veto; `createHandler`, to wrap `get`, `set` and `deleteProperty`, with a veto and transforms; `proxyStateMap.get(p)[0]`                                                              | trap factories; for the `canProxy` veto, `ref()` or `proxy()` in a `set` trap for later writes, and nothing for the initial values ([question 3](#questions-for-you)) |
| valtio-observe 1.4.1, about 20                                                                               | `createHandler`, to wrap `get`, `has`, `ownKeys`, `set` and `deleteProperty`; `proxyCache.get(target)`, in the traps that get no receiver; `proxyStateMap.has`, `refSet.has`, and the default `canProxy` to decide what its own copy function copies | trap factories, which get the proxy; `isProxyObject`; `unstable_isRef`; its own copy of the list of types that Valtio skips                                           |

All four need a new release for v3 anyway. valtio-reactive and valtio-observe import `getVersion`, which v3 removed, and pass `true` as `notifyInSync` to `subscribe`, which throws in v3. valtio-kit's `index.js` imports `getVersion` too, and its debug mode patches Valtio's source where v2 calls `notifyUpdate` with an op. valtio-plugin's types import `INTERNAL_Op`, which v3 removed.

### What goes wrong

1. **Internal signatures leak into plugins.** `createHandler` gets five positional callbacks whose meaning is internal, and v3 already changed them: `notifyUpdate` takes keys instead of an op, and a fifth callback lists the indices that a shorter `length` removes. valtio-plugin forwards the four arguments of v2. With it loaded on v3, every `pop()` and every shorter `length` throws `findRemovedIndices is not a function` ([appendix](#a-v2-plugin-on-v3)). The next internal change would break plugins in the same way.
2. **No undo.** A replacement is undone only by replacing again with the function captured before, which also drops each replacement made after it. Valtio's tests undo theirs in reverse order for this reason.
3. **`createSnapshot` covers only the top call.** Nested snapshots use the default directly, as in v2. So it counts `snapshot()` calls, which is how the tests use it, but it isn't a hook into each snapshot that Valtio creates.
4. **`objectIs` has no user** outside Valtio's tests.
5. **`unstable_getInternalStates` exposes mutable state.** Any code can change a registry and break Valtio. Valtio's own utils depend on it, so each internal change shows to every library that reads it. v3 already changed the entries of `proxyStateMap` and added three states.

## Plugins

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

## Removed functions

### `unstable_replaceInternalFunction`

| Function         | Instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createHandler`  | trap factories                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `newProxy`       | trap factories. They run once for each proxy, with the proxy, and can add any trap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `objectIs`       | a `set` trap that returns without calling `next` when it considers the value unchanged. Valtio's own check still runs in `next`, so a plugin can skip more writes, but can't make a write of the same value notify                                                                                                                                                                                                                                                                                                                                                 |
| `canProxy`       | `ref(obj)` stores an object as it is. `proxy(obj)` gives an object that Valtio doesn't proxy, such as an instance of an iterable class, its own proxy before it is assigned, and state stores a proxy as it is. Both work in the object passed to `proxy()` too. A plugin's `set` trap can do either for later writes, but not for the initial values. A library that decides for each value walks the object before calling `proxy()` ([question 3](#questions-for-you)). A library that needs Valtio's list of types, as valtio-observe does, keeps its own copy |
| `createSnapshot` | wrap `snapshot` where you call it. Valtio's tests mock `valtio/vanilla` to count `snapshot()` calls                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### `unstable_getInternalStates`

Proposed ([question 4](#questions-for-you)): removed.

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

## Alternatives

The first two are open as questions 1 and 2, and the rest aren't proposed. Each states the case against it.

- **Every proxy, including those created before** ([question 2](#questions-for-you)). It works in JavaScript: a trap that a shared prototype of the handlers gets later is used by existing proxies, and while there is none, reads cost what they do today ([appendix](#trap-cost)). But a factory can't be called again for each proxy when plugins change, so a trap would take the proxy as an extra argument on every call, unlike a `ProxyHandler` trap. Valtio's own traps would also call into a global chain. That is more code for a case with a workaround: add the plugin before creating the state.
- **Plugins that only observe** ([question 1](#questions-for-you)). Simpler, and it can't break Valtio's bookkeeping, but valtio-plugin's veto and transforms would have no replacement.
- **`unstable_addPlugin` next to `unstable_replaceInternalFunction`.** Two ways to do one thing, and the old one keeps the leak.
- **A `unstable_replaceInternalFunction` that only throws with the fix.** v3 removed `getVersion` and `unstable_enableOp` without one. Importing a removed export fails, and the migration guide names the fix.
- **Plugins for some proxies only, in Valtio.** A proxy can be shared by two such groups, so it needs rules, and valtio-plugin already does it on top.

## Migration

- `unstable_replaceInternalFunction` and, with question 4 as proposed, `unstable_getInternalStates` are no longer exported. Importing either is a TypeScript error and fails when an ES module loads. With `require()`, the function is `undefined`, and calling it throws. Nothing fails silently.
- The migration guide gets a section for each, with the tables in [Removed functions](#removed-functions).
- A plugin added after a proxy was created doesn't apply to it, as in v2.

## Tests

- `tests/vanilla/unstable.test.ts`: the `unstable_replaceInternalFunction` cases become `unstable_addPlugin` cases. They cover a trap that observes, one that changes a value, one that skips a write, a trap that gets no receiver and uses the proxy, the order of two plugins, removal for an existing proxy and for a later one, a factory that reads the initialized proxy, a proxy whose initialization throws and that gets the plugin when a later `proxy()` call initializes it, a nested proxy that an assignment creates, and Valtio's development `get` warning under a plugin's `get`.
- `tests/perf/leafWrite.test.tsx` and `tests/react/subscriptions.test.tsx` count `snapshot()` calls with `vi.mock(import('valtio/vanilla'), ...)`, which also reaches the calls that `valtio/react` makes ([appendix](#counting-snapshots-without-a-hook)).
- With p2, the cases that read the internal states import `valtio/vanilla/internals`: `tests/vanilla/unstable.test.ts`, `key-subscriptions.test.ts`, `parent-links.test.ts`, `tests/utils/subscribeKey.test.ts` and `tests/react/subscriptions.test.tsx`. `tests/vanilla/entrypoints.test.ts` lists the exports of each step.

## Delivery plan

Each step is its own PR into `v3`, reviewed and merged before the next one starts.

| PR  | Scope                                                                                                                       | Needs | Notes                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------- |
| p1  | `unstable_addPlugin`; `unstable_replaceInternalFunction` removed; the tests that count snapshots mock `snapshot`            | —     | Not opened. Waits for questions 1, 2, 3 and 5. Updates the Hacks docs page and the migration guide |
| p2  | `unstable_getInternalStates` removed; the internals move to `src/vanilla/internals.ts`, and the utils and tests import them | —     | Not opened. Waits for [question 4](#questions-for-you)                                             |

## Out of scope

- A stable plugin API, without `unstable_`
- Releases of the libraries in [Who uses them](#who-uses-them) for v3
- A hook into each snapshot that Valtio creates
- Any change to v2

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

The first round gave 11.0, 11.7, 22.9 and 22.8. A `get` trap that the handler's prototype gets after the proxy is created is used for the next read, and deleting it restores the read without a trap.

### Counting snapshots without a hook

`vi.mock(import('valtio/vanilla'), ...)` that wraps `snapshot` counted the calls that `useSnapshot` makes on a write, in a test file on `v3` at 151d71d. `src/react.ts` imports `./vanilla.js`, which resolves to the same module as `valtio/vanilla`. The build test maps both to `dist`, where `dist/react.js` imports `./vanilla.js` too; p1 confirms that run.

### References

- [#1177 — Ideas for v3](https://github.com/pmndrs/valtio/discussions/1177). Its plan lists "Replace `unstable_replaceInternalFunction` with more robust/pluggable solution", and a reply names valtio-plugin as a model for libraries built on a small core.
- [O(1) subscription design](https://github.com/daishikato/valtio/blob/v3-o1-subscription-wip/design/v3-o1-subscription.md), question 7 and the f1 row
- [`docs/api/hacks/internals.mdx`](../docs/api/hacks/internals.mdx)
