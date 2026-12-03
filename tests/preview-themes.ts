import assert from './helpers/assert';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve('dist/Folio-Profile-Studio.html')).href);
    assert.deepEqual(
      await page
        .locator('#theme optgroup')
        .evaluateAll((nodes) => nodes.map((n) => (n as HTMLOptGroupElement).label)),
      ['F-List site schemes', 'Carrion site scheme', 'Horizon appearances', 'Folio appearances'],
    );
    assert.equal(await page.inputValue('#outputTarget'), 'flist');
    const original = await page.inputValue('#source');
    await page.selectOption('#outputTarget', 'carrion');
    assert.equal(await page.inputValue('#source'), original);
    await page.fill(
      '#source',
      [
        '### Pilot',
        '',
        ':::Dossier',
        ':::Inner',
        '{color:teal}**Nested**{/color}',
        ':::',
        ':::',
        '',
        '| Name | Rank |',
        '| --- | --- |',
        '| Ada | Major |',
        '',
        '<mark title="note" bogus="1">Ready</mark> <input>',
        '',
        '`<iframe>`',
        '',
        '{icon:Ada}',
      ].join('\n'),
    );
    const frame = page.frameLocator('#preview iframe');
    assert.equal(await frame.locator('h3').textContent(), 'Pilot');
    assert.equal(await frame.locator('details details strong').textContent(), 'Nested');
    const cardBackground = await page
      .locator('#previewPage')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(cardBackground, 'rgb(26, 26, 26)');
    assert.equal(
      await frame.locator('html').evaluate((el) => getComputedStyle(el).backgroundColor),
      cardBackground,
    );
    const outer = frame.locator('details').first(),
      inner = frame.locator('details details');
    await outer.locator(':scope > summary').click();
    assert.ok(await inner.isVisible());
    assert.equal(await inner.locator('strong').isVisible(), false);
    await inner.locator('summary').click();
    assert.ok(await inner.locator('strong').isVisible());
    assert.equal(
      await inner.locator('summary').evaluate((el) => getComputedStyle(el).color),
      'rgb(96, 165, 250)',
    );
    assert.equal(await frame.locator('td').first().textContent(), 'Ada');
    assert.equal(await frame.locator('mark').getAttribute('title'), 'note');
    assert.equal(await frame.locator('mark').getAttribute('bogus'), null);
    assert.equal(await frame.locator('input').count(), 0);
    assert.equal(await frame.locator('code').textContent(), '<iframe>');
    assert.equal(await page.locator('#warningList li').count(), 3);
    await page.click('#warningCount');
    await page.uncheck('#showCarrionWarnings');
    assert.equal(await page.locator('#warningList li').count(), 0);
    await page.check('#showFlistWarnings');
    await page.check('#showCarrionWarnings');
    await page.click('#warningCount');
    assert.ok(await page.isDisabled('#bbMode'));
    await page.selectOption('#outputTarget', 'flist');
    await page.click('#bbMode');
    await page.fill(
      '#source',
      '[heading]Pilot[/heading][collapse=More][b]Hello[/b][/collapse][eicon]wave[/eicon]',
    );
    await page.selectOption('#outputTarget', 'carrion');
    assert.ok(await page.isDisabled('#bbMode'));
    assert.equal(await page.locator('#mixedMode').getAttribute('aria-pressed'), 'true');
    assert.equal(await frame.locator('h2').textContent(), 'Pilot');
    assert.equal(await frame.locator('summary').textContent(), 'More');
    const exported = page.waitForEvent('download');
    await page.click('#downloadCode');
    const profile = await exported;
    assert.ok(profile.suggestedFilename().endsWith('.carrion.html'));
    const stream = await profile.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk);
    assert.ok(Buffer.concat(chunks).toString().includes('<h2>Pilot</h2>'));
    await page.reload();
    assert.equal(await page.inputValue('#outputTarget'), 'carrion');
    assert.ok(await page.isChecked('#showFlistWarnings'));
    await page.selectOption('#outputTarget', 'flist');
    assert.equal(await page.locator('#preview iframe').count(), 0);
    const colors = [];
    for (const theme of ['folio-midnight', 'folio-parchment', 'folio-classified']) {
      await page.selectOption('#theme', theme);
      colors.push(
        await page.locator('#previewPage').evaluate((n) => getComputedStyle(n).backgroundColor),
      );
      const download = page.waitForEvent('download');
      await page.click('#previewCssMenu summary');
      await page.click('#downloadPreviewCss');
      assert.equal((await download).suggestedFilename(), theme + '.css');
    }
    assert.notEqual(colors[0], colors[1]);
    const sidebar = await page
      .locator('.sidebar')
      .evaluate((n) => getComputedStyle(n).backgroundColor);
    await page.setInputFiles('#previewCssFile', {
      name: 'my-theme.css',
      mimeType: 'text/css',
      buffer: Buffer.from(
        '.previewpage {background:rgb(10,20,30)} .sidebar {background:red!important} @media(min-width:1px){.description {letter-spacing:2px}}',
      ),
    });
    await page.waitForFunction(
      () => document.querySelector<HTMLSelectElement>('#theme')!.value === 'custom-css',
    );
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector<HTMLElement>('#previewPage')!).backgroundColor ===
        'rgb(10, 20, 30)',
    );
    assert.equal(
      await page.locator('.sidebar').evaluate((n) => getComputedStyle(n).backgroundColor),
      sidebar,
    );
    assert.equal(
      await page.locator('#preview .bbcode').evaluate((n) => getComputedStyle(n).letterSpacing),
      '2px',
    );
    await page.reload();
    assert.equal(await page.locator('#theme').inputValue(), 'custom-css');
    assert.equal(await page.locator('#previewCssStatus').textContent(), 'my-theme.css');
    const png = await page.evaluate(async () => {
      const screenshot = globalThis.FolioScreenshot;
      const blob = await screenshot.capture(document.querySelector<HTMLElement>('#previewPage')!);
      return { size: blob.size, type: blob.type };
    });
    assert.equal(png.type, 'image/png');
    assert.ok(png.size > 1000);
    const html = await page.evaluate(() =>
      globalThis.FolioScreenshot.html(document.querySelector<HTMLElement>('#previewPage')!, 'Test'),
    );
    assert.ok(html.includes('rgb(10, 20, 30)'));
    await page.click('#previewCssMenu summary');
    await page.click('#clearPreviewCss');
    assert.equal(await page.locator('#theme').inputValue(), 'folio-midnight');
    assert.deepEqual(errors, []);
    console.log(
      'Preview theme groups, examples, custom CSS scoping, persistence, PNG/HTML export and clearing passed',
    );
  } finally {
    await browser.close();
  }
})().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
