export const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  { attempts = 3, baseDelayMs = 1000, shouldRetry = () => true }: {
    attempts?: number; baseDelayMs?: number; shouldRetry?: (error: unknown) => boolean
  } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn()
    } catch (error) {
      if (attempt >= attempts || !shouldRetry(error)) throw error
      await sleep(baseDelayMs * 2 ** (attempt - 1))
    }
  }
}
