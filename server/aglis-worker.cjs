const { fetchSnapshot, fetchCriteriaSnapshot } = require('./aglis-sync.cjs');
const { close } = require('./aglis-readonly.cjs');

process.on('message', async ({ action }) => {
  try {
    const fetcher = action === 'criteria' ? fetchCriteriaSnapshot : fetchSnapshot;
    const snapshot = await fetcher({
      includeCriteria: false,
      onProgress: (event) => process.send?.({ type: 'progress', event }),
    });
    process.send?.({ type: 'success', snapshot });
  } catch (error) {
    process.send?.({ type: 'error', message: error?.message || 'AGLiS worker gagal.' });
  } finally {
    await close().catch(() => {});
    // Worker stays alive to handle the next sync request without re-forking.
  }
});
