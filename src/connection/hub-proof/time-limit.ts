/** The result of `work`, or `late` when it takes longer: whatever `work` does after that is ignored. */
export async function withTimeLimit<T>(limitMs: number, late: T, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<T>((resolve) => {
    timer = setTimeout(() => { resolve(late) }, limitMs)
  })
  try {
    return await Promise.race([work(), limit])
  } finally {
    clearTimeout(timer)
  }
}
