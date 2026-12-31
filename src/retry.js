// Deadlock (40P01) and serialization (40001) abort the whole statement, so repeating it cannot post twice.
export async function withRetry(work, attempts = 3, wait = ms => new Promise(done => setTimeout(done, ms))) {
  for (let attempt = 1; ; attempt++) {
    const result = await work();
    if (!['40P01', '40001'].includes(result.error?.code) || attempt >= attempts) return result;
    await wait(100 * attempt);
  }
}
