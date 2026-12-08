const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../src/Jellyfin.Plugin.LibraryStatistics/Configuration/configPage.html'), 'utf8');
const match = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
assert.ok(match, 'configuration script exists');
const source = match[1].replace(/\}\)\(\);\s*$/, `
globalThis.batchTest = {
  setResult: function (value) { result = value; },
  setRenderer: function (value) { renderMkvBatch = value; },
  mkvGroupEpisodes: mkvGroupEpisodes,
  scanMkvBatch: scanMkvBatch,
  renderMkvBatchCommands: renderMkvBatchCommands,
  mkvmergeCommand: mkvmergeCommand,
  shellQuote: shellQuote
};
})();`);

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
}

function setup() {
    const progress = { textContent: '' };
    const panel = { hidden: true, innerHTML: '', addEventListener() {}, scrollIntoView() {}, querySelector() { return progress; } };
    const generic = {
        dataset: {},
        classList: { toggle() {} },
        addEventListener() {},
        querySelector() { return this; },
        querySelectorAll() { return []; }
    };
    const root = { ...generic, querySelector(selector) { return selector === '#mkvBatchPanel' ? panel : generic; } };
    const calls = [];
    const pending = new Map();
    const context = {
        document: { querySelector() { return root; } },
        localStorage: { getItem() { return null; } },
        ApiClient: {
            getUrl(value) { return value; },
            ajax(request) {
                const key = request.url.match(/Languages\/([^/]+)\/MkvTracks$/)?.[1];
                assert.ok(key);
                calls.push(key);
                return pending.get(key).promise;
            }
        }
    };
    vm.runInNewContext(source, context, { filename: 'configPage.html' });
    return { api: context.batchTest, calls, panel, pending };
}

test('season zero and whole-series scans use all indexed episodes regardless of language sets', async () => {
    const { api, calls, panel, pending } = setup();
    const records = [
        { ReviewKey: 'a', Path: '/media/Series/Show/Season 00/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:0', AuditParentGroupKey: 'series:show', AudioLanguages: ['und'] },
        { ReviewKey: 'b', Path: '/media/Series/Show/Season 00/02.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:0', AuditParentGroupKey: 'series:show', AudioLanguages: ['de'] },
        { ReviewKey: 'c', Path: '/media/Series/Show/Season 01/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:1', AuditParentGroupKey: 'series:show', AudioLanguages: ['ru'] },
        { ReviewKey: 'd', Path: '/media/Series/Other/Season 00/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:other:0', AuditParentGroupKey: 'series:other' },
        { ReviewKey: 'e', Path: '/media/Series/Show/Season 00/03.mp4', MediaType: 'Episode', AuditGroupKey: 'season:show:0', AuditParentGroupKey: 'series:show' }
    ];
    api.setResult({ LanguageFiles: records });
    assert.deepEqual(Array.from(api.mkvGroupEpisodes(records[0], 'season'), (item) => item.ReviewKey), ['a', 'b', 'e']);
    assert.deepEqual(Array.from(api.mkvGroupEpisodes(records[0], 'series'), (item) => item.ReviewKey), ['a', 'b', 'c', 'e']);

    let rendered;
    api.setRenderer((...args) => { rendered = args; });
    for (const key of ['a', 'b', 'c']) pending.set(key, deferred());
    api.scanMkvBatch('a', 'series');
    assert.deepEqual(calls, ['a']);
    assert.equal(rendered, undefined);

    for (const key of ['a', 'b', 'c']) {
        pending.get(key).resolve({ Path: records.find((item) => item.ReviewKey === key).Path, Tracks: [] });
        await new Promise(setImmediate);
    }
    assert.deepEqual(calls, ['a', 'b', 'c']);
    assert.equal(rendered[3], 3);
    assert.equal(rendered[4].length, 3);
    assert.equal(rendered[5].length, 0);
    assert.equal(rendered[6], 1);
    assert.equal(panel.hidden, false);
    assert.equal(api.shellQuote("/media/It's Show/01.mkv"), "'/media/It'\\''s Show/01.mkv'");
});

test('batch commands use mkvmerge track IDs and full quoted paths', () => {
    const { api } = setup();
    const command = { value: '' };
    const copy = { disabled: true };
    const progress = { textContent: '' };
    function file(input, output, id, language) {
        const custom = { hidden: true, value: '' };
        const select = {
            value: language,
            dataset: { trackId: String(id) },
            parentElement: { querySelector() { return custom; } }
        };
        return { dataset: { path: input, outputDirectory: path.posix.dirname(output), outputPath: output }, querySelectorAll() { return [select]; } };
    }
    const files = [
        file("/media/It's Show/Season 00/01.mkv", "/media/It's Show/Season 00/language-fixed/01.mkv", 2, 'de'),
        file('/media/Series/Show/Season 00/02.mkv', '/media/Series/Show/Season 00/language-fixed/02.mkv', 5, 'ru')
    ];
    const panel = {
        querySelectorAll() { return files; },
        querySelector(selector) {
            return { '.ls-mkv-command': command, '.mkv-batch-copy': copy, '.ls-mkv-batch-progress': progress }[selector];
        }
    };
    api.renderMkvBatchCommands(panel);
    assert.equal(command.value, [
        'set -e',
        "mkdir -p '/media/It'\\''s Show/Season 00/language-fixed' && test ! -e '/media/It'\\''s Show/Season 00/language-fixed/01.mkv' && mkvmerge -o '/media/It'\\''s Show/Season 00/language-fixed/01.mkv' --language 2:de '/media/It'\\''s Show/Season 00/01.mkv'",
        "mkdir -p '/media/Series/Show/Season 00/language-fixed' && test ! -e '/media/Series/Show/Season 00/language-fixed/02.mkv' && mkvmerge -o '/media/Series/Show/Season 00/language-fixed/02.mkv' --language 5:ru '/media/Series/Show/Season 00/02.mkv'"
    ].join('\n'));
    assert.equal(copy.disabled, false);
    assert.equal(progress.textContent, '2 complete commands ready.');
    assert.equal(api.mkvmergeCommand('/media/film.mkv', '/media/language-fixed', '/media/language-fixed/film.mkv', ['--language 1:en']),
        "mkdir -p '/media/language-fixed' && test ! -e '/media/language-fixed/film.mkv' && mkvmerge -o '/media/language-fixed/film.mkv' --language 1:en '/media/film.mkv'");
});

test('a failed file inspection keeps the full-season command unavailable', async () => {
    const { api, panel, pending } = setup();
    api.setResult({ LanguageFiles: [
        { ReviewKey: 'a', Path: '/media/Series/Show/Season 00/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:0' },
        { ReviewKey: 'b', Path: '/media/Series/Show/Season 00/02.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:0' }
    ] });
    pending.set('a', deferred());
    pending.set('b', deferred());
    api.scanMkvBatch('a', 'season');
    pending.get('a').resolve({ Path: '/media/Series/Show/Season 00/01.mkv', Tracks: [] });
    await new Promise(setImmediate);
    assert.doesNotMatch(panel.innerHTML, /ls-mkv-command/);
    pending.get('b').reject({ responseJSON: { Error: 'File is unavailable.' } });
    await new Promise(setImmediate);
    assert.match(panel.innerHTML, /No full season command was generated/);
    assert.match(panel.innerHTML, /File is unavailable/);
    assert.doesNotMatch(panel.innerHTML, /ls-mkv-command/);
});
