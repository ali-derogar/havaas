// Read the authoritative start snapshot rendered by the application.
export const trialMs = page => page.locator('.play-panel').evaluate(node=>Number(node.dataset.intervalMs));
export const waitForPlay = page => page.locator('.play-panel[data-phase="playing"]').waitFor();
