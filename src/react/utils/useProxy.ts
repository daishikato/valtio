import { useInsertionEffect } from 'react'
import { useSnapshot } from '../../react.js'

/**
 * Returns an object that reads from `useSnapshot` during render, and from the
 * proxy after, such as in effects and callbacks, which can write to it. The
 * object is new on each render, and the objects under it stay the same until
 * they change. It might not work with React Compiler.
 *
 * A child that renders again on its own reads the proxy untracked, so call
 * `useSnapshot` or `useProxy` in the child. The object switches to the proxy in
 * an insertion effect, so the insertion effects of the children read the
 * snapshot.
 *
 * @example
 * export const store = proxy(initialState)
 * export const useStore = () => useProxy(store)
 * // in the component file:
 * function Cmp() {
 *   const store = useStore()
 *   return <button onClick={() => {store.count++}}>{store.count}</button>
 * }
 *
 */
export function useProxy<T extends object>(proxy: T): T {
  // eslint-disable-next-line prefer-rest-params
  if (arguments[1] !== undefined) {
    throw new Error(
      'useProxy() no longer accepts an options argument. Updates are synchronous.',
    )
  }
  const tracked = useSnapshot(proxy) as T

  // A variable per render, not a ref, so that the object of a committed render
  // reads from the proxy even while a later render runs.
  let isRendering = true
  // Before the layout effects of the children, so that they read the proxy
  // eslint-disable-next-line react-hooks/immutability
  useInsertionEffect(() => {
    // eslint-disable-next-line react-hooks/immutability
    isRendering = false
  })

  return new Proxy(proxy, {
    get(target, key) {
      return isRendering ? tracked[key as keyof T] : target[key as keyof T]
    },
    // tracked records the read; the target answers, as a sealed one requires
    has(target, key) {
      if (isRendering) {
        Reflect.has(tracked, key)
      }
      return Reflect.has(target, key)
    },
    ownKeys(target) {
      if (isRendering) {
        Reflect.ownKeys(tracked)
      }
      return Reflect.ownKeys(target)
    },
    getOwnPropertyDescriptor(target, key) {
      if (isRendering) {
        Reflect.getOwnPropertyDescriptor(tracked, key)
      }
      return Reflect.getOwnPropertyDescriptor(target, key)
    },
  })
}
