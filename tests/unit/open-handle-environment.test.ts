/**
 * The integration project's open-handle check FAILS a file that leaves
 * something holding the process open, and passes one that cleans up (Phase
 * 0.H review). Driven for real: Jest is run as a child process over two
 * throwaway test files, with the integration project's environment
 * (tests/helpers/open-handle-environment.ts), and its exit code and report are
 * read. The counting itself is unit-tested beside it.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as net from 'node:net';
import { describeNewHandles, leakedSince, liveResourceCounts } from '../helpers/open-handle-environment';
import { REPO_ROOT } from '../helpers/repo-files';

describe('the count', () => {
    it('leaves out the resources Jest and stdio own, and reports only growth', () => {
        const baseline = liveResourceCounts(['PipeWrap', 'TTYWrap', 'FSReqCallback', 'Immediate', 'Timeout']);
        expect([...baseline]).toEqual([['Timeout', 1]]);
        const now = liveResourceCounts(['Timeout', 'Timeout', 'TCPSocketWrap', 'PipeWrap', 'PipeWrap']);
        expect(leakedSince(baseline, now)).toEqual(['TCPSocketWrap ×1', 'Timeout ×1']);
        expect(leakedSince(now, baseline)).toEqual([]);
    });
});

describe('what a failure names (issue #114)', () => {
    it('a socket by its peer and a server by its address, leaving out what was open before', async () => {
        const server = net.createServer((s) => s.end());
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as net.AddressInfo).port;
        const before = new Set<unknown>([server]);
        const socket = net.connect(port, '127.0.0.1');
        try {
            await new Promise<void>((r) => socket.once('connect', () => r()));
            expect(describeNewHandles(before, [server, socket])).toEqual([`socket to 127.0.0.1:${port}`]);
            expect(describeNewHandles(new Set(), [server])).toEqual([`server on 127.0.0.1:${port}`]);
        } finally {
            socket.destroy();
            await new Promise<void>((r) => server.close(() => r()));
        }
    });
});

describe('the environment, run by Jest', () => {
    let dir: string;

    beforeAll(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-handles-'));
        fs.writeFileSync(
            path.join(dir, 'leaks.test.js'),
            `const net = require('node:net');
             it('opens a server and never closes it', async () => {
                 const server = net.createServer();
                 await new Promise((r) => server.listen(0, '127.0.0.1', r));
             });
             // Timers are counted by type only, so a short-lived timer Jest
             // itself held at the baseline can mask one leaked timer; leak
             // three so the growth is unambiguous on any machine.
             it('starts timers and never clears them', () => {
                 for (let i = 0; i < 3; i++) setInterval(() => undefined, 60_000);
             });`,
        );
        fs.writeFileSync(
            path.join(dir, 'clean.test.js'),
            `const net = require('node:net');
             it('opens a server and closes it, and unrefs a timer it keeps', async () => {
                 const server = net.createServer();
                 await new Promise((r) => server.listen(0, '127.0.0.1', r));
                 await new Promise((r) => server.close(r));
                 setInterval(() => undefined, 60_000).unref();
             });`,
        );
        fs.writeFileSync(
            path.join(dir, 'jest.config.js'),
            `module.exports = ${JSON.stringify({
                rootDir: dir,
                testEnvironment: path.join(REPO_ROOT, 'tests/helpers/open-handle-environment.ts'),
                transform: { '^.+\\.ts$': [require.resolve('ts-jest'), { isolatedModules: true }] },
                cacheDirectory: path.join(dir, '.cache'),
            })};`,
        );
    });

    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    function runJest(file: string) {
        return spawnSync(
            process.execPath,
            [require.resolve('jest/bin/jest'), '--config', path.join(dir, 'jest.config.js'), '--runInBand', '--forceExit', file],
            { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...process.env, CI: '1' } },
        );
    }

    it('fails a file that leaves a server and a timer running, naming what it left', () => {
        const run = runJest('leaks.test.js');
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('left resources holding the process open');
        expect(run.stderr).toMatch(/TCPServerWrap ×1/);
        expect(run.stderr).toMatch(/Timeout ×[1-9]/);
        // …and where the server it left listens, so a leaked socket's source can be told apart (issue #114).
        expect(run.stderr).toMatch(/Of those it can name: server on 127\.0\.0\.1:\d+/);
    }, 90_000);

    it('passes a file that closes what it opened', () => {
        const run = runJest('clean.test.js');
        expect([run.status, run.stderr]).toEqual([0, expect.stringContaining('1 passed')]);
    }, 90_000);
});
