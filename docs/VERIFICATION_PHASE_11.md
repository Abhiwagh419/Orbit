# Phase 11 verification

Passed: Node test suite, `node --check` on `src/`. Messaging and activation tests use a stand-in DOM, not a browser.
Reviewed by reading and source comparison: the 026 rollback restores the 025 `leave_days` and 024 `guard_ledger` bodies and contains no ledger writes. Roll back 026 before 025.
Failed: `npm run build` (`vite: not found`); the earlier `npm ci` also failed.
Not tested: all SQL, including approval blocking and the one-active-policy constraint; browser workflows.
