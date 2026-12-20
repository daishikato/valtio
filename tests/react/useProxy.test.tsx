import { StrictMode, useLayoutEffect, useRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { proxy } from 'valtio'
import { useProxy } from 'valtio/react/utils'

describe('useProxy', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should read and mutate with the same reference', async () => {
    const state = proxy({ count: 0 })

    const Counter = () => {
      const store = useProxy(state)
      return (
        <>
          <div>count: {store.count}</div>
          {/* eslint-disable-next-line react-hooks/immutability */}
          <button onClick={() => ++store.count}>increment</button>
        </>
      )
    }

    render(
      <StrictMode>
        <Counter />
      </StrictMode>,
    )

    expect(screen.getByText('count: 0')).toBeInTheDocument()

    fireEvent.click(screen.getByText('increment'))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByText('count: 1')).toBeInTheDocument()
  })

  it('should update nested object properties', async () => {
    const state = proxy({
      user: { name: 'Alice', age: 20 },
    })

    const Profile = () => {
      const store = useProxy(state)
      return (
        <>
          <div>
            {store.user.name} ({store.user.age})
          </div>
          {/* eslint-disable-next-line react-hooks/immutability */}
          <button onClick={() => (store.user.name = 'Bob')}>rename</button>
        </>
      )
    }

    render(
      <StrictMode>
        <Profile />
      </StrictMode>,
    )

    expect(screen.getByText('Alice (20)')).toBeInTheDocument()

    fireEvent.click(screen.getByText('rename'))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByText('Bob (20)')).toBeInTheDocument()
  })

  it('should replace nested objects', async () => {
    const state = proxy({ nested: { value: 1 } })
    const nested = state.nested

    const Component = () => {
      const store = useProxy(state)
      return (
        <>
          <div>value: {store.nested.value}</div>
          <button
            onClick={() => {
              store.nested = { value: 2 }
            }}
          >
            replace
          </button>
        </>
      )
    }

    render(<Component />)
    expect(screen.getByText('value: 1')).toBeInTheDocument()

    fireEvent.click(screen.getByText('replace'))
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(state.nested).not.toBe(nested)
    expect(screen.getByText('value: 2')).toBeInTheDocument()
  })

  it('should preserve a different set receiver', () => {
    const state = proxy({ nested: { value: 1 } })
    let store: typeof state | undefined

    const Component = () => {
      store = useProxy(state)
      return null
    }

    render(<Component />)
    const derived = Object.create(store as typeof state) as typeof state
    derived.nested = { value: 2 }

    expect(Object.prototype.hasOwnProperty.call(derived, 'nested')).toBe(true)
    expect(derived.nested.value).toBe(2)
    expect(state.nested.value).toBe(1)
  })

  it('should handle multiple mutations in one handler', async () => {
    const state = proxy({ firstName: 'John', lastName: 'Doe' })

    const Form = () => {
      const store = useProxy(state)
      return (
        <>
          <div>
            {store.firstName} {store.lastName}
          </div>
          <button
            onClick={() => {
              // eslint-disable-next-line react-hooks/immutability
              store.firstName = 'Jane'
              store.lastName = 'Smith'
            }}
          >
            update
          </button>
        </>
      )
    }

    render(
      <StrictMode>
        <Form />
      </StrictMode>,
    )

    expect(screen.getByText('John Doe')).toBeInTheDocument()

    fireEvent.click(screen.getByText('update'))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByText('Jane Smith')).toBeInTheDocument()
  })

  it('should update a counter in StrictMode', async () => {
    const state = proxy({ count: 0 })

    const Counter = () => {
      const store = useProxy(state)
      return (
        <>
          <div>count: {store.count}</div>
          {/* eslint-disable-next-line react-hooks/immutability */}
          <button onClick={() => ++store.count}>increment</button>
        </>
      )
    }

    render(
      <StrictMode>
        <Counter />
      </StrictMode>,
    )

    expect(screen.getByText('count: 0')).toBeInTheDocument()

    fireEvent.click(screen.getByText('increment'))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByText('count: 1')).toBeInTheDocument()
  })

  it('should not re-render a component that reads no key', async () => {
    const state = proxy({ count: 0 })
    let writerCalls = 0

    const Writer = () => {
      const store = useProxy(state)
      writerCalls++
      return <button onClick={() => ++store.count}>increment</button>
    }

    render(<Writer />)
    fireEvent.click(screen.getByText('increment'))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(state.count).toBe(1)
    expect(writerCalls).toBe(1)
  })

  it('should re-render for the keys read during render', async () => {
    const state = proxy<Record<string, string>>({ a: 'a' })

    const Keys = () => {
      const store = useProxy(state)
      return <div>keys: {Object.keys(store).join(',')}</div>
    }

    render(<Keys />)
    expect(screen.getByText('keys: a')).toBeInTheDocument()

    await act(async () => {
      state.b = 'b'
    })
    expect(screen.getByText('keys: a,b')).toBeInTheDocument()

    await act(async () => {
      delete state.a
    })
    expect(screen.getByText('keys: b')).toBeInTheDocument()
  })

  it('should re-render for the in operator read during render', async () => {
    const state = proxy<Record<string, string>>({ a: 'a' })

    const Has = () => {
      const store = useProxy(state)
      return <div>has b: {String('b' in store)}</div>
    }

    render(<Has />)
    expect(screen.getByText('has b: false')).toBeInTheDocument()

    await act(async () => {
      state.b = 'b'
    })
    expect(screen.getByText('has b: true')).toBeInTheDocument()

    await act(async () => {
      delete state.b
    })
    expect(screen.getByText('has b: false')).toBeInTheDocument()
  })

  it('should re-render for an own key checked during render', async () => {
    const state = proxy<Record<string, string>>({ a: 'a' })

    const Own = () => {
      const store = useProxy(state)
      return <div>own b: {String(Object.hasOwn(store, 'b'))}</div>
    }

    render(<Own />)
    expect(screen.getByText('own b: false')).toBeInTheDocument()

    await act(async () => {
      state.b = 'b'
    })
    expect(screen.getByText('own b: true')).toBeInTheDocument()
  })

  it('should read the proxy in the layout effects of the children', () => {
    const state = proxy<{ count: number; b?: string }>({ count: 0 })
    const renderFn = vi.fn()
    const reads: unknown[] = []

    const Child = ({ store }: { store: typeof state }) => {
      const ran = useRef(false)
      useLayoutEffect(() => {
        if (ran.current) {
          return
        }
        ran.current = true
        store.count++
        store.b = 'b'
        reads.push('b' in store, Object.keys(store).includes('b'), store.b)
      }, [store])
      return null
    }

    const Parent = () => {
      const store = useProxy(state)
      renderFn()
      return (
        <>
          <Child store={store} />
          <Child store={store} />
        </>
      )
    }

    render(<Parent />)
    expect(state.count).toBe(2)
    expect(reads).toEqual([true, true, 'b', true, true, 'b'])
    expect(renderFn).toBeCalledTimes(1)
  })

  it('should read the keys of a sealed object during render', () => {
    const state = proxy(Object.seal({ a: 1 }))

    const Keys = () => {
      const store = useProxy(state)
      return <div>keys: {Object.keys(store).join(',')}</div>
    }

    render(<Keys />)
    expect(screen.getByText('keys: a')).toBeInTheDocument()
  })
})
