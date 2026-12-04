/**
 * The two bundled book fonts (Phase 6.2, D39): EB Garamond and Libre Baskerville under the OFL, embedded in the EPUB
 * and the print PDF. Each file is pinned by SHA-256 (the values NOTICE describes), the licence sits beside each
 * family, and every face the CSS names is a file that exists.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { bookFontFaces, fontFaceCss, fontFilePath, readFontFile } from '@/lib/export/fonts';
import { BOOK_FONTS } from '@/lib/export/options';

const DIR = path.resolve(__dirname, '../../../assets/fonts');

const PINNED: Record<string, string> = {
    'eb-garamond/eb-garamond-latin-400-italic.woff2': 'fc5851c4466e73bec048bb62d65f8abadf70d602816687e6d364214e35fa8abb',
    'eb-garamond/eb-garamond-latin-400-normal.woff2': '912929dba0faab5e151849ea5e988adba3080ad6d2bcc4dbff27aa427896498d',
    'eb-garamond/eb-garamond-latin-700-italic.woff2': '018599ef841106727b93f494622bb55782ed532458eed143c02766faf27dc951',
    'eb-garamond/eb-garamond-latin-700-normal.woff2': 'ae7cef029eea959654a474fbcaa2c202f205abfca29caaef62e9a0019c3c8370',
    'eb-garamond/eb-garamond-latin-ext-400-italic.woff2': 'a7aad7b598be80caf14221e4b3066676537a2010bb51c1609e6b68973adb01d7',
    'eb-garamond/eb-garamond-latin-ext-400-normal.woff2': '9a1335bd850842fd21a977a8e8a1249e20b3ed7cd405f18ba1d2177044e9a8ea',
    'eb-garamond/eb-garamond-latin-ext-700-italic.woff2': 'a39004b5d4096f6ff6a9dcf01c56bcded17fcd80e5d5caf650cb61ba21a7a987',
    'eb-garamond/eb-garamond-latin-ext-700-normal.woff2': '33db13f493e46192e13da59d5aac5c2dd19d6de441ecd0fae47098616e27e2da',
    'libre-baskerville/libre-baskerville-latin-400-italic.woff2': 'efb7e5f4376a557314f5bb9f5197ef837d86c0ab38e1a50a0ff5c60c3400c629',
    'libre-baskerville/libre-baskerville-latin-400-normal.woff2': '3eb80fbca70498126925ce16ff5c20b2fa35e67ae7123ddb46302d2778dfbf0e',
    'libre-baskerville/libre-baskerville-latin-700-italic.woff2': '41cee933f4b0f98abfdcee0f5188f96e885f40fff88c7fe771ba95c0e1309579',
    'libre-baskerville/libre-baskerville-latin-700-normal.woff2': '96fa63376eed93029fa2514a02f5cb80276b016e239426858787de6e794d8619',
    'libre-baskerville/libre-baskerville-latin-ext-400-italic.woff2': '3874c62309273fb7aea1b2cd50345557940b621b93af608538a3e6a7c6dcc31b',
    'libre-baskerville/libre-baskerville-latin-ext-400-normal.woff2': '3fc071cd0f715bfcf79df9aa61fe6112278ac62f859b486d3956fe19b64a02fb',
    'libre-baskerville/libre-baskerville-latin-ext-700-italic.woff2': '76232bbe0c34501524e58a6de833bf6d99bdd2481206113c27fa3a861657e74f',
    'libre-baskerville/libre-baskerville-latin-ext-700-normal.woff2': '676ac40c0c9ed3a60897731cf2879f6006a17b294e423043d5a5505ae05cb9af',
    'eb-garamond/OFL.txt': 'f03c8eda63076cd52317dcd40aa04db8472d4cb592dfaafa385129dfdafc7f9c',
    'libre-baskerville/OFL.txt': '8490e863633e537100d6d18755d994ea30b0b44741876a17809d28becf45ce11',
};

describe('the bundled book fonts', () => {
    it('are exactly the pinned files, unmodified', () => {
        const onDisk = fs.readdirSync(DIR).flatMap((family) => fs.readdirSync(path.join(DIR, family)).map((f) => `${family}/${f}`));
        expect(onDisk.sort()).toEqual(Object.keys(PINNED).sort());
        for (const [file, sha] of Object.entries(PINNED)) expect([file, createHash('sha256').update(fs.readFileSync(path.join(DIR, file))).digest('hex')]).toEqual([file, sha]);
    });

    it('each family carries the OFL 1.1 with its own copyright line, and NOTICE credits both', () => {
        for (const [family, holder] of [
            ['eb-garamond', 'The EB Garamond Project Authors'],
            ['libre-baskerville', 'The Libre Baskerville Project Authors'],
        ]) {
            const ofl = fs.readFileSync(path.join(DIR, family, 'OFL.txt'), 'utf8');
            expect(ofl).toContain(holder);
            expect(ofl).toContain('SIL OPEN FONT LICENSE Version 1.1');
        }
        const notice = fs.readFileSync(path.resolve(__dirname, '../../../NOTICE'), 'utf8');
        expect(notice).toContain('EB Garamond and Libre Baskerville');
        expect(notice).toContain('assets/fonts/eb-garamond/');
    });

    it('every face the stylesheet names is a bundled WOFF2 file, and nothing else is reachable', () => {
        for (const font of BOOK_FONTS) {
            const faces = bookFontFaces(font);
            expect(faces).toHaveLength(8);
            for (const f of faces) expect(readFontFile(font, f.file).subarray(0, 4).toString('latin1')).toBe('wOF2');
            const css = fontFaceCss(font, (f) => f.file);
            expect(css.match(/@font-face/g)).toHaveLength(8);
            expect(() => fontFilePath(font, '../../../etc/passwd')).toThrow();
            expect(() => fontFilePath(font, 'OFL.txt')).toThrow();
        }
    });
});
