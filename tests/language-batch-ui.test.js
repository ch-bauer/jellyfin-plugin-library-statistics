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
  copyMkvCommand: copyMkvCommand,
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
        style: {},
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
    return { api: context.batchTest, calls, panel, pending, context };
}

test('season zero and whole-series scans use all indexed episodes regardless of language sets', async () => {
    const { api, calls, panel, pending } = setup();
    const records = [
        { ReviewKey: 'a', Path: '/media/Series/Show/Season 00/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:0', AuditParentGroupKey: 'series:show', AudioLanguages: ['und'] },
        { ReviewKey: 'b', Path: '/media/Series/Show/Season 00/02.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:0', AuditParentGroupKey: 'series:show', AudioLanguages: ['de'] },
        { ReviewKey: 'c', Path: '/media/Series/Show/Season 01/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:1', AuditParentGroupKey: 'series:show', AudioLanguages: ['ru'] },
        { ReviewKey: 'f', Path: '/media/Series/Show/Season 01/02.mkv', MediaType: 'Episode', AuditGroupKey: 'season:show:1', AuditParentGroupKey: 'series:show', AudioLanguages: ['en'] },
        { ReviewKey: 'd', Path: '/media/Series/Other/Season 00/01.mkv', MediaType: 'Episode', AuditGroupKey: 'season:other:0', AuditParentGroupKey: 'series:other' },
        { ReviewKey: 'e', Path: '/media/Series/Show/Season 00/03.mp4', MediaType: 'Episode', AuditGroupKey: 'season:show:0', AuditParentGroupKey: 'series:show' }
    ];
    api.setResult({ LanguageFiles: records });
    assert.deepEqual(Array.from(api.mkvGroupEpisodes(records[0], 'season'), (item) => item.ReviewKey), ['a', 'b', 'e']);
    assert.deepEqual(Array.from(api.mkvGroupEpisodes(records[0], 'series'), (item) => item.ReviewKey), ['a', 'b', 'c', 'f', 'e']);

    let rendered;
    api.setRenderer((...args) => { rendered = args; });
    for (const key of ['a', 'b', 'c', 'f']) pending.set(key, deferred());
    api.scanMkvBatch('a', 'series');
    assert.deepEqual(calls, ['a', 'b', 'c']);
    assert.equal(rendered, undefined);

    for (const key of ['b', 'f', 'c', 'a']) {
        pending.get(key).resolve({ Path: records.find((item) => item.ReviewKey === key).Path, Tracks: [] });
        await new Promise(setImmediate);
        if (key === 'b') assert.deepEqual(calls, ['a', 'b', 'c', 'f']);
        if (key !== 'a') assert.equal(rendered, undefined);
    }
    assert.deepEqual(calls, ['a', 'b', 'c', 'f']);
    assert.equal(rendered[3], 4);
    assert.deepEqual(Array.from(rendered[4], (scan) => scan.Data.Path), ['a', 'b', 'c', 'f'].map((key) => records.find((item) => item.ReviewKey === key).Path));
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
    assert.equal(command.value.includes('\\\n'), false);
    assert.equal(api.mkvmergeCommand('/media/film.mkv', '/media/language-fixed', '/media/language-fixed/film.mkv', ['--language 1:en']),
        "mkdir -p '/media/language-fixed' && test ! -e '/media/language-fixed/film.mkv' && mkvmerge -o '/media/language-fixed/film.mkv' --language 1:en '/media/film.mkv'");
});

test('copy command works without the secure clipboard API', async () => {
    const { api, context } = setup();
    const value = 'set -e\nmkdir -p \'/media/language-fixed\'';
    let selected = false;
    const textarea = {
        value,
        focus() {},
        select() { selected = true; },
        setSelectionRange(start, end) { assert.deepEqual([start, end], [0, value.length]); }
    };
    const button = { textContent: 'Copy all commands' };
    context.document.execCommand = (command) => {
        assert.equal(command, 'copy');
        assert.equal(selected, true);
        return true;
    };
    assert.equal(await api.copyMkvCommand(button, textarea), true);
    assert.equal(button.textContent, 'Copied');
});

test('failed secure clipboard falls back to selected text', async () => {
    const { api, context } = setup();
    context.navigator = { clipboard: { writeText() { return Promise.reject(new Error('Denied')); } } };
    context.document.execCommand = () => false;
    let selected = false;
    const textarea = { value: 'command', focus() {}, select() { selected = true; }, setSelectionRange() {} };
    const button = { textContent: 'Copy command' };
    assert.equal(await api.copyMkvCommand(button, textarea), false);
    assert.equal(selected, true);
    assert.equal(button.textContent, 'Press Ctrl+C');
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
