import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const appOrigin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173').origin;

async function rejectExternalRequests(context: BrowserContext): Promise<string[]> {
  const externalRequests: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== appOrigin) {
      externalRequests.push(url.href);
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  return externalRequests;
}

async function trackCspViolations(page: Page): Promise<string[]> {
  const violations: string[] = [];
  await page.exposeFunction('reportCspViolation', (directive: string, blockedUri: string) => {
    // Playwright's protocol-injected locator scripts exercise eval and are correctly blocked by the app CSP.
    if (blockedUri !== 'eval') violations.push(`${directive}: ${blockedUri}`);
  });
  await page.addInitScript(`document.addEventListener('securitypolicyviolation', (event) => {
    window.reportCspViolation(event.violatedDirective, event.blockedURI);
  });`);
  return violations;
}

async function completeOnboarding(page: Page): Promise<void> {
  await expect(page.getByRole('dialog', { name: 'Set up a local profile' })).toBeVisible();
  await expect(page.getByText('There is no account or password')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.getByLabel('Display name').fill('Local planner');
  await page.getByRole('button', { name: 'Enter local workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome back, Local planner' })).toBeVisible();
}

async function completeTour(page: Page, name: 'Project library tour' | 'Editor tour'): Promise<void> {
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  while (await dialog.getByRole('button', { name: 'Next' }).isVisible().catch(() => false)) {
    await dialog.getByRole('button', { name: 'Next' }).click();
  }
  await dialog.getByRole('button', { name: 'Finish' }).click();
  await expect(dialog).not.toBeVisible();
}

async function primaryModifier(page: Page): Promise<'Meta' | 'Control'> {
  return page.evaluate(() => /Mac|iPhone|iPad|iPod/i.test(navigator.platform) ? 'Meta' : 'Control');
}

