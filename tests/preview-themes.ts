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
        '{user:Ada}',
      ].join('\n'),
    );
    const frame = page.frameLocator('#preview iframe');
    assert.equal(await frame.locator('h3').textContent(), 'Pilot');
    const mounted = await page.locator('#preview iframe').elementHandle();
    const beforeEdit = await page.inputValue('#source');
    await page.fill('#source', beforeEdit.replace('### Pilot', '### Updated pilot'));
    assert.equal(await frame.locator('h3').textContent(), 'Updated pilot');
    assert.ok(await mounted!.evaluate((el) => el === document.querySelector('#preview iframe')));
    assert.ok(
      await mounted!.evaluate((el) =>
        (el as HTMLIFrameElement).previewDocument!().includes('Updated pilot'),
      ),
    );
    await page.fill('#source', beforeEdit);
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
    assert.equal(await page.locator('#warningList li').count(), 2);
    await page.click('#warningCount');
    await page.uncheck('#showCarrionWarnings');
    assert.equal(await page.locator('#warningList li').count(), 0);
    await page.check('#showFlistWarnings');
    await page.check('#showCarrionWarnings');
    await page.click('#warningCount');
    assert.equal(await page.locator('#bbMode').textContent(), 'HTML');
    await page.selectOption('#outputTarget', 'flist');
    await page.click('#bbMode');
    await page.fill(
      '#source',
      '[heading]Pilot[/heading][collapse=More][b]Hello[/b][/collapse][eicon]wave[/eicon]',
    );
    await page.selectOption('#outputTarget', 'carrion');
    assert.equal(await page.locator('#bbMode').textContent(), 'HTML');
    assert.equal(await page.locator('#mixedMode').getAttribute('aria-pressed'), 'true');
    assert.equal(await frame.locator('h2').textContent(), 'Pilot');
    assert.equal(await frame.locator('summary').textContent(), 'More');
    await page.click('#bbMode');
    assert.ok((await page.inputValue('#source')).includes('<h2>Pilot</h2>'));
    await page.fill('#source', '<h2>HTML edit</h2><p>**Literal**</p>');
    assert.equal(await frame.locator('p').textContent(), '**Literal**');
    await page.fill('#source', '<h2 title="two > one">HTML edit</h2>\n<!-- note -->');
    const layer = page.locator('#sourceHighlight');
    assert.equal(await layer.locator('.syntax-html-attribute').textContent(), 'title');
    assert.equal(await layer.locator('.syntax-html-value').textContent(), '"two > one"');
    assert.equal(await layer.locator('.syntax-literal').textContent(), '<!-- note -->');
    assert.equal(
      (await layer.textContent())?.slice(0, -1),
      '<h2 title="two > one">HTML edit</h2>\n<!-- note -->',
    );
    await page.fill('#source', '<h2>HTML edit</h2><p>**Literal**</p>');
    await page.waitForFunction(() => {
      const data = JSON.parse(localStorage.getItem('folio-f-list-studio-v1') ?? '{}');
      return data.drafts
        ?.find((draft: { id: string }) => draft.id === data.active)
        ?.content.includes('HTML edit');
    });
    await page.reload();
    assert.equal(await page.locator('#bbMode').getAttribute('aria-pressed'), 'true');
    await page.selectOption('#outputTarget', 'flist');
    assert.equal(await page.locator('#mixedMode').getAttribute('aria-pressed'), 'true');
    assert.ok((await page.inputValue('#source')).startsWith('## HTML edit'));
    assert.equal(await page.locator('#bbMode').textContent(), 'BBCode');
    assert.equal(await page.locator('#modeHint').count(), 0);
    await page.selectOption('#outputTarget', 'carrion');
    await page.evaluate(async () => {
      await FolioLocalImages.ready;
      const mappings = new Map([
        ['11', { kind: 'url', url: 'https://example.com/image.png?a=1&b=2', alias: '' }],
        ['12', { kind: 'file', url: 'data:image/png;base64,AAAA', alias: '' }],
        ['13', { kind: 'url', url: 'http://example.com/image.png', alias: '' }],
      ]);
      FolioLocalImages.get = (id) => mappings.get(id);
      FolioLocalImages.findHttpsId = (url) =>
        [...mappings].find(([, image]) => image.kind === 'url' && image.url === url)?.[0];
    });
    await page.fill(
      '#source',
      '## Pilot\n\n{eicon:Wave Hello} {icon|Another Casualty} {color:red|Red sample} {image:11|Portrait} {img:12|Local} {img:13|HTTP} {img:14|Missing} {user:Example}',
    );
    assert.equal(
      await frame.locator('img[alt="Wave Hello"]').getAttribute('src'),
      'https://static.f-list.net/images/eicon/wave%20hello.gif',
    );
    assert.equal(
      await frame.locator('img[alt="Portrait"]').getAttribute('src'),
      'https://example.com/image.png?a=1&b=2',
    );
    assert.equal(await frame.locator('img').count(), 3);
    const avatar = frame.locator('a[href="https://www.f-list.net/c/another%20casualty/"] img');
    assert.equal(
      await avatar.getAttribute('src'),
      'https://static.f-list.net/images/avatar/another%20casualty.png',
    );
    for (const icon of [avatar, frame.locator('img[alt="Wave Hello"]')]) {
      assert.equal(await icon.getAttribute('width'), '50');
      assert.equal(await icon.getAttribute('height'), '50');
    }
    assert.equal(
      await frame.getByText('Red sample').evaluate((el) => getComputedStyle(el).color),
      'rgb(255, 68, 68)',
    );
    assert.equal(await page.locator('#warningList li').count(), 4);
    assert.ok(
      (await page.locator('#warningList').textContent())!.includes('mapped to a local file'),
    );
    const imageDraft = await page.inputValue('#source');
    const warnings = page.locator('#warningList li');
    await page.fill(
      '#source',
      [
        '![Allowed](https://i.imgur.com/image.png)',
        '![Lookalike](https://imgur.com.example.org/image.png)',
        '![Reference][pic]',
        '',
        '[pic]: https://unlisted.example/image.png',
        '{img:https://another.example/image.png}',
        '<img src="https://html.example/image.png">',
        '`![Example](https://literal.example/image.png)`',
      ].join('\n'),
    );
    const hostWarnings = warnings.filter({ hasText: 'supported image-host list' });
    assert.equal(await hostWarnings.count(), 4);
    await page.click('#bbMode');
    assert.equal(await hostWarnings.count(), 4);
    await page.click('#mixedMode');
    await page.fill('#source', imageDraft);
    assert.ok((await hostWarnings.textContent())?.includes('example.com'));
    const exported = page.waitForEvent('download');
    await page.click('#downloadCode');
    const profile = await exported;
    assert.ok(profile.suggestedFilename().endsWith('.carrion.html'));
    const stream = await profile.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk);
    const exportedHtml = Buffer.concat(chunks).toString();
    assert.ok(exportedHtml.includes('<h2>Pilot</h2>'));
    assert.ok(exportedHtml.includes('https://static.f-list.net/images/eicon/wave%20hello.gif'));
    assert.ok(exportedHtml.includes('https://example.com/image.png?a=1&amp;b=2'));
    assert.ok(!exportedHtml.includes('data:image'));
    await page.click('#bbMode');
    await page.click('#mixedMode');
    const roundTrip = await page.inputValue('#source');
    for (const macro of [
      '{img:11|Portrait}',
      '{eicon:wave hello}',
      '{icon:another casualty}',
      '{color:red|Red sample}',
      '{user:Example}',
    ]) {
      assert.ok(roundTrip.includes(macro), roundTrip);
    }
    await page.reload();
    assert.equal(await page.inputValue('#outputTarget'), 'carrion');
    assert.ok(await page.isChecked('#showFlistWarnings'));
    for (const [filename, body] of [
      [
        'profile.html',
        '<h2>Imported</h2><details><summary>Dossier</summary><p><strong>Notes</strong></p></details><div style="text-align: center">Centered</div><p><span style="color: #ff4444">Warm</span> <sup>Up</sup></p><table><tr><th>Label</th></tr><tr><td>Value</td></tr></table><a href="https://www.f-list.net/c/example/"><img src="https://static.f-list.net/images/avatar/example.png" width="50" height="50"></a><img src="https://static.f-list.net/images/eicon/wave.gif" width="50" height="50">',
      ],
      ['profile.txt', '<h2>Imported</h2>'],
      ['profile.md', '## Imported\n\n:::center\n**Notes**\n:::'],
    ]) {
      const chooser = page.waitForEvent('filechooser');
      await page.click('#importBtn');
      await (
        await chooser
      ).setFiles({ name: filename, mimeType: 'text/plain', buffer: Buffer.from(body) });
      await page.click('#confirmYes');
      const imported = await page.inputValue('#source');
      assert.ok(imported.startsWith('## Imported'));
      if (filename.endsWith('.html')) {
        assert.ok(imported.includes(':::collapse Dossier\n**Notes**'));
        for (const snippet of [
          ':::center\nCentered',
          '{color:red|Warm}',
          '{sup|Up}',
          '| Label |',
          '{icon:example}',
          '{eicon:wave}',
        ]) {
          assert.ok(imported.includes(snippet), imported);
        }
        assert.ok(!/<[a-z]/i.test(imported));
        await page.click('#bbMode');
        assert.equal(await frame.locator('table td').textContent(), 'Value');
        await page.selectOption('#outputTarget', 'flist');
        assert.ok((await page.inputValue('#source')).includes('{icon:example}'));
        await page.click('#bbMode');
        assert.ok((await page.inputValue('#source')).includes('[center]Centered[/center]'));
        await page.selectOption('#outputTarget', 'carrion');
      }
      if (filename.endsWith('.md')) assert.ok(imported.includes(':::collapse center\n**Notes**'));
      assert.equal(await frame.locator('h2').textContent(), 'Imported');
    }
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
    await page.selectOption('#outputTarget', 'carrion');
    await page.fill(
      '#source',
      '# Portable theme\n\n:::collapse Read more\nFirst paragraph.\nContinuation.\n\nSecond paragraph.\n\n\n\nFourth line.\n:::\n\n- First item\n- Second item\n  1. Nested item\n\n> Quoted text\n> {eicon:wave}\n\n---\n\n<pre>Keep  spaces\n  and indentation</pre>\n\nBefore alignment\n\n:::center\nCentered\n:::right\nNested right\n:::\n:::\nAfter alignment',
    );
    for (const [theme, expected, font] of [
      ['flist-dark', 'rgb(60, 54, 54)', 'Verdana, Helvetica, sans-serif'],
      ['flist-light', 'rgb(238, 255, 255)', 'Verdana, Helvetica, sans-serif'],
      ['default', 'rgb(40, 40, 81)', null],
      ['classic', 'rgb(242, 242, 242)', null],
      ['noir', 'rgb(51, 51, 51)', null],
      ['folio-midnight', 'rgb(10, 24, 36)', 'system-ui, sans-serif'],
      ['folio-parchment', 'rgb(245, 232, 201)', 'Georgia, serif'],
      [
        'horizon-moon-prism',
        'rgb(44, 48, 89)',
        'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "Liberation Sans", sans-serif',
      ],
      ['flist-blue', 'rgb(27, 68, 111)', 'Verdana, Helvetica, sans-serif'],
      ['folio-classified', 'rgb(238, 236, 227)', '"Courier New", monospace'],
    ]) {
      await page.selectOption('#theme', theme);
      const themedCard = frame.locator('.fcp .previewpage');
      assert.equal(
        await themedCard.evaluate((el) => getComputedStyle(el).backgroundColor),
        expected,
      );
      assert.equal(
        await frame.locator('blockquote').evaluate((el) => getComputedStyle(el).fontFamily),
        font ?? (await themedCard.evaluate((el) => getComputedStyle(el).fontFamily)),
      );
      const baselineStyle = await frame.locator('head style').textContent();
      const listMetrics = (el: Element) => {
        const style = getComputedStyle(el);
        return [
          style.marginBlockStart,
          style.marginBlockEnd,
          style.paddingInlineStart,
          style.listStyleType,
          style.fontSize,
          style.lineHeight,
        ];
      };
      const list = themedCard.locator('.bbcode > ul');
      const liveList = await list.evaluate(listMetrics);
      assert.deepEqual(liveList.slice(0, 2), ['0px', '0px']);
      const liveItem = await list.locator('li').first().evaluate(listMetrics);
      const liveNested = await list.locator('ol').evaluate(listMetrics);

      const quoteFont = await frame
        .locator('blockquote')
        .evaluate((el) => getComputedStyle(el).fontFamily);
      const canvas = await frame
        .locator('html')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.equal(canvas, expected);
      assert.equal(await frame.locator('details').getAttribute('open'), null);
      if (theme === 'flist-blue') {
        const quote = frame.locator('blockquote');
        assert.equal(await quote.locator('.quoteHeader').textContent(), 'Quote:');
        const metrics = await quote.evaluate((el) => {
          const panel = getComputedStyle(el);
          const paragraph = getComputedStyle(el.querySelector('p')!);
          const previous = el.previousElementSibling!;
          const next = el.nextElementSibling!;
          return [
            panel.paddingTop,
            panel.paddingBottom,
            paragraph.marginTop,
            paragraph.marginBottom,
            el.getBoundingClientRect().top - previous.getBoundingClientRect().bottom,
            next.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
          ];
        });
        assert.deepEqual(metrics.slice(0, 4), ['10px', '10px', '0px', '0px']);
        assert.ok(Number(metrics[4]) >= 12, 'A line of space separates the quote and section');
        assert.ok(Number(metrics[5]) >= 12, 'A line of space separates the quote and divider');
      }
      await frame.locator('summary').click();
      assert.equal(await frame.locator('details').getAttribute('open'), '');
      const request = page.waitForEvent('download');
      await page.click('#downloadCode');
      const exported = await request;
      const stream = await exported.createReadStream();
      const buffers: Buffer[] = [];
      for await (const chunk of stream!) buffers.push(chunk);
      const html = Buffer.concat(buffers).toString();
      assert.ok(html.includes('class="fcp"'));
      assert.ok(html.includes('<style>'));
      const liveDocument = await page
        .locator('#preview iframe')
        .evaluate((el) => (el as HTMLIFrameElement).previewDocument!());
      const liveCss = liveDocument.split('</style>', 2)[1]?.split('<style>')[1] ?? '';
      const exportedCss = html.split('</style>', 1)[0].slice('<style>'.length);
      assert.ok(
        exportedCss.length < liveCss.length,
        'Export CSS should be smaller than preview CSS',
      );

      if (theme === 'flist-blue') assert.ok(html.includes('<div class="quoteHeader">Quote:</div>'));
      assert.ok(html.includes('https://static.f-list.net/images/icons/chevron-expand.png'));
      assert.ok(!html.includes('data:image'));
      assert.ok(html.length < 20_000, 'The fixture should leave room for profile text');
      assert.ok(html.includes('details') && html.includes(':not([open])'));

      assert.ok(!/\n[\t ]*\n/.test(html.slice(0, html.indexOf('</style>'))));
      assert.ok(html.includes('<pre>Keep  spaces\n  and indentation</pre>'));
      const pasted = await browser.newPage();
      try {
        await pasted.setContent(
          '<style>' +
            baselineStyle +
            'main .profile-content h1{border-bottom:2px solid}' +
            '#outside{border-bottom:2px solid}</style>' +
            '<main><h1 id="outside">Outside profile</h1><section class="profile-content">' +
            html +
            '</section></main>',
        );
        const exportedCard = pasted.locator('.fcp .previewpage');
        await pasted.addStyleTag({
          content:
            '.profile-content ul,.profile-content ol{margin:2em;padding-inline-start:20px} .profile-content li{margin:.5em 0;font-size:17px;line-height:1.75}',
        });
        const exportedList = exportedCard.locator('.bbcode > ul');
        assert.deepEqual(await exportedList.evaluate(listMetrics), liveList);
        assert.deepEqual(await exportedList.locator('li').first().evaluate(listMetrics), liveItem);
        assert.deepEqual(await exportedList.locator('ol').evaluate(listMetrics), liveNested);

        assert.equal(
          await exportedCard
            .locator('blockquote')
            .evaluate((el) => getComputedStyle(el).fontFamily),
          quoteFont,
        );
        await exportedCard.locator('summary').click();
        assert.equal(await exportedCard.locator('details').getAttribute('open'), '');
        const lines = await exportedCard.locator('.card-body').evaluate((el) => {
          const [first, second] = el.querySelectorAll('p');
          const lineHeight = first.getBoundingClientRect().height / 2;
          return {
            breaks: first.querySelectorAll('br').length,
            paragraphGap: second.getBoundingClientRect().top - first.getBoundingClientRect().bottom,
            lineHeight,
            extraBreaks: el.querySelectorAll('p')[2].querySelectorAll('br').length,
          };
        });
        assert.equal(lines.breaks, 1, String(theme));
        assert.equal(lines.extraBreaks, 2, String(theme));
        assert.ok(
          Math.abs(lines.paragraphGap - lines.lineHeight) < 1,
          String(theme) + JSON.stringify(lines),
        );
        assert.ok(html.includes('First paragraph.<br>Continuation.'));
        const aligned = await exportedCard.locator('.bbcode').evaluate((el) => {
          const paragraphs = [...el.querySelectorAll('p')].slice(-4);
          const boxes = paragraphs.map((p) => p.getBoundingClientRect());
          return {
            text: paragraphs.map((p) => p.innerHTML),
            gaps: boxes.slice(1).map((box, i) => box.top - boxes[i].bottom),
            lineHeight: boxes[0].height,
            alignment: paragraphs.map((p) => getComputedStyle(p).textAlign),
          };
        });
        assert.deepEqual(aligned.text, [
          'Before alignment',
          'Centered',
          'Nested right',
          'After alignment',
        ]);
        assert.deepEqual(aligned.alignment.slice(1, 3), ['center', 'right']);
        assert.ok(
          aligned.gaps.every((gap) => Math.abs(gap - aligned.lineHeight) < 1),
          String(theme) + JSON.stringify(aligned),
        );

        if (theme === 'horizon-moon-prism') {
          await pasted.addStyleTag({
            content:
              '.profile-content details{padding:10px} .profile-content summary{padding:10px}',
          });
          assert.equal(await exportedCard.locator('.quoteHeader').textContent(), 'Quote:');
          assert.equal(
            await exportedCard.locator('details').evaluate((el) => getComputedStyle(el).paddingTop),
            '0px',
          );
          assert.ok(await exportedCard.locator('summary .fas').isVisible());
        }
        assert.equal(
          await exportedCard.locator('h1').evaluate((el) => getComputedStyle(el).borderBottomWidth),
          '0px',
        );
        assert.equal(
          await pasted.locator('#outside').evaluate((el) => getComputedStyle(el).borderBottomWidth),
          '2px',
        );
        if (theme === 'flist-blue') {
          const panel = await exportedCard.locator('.card-body').evaluate((el) => {
            const paragraphs = el.querySelectorAll('p');
            return [
              getComputedStyle(el).color,
              getComputedStyle(paragraphs[0]).marginTop,
              getComputedStyle(paragraphs[1]).marginBottom,
              getComputedStyle(el.closest('details')!).backgroundImage,
            ];
          });
          assert.deepEqual(panel.slice(0, 3), ['rgb(238, 238, 238)', '0px', '0px']);
          assert.ok(panel[3].includes('/icons/chevron.png'));
          assert.ok(!panel[3].includes('linear-gradient'));
          await pasted.addStyleTag({ content: 'main blockquote {margin:0}' });
          const spacing = await exportedCard.locator('blockquote').evaluate((el) => {
            const style = getComputedStyle(el);
            return [style.marginTop, style.marginBottom];
          });
          assert.deepEqual(spacing, ['18px', '18px']);
        }
        assert.equal(
          await exportedCard.evaluate((el) => getComputedStyle(el).backgroundColor),
          expected,
        );
        assert.equal(
          await pasted
            .getByText('Outside profile')
            .evaluate((el) => getComputedStyle(el).backgroundColor),
          'rgba(0, 0, 0, 0)',
        );
      } finally {
        await pasted.close();
      }
    }
    await page.fill(
      '#source',
      [
        ':::collapse Parent',
        ':::collapse Inner',
        ...Array.from({ length: 100 }, (_, i) => 'Line ' + i),
        ':::',
        ':::',
        ':::collapse Parent',
        'Separate',
        ':::',
      ].join('\n'),
    );
    const sections = frame.locator('details');
    await sections.nth(0).locator(':scope > summary').click();
    await sections.nth(1).locator(':scope > summary').click();
    const viewport = page.locator('#previewPage').locator('..');
    const scrolled = await viewport.evaluate((el) => {
      el.scrollTop = 500;
      return el.scrollTop;
    });
    assert.ok(scrolled > 100);
    const draft = await page.inputValue('#source');
    await page.fill('#source', draft.replace('Line 50', 'Edited line 50'));
    assert.equal(await sections.nth(0).getAttribute('open'), '');
    assert.equal(await sections.nth(1).getAttribute('open'), '');
    assert.equal(await sections.nth(2).getAttribute('open'), null);
    assert.equal(await viewport.evaluate((el) => el.scrollTop), scrolled);
    await page.fill(
      '#source',
      (await page.inputValue('#source')).replace(':::collapse Inner', ':::collapse Renamed'),
    );
    assert.equal(await sections.nth(1).getAttribute('open'), '');
    assert.equal(await viewport.evaluate((el) => el.scrollTop), scrolled);
    await page.route('https://i.imgur.com/folio-scroll-test.png', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="1800"/>',
      }),
    );
    await page.fill('#source', '![Portrait](https://i.imgur.com/folio-scroll-test.png)\n\nCaption');
    const portrait = frame.locator('img[alt="Portrait"]');
    await portrait.evaluate((el) => (el as HTMLImageElement).decode());
    const loadedImage = await portrait.elementHandle();
    const imageScroll = await viewport.evaluate((el) => {
      el.scrollTop = 850;
      return el.scrollTop;
    });
    assert.ok(imageScroll > 500);
    await page.fill(
      '#source',
      (await page.inputValue('#source')).replace('Caption', 'Edited caption'),
    );
    assert.ok(
      await loadedImage!.evaluate(
        (el) => el === el.ownerDocument.querySelector('img[alt="Portrait"]'),
      ),
    );
    assert.equal(await viewport.evaluate((el) => el.scrollTop), imageScroll);

    await page.fill('#source', '# Portable theme\n\n> Quoted text');
    await page.setInputFiles('#previewCssFile', {
      name: 'carrion-custom.css',
      mimeType: 'text/css',
      buffer: Buffer.from(
        '.previewpage {background:#123456} .previewpage {font-family: monospace} .description p {} .description h1{border-bottom:2px solid} @media(min-width:1px){.description {letter-spacing:3px}}',
      ),
    });
    const styledCard = frame.locator('.fcp .previewpage');
    await frame.locator('.custom-css').waitFor();
    assert.equal(
      await styledCard.evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(18, 52, 86)',
    );
    assert.equal(
      await frame.locator('.description').evaluate((el) => getComputedStyle(el).letterSpacing),
      '3px',
    );
    assert.equal(
      await frame.locator('blockquote').evaluate((el) => getComputedStyle(el).fontFamily),
      'monospace',
    );
    assert.equal(
      await frame.locator('h1').evaluate((el) => getComputedStyle(el).borderBottomWidth),
      '2px',
    );
    const customDocument = await page
      .locator('#preview iframe')
      .evaluate((el) => (el as HTMLIFrameElement).previewDocument!());
    assert.ok(!/\{\s*\}/.test(customDocument));
    assert.match(customDocument, /background:rgb\(18, 52, 86\);font-family:monospace\}/);
    const customDownload = page.waitForEvent('download');
    await page.click('#downloadCode');
    const customFile = await customDownload;
    const customChunks: Buffer[] = [];
    for await (const chunk of (await customFile.createReadStream())!) customChunks.push(chunk);
    const customPage = await browser.newPage();
    try {
      await customPage.setContent(Buffer.concat(customChunks).toString());
      assert.equal(
        await customPage
          .locator('.fcp .previewpage')
          .evaluate((el) => getComputedStyle(el).backgroundColor),
        'rgb(18, 52, 86)',
      );
      assert.equal(
        await customPage
          .locator('.fcp .description')
          .evaluate((el) => getComputedStyle(el).letterSpacing),
        '3px',
      );
    } finally {
      await customPage.close();
    }

    await page.selectOption('#theme', 'carrion');
    assert.equal(await frame.locator('.fcp').count(), 0);
    assert.equal(
      await frame.locator('blockquote').evaluate((el) => getComputedStyle(el).fontFamily),
      'Georgia, serif',
    );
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
