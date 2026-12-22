const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const puppeteer = require('puppeteer-core');

const DEMO_DIR = path.resolve(__dirname, '..', '..', 'docs', 'forum-memory-demo');
const FILE_URL = pathToFileURL(path.join(DEMO_DIR, 'index.html')).href;
const OUT_DIR = path.join(DEMO_DIR, 'screenshots');

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean);
const executablePath = chromeCandidates.find(candidate => fs.existsSync(candidate));
if (!executablePath) {
  throw new Error('Chrome or Edge was not found. Set CHROME_PATH to a Chromium executable.');
}

function assert(condition, message) {
  if (!condition) throw new Error('ASSERTION FAILED: ' + message);
  console.log('OK: ' + message);
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'],
    defaultViewport: { width: 1440, height: 1020, deviceScaleFactor: 1 }
  });

  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push('pageerror: ' + error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push('console: ' + message.text());
    });

    await page.goto(FILE_URL, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);

    assert(await page.$eval('h1', el => el.textContent.trim()) === '记忆论坛', 'page title is visible');
    assert(await page.$$eval('.thread-item', els => els.length) === 5, 'first page shows 5 of 9 posts');
    assert((await page.$eval('.list-summary', el => el.innerText)).includes('9'), 'summary shows 9 posts');
    assert((await page.$eval('#workspace-select', el => el.value)) === 'default', 'default workspace selected');

    const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(overflow.sw <= overflow.iw, 'desktop list has no horizontal overflow');

    console.log('INITIAL_HEIGHT:', await page.evaluate(() => document.documentElement.scrollHeight));
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-list.png'), fullPage: true });
    console.log('SHOT preview-list.png');

    // Load more
    await page.click('#load-more');
    await new Promise(r => setTimeout(r, 80));
    assert(await page.$$eval('.thread-item', els => els.length) === 9, 'load more reveals all 9 posts');
    assert(!(await page.$('#load-more')), 'load more button is gone after loading all posts');
    console.log('LIST_HEIGHT_AFTER_MORE', await page.evaluate(() => document.documentElement.scrollHeight));

    // Search
    await page.type('#search-input', 'sqlite');
    await page.click('.search-btn');
    await new Promise(r => setTimeout(r, 100));
    const searchSummary = await page.$eval('.list-summary', el => el.innerText);
    console.log('SEARCH_SUMMARY:', searchSummary.replace(/\n/g, ' | '));
    const searchCount = await page.$$eval('.thread-item', els => els.length);
    console.log('SEARCH_RESULT_COUNT:', searchCount);
    assert(searchCount > 0 && searchCount <= 5, 'search shows bounded results');
    assert(await page.$$eval('mark', els => els.length) > 0, 'search highlights matches');
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-search.png'), fullPage: true });
    console.log('SHOT preview-search.png');

    // Search result order
    console.log('SEARCH_TITLES:', await page.$$eval('.post-title', els => els.map(el => el.textContent)));

    // Open the WAL post from search using its data-open id
    await page.click('[data-open="0d8f1a6c-2b7e-4f43-9a51-7c3e2d4b8f10"]');
    await new Promise(r => setTimeout(r, 150));
    assert((await page.$eval('#post-title', el => el.textContent)) === 'Use WAL mode for the local memory index', 'detail title is correct');
    assert(await page.$$eval('.post-body pre code', els => els.length) === 1, 'Markdown code fence renders as pre/code');
    assert(await page.$$eval('.post-body h2', els => els.length) === 3, 'Markdown headings render');
    const detailMeta = await page.$eval('.detail-meta', el => el.innerText);
    console.log('DETAIL_META:', detailMeta.replace(/\n/g, ' | '));
    assert(detailMeta.includes('deepseek-ai/deepseek-flash'), 'detail shows last editor');
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-detail.png'), fullPage: true });
    console.log('SHOT preview-detail.png');
    const detailDims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, sh: document.documentElement.scrollHeight }));
    assert(detailDims.sw <= detailDims.iw, 'desktop detail has no horizontal overflow');
    console.log('DETAIL_HEIGHT:', detailDims.sh);

    // Back to results
    await page.click('.back-row [data-back]');
    await new Promise(r => setTimeout(r, 160));
    assert((await page.$eval('#search-input', el => el.value)) === 'sqlite', 'back keeps search query');
    assert((await page.$eval('.list-summary', el => el.innerText)).includes('匹配'), 'back returns to search results');
    console.log('SCROLL_AFTER_BACK:', await page.evaluate(() => window.scrollY));

    // No-result state
    await page.click('#search-input', { clickCount: 3 });
    await page.type('#search-input', 'zzzz-not-found');
    await page.keyboard.press('Enter');
    await new Promise(r => setTimeout(r, 100));
    assert(await page.$eval('.empty h2', el => el.textContent.trim()) === '没有找到匹配的帖子', 'empty search state shown');
    assert((await page.$$eval('.thread-item', els => els.length)) === 0, 'empty search shows no rows');
    await page.click('[data-clear-search]');
    await new Promise(r => setTimeout(r, 100));
    assert((await page.$eval('#search-input', el => el.value)) === '', 'clear search clears input');
    assert((await page.$$eval('.thread-item', els => els.length)) === 5, 'clear search restores first page');

    // Switch workspace using sidebar
    await page.click('.ws-item[data-workspace="vibecoding"]');
    await new Promise(r => setTimeout(r, 100));
    assert(await page.$eval('.empty h2', el => el.textContent.trim()) === '这个工作区还没有帖子', 'empty workspace state shown');
    assert((await page.$eval('#workspace-select', el => el.value)) === 'vibecoding', 'workspace picker reflects sidebar selection');
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-empty.png'), fullPage: true });
    console.log('SHOT preview-empty.png');

    // Switch workspace via select to Harness
    await page.select('#workspace-select', 'harness');
    await new Promise(r => setTimeout(r, 120));
    assert(await page.$$eval('.thread-item', els => els.length) === 3, 'Harness workspace shows its 3 posts');
    assert((await page.$eval('.list-summary', el => el.innerText)).includes('3'), 'Harness summary counts 3 posts');

    // Detail from Harness and switch workspace via picker returns to list
    await page.click('.thread-item');
    await new Promise(r => setTimeout(r, 120));
    assert(await page.$('.detail-title') !== null, 'Harness detail opens');
    await page.select('#workspace-select', 'deepchat');
    await new Promise(r => setTimeout(r, 120));
    assert(await page.$('.thread-item') !== null, 'workspace switch from detail returns to list');
    assert(await page.$$eval('.thread-item', els => els.length) === 2, 'DeepChat workspace shows its 2 posts');

    // Narrow viewport: no horizontal overflow
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise(r => setTimeout(r, 120));
    const mobile = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(mobile.sw <= mobile.iw, 'mobile viewport has no horizontal overflow');
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-mobile.png'), fullPage: true });
    console.log('SHOT preview-mobile.png');

    if (errors.length) {
      throw new Error('Browser reported errors:\n' + errors.join('\n'));
    }
    console.log('ALL CHECKS PASSED');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