test('creates, edits, persists, previews, and exposes portable backup controls', async ({ context, page }) => {
  const externalRequests = await rejectExternalRequests(context);
  const cspViolations = await trackCspViolations(page);
  await page.goto('/');
  await completeOnboarding(page);
  await completeTour(page, 'Project library tour');

  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('Untitled plan');
  await completeTour(page, 'Editor tour');

  await page.getByRole('button', { name: /^Wall$/ }).click();
  const editor = page.getByRole('application', { name: '2D floor plan editor' });
  const bounds = await editor.boundingBox();
  expect(bounds).not.toBeNull();
  await editor.click({ position: { x: 180, y: 180 } });
  await editor.click({ position: { x: 380, y: 180 } });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Wall 1' })).toBeVisible();

  await page.getByRole('button', { name: 'Save now' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await expect(page.getByRole('button', { name: 'Open Untitled plan' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Open Untitled plan' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Project library tour' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export backup' })).toBeVisible();
  await page.getByRole('button', { name: 'Show tour' }).click();
  await expect(page.getByRole('dialog', { name: 'Project library tour' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Project library tour' }).getByRole('button', { name: 'Skip tour' }).click();
  await page.getByRole('button', { name: 'Open Untitled plan' }).click();
  await expect(page.getByRole('dialog', { name: 'Editor tour' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tour', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Editor tour' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Editor tour' }).getByRole('button', { name: 'Skip tour' }).click();
  await expect(page.getByRole('button', { name: 'Wall 1' })).toBeVisible();

  await page.getByRole('button', { name: '3D' }).click();
  await expect(page.getByRole('region', { name: 'Interactive 3D floor plan preview' })).toBeVisible();
  await expect(page.getByText('Preview mode—return to 2D to edit.')).toBeVisible();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Export plan' })).toBeVisible();
  await expect(page.getByLabel('Editable project backup')).toBeChecked();
  await expect(page.getByLabel('Clean SVG')).toBeVisible();
  await expect(page.getByLabel('PNG image')).toBeVisible();
  expect(externalRequests).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('onboarding and project library expose a semantic local-only workflow', async ({ context, page }) => {
  const externalRequests = await rejectExternalRequests(context);
  const cspViolations = await trackCspViolations(page);
  await page.goto('/');

  const dialog = page.getByRole('dialog', { name: 'Set up a local profile' });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('Set up a local profile');
  await expect(page.getByRole('radio', { name: /Metric/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /Imperial/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Enter local workspace' }).click();
  await completeTour(page, 'Project library tour');

  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Projects' })).toBeVisible();
  await expect(page.getByLabel('Local storage notice')).toContainText('No cloud, account, or telemetry');
  expect(externalRequests).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('command palette and editable shortcuts stay discoverable and local', async ({ context, page }) => {
  const externalRequests = await rejectExternalRequests(context);
  const cspViolations = await trackCspViolations(page);
  await page.goto('/');
  await completeOnboarding(page);
  await completeTour(page, 'Project library tour');
  await page.getByRole('button', { name: 'New project' }).click();
  await completeTour(page, 'Editor tour');

  const primary = await primaryModifier(page);
  const projectName = page.getByLabel('Project name');
  await projectName.focus();
  await page.keyboard.press(`${primary}+K`);
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('combobox', { name: 'Search commands' }).fill('tool.wall');
  await palette.getByRole('option', { name: /Wall/ }).click();
  await expect(page.getByRole('button', { name: /^Wall$/ })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Shortcuts' }).click();
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  const wallRow = shortcuts.getByText('tool.wall', { exact: false }).locator('..').locator('..');
  await wallRow.getByRole('button', { name: 'Remove W from Wall' }).click();
  await wallRow.getByRole('button', { name: 'Add' }).click();
  await wallRow.getByRole('button', { name: 'Press shortcut…' }).press('g');
  await expect(wallRow.getByText('G', { exact: true })).toBeVisible();
  await shortcuts.getByRole('button', { name: 'Save shortcuts' }).click();
  await expect(shortcuts).not.toBeVisible();

  await page.getByRole('button', { name: 'Select' }).click();
  await page.keyboard.press('g');
  await expect(page.getByRole('button', { name: /^Wall$/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save now' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Open Untitled plan' }).click();
  await page.keyboard.press('v');
  await page.keyboard.press('w');
  await expect(page.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('g');
  await expect(page.getByRole('button', { name: /^Wall$/ })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Commands' }).click();
  await expect(page.getByRole('menu')).toContainText('Keyboard shortcuts');
  expect(externalRequests).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('rectangle room is discoverable and commits one measured four-wall edit', async ({ context, page }) => {
  const externalRequests = await rejectExternalRequests(context);
  const cspViolations = await trackCspViolations(page);
  await page.goto('/');
  await completeOnboarding(page);
  await completeTour(page, 'Project library tour');
  await page.getByRole('button', { name: 'New project' }).click();
  await completeTour(page, 'Editor tour');

  const tools = page.getByRole('navigation', { name: 'Drawing tools' });
  const wallTool = tools.getByRole('button', { name: /^Wall$/ });
  const rectangleRoomTool = tools.getByRole('button', { name: 'Rectangle room' });
  await expect(wallTool).toBeVisible();
  await expect(rectangleRoomTool).toBeVisible();
  const toolLabels = await tools.getByRole('button').allTextContents();
  expect(toolLabels.findIndex((label) => label.includes('Rectangle room'))).toBe(toolLabels.findIndex((label) => label.endsWith('Wall')) + 1);

  await page.getByRole('button', { name: 'Commands' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem', { name: /Rectangle room/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Lock Ground floor' }).click();
  await expect(rectangleRoomTool).toBeDisabled();
  await page.getByRole('button', { name: 'Unlock Ground floor' }).click();
  await expect(rectangleRoomTool).toBeEnabled();

  const primary = await primaryModifier(page);
  await page.keyboard.press(`${primary}+K`);
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox', { name: 'Search commands' }).fill('tool.rectangle-room');
  await palette.getByRole('option', { name: /Rectangle room/ }).click();
  await expect(rectangleRoomTool).toHaveAttribute('aria-pressed', 'true');

  const editor = page.getByRole('application', { name: '2D floor plan editor' });
  const bounds = await editor.boundingBox();
  expect(bounds).not.toBeNull();
  const first = { x: bounds!.x + 300, y: bounds!.y + 220 };
  const opposite = { x: first.x + 200, y: first.y + 150 };
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(opposite.x, opposite.y, { steps: 4 });
  await expect(editor.locator('.rectangle-room-preview line')).toHaveCount(4);
  const previewStatus = page.getByRole('status').filter({ hasText: 'Rectangle room preview' });
  await expect(previewStatus).toContainText('Width');
  await expect(previewStatus).toContainText('Height');
  await expect(previewStatus).toContainText('Centerline area');
  await expect(previewStatus).toContainText('m²');
  await expect(previewStatus).toContainText('Preview only; no room entity is persisted');

  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(tools.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(0);

  await rectangleRoomTool.click();
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(opposite.x, opposite.y, { steps: 4 });
  await page.mouse.up();
  for (let index = 1; index <= 4; index += 1) await expect(page.getByRole('button', { name: `Wall ${index}` })).toHaveAttribute('aria-pressed', 'true');
  await expect(rectangleRoomTool).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press(`${primary}+z`);
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(0);
  await page.keyboard.press(`${primary}+Shift+z`);
  for (let index = 1; index <= 4; index += 1) await expect(page.getByRole('button', { name: `Wall ${index}` })).toBeVisible();

  expect(externalRequests).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('typed wall length and rectangle diagonal share exact drawing input and angle lock', async ({ context, page }) => {
  const externalRequests = await rejectExternalRequests(context);
  const cspViolations = await trackCspViolations(page);
  await page.goto('/');
  await completeOnboarding(page);
  await completeTour(page, 'Project library tour');
  await page.getByRole('button', { name: 'New project' }).click();
  await completeTour(page, 'Editor tour');

  const tools = page.getByRole('navigation', { name: 'Drawing tools' });
  const editor = page.getByRole('application', { name: '2D floor plan editor' });
  const bounds = await editor.boundingBox();
  expect(bounds).not.toBeNull();
  const anchor = { x: bounds!.x + 260, y: bounds!.y + 210 };

  await tools.getByRole('button', { name: /^Wall$/ }).click();
  await page.mouse.click(anchor.x, anchor.y);
  await page.mouse.move(anchor.x + 150, anchor.y + 100);
  await page.keyboard.type('2');
  const wallLength = page.getByRole('textbox', { name: 'Wall length' });
  await expect(wallLength).toBeVisible();
  await expect(wallLength).toBeFocused();
  await wallLength.fill('2.5 m');
  await expect(page.locator('#drawing-input-status')).toContainText('Parsed length 2.5 m');
  await wallLength.press('Tab');
  await expect(wallLength).toBeFocused();
  await expect(page.locator('#drawing-input-status')).toContainText('Angle locked at');
  await page.mouse.move(anchor.x + 220, anchor.y);
  await wallLength.press('Enter');
  await expect(page.getByRole('button', { name: 'Wall 1' })).toBeVisible();
  await expect(wallLength).not.toBeVisible();

  await page.keyboard.type('1');
  const invalidLength = page.getByRole('textbox', { name: 'Wall length' });
  await invalidLength.fill('1e3');
  await expect(invalidLength).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert')).toContainText('supported length');
  await invalidLength.press('Enter');
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(1);
  await invalidLength.press('Escape');
  await expect(tools.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo' }).first().click();
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(1);

  await tools.getByRole('button', { name: 'Rectangle room' }).click();
  const rectangleAnchor = { x: anchor.x + 40, y: anchor.y + 40 };
  await page.mouse.move(rectangleAnchor.x, rectangleAnchor.y);
  await page.mouse.down();
  await page.mouse.move(rectangleAnchor.x + 150, rectangleAnchor.y + 200, { steps: 3 });
  await page.keyboard.type('5');
  const rectangleDiagonal = page.getByRole('textbox', { name: 'Rectangle diagonal' });
  await expect(rectangleDiagonal).toBeVisible();
  await expect(rectangleDiagonal).toBeFocused();
  await expect(page.locator('#drawing-input-status')).toContainText('Parsed length 5 m');
  await rectangleDiagonal.press('Tab');
  await expect(rectangleDiagonal).toBeFocused();
  await expect(page.locator('#drawing-input-status')).toContainText('Angle locked at 53.1°');
  await page.mouse.move(rectangleAnchor.x + 250, rectangleAnchor.y + 20, { steps: 3 });
  await expect(page.getByRole('status').filter({ hasText: 'Rectangle room preview' })).toContainText('Diagonal 5 m · Width 3 m · Height 4 m');
  await rectangleDiagonal.press('Enter');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(5);
  await expect(tools.getByRole('button', { name: 'Rectangle room' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo' }).first().click();
  await expect(page.getByRole('button', { name: /^Wall \d+$/ })).toHaveCount(5);

  expect(externalRequests).toEqual([]);
  expect(cspViolations).toEqual([]);
});
