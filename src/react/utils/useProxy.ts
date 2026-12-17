import { useLayoutEffect } from 'react'
import { useSnapshot } from '../../react.js'

/**
 * Returns an object that reads from `useSnapshot` during render, and from the
 * proxy elsewhere, such as in callbacks, which can write to it. The object is
 * new on each render, and the objects under it stay the same until they
 * change. It might not work with React Compiler.
 *
 * It reads from `useSnapshot` until the layout effect of the component runs,
 * so a child that renders again on its own later reads the proxy untracked,
 * and should call `useSnapshot` or `useProxy` itself. A method of a
 * `proxyMap` or a `proxySet` writes only when called on the collection
 * itself, not on this object.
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
  // eslint-disable-next-line react-hooks/immutability
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/immutability, react-hooks/exhaustive-deps
    isRendering = false
  })

  // The target answers all but get, as the Proxy invariants require.
  return new Proxy(proxy, {
    get(target, key) {
      return isRendering ? tracked[key as keyof T] : target[key as keyof T]
    },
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
